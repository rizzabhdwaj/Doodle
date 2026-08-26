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

  // Build a document-wide text stream while retaining node boundaries.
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

function getOccurrence(exact: string, range: Range): number {
  const nodes = textNodes();
  let occurrence = 0;

  const selectedStart = range.startContainer;
  const selectedOffset = range.startOffset;

  const before = document.createRange();
  before.selectNodeContents(document.body);
  before.setEnd(selectedStart, selectedOffset);

  const beforeText = before.toString();

  for (let index = 0; ; ) {
    index = beforeText.indexOf(exact, index);
    if (index === -1) break;
    occurrence++;
    index += Math.max(1, exact.length);
  }

  // If the exact text occurs before the current selection, occurrence is enough.
  // For a selection beginning inside the same occurrence, clamp to zero.
  return Math.max(0, occurrence);
}

export function selectorFromRange(range: Range) {
  const exact = range.toString();
  const fullText = document.body.innerText;
  const start = Math.max(0, fullText.indexOf(exact));

  return {
    exact,
    prefix: start >= 0 ? fullText.slice(Math.max(0, start - 40), start) : "",
    suffix:
      start >= 0
        ? fullText.slice(start + exact.length, start + exact.length + 40)
        : ""
  };
}

export function highlightRange(
  range: Range,
  color: string,
  annotationId: string
): void {
  if (range.collapsed || !range.toString().trim()) return;

  const fragment = range.cloneContents();
  const wrapper = document.createElement("span");
  wrapper.className = HIGHLIGHT_CLASS;
  wrapper.dataset.doodleId = annotationId;
  wrapper.style.setProperty("--doodle-highlight-color", color);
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

/*
 * We store occurrence as a non-public property for now.
 * It stays inside the selector model so future versions can replace
 * the locator without changing the rest of the annotation architecture.
 */
function getSavedOccurrence(annotation: Annotation): number {
  return Number(
    (annotation.selector as typeof annotation.selector & {
      occurrence?: number;
    }).occurrence ?? 0
  );
}

export function occurrenceForRange(range: Range): number {
  const exact = range.toString();
  if (!exact) return 0;

  const before = document.createRange();
  before.selectNodeContents(document.body);
  before.setEnd(range.startContainer, range.startOffset);

  const beforeText = before.toString();
  let count = 0;
  let from = 0;

  while (true) {
    const index = beforeText.indexOf(exact, from);
    if (index === -1) break;
    count++;
    from = index + Math.max(1, exact.length);
  }

  return count;
}
