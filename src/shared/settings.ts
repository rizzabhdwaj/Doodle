export const DOODLE_VIEW_KEY = "doodleView";
export const HIGHLIGHT_COLOR_KEY = "highlightColor";

interface HighlightColor {
  label: string;
  value: string;
}

async function fetchHighlightColors(): Promise<HighlightColor[]> {
  const response = await fetch(chrome.runtime.getURL("highlight-colors.json"));
  if (!response.ok) throw new Error("Could not load the highlight palette.");
  const colors = await response.json();
  if (!Array.isArray(colors) || colors.length === 0 || colors.some((color) =>
    typeof color?.label !== "string" || !color.label.trim() ||
    typeof color.value !== "string" || !/^#[0-9a-f]{6}$/i.test(color.value)
  )) {
    throw new Error("Invalid highlight palette.");
  }
  return colors;
}

let palette: Promise<HighlightColor[]> | undefined;

export function getHighlightColors(): Promise<HighlightColor[]> {
  return palette ??= fetchHighlightColors().catch((error) => {
    palette = undefined;
    throw error;
  });
}

export async function getDoodleView(): Promise<boolean> {
  const stored = await chrome.storage.local.get({
    [DOODLE_VIEW_KEY]: true
  });
  return stored[DOODLE_VIEW_KEY] as boolean;
}

export async function getHighlightColor(): Promise<string> {
  const [colors, stored] = await Promise.all([
    getHighlightColors(),
    chrome.storage.local.get(HIGHLIGHT_COLOR_KEY)
  ]);
  const selected = stored[HIGHLIGHT_COLOR_KEY];
  if (typeof selected !== "string") return colors[0].value;
  return colors.find(({ value }) => value.toLowerCase() === selected.toLowerCase())?.value
    ?? colors[0].value;
}
