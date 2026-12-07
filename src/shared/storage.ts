import type { Annotation, Doodle, PageState, PenEdit, TextEdit, WorkspaceAction, WorkspaceResponse } from "./types";
import type { HighlightAppearance } from "./settings";

export function pageKey(url: string): string {
  const parsed = new URL(url);
  // Hashes usually represent UI state/anchors, not a different document.
  return `${parsed.origin}${parsed.pathname}${parsed.search}`;
}

export function supportsDoodles(url: string): boolean {
  return /^(https?|file):/.test(url);
}

export async function workspaceRequest(url: string, action: WorkspaceAction): Promise<PageState> {
  const response: WorkspaceResponse | undefined = await chrome.runtime.sendMessage({
    type: "DOODLE_WORKSPACE", url, action
  });
  if (!response) throw new Error("Doodle could not reach its background script.");
  if ("error" in response) throw new Error(response.error);
  return response.state;
}

interface PageStorage {
  read(page: string): Promise<unknown>;
  write(page: string, state: PageState): Promise<void>;
}

const PEN_HISTORY_LIMIT = 20;

function recordEdit(doodle: Doodle, edit: PenEdit): void {
  const history = doodle.penHistory ??= { undo: [], redo: [] };
  history.undo.push(edit);
  if (history.undo.length > PEN_HISTORY_LIMIT) history.undo.shift();
  history.redo = [];
}

function applyTextEdit(doodle: Doodle, edit: TextEdit, undo: boolean): void {
  const removing = undo ? edit.added : edit.removed;
  const inserting = undo ? edit.removed : edit.added;
  for (const entry of removing ?? []) {
    const index = doodle.annotations.findIndex(({ id }) => id === entry.annotation.id);
    // Keep any note edits made since creation for a subsequent redo.
    if (index !== -1) [entry.annotation] = doodle.annotations.splice(index, 1);
  }
  for (const { index, annotation } of inserting ?? []) doodle.annotations.splice(index, 0, annotation);
  for (const { id, before } of edit.hidden ?? []) {
    const mark = doodle.annotations.find((item) => item.id === id);
    if (mark?.kind === "mark") {
      if (!undo || before) mark.highlightHidden = true;
      else delete mark.highlightHidden;
    }
  }
}

function nextName(doodles: Doodle[]): string {
  const names = new Set(doodles.map((doodle) => doodle.name));
  let name = "Untitled";
  for (let suffix = 2; names.has(name); suffix++) name = `Untitled-${suffix}`;
  return name;
}

// Only the background owns this store. Reads, migrations and writes for a URL
// share one queue, even if the commands came from different tabs or popups.
export function createWorkspaceStore(storage: PageStorage, getColor: () => Promise<string>,
  getAppearance: () => Promise<HighlightAppearance> = async () => ({ opacity: 1 })) {
  const pending = new Map<string, Promise<PageState>>();

  async function apply(page: string, action: WorkspaceAction): Promise<PageState> {
    const stored = await storage.read(page) as PageState | { annotations?: Annotation[] } | undefined;
    let state: PageState;
    let dirty = false;
    const now = Date.now();

    function addDoodle(): Doodle {
      const doodle: Doodle = {
        id: crypto.randomUUID(), name: nextName(state.doodles), page,
        createdAt: now, modifiedAt: now, annotations: []
      };
      state.doodles.push(doodle);
      state.activeId = doodle.id;
      dirty = true;
      return doodle;
    }

    if (stored && "version" in stored && stored.version === 2) {
      state = stored;
    } else {
      state = { version: 2, activeId: null, doodles: [] };
      const legacy = stored && "annotations" in stored ? stored.annotations : undefined;
      if (legacy?.length) {
        const doodle = addDoodle();
        doodle.annotations = legacy;
        for (const annotation of legacy) {
          doodle.createdAt = Math.min(doodle.createdAt, annotation.createdAt);
        }
      }
    }

    switch (action.kind) {
      case "read":
        break;
      case "create":
        addDoodle();
        break;
      case "highlight":
      case "underline":
      case "mark": {
        if (action.expectedId !== undefined && action.expectedId !== state.activeId) {
          throw new Error("The active Doodle changed. Select the text again.");
        }
        const color = action.color && /^#[0-9a-f]{6}$/i.test(action.color) ? action.color : await getColor();
        const target = state.doodles.find(({ id }) => id === state.activeId) ?? addDoodle();
        const text = { selector: action.selector, color, createdAt: now };
        if (action.kind === "mark") {
          if (target.annotations.some(({ id }) => id === action.id)) break;
          target.annotations.push({ ...text, id: action.id, kind: "mark", doodleId: target.id,
            appearance: await getAppearance(), note: "", modifiedAt: now, noteRevision: 0 });
        } else {
          target.annotations.push({ ...text, id: crypto.randomUUID(), kind: action.kind });
        }
        const index = target.annotations.length - 1;
        recordEdit(target, { kind: "text", added: [{ index, annotation: target.annotations[index] }] });
        target.modifiedAt = now;
        dirty = true;
        break;
      }
      case "save-mark": {
        // A closing editor can flush after the user has already switched Doodles.
        const target = state.doodles.find(({ id }) => id === action.doodleId);
        const mark = target?.annotations.find(({ id }) => id === action.id);
        if (!target || mark?.kind !== "mark" || !Number.isFinite(action.revision) || action.revision <= mark.noteRevision) break;
        mark.note = action.note;
        mark.noteRevision = action.revision;
        mark.modifiedAt = target.modifiedAt = now;
        dirty = true;
        break;
      }
      case "unhighlight": {
        const target = state.doodles.find(({ id }) => id === state.activeId && id === action.doodleId);
        if (!target) break;
        const ids = new Set(action.ids);
        const edit: TextEdit = { kind: "text", removed: [], hidden: [] };
        target.annotations.forEach((item, index) => {
          if (!ids.has(item.id)) return;
          if (item.kind === "highlight" || item.kind === "underline") edit.removed!.push({ index, annotation: item });
          if (item.kind === "mark" && !item.highlightHidden) {
            edit.hidden!.push({ id: item.id, before: item.highlightHidden });
          }
        });
        if (edit.removed!.length || edit.hidden!.length) {
          applyTextEdit(target, edit, false);
          recordEdit(target, edit);
          target.modifiedAt = now;
          dirty = true;
        }
        break;
      }
      case "pen-draw":
      case "pen-erase":
      case "pen-undo":
      case "pen-redo": {
        if (state.activeId !== action.id) throw new Error("The active Doodle changed. Try again.");
        const target = state.doodles.find(({ id }) => id === action.id) ??
          (action.kind === "pen-draw" && action.id === null ? addDoodle() : undefined);
        if (!target) throw new Error("That Doodle no longer exists.");
        const strokes = target.strokes ?? [];
        const history = target.penHistory ?? { undo: [], redo: [] };
        let edit: PenEdit;
        let insert: boolean;

        if (action.kind === "pen-draw" || action.kind === "pen-erase") {
          if (action.kind === "pen-draw") {
            if (!action.stroke.points.length || action.stroke.points.length > 4096) throw new Error("Invalid pen stroke.");
            if (strokes.some(({ id }) => id === action.stroke.id)) break;
            edit = { kind: "draw", entries: [{ index: strokes.length, stroke: {
              ...action.stroke, doodleId: target.id, createdAt: now
            } }] };
          } else {
            const ids = new Set(action.strokeIds);
            edit = { kind: "erase", entries: strokes.flatMap((stroke, index) => ids.has(stroke.id) ? [{ index, stroke }] : []) };
            const textIds = new Set(action.annotationIds);
            const removed = target.annotations.flatMap((annotation, index) => textIds.has(annotation.id) ? [{ index, annotation }] : []);
            if (!edit.entries.length && !removed.length) break;
            if (removed.length) edit.text = { kind: "text", removed };
          }
          history.undo.push(edit);
          if (history.undo.length > PEN_HISTORY_LIMIT) history.undo.shift();
          history.redo = [];
          insert = edit.kind === "draw";
        } else {
          const undo = action.kind === "pen-undo";
          const previous = (undo ? history.undo : history.redo).pop();
          if (!previous) break;
          edit = previous;
          (undo ? history.redo : history.undo).push(edit);
          if (edit.kind === "text") {
            applyTextEdit(target, edit, undo);
            target.penHistory = history;
            target.modifiedAt = now;
            dirty = true;
            break;
          }
          insert = undo ? edit.kind === "erase" : edit.kind === "draw";
        }

        if (edit.text) applyTextEdit(target, edit.text, insert);
        if (insert) {
          for (const { index, stroke } of edit.entries) strokes.splice(index, 0, stroke);
          target.strokes = strokes;
        } else {
          const ids = new Set(edit.entries.map(({ stroke }) => stroke.id));
          target.strokes = strokes.filter(({ id }) => !ids.has(id));
        }
        target.penHistory = history;
        target.modifiedAt = now;
        dirty = true;
        break;
      }
      case "switch": {
        if (!state.doodles.some(({ id }) => id === action.id)) throw new Error("That Doodle no longer exists.");
        if (state.activeId !== action.id) {
          state.activeId = action.id;
          dirty = true;
        }
        break;
      }
      case "rename":
      case "delete":
      case "clear": {
        const index = state.doodles.findIndex(({ id }) => id === action.id);
        if (index < 0) throw new Error("That Doodle no longer exists.");
        const doodle = state.doodles[index];
        if (action.kind === "rename") {
          const name = action.name.trim();
          if (!name) throw new Error("Enter a name for your Doodle.");
          doodle.name = name;
          doodle.modifiedAt = now;
        } else if (action.kind === "delete") {
          if ((doodle.annotations.length || doodle.strokes?.length) && !action.confirmed) {
            throw new Error("This Doodle now contains annotations. Confirm before deleting it.");
          }
          state.doodles.splice(index, 1);
          if (state.activeId === doodle.id) {
            state.activeId = (state.doodles[index] ?? state.doodles[index - 1])?.id ?? null;
          }
        } else {
          if (state.activeId !== doodle.id) throw new Error("The active Doodle changed. Try again.");
          if (doodle.annotations.length) recordEdit(doodle, { kind: "text", removed: doodle.annotations.map((annotation, index) => ({ index, annotation })) });
          doodle.annotations = [];
          doodle.modifiedAt = now;
        }
        dirty = true;
        break;
      }
    }

    if (dirty) await storage.write(page, state);
    return state;
  }

  return function request(url: string, action: WorkspaceAction): Promise<PageState> {
    if (!supportsDoodles(url)) return Promise.reject(new Error("Doodles aren’t available on this page."));
    const page = pageKey(url);
    const previous = pending.get(page);
    const next = (previous ? previous.catch(() => undefined) : Promise.resolve()).then(() => apply(page, action));
    pending.set(page, next);
    const release = () => { if (pending.get(page) === next) pending.delete(page); };
    void next.then(release, release);
    return next;
  };
}
