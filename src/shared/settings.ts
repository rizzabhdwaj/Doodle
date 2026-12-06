export const DOODLE_VIEW_KEY = "doodleView";
export const HIGHLIGHT_COLOR_KEY = "highlightColor";

interface HighlightColor {
  label: string;
  value: string;
}

const fillStyles = ["solid", "hachure", "cross-hatch", "zigzag", "dots", "dashed", "zigzag-line"] as const;

export interface RoughOptions {
  roughness: number;
  bowing: number;
  strokeWidth: number;
  outlineTone: number;
  paddingX: number;
  paddingY: number;
  fillStyle: typeof fillStyles[number];
  hachureGap: number;
  hachureAngle: number;
}

export interface HighlightAppearance {
  opacity: number;
  rough?: RoughOptions;
}

interface HighlightConfig extends HighlightAppearance {
  colors: HighlightColor[];
  pen: PenStyle;
}

function numberInRange(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && value >= min && value <= max ? value : fallback;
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
  const rough = config.rough;
  const pen = config.pen;
  return {
    colors,
    pen: {
      strokeWidth: numberInRange(pen?.strokeWidth, 0.5, 20, 2.5),
      opacity: numberInRange(pen?.opacity, 0, 1, 0.9),
      roughness: numberInRange(pen?.roughness, 0, 5, 0.5),
      bowing: numberInRange(pen?.bowing, 0, 5, 0.3),
      disableMultiStroke: pen?.disableMultiStroke !== false,
      smoothing: pen?.smoothing !== false
    },
    opacity: numberInRange(config.opacity, 0, 1, 1),
    rough: rough?.enabled === true ? {
      roughness: numberInRange(rough.roughness, 0, 5, 1.5),
      bowing: numberInRange(rough.bowing, 0, 5, 1.2),
      strokeWidth: numberInRange(rough.strokeWidth, 0, 5, 0.8),
      outlineTone: numberInRange(rough.outlineTone, -1, 1, -0.18),
      paddingX: numberInRange(rough.paddingX, 0, 12, 2),
      paddingY: numberInRange(rough.paddingY, 0, 12, 1),
      fillStyle: fillStyles.includes(rough.fillStyle) ? rough.fillStyle : "solid",
      hachureGap: numberInRange(rough.hachureGap, 1, 30, 4),
      hachureAngle: numberInRange(rough.hachureAngle, -360, 360, -41)
    } : undefined
  };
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

export async function getPenSettings(): Promise<{ colors: HighlightColor[]; pen: PenStyle }> {
  const { colors, pen } = await getHighlightConfig();
  return { colors: colors.slice(0, 7), pen };
}

export async function getHighlightAppearance(): Promise<HighlightAppearance> {
  return getHighlightConfig().then(({ opacity, rough }) => ({ opacity, rough }), () => ({ opacity: 1 }));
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
import type { PenStyle } from "./types";
