import rough from "roughjs";
import { drawing, sketch } from "../shared/sketch-ui";

const icons = {
  plus: "M11 4 L11 18 M4 11 L18 11",
  toolbar: "M3 5 L19 5 L19 17 L3 17 Z M3 10 L19 10 M7 13 L8 13 M11 13 L12 13 M15 13 L16 13",
  rename: "M4 15 L15 4 L18 7 L7 18 L4 18 Z M13 6 L16 9",
  delete: "M4 6 L18 6 M8 6 L8 3 L14 3 L14 6 M6 7 L7.5 19 L15 19 L16 7 M10 9 L10 16 M13 9 L13 16",
  globe: "M19 11 A8 8 0 1 1 3 11 A8 8 0 1 1 19 11 M3 11 L19 11 M11 3 Q3 11 11 19 Q19 11 11 3",
  sun: "M15 11 A4 4 0 1 1 7 11 A4 4 0 1 1 15 11 M11 2 L11 4 M11 18 L11 20 M2 11 L4 11 M18 11 L20 11 M5 5 L6 6 M16 16 L17 17 M5 17 L6 16 M16 6 L17 5",
  moon: "M13 3 Q7 10 15 15 Q17 16 19 15 Q16 21 9 19 Q2 17 4 10 Q5 4 13 3 Z"
};

export function icon(name: keyof typeof icons) {
  const svg = drawing("0 0 22 22", "icon");
  svg.append(rough.svg(svg).path(icons[name], { ...sketch, stroke: "currentColor", maxRandomnessOffset: .55,
    preserveVertices: true, seed: 201 + Object.keys(icons).indexOf(name) }));
  return svg;
}

// Draw at the element's actual size so the pen line stays the same width on both buttons and rows.
const frames = new Map<Element, SVGSVGElement>();
const resize = new ResizeObserver((entries) => {
  for (const { target, borderBoxSize } of entries) {
    const svg = frames.get(target);
    const box = borderBoxSize[0];
    if (!svg || !box) continue;
    const w = Math.round(box.inlineSize);
    const h = Math.round(box.blockSize);
    if (w < 16 || h < 16) continue;
    const viewBox = `0 0 ${w} ${h}`;
    if (svg.getAttribute("viewBox") === viewBox) continue;
    svg.setAttribute("viewBox", viewBox);
    svg.replaceChildren(rough.svg(svg).path(
      `M7 2 H${w - 7} Q${w - 2} 2 ${w - 2} 7 V${h - 7} Q${w - 2} ${h - 2} ${w - 7} ${h - 2} H7 Q2 ${h - 2} 2 ${h - 7} V7 Q2 2 7 2 Z`,
      { ...sketch, stroke: "currentColor", bowing: .17, maxRandomnessOffset: .7, seed: 223 }
    ));
  }
});

export function frame(target: Element) {
  const svg = drawing("0 0 1 1", "frame");
  target.append(svg);
  frames.set(target, svg);
  resize.observe(target, { box: "border-box" });
}

export function unframe(target: Element) {
  resize.unobserve(target);
  frames.delete(target);
}

export function rule(seed: number) {
  const svg = drawing("0 0 300 5", "rule");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.append(rough.svg(svg).line(2, 2.5, 298, 2.5, { ...sketch, stroke: "currentColor", strokeWidth: .9, bowing: .12, seed }));
  return svg;
}
