import rough from "roughjs";
import { workspaceRequest } from "../shared/storage";
import type { MarkAnnotation } from "../shared/types";
import type { AnchoredMark } from "./highlighter";
import { bookmarkPosition, bookmarkSize, intersects, notePosition } from "./mark-position";
import { seedFor, textClip } from "./rough-highlights";
import { watchLayout } from "./layout";
import { drawing, sketch } from "../shared/sketch-ui";
import { watchTheme } from "../shared/theme";

interface Draft { url: string; mark: MarkAnnotation; note: string; revision: number; saving?: boolean }
const svgNS = "http://www.w3.org/2000/svg";
const noteFont = '16px "Doodle Patrick Hand", cursive, sans-serif';
let noteFontLoad: Promise<void> | undefined;
let noteFontReady = false;

function loadNoteFont(): Promise<void> {
  return noteFontLoad ??= fetch(chrome.runtime.getURL("patrick-hand.woff2")).then(async (response) => {
    if (!response.ok) return;
    const face = new FontFace("Doodle Patrick Hand", await response.arrayBuffer());
    document.fonts.add(await face.load());
    noteFontReady = true;
  }).catch(() => { /* Keep the fallback font if the bundled font cannot load. */ });
}

export function createMarkEditor(reanchor: () => void) {
  const drafts = new Map<string, Draft>();
  let layer: ReturnType<typeof mount> | undefined;
  let marks = new Map<string, AnchoredMark>();
  let opened: { id: string; revision: number; focus: boolean } | undefined;
  let url = "";
  let timer: number | undefined;
  let layoutChanged = false;

  function flush(): void {
    window.clearTimeout(timer);
    timer = undefined;
    for (const [id, draft] of drafts) {
      if (draft.saving) continue;
      draft.saving = true;
      void workspaceRequest(draft.url, {
        kind: "save-mark", doodleId: draft.mark.doodleId, id, note: draft.note, revision: draft.revision
      }).then((state) => {
        if (drafts.get(id) !== draft) return;
        const saved = state.doodles.find(({ id }) => id === draft.mark.doodleId)?.annotations.find((item) => item.id === id);
        const anchored = marks.get(id);
        if (saved?.kind === "mark" && anchored && saved.noteRevision >= anchored.mark.noteRevision) {
          anchored.mark = saved;
          if (layer && opened?.id === id && saved.noteRevision > opened.revision) {
            layer.editor.value = saved.note;
            opened.revision = saved.noteRevision;
            schedule();
          }
        }
        drafts.delete(id);
      }, (error) => {
        draft.saving = false;
        console.error("Doodle could not save the note", error);
      });
    }
  }

  function close(restoreFocus = false): void {
    const button = opened && layer?.buttons.get(opened.id);
    opened = undefined;
    if (layer) layer.note.hidden = true;
    flush();
    if (restoreFocus) button?.focus({ preventScroll: true });
  }

  function outside(event: PointerEvent): void {
    if (opened && layer && !event.composedPath().includes(layer.host)) close();
  }

  function visibility(): void {
    if (document.visibilityState === "hidden") flush();
  }

  function open(id: string): void {
    const mark = marks.get(id)?.mark;
    if (!layer || !mark) return;
    if (opened) close();
    const draft = drafts.get(id);
    opened = { id, revision: draft?.revision ?? mark.noteRevision, focus: true };
    layer.editor.value = draft?.note ?? mark.note;
    layer.note.style.setProperty("--mark-color", mark.color);
    if (!noteFontReady) void loadNoteFont().then(schedule);
    schedule();
  }

  function mount() {
    const host = document.createElement("doodle-marks");
    Object.assign(host.style, { all: "initial", position: "fixed", inset: "0", pointerEvents: "none", zIndex: "2147483646" });
    const root = host.attachShadow({ mode: "open" });
    const css = new CSSStyleSheet();
    css.replaceSync(`
      button, .note { position: absolute; box-sizing: border-box; pointer-events: auto; }
      [hidden] { display: none !important; }
      button { appearance: none; display: grid; place-items: center; padding: 0; width: ${bookmarkSize.width}px; height: ${bookmarkSize.height}px; border: 0; background: transparent; cursor: pointer; }
      button svg { width: 100%; height: 100%; }
      .bookmark-paint { filter: drop-shadow(0 0 .45px #211b18) drop-shadow(0 0 .35px #fff9ee); }
      .bookmark-fill { fill-opacity: .12; }
      button:hover .bookmark-fill, button:focus-visible .bookmark-fill { fill-opacity: .27; }
      .note { --paper: #FAF7ED; --ink: #49443C; z-index: 1; color: var(--ink); color-scheme: light; }
      .note[data-theme=dark] { --paper: #232427; --ink: #DDD9D0; color-scheme: dark; }
      textarea { appearance: none; display: block; box-sizing: border-box; resize: none; margin: 0; padding: 6px 7px;
        min-height: 0; white-space: pre-wrap; overflow: auto; border: 0; outline: none;
        border-radius: 6px 4px 5px 3px / 4px 6px 3px 5px;
        background: color-mix(in srgb, var(--paper) 97%, var(--mark-color)); color: inherit; font: ${noteFont}; line-height: 1.25; }
      textarea::placeholder { color: color-mix(in srgb, var(--ink) 79%, var(--paper)); opacity: 1; }
      .note-edge { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none;
        color: var(--mark-color); opacity: .55; stroke-linecap: round; stroke-linejoin: round; }
      .note:focus-within .note-edge { color: color-mix(in srgb, var(--ink) 55%, var(--mark-color)); opacity: .85; }
      @media (forced-colors: active) { textarea:focus-visible { outline: 1px solid Highlight; outline-offset: -2px; } }
    `);
    root.adoptedStyleSheets = [css];
    const editor = document.createElement("textarea");
    editor.placeholder = "Your thoughts...";
    editor.setAttribute("aria-label", "Mark note");
    editor.addEventListener("input", () => {
      const mark = opened && marks.get(opened.id)?.mark;
      if (!opened || !mark) return;
      const revision = Math.max(performance.timeOrigin + performance.now(), opened.revision + 0.01, mark.noteRevision + 0.01);
      opened.revision = revision;
      drafts.set(mark.id, { url, mark, note: editor.value, revision });
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, 160);
      schedule();
    });
    const note = document.createElement("div");
    note.className = "note";
    note.hidden = true;
    const edge = drawing("0 0 1 1", "note-edge");
    note.append(editor, edge);
    root.append(note);
    const theme = watchTheme(note);
    const textMeasure = document.createElement("canvas").getContext("2d");
    let sizing: { text: string; maxWidth: number; maxHeight: number; fontReady: boolean; width: number; height: number } | undefined;
    let edgeKey = "";

    function fitNote(id: string, maxWidth: number, maxHeight: number) {
      const text = editor.value || editor.placeholder;
      if (!sizing || sizing.text !== text || sizing.maxWidth !== maxWidth || sizing.maxHeight !== maxHeight || sizing.fontReady !== noteFontReady) {
        let longest = 0;
        if (textMeasure) {
          textMeasure.font = noteFont;
          for (const line of text.split("\n")) longest = Math.max(longest, textMeasure.measureText(line.replaceAll("\t", "        ")).width);
        }
        const width = Math.min(maxWidth, Math.max(96, Math.ceil(longest) + 18));
        const scrollTop = editor.scrollTop;
        editor.style.width = `${width}px`;
        editor.style.height = "0px";
        const height = Math.min(maxHeight, Math.max(32, editor.scrollHeight));
        editor.style.height = `${height}px`;
        editor.scrollTop = scrollTop;
        sizing = { text, maxWidth, maxHeight, fontReady: noteFontReady, width, height };
      }
      const { width, height } = sizing;
      const key = `${id}:${width}:${height}`;
      if (edgeKey !== key) {
        edgeKey = key;
        edge.setAttribute("viewBox", `0 0 ${width} ${height}`);
        edge.replaceChildren(...(width < 12 || height < 12 ? [] : [rough.svg(edge).path(
          `M6 1.5 L${width - 6} 1.4 Q${width - 1.5} 1.4 ${width - 1.4} 5 L${width - 1.5} ${height - 5}
           Q${width - 1.5} ${height - 1.5} ${width - 5} ${height - 1.5} L5 ${height - 1.5}
           Q1.5 ${height - 1.5} 1.6 ${height - 5} L1.5 6 Q1.5 1.6 6 1.5 Z`,
          { ...sketch, stroke: "currentColor", strokeWidth: .9, bowing: .12, maxRandomnessOffset: .5, seed: seedFor(id) }
        )]));
      }
      return sizing;
    }
    for (const type of ["click", "dblclick", "pointerdown", "pointerup", "mousedown", "mouseup", "contextmenu", "keyup", "keypress"]) {
      host.addEventListener(type, (event) => event.stopPropagation());
    }
    host.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape" && opened) { event.preventDefault(); close(true); }
    });
    document.documentElement.append(host);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", visibility);
    const layout = watchLayout((records) => {
      if (records.some(({ type }) => type !== "attributes")) layoutChanged = true;
      return measure();
    });
    return { host, root, editor, note, fitNote, layout, buttons: new Map<string, HTMLButtonElement>(), dispose() {
      layoutChanged = false;
      layout.dispose();
      theme.dispose();
      host.remove();
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", visibility);
    } };
  }

  function bookmark(mark: MarkAnnotation): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.title = "Mark note";
    button.setAttribute("aria-label", "Toggle Mark note");
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 12 14");
    svg.setAttribute("aria-hidden", "true");
    const icon = rough.svg(svg).polygon([[2.6, 2.3], [9.5, 2], [9.4, 11.8], [6.1, 9.3], [2.6, 12]], {
      fill: mark.color, fillStyle: "solid", stroke: mark.color, roughness: 0.65, bowing: 0.4,
      strokeWidth: 1.3, maxRandomnessOffset: 0.8, disableMultiStroke: true, seed: seedFor(mark.id)
    });
    icon.classList.add("bookmark-paint");
    for (const path of icon.querySelectorAll("path")) {
      if (path.getAttribute("fill") !== "none") path.classList.add("bookmark-fill");
      path.setAttribute("stroke-linejoin", "round");
      path.setAttribute("stroke-linecap", "round");
    }
    svg.append(icon);
    button.append(svg);
    button.addEventListener("click", () => opened?.id === mark.id ? close() : open(mark.id));
    return button;
  }

  function schedule(): void {
    layer?.layout.schedule();
  }

  function measure() {
    if (layoutChanged) {
      layoutChanged = false;
      return reanchor;
    }
    const current = layer;
    if (!current) return;
    const vv = window.visualViewport;
    const viewport = { left: vv?.offsetLeft ?? 0, top: vv?.offsetTop ?? 0,
      width: vv?.width ?? window.innerWidth, height: vv?.height ?? window.innerHeight };
    const view = { left: viewport.left, top: viewport.top, right: viewport.left + viewport.width, bottom: viewport.top + viewport.height };
    const origin = current.host.getBoundingClientRect();
    let editorAnchor: { left: number; top: number; bottom: number } | undefined;
    let selected: Range | undefined;
    const buttons = Array.from(marks, ([id, { range, passage }]) => {
      const button = current.buttons.get(id)!;
      const rects = Array.from(range.getClientRects()).filter(({ width, height }) => width > 0 && height > 0);
      const rect = rects[rects.length - 1];
      if (!rect) return { button };
      const clip = textClip(range);
      const box = bookmarkPosition(rect);
      if (rect.right < clip.left || rect.right > clip.right || !intersects(rect, clip) || !intersects(box, view)) {
        return { button };
      }
      // Range rectangles and the viewport use client coordinates; CSS offsets
      // are relative to the fixed annotation layer.
      if (opened?.id === id) { editorAnchor = box; selected = passage; }
      return { button, box, expanded: String(opened?.id === id) };
    });
    const passageRects = selected ? Array.from(selected.getClientRects()) : [];
    return () => {
      for (const { button, box, expanded } of buttons) {
        if (button.hidden !== !box) button.hidden = !box;
        if (!box) continue;
        const left = `${box.left - origin.left}px`;
        const top = `${box.top - origin.top}px`;
        if (button.style.left !== left) button.style.left = left;
        if (button.style.top !== top) button.style.top = top;
        if (button.getAttribute("aria-expanded") !== expanded) button.setAttribute("aria-expanded", expanded);
      }
      current.note.hidden = !editorAnchor;
      if (!opened || !editorAnchor) return;
      const { width, height } = current.fitNote(opened.id, Math.max(1, Math.min(236, viewport.width - 16)),
        Math.max(1, Math.min(200, viewport.height - 16)));
      const { left, top } = notePosition(editorAnchor, viewport, width, height, passageRects);
      Object.assign(current.note.style, { left: `${left - origin.left}px`, top: `${top - origin.top}px` });
      if (opened.focus) {
        opened.focus = false;
        current.editor.focus({ preventScroll: true });
      }
    };
  }

  return {
    open,
    close,
    isOpen: () => !!opened,
    update(pageUrl: string, anchors: AnchoredMark[], hasMarks: boolean) {
      url = pageUrl;
      marks = new Map(anchors.map((anchor) => [anchor.mark.id, anchor]));
      if (opened && !marks.has(opened.id)) close();
      if (!hasMarks) { layer?.dispose(); layer = undefined; return; }
      layer ??= mount();
      layer.layout.observe(anchors.flatMap(({ range }) => range.endContainer.parentElement ?? []));
      for (const [id, button] of layer.buttons) {
        if (!marks.has(id)) { button.remove(); layer.buttons.delete(id); }
      }
      for (const [id, { mark }] of marks) {
        if (!layer.buttons.has(id)) {
          const button = bookmark(mark);
          layer.buttons.set(id, button);
          layer.root.append(button);
        }
        if (opened?.id === id && !drafts.has(id) && mark.noteRevision > opened.revision) {
          layer.editor.value = mark.note;
          opened.revision = mark.noteRevision;
        }
      }
      schedule();
    }
  };
}
