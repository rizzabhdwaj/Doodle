import rough from "roughjs";
import type { RoughOptions } from "../shared/settings";
import type { AnnotationKind } from "../shared/types";
import { watchLayout } from "./layout";
import { highlightShapes, type HighlightShape, type Rect } from "./highlight-outline";

export interface RoughTextAnnotation {
  id: string;
  kind: AnnotationKind;
  color: string;
  ranges: Range[];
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
    stroke: options?.strokeWidth === 0 ? "none" : tintOutline(annotation.color, outlineTone),
    shapes: [] as { node: SVGGElement; width: number; height: number; path?: string; x: number; y: number }[]
  }));

  const layout = watchLayout(() => {
    // Blend with the page so a marker stroke does not cover the lettering.
    const foreground = getComputedStyle(document.body).color.match(/^rgba?\(([^)]+)/)?.[1].split(/[, ]+/).map(Number);
    const [r, g, b] = foreground ?? [0, 0, 0];
    const blend = r * 0.2126 + g * 0.7152 + b * 0.0722 > 128 ? "screen" : "multiply";
    // Read geometry before any SVG writes.
    const origin = svg.getBoundingClientRect();
    const geometry = strokes.map(({ ranges, kind }): HighlightShape[] => {
      const lines = joinLineRects(ranges, kind === "underline");
      return kind === "underline" ? lines : highlightShapes(lines, paddingX, paddingY);
    });

    return () => {
      if (host.style.mixBlendMode !== blend) host.style.mixBlendMode = blend;
      strokes.forEach(({ id, kind, color, stroke, shapes }, index) => {
        const underline = kind === "underline";
        const parent = underline ? underlines : highlights;
        const rects = geometry[index];
        rects.forEach((rect, shapeIndex) => {
          const width = rect.right - rect.left;
          const height = underline ? 0 : rect.bottom - rect.top;
          let shape = shapes[shapeIndex];
          // Reflow can change the shape; movement alone only changes the transform.
          if (!shape || shape.path !== rect.path || Math.abs(shape.width - width) > 0.02 || Math.abs(shape.height - height) > 0.02) {
            const seed = seedFor(id);
            const node = underline ? painter.line(0, 0, width, 0, {
              stroke: color, strokeWidth: 2.2, roughness: 0.65, bowing: 0.5, disableMultiStroke: true, seed
            }) : rect.path ? painter.path(rect.path, { ...sketch, fill: color, stroke, seed, preserveVertices: true }) :
              painter.rectangle(-paddingX, -paddingY, width + paddingX * 2, height + paddingY * 2, { ...sketch, fill: color, stroke, seed });
            if (underline) node.querySelector("path")?.setAttribute("stroke-linecap", "round");
            if (shape) shape.node.replaceWith(node);
            else {
              const next = strokes.slice(index + 1).find((entry) =>
                (entry.kind === "underline") === underline && entry.shapes.length);
              parent.insertBefore(node, next?.shapes[0].node ?? null);
            }
            shape = shapes[shapeIndex] = { node, width, height, path: rect.path, x: NaN, y: NaN };
          }
          const x = rect.left - origin.left;
          const y = (underline ? rect.bottom - 1 : rect.top) - origin.top;
          if (shape.x !== x || shape.y !== y) {
            shape.node.setAttribute("transform", `translate(${x} ${y})`);
            shape.x = x;
            shape.y = y;
          }
        });
        while (shapes.length > rects.length) shapes.pop()!.node.remove();
      });
    };
  });

  const observed = new Set<Element>();
  for (const { ranges } of strokes) {
    for (const range of ranges) {
      for (const end of [range.startContainer, range.endContainer]) {
        for (let element = end.parentElement; element && element !== document.body; element = element.parentElement) {
          observed.add(element);
          if (element.previousElementSibling) observed.add(element.previousElementSibling);
        }
      }
    }
  }
  layout.observe(observed);

  return () => {
    layout.dispose();
    host.remove();
  };
}
