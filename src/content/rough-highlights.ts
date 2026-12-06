import rough from "roughjs";
import type { RoughOptions } from "../shared/settings";
import type { AnnotationKind } from "../shared/types";

export interface RoughTextAnnotation {
  id: string;
  kind: AnnotationKind;
  color: string;
  ranges: Range[];
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function textClip(range: Range): Rect {
  const clip = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  for (let el = range.startContainer.parentElement; el && el !== document.body; el = el.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(el);
    if (overflowX === "visible" && overflowY === "visible") continue;
    const box = el.getBoundingClientRect();
    if (overflowX !== "visible") {
      clip.left = Math.max(clip.left, box.left + el.clientLeft);
      clip.right = Math.min(clip.right, box.left + el.clientLeft + el.clientWidth);
    }
    if (overflowY !== "visible") {
      clip.top = Math.max(clip.top, box.top + el.clientTop);
      clip.bottom = Math.min(clip.bottom, box.top + el.clientTop + el.clientHeight);
    }
  }
  return clip;
}

function visibleRects(range: Range, underline: boolean): Rect[] {
  const clip = textClip(range);
  return Array.from(range.getClientRects()).filter((box) =>
    !underline || (box.bottom - 1 >= clip.top && box.bottom <= clip.bottom)
  ).map((box) => ({
    left: Math.max(clip.left, box.left),
    top: Math.max(clip.top, box.top),
    right: Math.min(clip.right, box.right),
    bottom: Math.min(clip.bottom, box.bottom)
  })).filter((box) => box.right > box.left && box.bottom > box.top);
}

function joinLineRects(ranges: Range[], underline: boolean): Rect[] {
  const rects = ranges.flatMap((range) => visibleRects(range, underline)).sort((a, b) => a.top - b.top || a.left - b.left);
  const lines: Rect[] = [];
  for (const rect of rects) {
    const last = lines[lines.length - 1];
    const overlap = last ? Math.min(last.bottom, rect.bottom) - Math.max(last.top, rect.top) : 0;
    if (last && overlap >= 0.7 * Math.min(last.bottom - last.top, rect.bottom - rect.top) &&
      rect.left <= last.right + 2 && last.left <= rect.right + 2) {
      last.left = Math.min(last.left, rect.left);
      last.top = Math.min(last.top, rect.top);
      last.right = Math.max(last.right, rect.right);
      last.bottom = Math.max(last.bottom, rect.bottom);
    } else {
      lines.push(rect);
    }
  }
  return lines;
}

export function seedFor(id: string): number {
  let hash = 1;
  for (const char of id) hash = Math.imul(hash, 31) + char.charCodeAt(0);
  return (hash & 0x7fffffff) || 1;
}

function tintOutline(color: string, tone: number): string {
  const target = tone < 0 ? 0 : 255;
  const amount = Math.abs(tone);
  const channels = [1, 3, 5].map((offset) => {
    const channel = parseInt(color.slice(offset, offset + 2), 16);
    return Math.round(channel + (target - channel) * amount).toString(16).padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

export function drawRoughAnnotations(annotations: RoughTextAnnotation[], opacity: number, options?: RoughOptions): () => void {
  const host = document.createElement("doodle-rough-highlights");
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, {
    all: "initial", position: "fixed", inset: "0", display: "block", overflow: "hidden",
    pointerEvents: "none", zIndex: "2147483645"
  });

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.style.display = "block";
  const highlights = document.createElementNS(svg.namespaceURI, "g");
  highlights.setAttribute("opacity", String(opacity));
  const underlines = document.createElementNS(svg.namespaceURI, "g");
  underlines.setAttribute("opacity", String(Math.min(opacity + 0.2, 0.5)));
  svg.append(highlights, underlines);
  host.attachShadow({ mode: "open" }).append(svg);
  document.documentElement.append(host);

  const painter = rough.svg(svg);
  const { paddingX = 0, paddingY = 0, outlineTone = 0, ...sketch } = options ?? {};
  const strokes = annotations.map((annotation) => ({
    ...annotation,
    stroke: options?.strokeWidth === 0 ? "none" : tintOutline(annotation.color, outlineTone)
  }));
  let frame: number | undefined;
  function paint(): void {
    frame = undefined;
    // Blend with the page so a marker stroke does not cover the lettering.
    const foreground = getComputedStyle(document.body).color.match(/^rgba?\(([^)]+)/)?.[1].split(/[, ]+/).map(Number);
    const [r, g, b] = foreground ?? [0, 0, 0];
    host.style.mixBlendMode = r * 0.2126 + g * 0.7152 + b * 0.0722 > 128 ? "screen" : "multiply";

    const highlightPaths = document.createDocumentFragment();
    const underlinePaths = document.createDocumentFragment();
    for (const { id, kind, color, ranges, stroke } of strokes) {
      const seed = seedFor(id);
      for (const rect of joinLineRects(ranges, kind === "underline")) {
        if (kind === "underline") {
          const y = rect.bottom - 1;
          const line = painter.line(rect.left, y, rect.right, y, {
            stroke: color, strokeWidth: 2.2, roughness: 0.65, bowing: 0.5, disableMultiStroke: true, seed
          });
          line.querySelector("path")?.setAttribute("stroke-linecap", "round");
          underlinePaths.append(line);
          continue;
        }
        highlightPaths.append(painter.rectangle(
          rect.left - paddingX, rect.top - paddingY,
          rect.right - rect.left + paddingX * 2, rect.bottom - rect.top + paddingY * 2,
          { ...sketch, fill: color, stroke, seed }
        ));
      }
    }
    highlights.replaceChildren(highlightPaths);
    underlines.replaceChildren(underlinePaths);
  }

  function schedulePaint(): void {
    frame ??= requestAnimationFrame(paint);
  }

  const resize = new ResizeObserver(schedulePaint);
  resize.observe(document.documentElement);
  resize.observe(document.body);
  window.addEventListener("resize", schedulePaint);
  window.addEventListener("scroll", schedulePaint, { capture: true, passive: true });
  document.fonts.addEventListener("loadingdone", schedulePaint);
  schedulePaint();

  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    resize.disconnect();
    window.removeEventListener("resize", schedulePaint);
    window.removeEventListener("scroll", schedulePaint, true);
    document.fonts.removeEventListener("loadingdone", schedulePaint);
    host.remove();
  };
}
