import { DOODLE_VIEW_KEY, HIGHLIGHT_COLOR_KEY, getDoodleView, getHighlightAppearance, getHighlightColor, getPenSettings } from "../shared/settings";
import { pageKey, workspaceRequest } from "../shared/storage";
import type { AnnotationKind, Doodle, PenPoint, PenStyle } from "../shared/types";
import { renderTextAnnotations, selectedUnhighlightIds, selectorFromRange } from "./highlighter";
import { createPen } from "./pen";
import { createMarkEditor } from "./mark-editor";
import { eraserHits } from "./pen-geometry";
import { mountToolbar, type Tool } from "./toolbar";

let renderVersion = 0;
const pen = createPen(render, hitText, report);
let repaintMarks: (() => void) | undefined;
let newMark: { id: string; doodleId: string | null; page: string } | undefined;
const marks = createMarkEditor(() => repaintMarks?.());
let toolbar: ReturnType<typeof mountToolbar> | undefined;
let tool: Tool = "select";
let activeDoodle: Doodle | undefined;
let activePage: string | undefined;
let viewEnabled = true;
let palette: Awaited<ReturnType<typeof getPenSettings>>["colors"] = [];
let ink = "";
let penStyle: PenStyle | undefined;
let width = 0;
let opening = 0;
let colorVersion = 0;
let targets: { id: string; range: Range }[] = [];
let gesture: { tool: TextTool; page: string; expectedId: string | null; source: number | "keyboard" } | undefined;
type TextTool = AnnotationKind | "mark";

function hitText(from: PenPoint, to: PenPoint): string[] {
  const a = { x: from.x - window.scrollX, y: from.y - window.scrollY };
  const b = { x: to.x - window.scrollX, y: to.y - window.scrollY };
  return targets.filter(({ range }) => Array.from(range.getClientRects()).some(({ left, right, top, bottom }) => {
    if (right <= left || bottom <= top) return false;
    if (a.x >= left && a.x <= right && a.y >= top && a.y <= bottom) return true;
    return eraserHits([{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom },
      { x: left, y: bottom }, { x: left, y: top }], a, b, 1);
  })).map(({ id }) => id);
}

function syncToolbar(): void {
  toolbar?.update({ tool, colors: palette, color: ink, width, defaultWidth: penStyle?.strokeWidth ?? 2.5,
    undo: !!activeDoodle?.penHistory?.undo.length, redo: !!activeDoodle?.penHistory?.redo.length, view: viewEnabled });
}

function applyTool(next: Tool): void {
  if (tool !== next) gesture = undefined;
  tool = next;
  if (next === "pen" || next === "eraser") {
    marks.close();
    pen.setTool(next, penStyle && { ...penStyle, strokeWidth: width }, ink);
  } else pen.setTool(null);
  syncToolbar();
}

function report(error: unknown): void {
  toolbar?.status(error instanceof Error ? error.message : "Could not update Doodle.");
  console.error("Doodle could not complete the action", error);
}

function chooseTool(next: Tool): void {
  toolbar?.status("");
  applyTool(next);
  if (isTextTool(next)) void annotateSelection(next).catch(report);
}

function isTextTool(value: Tool): value is TextTool {
  return value === "highlight" || value === "underline" || value === "mark";
}

async function openToolbar(next: Tool = "select"): Promise<void> {
  if (!toolbar) {
    const token = ++opening;
    const [color, settings] = await Promise.all([getHighlightColor(), getPenSettings()]);
    await render();
    if (token !== opening || toolbar) return;
    palette = settings.colors;
    ink = color;
    penStyle = settings.pen;
    width ||= penStyle.strokeWidth;
    toolbar = mountToolbar({ tool: chooseTool, color: setColor,
      unhighlight: () => {
        toolbar?.status("");
        void unhighlightSelection(true).then((removed) => {
          if (!removed) toolbar?.status("In Select mode, select a full highlight or underline, then click Unhighlight.");
        }).catch(report);
      },
      width: (value) => { width = value; applyTool(tool); },
      history: (undo) => { toolbar?.status(""); void pen.history(undo ? "pen-undo" : "pen-redo"); },
      visibility: () => { void chrome.storage.local.set({ [DOODLE_VIEW_KEY]: !viewEnabled }).catch(report); },
      close: closeToolbar });
    document.addEventListener("pointerdown", startTextGesture);
    document.addEventListener("pointerup", finishTextGesture);
    document.addEventListener("pointercancel", cancelTextGesture);
    document.addEventListener("keydown", toolbarKey, true);
    document.addEventListener("keyup", finishTextKeys);
  }
  applyTool(next);
}

function closeToolbar(): void {
  ++opening;
  applyTool("select");
  toolbar?.dispose();
  toolbar = undefined;
  document.removeEventListener("pointerdown", startTextGesture);
  document.removeEventListener("pointerup", finishTextGesture);
  document.removeEventListener("pointercancel", cancelTextGesture);
  document.removeEventListener("keydown", toolbarKey, true);
  document.removeEventListener("keyup", finishTextKeys);
}

function setColor(color: string): void {
  ink = color;
  ++colorVersion;
  applyTool(tool);
  void chrome.storage.local.set({ [HIGHLIGHT_COLOR_KEY]: color }).catch(report);
}

function editingEvent(event: Event): boolean {
  return event.composedPath().some((node) => node instanceof Element &&
    (node.matches("doodle-toolbar,doodle-marks,input,textarea,select") || (node instanceof HTMLElement && node.isContentEditable)));
}

function startTextGesture(event: PointerEvent): void {
  gesture = undefined;
  if (event.button === 0 && !editingEvent(event) && isTextTool(tool) && activePage === pageKey(location.href)) {
    gesture = { tool, page: activePage, expectedId: activeDoodle?.id ?? null, source: event.pointerId };
  }
}

function cancelTextGesture(): void { gesture = undefined; }

function finishTextGesture(event: PointerEvent): void {
  if (event.button !== 0 || editingEvent(event)) return;
  const pending = gesture;
  if (!pending || pending.source !== event.pointerId) return;
  requestAnimationFrame(() => {
    if (gesture !== pending) return;
    gesture = undefined;
    void annotateSelection(pending.tool, pending).catch(report);
  });
}

function toolbarKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    if (marks.isOpen()) {
      if (!event.composedPath().some((node) => node instanceof Element && node.matches("doodle-marks"))) {
        event.preventDefault();
        event.stopImmediatePropagation();
        marks.close(true);
      }
      return;
    }
    if (tool !== "select") { event.preventDefault(); event.stopImmediatePropagation(); applyTool("select"); }
    return;
  }
  if (event.shiftKey && event.key.startsWith("Arrow") && !editingEvent(event) && isTextTool(tool) &&
    !gesture && activePage === pageKey(location.href)) {
    gesture = { tool, page: activePage, expectedId: activeDoodle?.id ?? null, source: "keyboard" };
  }
}

function finishTextKeys(event: KeyboardEvent): void {
  if (event.key !== "Shift" || gesture?.source !== "keyboard") return;
  const pending = gesture;
  gesture = undefined;
  void annotateSelection(pending.tool, pending).catch(report);
}

async function render(): Promise<void> {
  const version = ++renderVersion;
  const url = location.href;
  const [state, view] = await Promise.all([workspaceRequest(url, { kind: "read" }), getDoodleView()]);
  if (version !== renderVersion || pageKey(url) !== pageKey(location.href)) return;
  const doodle = state.doodles.find(({ id }) => id === state.activeId);
  const page = pageKey(url);
  if (activePage !== page || activeDoodle?.id !== doodle?.id) { gesture = undefined; targets = []; }
  activePage = page;
  activeDoodle = doodle;
  viewEnabled = view;
  syncToolbar();
  pen.update(url, doodle, view);
  const annotations = view ? doodle?.annotations ?? [] : [];
  const appearance = annotations.length ? await getHighlightAppearance() : { opacity: 0 };
  if (version !== renderVersion || pageKey(url) !== pageKey(location.href)) return;
  const hasMarks = annotations.some(({ kind }) => kind === "mark");
  repaintMarks = () => {
    if (pageKey(url) !== pageKey(location.href)) return;
    targets = [];
    marks.update(url, renderTextAnnotations(annotations, appearance, targets), hasMarks);
    if (newMark?.page === pageKey(url)) {
      if (newMark.doodleId === state.activeId) marks.open(newMark.id);
      newMark = undefined;
    }
  };
  repaintMarks();
}

function refresh(): void {
  void render().catch((error) => console.error("Doodle could not restore annotations", error));
}

async function annotateSelection(kind: TextTool, pending?: NonNullable<typeof gesture>): Promise<void> {
  const url = location.href;
  if (pending && (pending.page !== pageKey(url) || pending.expectedId !== (activeDoodle?.id ?? null) || tool !== kind)) return;
  const expectedId = pending ? pending.expectedId : activePage === pageKey(url) ? activeDoodle?.id ?? null : undefined;
  // A right-click does not create a new selection. It leaves the user's
  // existing selection in the page, so this is the source of truth.
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;

  const selector = selectorFromRange(selection.getRangeAt(0));
  if (!selector) return;
  selection.removeAllRanges();
  const color = toolbar ? ink : undefined;
  if (kind !== "mark") {
    await workspaceRequest(url, { kind, selector, expectedId, color });
    return;
  }
  const id = crypto.randomUUID();
  const state = await workspaceRequest(url, { kind, id, selector, expectedId, color });
  if (pageKey(url) !== pageKey(location.href)) return;
  newMark = { id, doodleId: state.activeId, page: pageKey(url) };
  await render();
}

async function unhighlightSelection(remove: boolean): Promise<boolean> {
  if (tool === "pen" || tool === "eraser") return false;
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return false;
  const range = selection.getRangeAt(0).cloneRange();
  const url = location.href;
  const [state, view, appearance] = await Promise.all([
    workspaceRequest(url, { kind: "read" }), getDoodleView(), getHighlightAppearance()
  ]);
  if (!view || pageKey(url) !== pageKey(location.href)) return false;
  const doodle = state.doodles.find(({ id }) => id === state.activeId);
  if (!doodle) return false;
  const ids = selectedUnhighlightIds(range, doodle.annotations, appearance);
  if (!ids.length) return false;
  if (remove) await workspaceRequest(url, { kind: "unhighlight", doodleId: doodle.id, ids });
  return true;
}

async function toggleToolbar(): Promise<void> {
  if (toolbar) closeToolbar();
  else await openToolbar();
}

let lastShortcut: { source: "browser" | "page"; time: number } | undefined;
function toggleToolbarShortcut(source: "browser" | "page"): Promise<void> | undefined {
  const time = performance.now();
  if (lastShortcut && lastShortcut.source !== source && time - lastShortcut.time < 300) return;
  lastShortcut = { source, time };
  return toggleToolbar();
}

// Some browsers also deliver the default chord to the page. Use it only
// when the extension command is still assigned to that chord.
window.addEventListener("keydown", (event) => {
  if (!event.isTrusted || event.repeat || !event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey ||
    event.key.toLowerCase() !== "d") return;
  void chrome.runtime.sendMessage({ type: "DOODLE_CHECK_DEFAULT_TOOLBAR_SHORTCUT" }).then((assigned) => {
    if (assigned === true) return toggleToolbarShortcut("page");
  }).catch(report);
}, true);

chrome.runtime.onMessage.addListener(
  (message: { type: string }, _sender, sendResponse) => {
    if (message?.type === "DOODLE_CAN_UNHIGHLIGHT") {
      void unhighlightSelection(false).then(sendResponse, () => sendResponse(false));
      return true;
    }
    if (message?.type === "DOODLE_TOOLBAR_STATUS") { sendResponse({ visible: !!toolbar }); return; }
    const textShortcut = async (next: TextTool) => { if (toolbar) applyTool(next); await annotateSelection(next); };
    const action = message?.type === "DOODLE_TOGGLE_TOOLBAR" ? toggleToolbar :
      message?.type === "DOODLE_TOOLBAR_COMMAND" ? async () => { await toggleToolbarShortcut("browser"); } :
      message?.type === "DOODLE_TOGGLE_PEN" ? () => openToolbar(tool === "pen" ? "select" : "pen") :
      message?.type === "DOODLE_HIGHLIGHT_SELECTION" ? () => textShortcut("highlight") :
      message?.type === "DOODLE_UNHIGHLIGHT_SELECTION" ? () => unhighlightSelection(true) :
      message?.type === "DOODLE_MARK_SELECTION" ? () => textShortcut("mark") :
      message?.type === "DOODLE_UNDERLINE_SELECTION" ? () => textShortcut("underline") : undefined;
    if (!action) return;
    void action().then((result) => sendResponse({ ok: result !== false, visible: !!toolbar }), (error) => {
      console.error("Doodle could not complete the action", error);
      sendResponse({ ok: false });
    });
    return true;
  }
);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes[DOODLE_VIEW_KEY] || changes[pageKey(location.href)])) {
    refresh();
  }
  if (area === "local" && changes[HIGHLIGHT_COLOR_KEY] && toolbar) {
    const token = colorVersion;
    void getHighlightColor().then((color) => {
      if (toolbar && token === colorVersion) { ink = color; applyTool(tool); }
    }).catch(report);
  }
});
refresh();
