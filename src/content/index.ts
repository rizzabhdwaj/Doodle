import type { Annotation } from "../shared/types";
import { DOODLE_VIEW_KEY, getDoodleView, getHighlightAppearance, getHighlightColor } from "../shared/settings";
import { getPageState, pageKey, setPageState } from "../shared/storage";
import { renderHighlights, selectorFromRange } from "./highlighter";

let renderVersion = 0;
let pendingSave = Promise.resolve();

async function render(): Promise<void> {
  const version = ++renderVersion;
  const [state, view] = await Promise.all([getPageState(), getDoodleView()]);
  const annotations = view ? state.annotations : [];
  const appearance = annotations.length ? await getHighlightAppearance() : { opacity: 0 };
  if (version === renderVersion) renderHighlights(annotations, appearance);
}

async function createHighlight(): Promise<void> {
  // A right-click does not create a new selection. It leaves the user's
  // existing selection in the page, so this is the source of truth.
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;

  const selector = selectorFromRange(selection.getRangeAt(0));
  if (!selector) return;
  selection.removeAllRanges();
  const url = location.href;

  // Serialize rapid highlights so consecutive saves don't overwrite each other.
  const save = pendingSave.then(async () => {
    const [state, color] = await Promise.all([getPageState(url), getHighlightColor()]);
    const annotation: Annotation = {
      id: crypto.randomUUID(),
      kind: "highlight",
      selector,
      color,
      createdAt: Date.now()
    };
    state.annotations.push(annotation);
    await setPageState(state, url);
  });
  pendingSave = save.catch((error) => console.error("Doodle could not save the highlight", error));
  await save;
}

chrome.runtime.onMessage.addListener(
  (message: { type: string }, _sender, sendResponse) => {
    if (message.type !== "DOODLE_HIGHLIGHT_SELECTION") return;
    void createHighlight().then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }
);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes[DOODLE_VIEW_KEY] || changes[pageKey()])) {
    void render();
  }
});
void render();

// Double-click remains a quick shortcut for the context menu action.
document.addEventListener("dblclick", () => {
  void createHighlight().catch(() => { /* The save queue logs the error. */ });
});
