import { DOODLE_VIEW_KEY, getDoodleView, getHighlightAppearance } from "../shared/settings";
import { pageKey, workspaceRequest } from "../shared/storage";
import type { AnnotationKind } from "../shared/types";
import { renderTextAnnotations, selectorFromRange } from "./highlighter";
import { createPen } from "./pen";

let renderVersion = 0;
const pen = createPen(render);

async function render(): Promise<void> {
  const version = ++renderVersion;
  const url = location.href;
  const [state, view] = await Promise.all([workspaceRequest(url, { kind: "read" }), getDoodleView()]);
  if (version !== renderVersion || pageKey(url) !== pageKey(location.href)) return;
  const doodle = state.doodles.find(({ id }) => id === state.activeId);
  pen.update(url, doodle, view);
  const annotations = view ? doodle?.annotations ?? [] : [];
  const appearance = annotations.length ? await getHighlightAppearance() : { opacity: 0 };
  if (version === renderVersion && pageKey(url) === pageKey(location.href)) renderTextAnnotations(annotations, appearance);
}

function refresh(): void {
  void render().catch((error) => console.error("Doodle could not restore annotations", error));
}

async function annotateSelection(kind: AnnotationKind): Promise<void> {
  if (pen.isActive()) return;
  // A right-click does not create a new selection. It leaves the user's
  // existing selection in the page, so this is the source of truth.
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;

  const selector = selectorFromRange(selection.getRangeAt(0));
  if (!selector) return;
  selection.removeAllRanges();
  await workspaceRequest(location.href, { kind, selector });
}

chrome.runtime.onMessage.addListener(
  (message: { type: string }, _sender, sendResponse) => {
    const action = message?.type === "DOODLE_TOGGLE_PEN" ? pen.toggle :
      message?.type === "DOODLE_HIGHLIGHT_SELECTION" ? () => annotateSelection("highlight") :
      message?.type === "DOODLE_UNDERLINE_SELECTION" ? () => annotateSelection("underline") : undefined;
    if (!action) return;
    void action().then(() => sendResponse({ ok: true }), (error) => {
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
