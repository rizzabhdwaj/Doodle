import type { Annotation } from "../shared/types";
import { DOODLE_VIEW_KEY, getDoodleSettings } from "../shared/settings";
import { getPageState, pageKey, setPageState } from "../shared/storage";
import {
  occurrenceForRange,
  removeAllHighlights,
  renderAnnotation,
  selectorFromRange
} from "./highlighter";

function css(): void {
  if (document.getElementById("doodle-style")) return;

  const style = document.createElement("style");
  style.id = "doodle-style";
  style.textContent = `
    .doodle-highlight {
      background: var(--doodle-highlight-color, #767676) !important;
      border-radius: 2px;
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--doodle-highlight-color,#767676), transparent 55%);
      -webkit-box-decoration-break: clone;
      box-decoration-break: clone;
    }
  `;
  document.documentElement.appendChild(style);
}

async function render(): Promise<void> {
  const [state, settings] = await Promise.all([getPageState(), getDoodleSettings()]);
  removeAllHighlights();

  if (!settings.view) return;

  for (const annotation of state.annotations) {
    renderAnnotation(annotation);
  }
}

async function createHighlight(): Promise<void> {
  // A right-click does not create a new selection. It leaves the user's
  // existing selection in the page, so this is the source of truth.
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;

  const range = selection.getRangeAt(0);
  const exact = range.toString();

  if (!exact.trim()) return;

  const selector = {
    ...selectorFromRange(range),
    occurrence: occurrenceForRange(range)
  };
  const [state, settings] = await Promise.all([getPageState(), getDoodleSettings()]);
  const annotation: Annotation = {
    id: crypto.randomUUID(),
    kind: "highlight",
    selector,
    color: settings.color,
    createdAt: Date.now()
  };

  state.annotations.push(annotation);
  await setPageState(state);

  selection.removeAllRanges();
}

chrome.runtime.onMessage.addListener(
  (message: { type: string }, _sender, sendResponse) => {
    if (message.type !== "DOODLE_HIGHLIGHT_SELECTION") return;
    void createHighlight().then(() => sendResponse({ ok: true })).catch((error) => {
      console.error("Doodle could not save the highlight", error);
      sendResponse({ ok: false });
    });
    return true;
  }
);

css();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes[DOODLE_VIEW_KEY] || changes[pageKey()])) {
    void render();
  }
});
void render();

// Double-click remains a quick shortcut for the context menu action.
document.addEventListener("dblclick", () => {
  void createHighlight();
});
