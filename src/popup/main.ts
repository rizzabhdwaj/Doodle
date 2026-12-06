import {
  DOODLE_VIEW_KEY, HIGHLIGHT_COLOR_KEY, getDoodleView, getHighlightColor, getHighlightColors
} from "../shared/settings";
import { pageKey } from "../shared/storage";

const controls = document.querySelector("fieldset")!;
const color = document.querySelector<HTMLSelectElement>("#highlight-color")!;
const view = document.querySelector<HTMLInputElement>("#doodle-view")!;
const clearButton = document.querySelector<HTMLButtonElement>("#clear-highlights")!;
const status = document.querySelector<HTMLDivElement>("#status")!;

function showStatus(message: string): void {
  status.textContent = message;
  status.hidden = !message;
}

async function loadSettings(): Promise<void> {
  const [colors, selected, enabled] = await Promise.all([
    getHighlightColors(), getHighlightColor(), getDoodleView()
  ]);
  color.replaceChildren(...colors.map(({ label, value }) => new Option(label, value)));
  color.value = selected;
  view.checked = enabled;
}

async function save(key: string, value: string | boolean): Promise<void> {
  try {
    await chrome.storage.local.set({ [key]: value });
    showStatus("");
  } catch {
    showStatus("Could not save settings.");
    await loadSettings().catch(() => { controls.disabled = true; });
  }
}

async function clearHighlights(): Promise<void> {
  clearButton.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || !/^(https?|file):/.test(tab.url)) {
      showStatus("Highlights aren’t available on this page.");
      return;
    }

    await chrome.storage.local.remove(pageKey(tab.url));
    showStatus("Cleared highlights on this page.");
  } catch {
    showStatus("Could not clear highlights.");
  } finally {
    clearButton.disabled = false;
  }
}

color.addEventListener("change", () => void save(HIGHLIGHT_COLOR_KEY, color.value));
view.addEventListener("change", () => void save(DOODLE_VIEW_KEY, view.checked));
clearButton.addEventListener("click", () => void clearHighlights());

void loadSettings().then(() => {
  controls.disabled = false;
}).catch(() => showStatus("Could not load settings."));
