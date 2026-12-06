import { workspaceRequest } from "../shared/storage";
import type { MarkAnnotation } from "../shared/types";
import type { AnchoredMark } from "./highlighter";
import { notePosition } from "./mark-position";
import { textClip } from "./rough-highlights";

interface Draft { url: string; mark: MarkAnnotation; note: string; revision: number; saving?: boolean }

export function createMarkEditor(reanchor: () => void) {
  const drafts = new Map<string, Draft>();
  let layer: ReturnType<typeof mount> | undefined;
  let marks = new Map<string, AnchoredMark>();
  let opened: { id: string; revision: number; focus: boolean } | undefined;
  let url = "";
  let frame: number | undefined;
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
    if (layer) layer.editor.hidden = true;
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
    layer.editor.style.setProperty("--mark-color", mark.color);
    schedule();
  }

  function mount() {
    const host = document.createElement("doodle-marks");
    Object.assign(host.style, { all: "initial", position: "fixed", inset: "0", pointerEvents: "none", zIndex: "2147483646" });
    const root = host.attachShadow({ mode: "open" });
    const css = new CSSStyleSheet();
    css.replaceSync(`
      button, textarea { position: absolute; box-sizing: border-box; pointer-events: auto; }
      [hidden] { display: none !important; }
      button { appearance: none; display: grid; place-items: center; padding: 0; width: 16px; height: 18px; border: 0; background: transparent; cursor: pointer; }
      svg { width: 14px; height: 16px; overflow: visible; }
      textarea { z-index: 1; resize: none; margin: 0; padding: 7px 9px; min-height: 0; white-space: pre-wrap; overflow: auto;
        border: 2px solid var(--mark-color); border-radius: 9px 6px 8px 5px / 6px 10px 5px 8px;
        background: #fffaf2; color: #302820; font: 14px/1.4 system-ui, sans-serif; color-scheme: light dark; outline: none; }
      @media (prefers-color-scheme: dark) { textarea { background: #302820; color: #fff2df; } }
    `);
    root.adoptedStyleSheets = [css];
    const editor = document.createElement("textarea");
    editor.placeholder = "Your thoughts...";
    editor.setAttribute("aria-label", "Mark note");
    editor.hidden = true;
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
    root.append(editor);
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
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    document.fonts.addEventListener("loadingdone", schedule);
    const resize = new ResizeObserver(schedule);
    resize.observe(document.body);
    resize.observe(document.documentElement);
    const mutations = new MutationObserver((records) => {
      if (records.some(({ type }) => type !== "attributes")) layoutChanged = true;
      schedule();
    });
    mutations.observe(document.body, { subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ["class", "style", "hidden", "open", "dir"] });
    return { host, root, editor, buttons: new Map<string, HTMLButtonElement>(), dispose() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      layoutChanged = false;
      resize.disconnect();
      mutations.disconnect();
      host.remove();
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
      document.fonts.removeEventListener("loadingdone", schedule);
    } };
  }

  function bookmark(mark: MarkAnnotation): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.title = "Mark note";
    button.setAttribute("aria-label", "Toggle Mark note");
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 14 16");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M3 2.2 Q7 1.4 11.3 2 L10.9 14.2 L7 11.1 L3 14.3 Q2.6 7 3 2.2Z");
    path.setAttribute("fill", mark.color);
    path.setAttribute("stroke", `color-mix(in srgb, ${mark.color}, #332820 35%)`);
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    button.append(svg);
    button.addEventListener("click", () => opened?.id === mark.id ? close() : open(mark.id));
    return button;
  }

  function schedule(): void {
    frame ??= requestAnimationFrame(place);
  }

  function place(): void {
    frame = undefined;
    if (layoutChanged) {
      layoutChanged = false;
      reanchor();
    }
    if (!layer) return;
    const vv = window.visualViewport;
    const viewport = { left: vv?.offsetLeft ?? 0, top: vv?.offsetTop ?? 0,
      width: vv?.width ?? window.innerWidth, height: vv?.height ?? window.innerHeight };
    let editorAnchor: { left: number; top: number; bottom: number } | undefined;
    for (const [id, { range }] of marks) {
      const button = layer.buttons.get(id)!;
      const rects = Array.from(range.getClientRects()).filter(({ width, height }) => width > 0 && height > 0);
      const rect = rects[rects.length - 1];
      const parent = range.endContainer.parentElement;
      const rtl = parent && getComputedStyle(parent).direction === "rtl";
      const end = rect && (rtl ? rect.left : rect.right);
      const clip = rect && textClip(range);
      button.hidden = !rect || !clip || end < clip.left || end > clip.right || rect.bottom <= clip.top || rect.top >= clip.bottom ||
        end < viewport.left || end > viewport.left + viewport.width || rect.bottom <= viewport.top || rect.top >= viewport.top + viewport.height;
      if (button.hidden) continue;
      const left = Math.max(viewport.left, Math.min(end + (rtl ? -18 : 2), viewport.left + viewport.width - 16));
      const top = Math.max(viewport.top, Math.min(rect.top + (rect.height - 18) / 2, viewport.top + viewport.height - 18));
      Object.assign(button.style, { left: `${left}px`, top: `${top}px` });
      button.setAttribute("aria-expanded", String(opened?.id === id));
      if (opened?.id === id) editorAnchor = { left, top, bottom: top + 18 };
    }
    const editor = layer.editor;
    editor.hidden = !editorAnchor;
    if (!opened || !editorAnchor) return;
    const width = Math.max(1, Math.min(252, viewport.width - 16));
    editor.style.width = `${width}px`;
    editor.style.height = "0px";
    const height = Math.max(1, Math.min(Math.max(40, editor.scrollHeight + 4), 200, viewport.height - 16));
    const { left, top } = notePosition(editorAnchor, viewport, width, height);
    Object.assign(editor.style, { left: `${left}px`, top: `${top}px`, height: `${height}px` });
    if (opened.focus) {
      opened.focus = false;
      editor.focus({ preventScroll: true });
    }
  }

  return {
    open,
    close,
    update(pageUrl: string, anchors: AnchoredMark[], hasMarks: boolean) {
      url = pageUrl;
      marks = new Map(anchors.map((anchor) => [anchor.mark.id, anchor]));
      if (opened && !marks.has(opened.id)) close();
      if (!hasMarks) { layer?.dispose(); layer = undefined; return; }
      layer ??= mount();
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
