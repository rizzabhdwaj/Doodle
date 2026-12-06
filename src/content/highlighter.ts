import type { Annotation, TextQuoteSelector } from "../shared/types";

const renderedNames = new Set<string>();
let highlightStyles: CSSStyleSheet | undefined;

function indexText() {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!node.nodeValue || !parent || parent.closest(
        "script,style,noscript,textarea,input,select,option,[contenteditable='true']"
      )) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  let text = "";
  const spans: { node: Text; start: number; end: number }[] = [];
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const start = text.length;
    text += (node as Text).data;
    spans.push({ node: node as Text, start, end: text.length });
  }
  return { text, spans };
}

export function selectorFromRange(range: Range): TextQuoteSelector | null {
  const { text, spans } = indexText();
  let start: number | undefined;
  let end = 0;

  for (const span of spans) {
    if (!range.intersectsNode(span.node)) continue;
    const sliceStart = range.startContainer === span.node ? range.startOffset : 0;
    const sliceEnd = range.endContainer === span.node ? range.endOffset : span.node.length;
    if (sliceStart >= sliceEnd) continue;
    start ??= span.start + sliceStart;
    end = span.start + sliceEnd;
  }

  if (start === undefined) return null;
  const exact = text.slice(start, end);
  if (!exact.trim()) return null;

  let occurrence = 0;
  let from = 0;
  while (true) {
    const match = text.indexOf(exact, from);
    if (match < 0 || match >= start) break;
    occurrence++;
    from = match + 1;
  }

  return {
    exact,
    start,
    occurrence,
    prefix: text.slice(Math.max(0, start - 40), start),
    suffix: text.slice(end, end + 40)
  };
}

function findQuote(text: string, selector: TextQuoteSelector): number {
  const { exact, start, occurrence = 0 } = selector;
  if (!exact.trim()) return -1;
  if (start !== undefined && text.startsWith(exact, start)) return start;

  let from = 0;
  for (let i = 0; i <= occurrence; i++) {
    const match = text.indexOf(exact, from);
    if (match === -1 || i === occurrence) return match;
    // Older selectors counted only non-overlapping matches.
    from = match + (start === undefined ? exact.length : 1);
  }
  return -1;
}

export function renderHighlights(annotations: Annotation[], opacity: number): void {
  for (const name of renderedNames) CSS.highlights.delete(name);
  renderedNames.clear();
  if (annotations.length === 0 || opacity === 0) return;

  const { text, spans } = indexText();
  const byColor = new Map<string, Highlight>();

  for (const { selector, color } of annotations) {
    const start = findQuote(text, selector);
    if (start < 0) continue;
    const end = start + selector.exact.length;
    const first = spans.find((span) => span.start <= start && start < span.end);
    const last = spans.find((span) => span.start < end && end <= span.end);
    if (!first || !last) continue;

    const range = document.createRange();
    range.setStart(first.node, start - first.start);
    range.setEnd(last.node, end - last.start);

    const hex = /^#[0-9a-f]{6}$/i.test(color) ? color.slice(1).toLowerCase() : "ffcc00";
    let highlight = byColor.get(hex);
    if (!highlight) {
      highlight = new Highlight();
      byColor.set(hex, highlight);
    }
    highlight.add(range);
  }

  if (!highlightStyles) {
    highlightStyles = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, highlightStyles];
  }
  const rules: string[] = [];
  for (const [hex, highlight] of byColor) {
    const name = `doodle-highlight-${hex}`;
    const rgb = [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
    rules.push(`::highlight(${name}) { background-color: rgb(${rgb.join(" ")} / ${opacity}); }`);
    CSS.highlights.set(name, highlight);
    renderedNames.add(name);
  }
  highlightStyles.replaceSync(rules.join("\n"));
}
