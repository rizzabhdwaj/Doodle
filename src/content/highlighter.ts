import type { Annotation } from "../shared/types";

const HIGHLIGHT_CLASS = "doodle-highlight";

function textNodes(root: Node = document.body): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (
        parent.closest(
          "script,style,noscript,textarea,input,select,option,[contenteditable='true']"
        )
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return node.nodeValue ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });

  const nodes: Text[] = [];
  let current: Node | null;
  while ((current = walker.nextNode())) nodes.push(current as Text);
  return nodes;
}

function findQuote(
  exact: string,
  occurrence = 0
): { start: Text; startOffset: number; end: Text; endOffset: number } | null {
  if (!exact) return null;

  const nodes = textNodes();
  let occurrenceCount = 0;

  let stream = "";
  const ranges: { node: Text; start: number; end: number }[] = [];

  for (const node of nodes) {
    const value = node.nodeValue ?? "";
    const start = stream.length;
    stream += value;
    ranges.push({ node, start, end: stream.length });
  }

  let from = 0;
  while (true) {
    const index = stream.indexOf(exact, from);
    if (index === -1) return null;

    if (occurrenceCount === occurrence) {
      const endIndex = index + exact.length;

      const startRange = ranges.find(
        (r) => index >= r.start && index <= r.end
      );
      const endRange = ranges.find(
        (r) => endIndex >= r.start && endIndex <= r.end
      );

      if (!startRange || !endRange) return null;

      return {
        start: startRange.node,
        startOffset: index - startRange.start,
        end: endRange.node,
        endOffset: endIndex - endRange.start
      };
    }

    occurrenceCount++;
    from = index + Math.max(1, exact.length);
  }
}

export function selectorFromRange(range: Range) {
  const exact = range.toString();
  const fullText = document.body.innerText;
  const start = fullText.indexOf(exact);

  return {
    exact,
    prefix: start >= 0 ? fullText.slice(Math.max(0, start - 40), start) : "",
    suffix:
      start >= 0
        ? fullText.slice(start + exact.length, start + exact.length + 40)
        : ""
  };
}

function getLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(lum1: number, lum2: number): number {
  const lightLum = Math.max(lum1, lum2);
  const darkLum = Math.min(lum1, lum2);
  return (lightLum + 0.05) / (darkLum + 0.05);
}

function getContrastingHighlightColor(
  textColor: string,
  highlightColor: string
): string {
  const textLum = getLuminance(textColor);
  const highlightLum = getLuminance(highlightColor);
  const ratio = contrastRatio(textLum, highlightLum);

  if (ratio < 3) {
    return textLum > 0.5 ? "#ffffff" : "#000000";
  }
  return highlightColor;
}

function getTextColorFromRange(range: Range): string {
  const startNode = range.startContainer.nodeType === 3 ? range.startContainer : range.startContainer.firstChild;
  if (!startNode) return "";

  const style = window.getComputedStyle(startNode as Element);
  const color = style.color;
  if (color && color !== "rgba(0, 0, 0, 0)") return color;
  return "";
}

export function highlightRange(
  range: Range,
  color: string,
  annotationId: string
): void {
  if (range.collapsed || !range.toString().trim()) return;

  const textColor = getTextColorFromRange(range);
  const finalColor = textColor ? getContrastingHighlightColor(textColor, color) : color;

  const fragment = range.cloneContents();
  const wrapper = document.createElement("span");
  wrapper.className = HIGHLIGHT_CLASS;
  wrapper.dataset.doodleId = annotationId;
  wrapper.style.setProperty("--doodle-highlight-color", finalColor);
  wrapper.appendChild(fragment);

  range.deleteContents();
  range.insertNode(wrapper);
}

export function removeAllHighlights(): void {
  document.querySelectorAll<HTMLElement>(`.${HIGHLIGHT_CLASS}`).forEach((el) => {
    const parent = el.parentNode;
    if (!parent) return;

    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    el.remove();
    parent.normalize();
  });
}

export function renderAnnotation(annotation: Annotation): boolean {
  const exact = annotation.selector.exact;
  const occurrence = getSavedOccurrence(annotation);

  const found = findQuote(exact, occurrence);
  if (!found) return false;

  const range = document.createRange();
  range.setStart(found.start, found.startOffset);
  range.setEnd(found.end, found.endOffset);

  if (!range.toString().trim()) return false;
  highlightRange(range, annotation.color, annotation.id);
  return true;
}

function getSavedOccurrence(annotation: Annotation): number {
  return annotation.selector.occurrence ?? 0;
}

export function occurrenceForRange(range: Range): number {
  const exact = range.toString();
  if (!exact) return 0;

  const before = document.createRange();
  before.selectNodeContents(document.body);
  before.setEnd(range.startContainer, range.startOffset);

  let count = 0;
  let from = 0;

  while (true) {
    const index = before.toString().indexOf(exact, from);
    if (index === -1) break;
    count++;
    from = index + Math.max(1, exact.length);
  }

  return count;
}