export const DOODLE_VIEW_KEY = "doodleView";
export const HIGHLIGHT_COLOR_KEY = "highlightColor";

interface HighlightColor {
  label: string;
  value: string;
}

interface HighlightConfig {
  colors: HighlightColor[];
  opacity: number;
}

async function fetchHighlightConfig(): Promise<HighlightConfig> {
  const response = await fetch(chrome.runtime.getURL("highlight-colors.json"));
  if (!response.ok) throw new Error("Could not load the highlight palette.");
  const config = await response.json();
  const colors = config?.colors;
  if (!Array.isArray(colors) || colors.length === 0 || colors.some((color) =>
    typeof color?.label !== "string" || !color.label.trim() ||
    typeof color.value !== "string" || !/^#[0-9a-f]{6}$/i.test(color.value)
  )) {
    throw new Error("Invalid highlight palette.");
  }
  const opacity = config.opacity;
  return { colors, opacity: typeof opacity === "number" && opacity >= 0 && opacity <= 1 ? opacity : 1 };
}

let highlightConfig: Promise<HighlightConfig> | undefined;

function getHighlightConfig(): Promise<HighlightConfig> {
  return highlightConfig ??= fetchHighlightConfig().catch((error) => {
    highlightConfig = undefined;
    throw error;
  });
}

export async function getHighlightColors(): Promise<HighlightColor[]> {
  return (await getHighlightConfig()).colors;
}

export async function getHighlightOpacity(): Promise<number> {
  return getHighlightConfig().then(({ opacity }) => opacity, () => 1);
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
