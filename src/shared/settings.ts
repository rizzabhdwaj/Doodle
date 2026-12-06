export const DOODLE_VIEW_KEY = "doodleView";
export const HIGHLIGHT_COLOR_KEY = "highlightColor";

export const HIGHLIGHT_COLORS = [
  { label: "Yellow", value: "#ffcc00" },
  { label: "Green", value: "#a8e6a3" },
  { label: "Blue", value: "#9dd9ff" },
  { label: "Pink", value: "#ffb3d9" }
];

const DEFAULT_COLOR = HIGHLIGHT_COLORS[0].value;

export async function getDoodleSettings() {
  const stored = await chrome.storage.local.get({
    [DOODLE_VIEW_KEY]: true,
    [HIGHLIGHT_COLOR_KEY]: DEFAULT_COLOR
  });
  return {
    view: stored[DOODLE_VIEW_KEY] as boolean,
    color: HIGHLIGHT_COLORS.find(({ value }) => value === stored[HIGHLIGHT_COLOR_KEY])?.value ?? DEFAULT_COLOR
  };
}
