import type { PenAnchor, PenPoint } from "../shared/types";

const content = "p,h1,h2,h3,h4,h5,h6,pre,img,figure,blockquote,li,td,dt,dd";
const containers = "main,article,section,[role=main]";
const ignored = "nav,aside,header,footer,[role=navigation],[role=complementary],[role=banner],[role=contentinfo],doodle-pen-layer,doodle-marks,doodle-rough-highlights";

function fingerprint(element: Element): string {
  const source = element.localName === "img" ? `${element.getAttribute("src") ?? ""}|${element.getAttribute("alt") ?? ""}` :
    (element.matches(containers) ? element.querySelector("h1,h2,h3,h4,h5,h6") ?? element : element).textContent ?? "";
  const text = source.replace(/\s+/g, " ").trim();
  if (!text || text === "|") return "";
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return `${text.length}:${(hash >>> 0).toString(16)}`;
}

function selectorFor(element: Element): string {
  const steps: string[] = [];
  for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) {
    const id = node.id && `#${CSS.escape(node.id)}`;
    if (id && document.querySelectorAll(id).length === 1) return [id, ...steps].join(" > ");
    let index = 1;
    for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
      if (sibling.localName === node.localName) index++;
    }
    steps.unshift(`${CSS.escape(node.localName)}:nth-of-type(${index})`);
  }
  return ["body", ...steps].join(" > ");
}

export function anchorRect(element: Element): DOMRect | undefined {
  if (!element.isConnected || getComputedStyle(element).visibility !== "visible") return;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? rect : undefined;
}

export function findPenAnchor(x: number, y: number): { anchor: PenAnchor; element: Element } | undefined {
  function describe(element: Element) {
    const rect = anchorRect(element);
    if (!rect || element.closest(ignored)) return;
    const text = fingerprint(element);
    if (!text) return;
    return { anchor: { selector: selectorFor(element), tag: element.localName, fingerprint: text,
      width: rect.width, height: rect.height }, element };
  }

  for (const hit of document.elementsFromPoint(x, y)) {
    const element = hit.closest(content);
    if (element && !hit.closest(ignored)) {
      const result = describe(element);
      if (result) return result;
    }
  }

  const main = Array.from(document.querySelectorAll("main,article,[role=main]")).filter((element) => !element.closest(ignored));
  const scope = main.length ? main : [document.body];
  let nearest: Element | undefined;
  let score = 320;
  const candidates = new Set(scope.flatMap((root) => Array.from(root.querySelectorAll(content))));
  for (const element of candidates) {
    if (element.closest(ignored)) continue;
    const rect = anchorRect(element);
    if (!rect) continue;
    const dx = Math.max(rect.left - x, 0, x - rect.right);
    const dy = Math.max(rect.top - y, 0, y - rect.bottom);
    const distance = Math.hypot(dx, 2 * dy);
    if (distance < score && fingerprint(element)) {
      score = distance;
      nearest = element;
    }
  }
  if (nearest) return describe(nearest);

  for (const hit of document.elementsFromPoint(x, y)) {
    const element = hit.closest(containers);
    if (element && !hit.closest(ignored)) {
      const result = describe(element);
      if (result) return result;
    }
  }
}

export function resolvePenAnchor(anchor: PenAnchor, previous?: Element): Element | undefined {
  const matches = (element: Element) => element.isConnected && element.localName === anchor.tag &&
    !element.closest(ignored) && fingerprint(element) === anchor.fingerprint;
  if (previous && matches(previous)) return previous;
  let selected: Element | null;
  try { selected = document.querySelector(anchor.selector); } catch { return; }
  if (selected && matches(selected)) return selected;
  // Do not guess which element to use if multiple elements share the fingerprint.
  let found: Element | undefined;
  for (const element of document.getElementsByTagName(anchor.tag)) {
    if (!matches(element)) continue;
    if (found) return;
    found = element;
  }
  return found;
}

export function relativePoint(point: PenPoint, origin: PenPoint): PenPoint {
  return { x: point.x - origin.x, y: point.y - origin.y };
}
