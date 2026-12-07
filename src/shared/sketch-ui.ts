export const sketch = { roughness: .7, bowing: .5, strokeWidth: 1.2, disableMultiStroke: true, fillStyle: "solid" };

export function drawing(viewBox: string, className = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.setAttribute("class", className);
  return svg;
}
