import type { Annotation, MarkAnnotation, TextQuoteSelector } from "../shared/types";
import type { HighlightAppearance } from "../shared/settings";
import { drawRoughAnnotations, type RoughTextAnnotation } from "./rough-highlights";

const renderedNames = new Set<string>();
let highlightStyles: CSSStyleSheet | undefined;
let removeRoughAnnotations: (() => void)[] = [];

export interface AnchoredMark { mark: MarkAnnotation; range: Range; passage: Range }
interface TextSpan { start: number; end: number }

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

export function selectorFromRange(range: Range, { text, spans } = indexText()): TextQuoteSelector | null {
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

function findMark(text: string, { exact, start, prefix, suffix }: TextQuoteSelector): number {
  const context = prefix + exact + suffix;
  if (!exact.trim() || (!prefix && !suffix && text !== exact)) return -1;
  if (start !== undefined && start >= prefix.length && text.startsWith(context, start - prefix.length)) return start;
  const match = text.indexOf(context);
  return match >= 0 && text.indexOf(context, match + 1) < 0 ? match + prefix.length : -1;
}

function resolveTextAnnotations(text: string, annotations: Annotation[], appearance: HighlightAppearance) {
  const resolved = annotations.flatMap((annotation) => {
    const { kind, selector } = annotation;
    const style = kind === "mark" ? annotation.appearance : appearance;
    const start = kind === "mark" ? findMark(text, selector) : findQuote(text, selector);
    if (start < 0) return [];
    return [{ annotation, style, start, end: start + selector.exact.length, paint: [] as TextSpan[] }];
  });
  // Ordinary highlights take priority. Marks add paint only to uncovered text.
  const covered = resolved.filter(({ annotation, style }) => annotation.kind === "highlight" && style.opacity > 0)
    .map(({ start, end }) => ({ start, end }));
  for (const item of resolved) {
    const { annotation, style, start, end } = item;
    if (!style.opacity || (annotation.kind === "mark" && annotation.highlightHidden)) continue;
    item.paint = [{ start, end }];
    if (annotation.kind !== "mark") continue;
    for (const other of covered) {
      if (other.end <= start || other.start >= end) continue;
      item.paint = item.paint.flatMap((part) => {
        if (other.end <= part.start || other.start >= part.end) return [part];
        const remainder: TextSpan[] = [];
        if (part.start < other.start) remainder.push({ start: part.start, end: other.start });
        if (other.end < part.end) remainder.push({ start: other.end, end: part.end });
        return remainder;
      });
      if (!item.paint.length) break;
    }
    covered.push(...item.paint);
  }
  return resolved;
}

export function selectedUnhighlightIds(range: Range, annotations: Annotation[], appearance: HighlightAppearance): string[] {
  const index = indexText();
  const selection = selectorFromRange(range, index);
  if (selection?.start === undefined) return [];
  const start = selection.start;
  const end = start + selection.exact.length;
  const resolved = resolveTextAnnotations(index.text, annotations, appearance);
  const complete = resolved.filter((item) => item.start === start && item.end === end &&
    item.paint.length === 1 && item.paint[0].start === start && item.paint[0].end === end);
  const removesHighlight = complete.some(({ annotation }) => annotation.kind !== "underline");
  // Hide any enclosed Mark fills too, so they don't reappear when their backing highlight is removed.
  return resolved.filter((item) => item.annotation.kind === "underline" ? complete.includes(item) :
    removesHighlight && (item.annotation.kind === "mark" ? item.start >= start && item.end <= end :
      item.start === start && item.end === end)).map(({ annotation }) => annotation.id);
}

export function renderTextAnnotations(annotations: Annotation[], appearance: HighlightAppearance,
  targets?: { id: string; range: Range }[]): AnchoredMark[] {
  for (const remove of removeRoughAnnotations) remove();
  removeRoughAnnotations = [];
  for (const name of renderedNames) CSS.highlights.delete(name);
  renderedNames.clear();
  if (annotations.length === 0) return [];

  const { text, spans } = indexText();
  const plain = new Map<string, { hex: string; opacity: number; highlight: Highlight }>();
  const roughGroups = new Map<string, { appearance: HighlightAppearance; annotations: RoughTextAnnotation[] }>();
  const marks: AnchoredMark[] = [];

  for (const { annotation, style, start, end, paint } of resolveTextAnnotations(text, annotations, appearance)) {
    const { id, kind, color } = annotation;
    const { opacity, rough } = style;
    const hex = /^#[0-9a-f]{6}$/i.test(color) ? color.slice(1).toLowerCase() : "ffcc00";
    if (annotation.kind === "mark") {
      const firstIndex = spans.findIndex((span) => span.start <= start && start < span.end);
      const lastIndex = spans.findIndex((span) => span.start < end && end <= span.end);
      if (firstIndex < 0 || lastIndex < firstIndex) continue;
      const last = spans[lastIndex];
      const range = document.createRange();
      range.setStart(last.node, Math.max(0, start - last.start));
      range.setEnd(last.node, end - last.start);
      const first = spans[firstIndex];
      const passage = range.cloneRange();
      passage.setStart(first.node, start - first.start);
      marks.push({ mark: annotation, range, passage });
      targets?.push({ id, range: passage });
    }
    for (const { start, end } of paint) {
      const firstIndex = spans.findIndex((span) => span.start <= start && start < span.end);
      const lastIndex = spans.findIndex((span) => span.start < end && end <= span.end);
      if (firstIndex < 0 || lastIndex < firstIndex) continue;
      if (kind !== "mark" && targets) {
        const target = document.createRange();
        target.setStart(spans[firstIndex].node, start - spans[firstIndex].start);
        target.setEnd(spans[lastIndex].node, end - spans[lastIndex].start);
        targets.push({ id, range: target });
      }
      if (rough || kind === "underline") {
        // Use text-only ranges so the overlay never fills entire inline elements.
        const ranges = spans.slice(firstIndex, lastIndex + 1).map(({ node, start: offset }) => {
          const range = document.createRange();
          range.setStart(node, Math.max(0, start - offset));
          range.setEnd(node, Math.min(node.length, end - offset));
          return range;
        });
        const key = JSON.stringify([opacity, rough]);
        let group = roughGroups.get(key);
        if (!group) {
          group = { appearance: { opacity, rough }, annotations: [] };
          roughGroups.set(key, group);
        }
        group.annotations.push({ id, kind: kind === "underline" ? "underline" : "highlight", color: `#${hex}`, ranges });
        continue;
      }

      const first = spans[firstIndex];
      const last = spans[lastIndex];
      const range = document.createRange();
      range.setStart(first.node, start - first.start);
      range.setEnd(last.node, end - last.start);

      const key = `doodle-highlight-${hex}${opacity === appearance.opacity ? "" : `-${String(opacity).replace(".", "-")}`}`;
      let group = plain.get(key);
      if (!group) {
        group = { hex, opacity, highlight: new Highlight() };
        plain.set(key, group);
      }
      group.highlight.add(range);
    }
  }

  for (const { appearance: { opacity, rough }, annotations } of roughGroups.values()) {
    removeRoughAnnotations.push(drawRoughAnnotations(annotations, opacity, rough));
  }
  if (!plain.size) return marks;

  if (!highlightStyles) {
    highlightStyles = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, highlightStyles];
  }
  const rules: string[] = [];
  for (const [name, { hex, opacity, highlight }] of plain) {
    const rgb = [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
    rules.push(`::highlight(${name}) { background-color: rgb(${rgb.join(" ")} / ${opacity}); }`);
    CSS.highlights.set(name, highlight);
    renderedNames.add(name);
  }
  highlightStyles.replaceSync(rules.join("\n"));
  return marks;
}
