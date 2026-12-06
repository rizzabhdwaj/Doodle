import rough from "roughjs";
import { getPenSettings } from "../shared/settings";
import { pageKey, workspaceRequest } from "../shared/storage";
import type { Doodle, PenPoint, PenStroke, PenStyle, WorkspaceAction } from "../shared/types";
import { eraserHits, penPath } from "./pen-geometry";

const svgNS = "http://www.w3.org/2000/svg";
type Draft = Omit<PenStroke, "doodleId" | "createdAt">;
type Gesture = { pointer: number; url: string; id: string | null; last: PenPoint } &
  ({ draft: Draft } | { erased: Set<string> });

export function createPen(refresh: () => Promise<void>) {
  let url: string | undefined;
  let doodle: Doodle | undefined;
  let view = true;
  let active = false;
  let activating = false;
  let toggleVersion = 0;
  let saving = false;
  let erasing = false;
  let gesture: Gesture | undefined;
  let frame: number | undefined;
  let style: PenStyle | undefined;
  let color = "";
  let width = 2.5;
  let overlay: ReturnType<typeof mount> | undefined;
  let lastStrokes: PenStroke[] | undefined;
  const elements = new Map<string, SVGGElement>();

  function mount() {
    const host = document.createElement("doodle-pen-layer");
    Object.assign(host.style, { all: "initial", position: "fixed", inset: "0", pointerEvents: "none", zIndex: "2147483647" });
    const root = host.attachShadow({ mode: "open" });
    const css = new CSSStyleSheet();
    css.replaceSync(`
      svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none }
      path { stroke-linecap: round; stroke-linejoin: round }
      .surface { position: absolute; inset: 0; pointer-events: auto; cursor: crosshair; user-select: none; touch-action: pan-x pan-y pinch-zoom }
      .surface.eraser { cursor: cell }
      .toolbar { position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%); width: max-content; max-width: calc(100vw - 28px); box-sizing: border-box; pointer-events: auto; display: flex; flex-wrap: wrap; gap: 5px; align-items: center; padding: 6px; color-scheme: light dark;
        color: #302820; background: #fffaef; border: 1px solid #938272; border-radius: 12px 7px 10px 6px / 6px 10px 6px 10px; box-shadow: 0 2px 7px #0003; font: 12px system-ui, sans-serif }
      @media (prefers-color-scheme: dark) { .toolbar { color: #f8eee1; background: #302820; border-color: #ae9985 } }
      button, select { font: inherit; color: inherit; background: transparent; border: 1px solid currentColor; border-radius: 6px 4px 6px 4px; padding: 3px 5px; cursor: pointer }
      button[aria-pressed=true] { outline: 2px solid currentColor; outline-offset: 1px }
      button:disabled { opacity: .45; cursor: default }
      .palette { display: flex; gap: 5px; padding: 2px }
      .swatch { width: 17px; height: 17px; padding: 0; border-radius: 6px 4px 7px 4px }
      [hidden] { display: none !important }
      @media (prefers-reduced-motion: no-preference) { button { transition: opacity 120ms ease } }
    `);
    root.adoptedStyleSheets = [css];
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("aria-hidden", "true");
    const group = document.createElementNS(svgNS, "g");
    group.classList.add("ink");
    const saved = document.createElementNS(svgNS, "g");
    const preview = document.createElementNS(svgNS, "path");
    preview.setAttribute("fill", "none");
    group.append(saved, preview);
    svg.append(group);
    const surface = document.createElement("div");
    surface.className = "surface";
    surface.hidden = true;
    surface.addEventListener("pointerdown", begin);
    surface.addEventListener("pointermove", move);
    surface.addEventListener("pointerup", end);
    surface.addEventListener("pointercancel", cancelPointer);
    surface.addEventListener("lostpointercapture", cancelPointer);
    for (const type of ["click", "dblclick", "dragstart"]) surface.addEventListener(type, (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    toolbar.setAttribute("role", "group");
    toolbar.setAttribute("aria-label", "Doodle pen tools");
    toolbar.hidden = true;
    root.append(svg, surface, toolbar);
    document.documentElement.append(host);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return { host, group, saved, preview, surface, toolbar, painter: rough.svg(svg) };
  }

  function schedule(): void {
    if (overlay) frame ??= requestAnimationFrame(paint);
  }

  function paint(): void {
    frame = undefined;
    if (!overlay) return;
    overlay.group.setAttribute("transform", `translate(${-window.scrollX} ${-window.scrollY})`);
    if (gesture && "draft" in gesture) {
      const { draft } = gesture;
      overlay.preview.setAttribute("d", penPath(draft.points, draft.smoothing));
      overlay.preview.setAttribute("stroke", draft.color);
      overlay.preview.setAttribute("stroke-width", String(draft.strokeWidth));
      overlay.preview.setAttribute("opacity", String(draft.opacity));
    } else {
      overlay.preview.removeAttribute("d");
    }
  }

  function render(): void {
    const strokes = view || active ? doodle?.strokes : undefined;
    if (!active && !strokes?.length) {
      if (overlay) {
        overlay.host.remove();
        overlay = undefined;
        lastStrokes = undefined;
        elements.clear();
        window.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", schedule);
        if (frame !== undefined) cancelAnimationFrame(frame);
        frame = undefined;
      }
      return;
    }
    overlay ??= mount();
    if (lastStrokes !== strokes) {
      lastStrokes = strokes;
      const nodes = (strokes ?? []).map((stroke) => {
        let element = elements.get(stroke.id);
        if (!element) {
          const { points, smoothing, color: ink, strokeWidth, opacity, seed, roughness, bowing, disableMultiStroke } = stroke;
          element = overlay!.painter.path(penPath(points, smoothing), {
            stroke: ink, strokeWidth, seed, roughness, bowing, disableMultiStroke,
            // Preserve the continuous smoothed path, including short taps.
            preserveVertices: true
          });
          element.setAttribute("opacity", String(opacity));
        }
        element.style.display = gesture && "erased" in gesture && gesture.erased.has(stroke.id) ? "none" : "";
        return [stroke.id, element] as const;
      });
      elements.clear();
      for (const [id, node] of nodes) elements.set(id, node);
      overlay.saved.replaceChildren(...elements.values());
    }
    overlay.surface.hidden = !active;
    overlay.toolbar.hidden = !active;
    overlay.surface.classList.toggle("eraser", erasing);
    const history = doodle?.penHistory;
    const undo = overlay.toolbar.querySelector<HTMLButtonElement>("[data-action=undo]");
    const redo = overlay.toolbar.querySelector<HTMLButtonElement>("[data-action=redo]");
    if (undo) undo.disabled = saving || !history?.undo.length;
    if (redo) redo.disabled = saving || !history?.redo.length;
    schedule();
  }

  function cancelGesture(): void {
    const pointer = gesture?.pointer;
    gesture = undefined;
    if (pointer !== undefined && overlay?.surface.hasPointerCapture(pointer)) overlay.surface.releasePointerCapture(pointer);
    for (const element of elements.values()) element.style.display = "";
    schedule();
  }

  function cancelPointer(event: PointerEvent): void {
    if (gesture?.pointer === event.pointerId) cancelGesture();
  }

  function point(event: PointerEvent): PenPoint {
    return { x: Math.round((event.clientX + window.scrollX) * 10) / 10, y: Math.round((event.clientY + window.scrollY) * 10) / 10 };
  }

  function sample(next: PenPoint): void {
    if (!gesture) return;
    if ("draft" in gesture) {
      const points = gesture.draft.points;
      if (Math.hypot(next.x - gesture.last.x, next.y - gesture.last.y) < 1.2) return;
      if (points.length >= 4096) gesture.draft.points = points.filter((_, i) => i % 2 === 0);
      gesture.draft.points.push(next);
      schedule();
    } else {
      for (const stroke of doodle?.strokes ?? []) {
        if (!gesture.erased.has(stroke.id) && eraserHits(stroke.points, gesture.last, next, 7 + stroke.strokeWidth / 2)) {
          gesture.erased.add(stroke.id);
          const element = elements.get(stroke.id);
          if (element) element.style.display = "none";
        }
      }
    }
    gesture.last = next;
  }

  function begin(event: PointerEvent): void {
    if (!active || !style || !url || pageKey(url) !== pageKey(location.href) || saving || gesture ||
      event.button !== 0 || event.pointerType === "touch") return;
    event.preventDefault();
    event.stopPropagation();
    overlay!.surface.setPointerCapture(event.pointerId);
    const last = point(event);
    const base = { pointer: event.pointerId, url, id: doodle?.id ?? null, last };
    gesture = erasing ? { ...base, erased: new Set() } : { ...base, draft: {
      ...style, id: crypto.randomUUID(), seed: (crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff) || 1,
      points: [last], color, strokeWidth: width
    } };
    sample(last);
    schedule();
  }

  function move(event: PointerEvent): void {
    if (gesture?.pointer !== event.pointerId) return;
    event.stopPropagation();
    const samples = event.getCoalescedEvents?.();
    for (const sampleEvent of samples?.length ? samples : [event]) sample(point(sampleEvent));
  }

  function end(event: PointerEvent): void {
    if (gesture?.pointer !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    sample(point(event));
    const completed = gesture;
    gesture = undefined;
    if ("draft" in completed) {
      void commit(completed.url, { kind: "pen-draw", id: completed.id, stroke: completed.draft });
    } else if (completed.id && completed.erased.size) {
      void commit(completed.url, { kind: "pen-erase", id: completed.id, strokeIds: [...completed.erased] });
    } else cancelGesture();
  }

  async function commit(target: string, action: WorkspaceAction): Promise<void> {
    if (saving) return;
    saving = true;
    const status = overlay?.toolbar.querySelector("[role=status]");
    if (status) status.textContent = "";
    try {
      await workspaceRequest(target, action);
      await refresh();
    } catch (error) {
      console.error("Doodle pen could not save the change", error);
      if (status) status.textContent = "Could not save pen change.";
    } finally {
      saving = false;
      cancelGesture();
      render();
    }
  }

  function exit(): void {
    ++toggleVersion;
    activating = false;
    window.removeEventListener("keydown", escape, true);
    if (!active) return;
    active = false;
    cancelGesture();
    render();
  }

  function escape(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    exit();
  }

  async function toggle(): Promise<void> {
    if (active || activating) { exit(); return; }
    activating = true;
    window.addEventListener("keydown", escape, true);
    const version = ++toggleVersion;
    let settings: Awaited<ReturnType<typeof getPenSettings>>;
    try {
      settings = await getPenSettings();
      if (version !== toggleVersion) return;
      await refresh();
    } catch (error) {
      if (version === toggleVersion) exit();
      throw error;
    }
    if (version !== toggleVersion) return;
    activating = false;
    const { colors, pen } = settings;
    style = pen;
    width = pen.strokeWidth;
    color = colors[0].value;
    erasing = false;
    active = true;
    render();
    const toolbar = overlay!.toolbar;
    toolbar.replaceChildren();

    function button(label: string, text: string, click: () => void): HTMLButtonElement {
      const element = document.createElement("button");
      element.type = "button";
      element.title = label;
      element.setAttribute("aria-label", label);
      element.textContent = text;
      element.addEventListener("click", click);
      return element;
    }
    const palette = document.createElement("div");
    palette.className = "palette";
    const swatches = colors.map(({ label, value }, index) => {
      const swatch = button(label, "", () => {
        color = value;
        erasing = false;
        eraser.setAttribute("aria-pressed", "false");
        for (const item of swatches) item.setAttribute("aria-pressed", String(item === swatch));
        render();
      });
      swatch.className = "swatch";
      swatch.style.backgroundColor = value;
      swatch.setAttribute("aria-pressed", String(index === 0));
      return swatch;
    });
    palette.append(...swatches);
    const size = document.createElement("select");
    size.setAttribute("aria-label", "Pen thickness");
    for (const n of [...new Set([1.5, pen.strokeWidth, 4, 7])].sort((a, b) => a - b)) {
      size.add(new Option(`${n} px`, String(n)));
    }
    size.value = String(width);
    size.addEventListener("change", () => { width = Number(size.value); });
    const eraser = button("Eraser", "Eraser", () => {
      erasing = !erasing;
      eraser.setAttribute("aria-pressed", String(erasing));
      render();
    });
    eraser.setAttribute("aria-pressed", "false");
    function historyAction(kind: "pen-undo" | "pen-redo"): void {
      if (url && doodle && !gesture && pageKey(url) === pageKey(location.href)) void commit(url, { kind, id: doodle.id });
    }
    const undo = button("Undo", "↶", () => historyAction("pen-undo"));
    undo.dataset.action = "undo";
    const redo = button("Redo", "↷", () => historyAction("pen-redo"));
    redo.dataset.action = "redo";
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    toolbar.append(palette, size, eraser, undo, redo, button("Exit pen mode", "×", exit), status);
    render();
  }

  return {
    toggle,
    isActive: () => active,
    update(pageUrl: string, workspace: Doodle | undefined, visible: boolean) {
      if (doodle?.id !== workspace?.id || (url && pageKey(url) !== pageKey(pageUrl))) cancelGesture();
      url = pageUrl;
      doodle = workspace;
      view = visible;
      render();
    }
  };
}
