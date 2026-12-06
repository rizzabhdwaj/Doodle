import rough from "roughjs";
import { getPenSettings } from "../shared/settings";
import { pageKey, workspaceRequest } from "../shared/storage";
import type { Doodle, PenAnchor, PenPoint, PenStroke, PenStyle, WorkspaceAction } from "../shared/types";
import { eraserHits, penPath } from "./pen-geometry";
import { anchorRect, findPenAnchor, relativePoint, resolvePenAnchor } from "./pen-anchor";

const svgNS = "http://www.w3.org/2000/svg";
type Draft = Omit<PenStroke, "doodleId" | "createdAt">;
type Capture = { anchor: PenAnchor; element: Element; origin: PenPoint };
type Gesture = { pointer: number; url: string; id: string | null; last: PenPoint } &
  ({ draft: Draft; capture?: Capture } | { erased: Set<string> });

const anchorKey = ({ selector, tag, fingerprint }: PenAnchor) => JSON.stringify([selector, tag, fingerprint]);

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
  const anchors = new Map<string, { element?: Element; origin?: PenPoint }>();
  let anchorsDirty = true;
  let stopWatching: (() => void) | undefined;
  let recent: { capture: Capture; at: number; points: PenPoint[] } | undefined;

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
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    return { host, group, saved, preview, surface, toolbar, painter: rough.svg(svg) };
  }

  function schedule(): void {
    if (overlay) frame ??= requestAnimationFrame(paint);
  }

  function watchAnchors(): void {
    if (stopWatching || !anchors.size) return;
    const resize = new ResizeObserver(schedule);
    const mutations = new MutationObserver((records) => {
      // The overlays live outside body and are not observed.
      if (records.some(({ type, attributeName }) => type !== "attributes" ||
        attributeName === "id" || attributeName === "src" || attributeName === "alt") ||
        [...anchors.values()].some(({ element }) => !element?.isConnected)) anchorsDirty = true;
      schedule();
    });
    mutations.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ["class", "style", "id", "hidden", "open", "aria-expanded", "src", "alt"] });
    mutations.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "dir"] });
    document.addEventListener("load", schedule, true);
    document.addEventListener("transitionend", schedule, true);
    document.addEventListener("animationend", schedule, true);
    document.addEventListener("toggle", schedule, true);
    document.addEventListener("change", schedule, true);
    document.fonts.addEventListener("loadingdone", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    watchSizes = (nodes) => {
      resize.disconnect();
      resize.observe(document.body);
      resize.observe(document.documentElement);
      const seen = new Set<Element>();
      for (const element of nodes) {
        // Ancestors and nearby preceding boxes can shift the anchor without resizing it.
        for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) {
          seen.add(node);
          if (node.previousElementSibling) seen.add(node.previousElementSibling);
        }
      }
      for (const node of seen) resize.observe(node);
    };
    stopWatching = () => {
      resize.disconnect();
      mutations.disconnect();
      document.removeEventListener("load", schedule, true);
      document.removeEventListener("transitionend", schedule, true);
      document.removeEventListener("animationend", schedule, true);
      document.removeEventListener("toggle", schedule, true);
      document.removeEventListener("change", schedule, true);
      document.fonts.removeEventListener("loadingdone", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
      watchSizes = undefined;
      stopWatching = undefined;
    };
  }

  let watchSizes: ((nodes: Element[]) => void) | undefined;

  function positionInk(): void {
    if (anchorsDirty) {
      anchorsDirty = false;
      const observed: Element[] = [];
      const resolved = new Set<string>();
      for (const stroke of lastStrokes ?? []) {
        if (!stroke.anchored) continue;
        const key = anchorKey(stroke.anchored.anchor);
        const entry = anchors.get(key);
        if (!entry || resolved.has(key)) continue;
        resolved.add(key);
        entry.element = resolvePenAnchor(stroke.anchored.anchor, entry.element);
        if (entry.element) observed.push(entry.element);
      }
      watchSizes?.(observed);
    }
    for (const entry of anchors.values()) {
      const rect = entry.element && anchorRect(entry.element);
      entry.origin = rect ? { x: rect.left + window.scrollX, y: rect.top + window.scrollY } : undefined;
    }
    for (const stroke of lastStrokes ?? []) {
      if (!stroke.anchored) continue;
      const element = elements.get(stroke.id);
      const origin = anchors.get(anchorKey(stroke.anchored.anchor))?.origin;
      if (!element) continue;
      if (origin) {
        const transform = `translate(${origin.x} ${origin.y})`;
        if (element.getAttribute("transform") !== transform) element.setAttribute("transform", transform);
      }
      // Keep unresolved drawings in storage without displaying them over unrelated content.
      element.style.visibility = origin ? "" : "hidden";
    }
  }

  function paint(): void {
    frame = undefined;
    if (!overlay) return;
    overlay.group.setAttribute("transform", `translate(${-window.scrollX} ${-window.scrollY})`);
    positionInk();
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
        anchors.clear();
        stopWatching?.();
        elements.clear();
        window.removeEventListener("scroll", schedule, true);
        window.removeEventListener("resize", schedule);
        if (frame !== undefined) cancelAnimationFrame(frame);
        frame = undefined;
      }
      return;
    }
    overlay ??= mount();
    if (lastStrokes !== strokes) {
      lastStrokes = strokes;
      anchors.clear();
      anchorsDirty = true;
      const nodes = (strokes ?? []).map((stroke) => {
        let element = elements.get(stroke.id);
        if (!element) {
          const { points, smoothing, color: ink, strokeWidth, opacity, seed, roughness, bowing, disableMultiStroke } = stroke;
          element = overlay!.painter.path(penPath(stroke.anchored?.points ?? points, smoothing), {
            stroke: ink, strokeWidth, seed, roughness, bowing, disableMultiStroke,
            // Preserve the continuous smoothed path, including short taps.
            preserveVertices: true
          });
          element.setAttribute("opacity", String(opacity));
          if (stroke.anchored) element.style.visibility = "hidden";
        }
        if (stroke.anchored) anchors.set(anchorKey(stroke.anchored.anchor), {});
        element.style.display = gesture && "erased" in gesture && gesture.erased.has(stroke.id) ? "none" : "";
        return [stroke.id, element] as const;
      });
      elements.clear();
      for (const [id, node] of nodes) elements.set(id, node);
      overlay.saved.replaceChildren(...elements.values());
      if (anchors.size) watchAnchors();
      else stopWatching?.();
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
        const origin = stroke.anchored ? anchors.get(anchorKey(stroke.anchored.anchor))?.origin : undefined;
        if (stroke.anchored && !origin) continue;
        if (!gesture.erased.has(stroke.id) && eraserHits(stroke.anchored?.points ?? stroke.points,
          origin ? relativePoint(gesture.last, origin) : gesture.last,
          origin ? relativePoint(next, origin) : next, 7 + stroke.strokeWidth / 2)) {
          gesture.erased.add(stroke.id);
          const element = elements.get(stroke.id);
          if (element) element.style.display = "none";
        }
      }
    }
    gesture.last = next;
  }

  function captureAnchor(event: PointerEvent, point: PenPoint): Capture | undefined {
    const previous = recent && performance.now() - recent.at < 10_000 ? recent : undefined;
    if (previous) {
      const rect = anchorRect(previous.capture.element);
      if (rect) {
        const origin = { x: rect.left + window.scrollX, y: rect.top + window.scrollY };
        const local = relativePoint(point, origin);
        if (previous.points.some((sample) => Math.hypot(local.x - sample.x, local.y - sample.y) <= 85)) {
          return { ...previous.capture, origin };
        }
      }
    }
    const candidate = findPenAnchor(event.clientX, event.clientY);
    const rect = candidate && anchorRect(candidate.element);
    if (candidate && rect) return { ...candidate, origin: { x: rect.left + window.scrollX, y: rect.top + window.scrollY } };
  }

  function begin(event: PointerEvent): void {
    if (!active || !style || !url || pageKey(url) !== pageKey(location.href) || saving || gesture ||
      event.button !== 0 || event.pointerType === "touch") return;
    event.preventDefault();
    event.stopPropagation();
    overlay!.surface.setPointerCapture(event.pointerId);
    const last = point(event);
    const base = { pointer: event.pointerId, url, id: doodle?.id ?? null, last };
    if (erasing) positionInk();
    gesture = erasing ? { ...base, erased: new Set() } : { ...base, capture: captureAnchor(event, last), draft: {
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
      if (completed.capture) {
        const { anchor, origin } = completed.capture;
        const points = completed.draft.points.map((point) => relativePoint(point, origin));
        completed.draft.anchored = { anchor, points };
        recent = { capture: completed.capture, at: performance.now(), points };
      } else recent = undefined;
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
    recent = undefined;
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
      const pageChanged = url && pageKey(url) !== pageKey(pageUrl);
      if (doodle?.id !== workspace?.id || pageChanged) {
        cancelGesture();
        if (doodle || pageChanged) recent = undefined;
        // Release the previous workspace's observers before installing new anchors.
        stopWatching?.();
      }
      url = pageUrl;
      doodle = workspace;
      view = visible;
      render();
    }
  };
}
