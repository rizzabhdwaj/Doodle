import { DOODLE_VIEW_KEY, getDoodleView, getHighlightAppearance } from "../shared/settings";
import { pageKey, workspaceRequest } from "../shared/storage";
import type { AnnotationKind } from "../shared/types";
import { renderTextAnnotations, selectedHighlightIds, selectorFromRange } from "./highlighter";
import { createPen } from "./pen";
import { createMarkEditor } from "./mark-editor";

let renderVersion = 0;
const pen = createPen(render);
let repaintMarks: (() => void) | undefined;
let newMark: { id: string; doodleId: string | null; page: string } | undefined;
const marks = createMarkEditor(() => repaintMarks?.());

async function render(): Promise<void> {
  const version = ++renderVersion;
  const url = location.href;
  const [state, view] = await Promise.all([workspaceRequest(url, { kind: "read" }), getDoodleView()]);
  if (version !== renderVersion || pageKey(url) !== pageKey(location.href)) return;
  const doodle = state.doodles.find(({ id }) => id === state.activeId);
  pen.update(url, doodle, view);
  const annotations = view ? doodle?.annotations ?? [] : [];
  const appearance = annotations.length ? await getHighlightAppearance() : { opacity: 0 };
  if (version !== renderVersion || pageKey(url) !== pageKey(location.href)) return;
  const hasMarks = annotations.some(({ kind }) => kind === "mark");
  repaintMarks = () => {
    if (pageKey(url) !== pageKey(location.href)) return;
    marks.update(url, renderTextAnnotations(annotations, appearance), hasMarks);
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

async function annotateSelection(kind: AnnotationKind | "mark"): Promise<void> {
  if (pen.isActive()) return;
  // A right-click does not create a new selection. It leaves the user's
  // existing selection in the page, so this is the source of truth.
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;

  const selector = selectorFromRange(selection.getRangeAt(0));
  if (!selector) return;
  selection.removeAllRanges();
  const url = location.href;
  if (kind !== "mark") {
    await workspaceRequest(url, { kind, selector });
    return;
  }
  const id = crypto.randomUUID();
  const state = await workspaceRequest(url, { kind, id, selector });
  if (pageKey(url) !== pageKey(location.href)) return;
  newMark = { id, doodleId: state.activeId, page: pageKey(url) };
  await render();
}

async function unhighlightSelection(remove: boolean): Promise<boolean> {
  if (pen.isActive()) return false;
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
  const ids = selectedHighlightIds(range, doodle.annotations, appearance);
  if (!ids.length) return false;
  if (remove) await workspaceRequest(url, { kind: "unhighlight", doodleId: doodle.id, ids });
  return true;
}

chrome.runtime.onMessage.addListener(
  (message: { type: string }, _sender, sendResponse) => {
    if (message?.type === "DOODLE_CAN_UNHIGHLIGHT") {
      void unhighlightSelection(false).then(sendResponse, () => sendResponse(false));
      return true;
    }
    const action = message?.type === "DOODLE_TOGGLE_PEN" ? () => { marks.close(); return pen.toggle(); } :
      message?.type === "DOODLE_HIGHLIGHT_SELECTION" ? () => annotateSelection("highlight") :
      message?.type === "DOODLE_UNHIGHLIGHT_SELECTION" ? () => unhighlightSelection(true) :
      message?.type === "DOODLE_MARK_SELECTION" ? () => annotateSelection("mark") :
      message?.type === "DOODLE_UNDERLINE_SELECTION" ? () => annotateSelection("underline") : undefined;
    if (!action) return;
    void action().then((result) => sendResponse({ ok: result !== false }), (error) => {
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
});
refresh();

// Double-click remains a quick shortcut for highlighting.
document.addEventListener("dblclick", () => {
  void annotateSelection("highlight").catch((error) => console.error("Doodle could not save the highlight", error));
});
