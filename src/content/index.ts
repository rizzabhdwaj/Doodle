import type { Annotation, PageState } from "../shared/types";
import { getPageState, setPageState } from "../shared/storage";
import {
  occurrenceForRange,
  removeAllHighlights,
  renderAnnotation,
  selectorFromRange,
  highlightRange
} from "./highlighter";

const DEFAULT_COLOR = "#767676";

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

async function render(state: PageState): Promise<void> {
  removeAllHighlights();

  if (!state.enabled) return;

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

  const annotation: Annotation = {
    id: crypto.randomUUID(),
    kind: "highlight",
    selector: {
      ...selectorFromRange(range),
      occurrence: occurrenceForRange(range)
    },
    color: DEFAULT_COLOR,
    createdAt: Date.now()
  };

  const state = await getPageState();

  state.annotations.push(annotation);
  await setPageState(state);

  // Re-render from the persisted model. This keeps the DOM as a projection
  // of application state instead of making the DOM itself the source of truth.
  await render(state);

  selection.removeAllRanges();
}

chrome.runtime.onMessage.addListener(
  (message: { type: string }, _sender, sendResponse) => {
    void (async () => {
      if (message.type === "DOODLE_TOGGLE") {
        const state = await getPageState();
        state.enabled = !state.enabled;
        await setPageState(state);
        await render(state);
        sendResponse({ enabled: state.enabled });
        return;
      }

      if (message.type === "DOODLE_GET_STATE") {
        sendResponse(await getPageState());
        return;
      }

      if (message.type === "DOODLE_HIGHLIGHT_SELECTION") {
        await createHighlight();
        sendResponse({ ok: true });
      }
    })();

    return true;
  }
);

css();

void (async () => {
  const state = await getPageState();
  await render(state);
})();

// Double-click remains a quick shortcut. The popup and context menu use the
// same createHighlight function, so all entry points behave consistently.
document.addEventListener("dblclick", () => {
  void createHighlight();
});
