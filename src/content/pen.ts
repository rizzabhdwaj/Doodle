import rough from "roughjs";
import { pageKey, workspaceRequest } from "../shared/storage";
import type { Doodle, PenAnchor, PenPoint, PenStroke, PenStyle, WorkspaceAction } from "../shared/types";
import { eraserHits, penPath } from "./pen-geometry";
import { anchorRect, findPenAnchor, relativePoint, resolvePenAnchor } from "./pen-anchor";

const svgNS = "http://www.w3.org/2000/svg";
type Draft = Omit<PenStroke, "doodleId" | "createdAt">;
type Capture = { anchor: PenAnchor; element: Element; origin: PenPoint };
type Gesture = { pointer: number; url: string; id: string | null; last: PenPoint } &
  ({ draft: Draft; capture?: Capture } | { erased: Set<string>; annotations: Set<string> });

const anchorKey = ({ selector, tag, fingerprint }: PenAnchor) => JSON.stringify([selector, tag, fingerprint]);

export function createPen(refresh: () => Promise<void>, hitText: (from: PenPoint, to: PenPoint) => string[], report: (error: unknown) => void) {
  let url: string | undefined;
  let doodle: Doodle | undefined;
  let view = true;
  let active = false;
  let saving = false;
  let erasing = false;
  let gesture: Gesture | undefined;
  let frame: number | undefined;
  let style: PenStyle | undefined;
  let color = "";
  let overlay: ReturnType<typeof mount> | undefined;
  let lastStrokes: PenStroke[] | undefined;
  const elements = new Map<string, SVGGElement>();
  const anchors = new Map<string, { element?: Element; origin?: PenPoint }>();
  let anchorsDirty = true;
  let stopWatching: (() => void) | undefined;
  let recent: { capture: Capture; at: number; points: PenPoint[] } | undefined;

  function mount() {
    const host = document.createElement("doodle-pen-layer");
    Object.assign(host.style, { all: "initial", position: "fixed", inset: "0", pointerEvents: "none", zIndex: "2147483646" });
    const root = host.attachShadow({ mode: "open" });
    const css = new CSSStyleSheet();
    css.replaceSync(`
      svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none }
      path { stroke-linecap: round; stroke-linejoin: round }
      .surface { position: absolute; inset: 0; pointer-events: auto; cursor: crosshair; user-select: none; touch-action: pan-x pan-y pinch-zoom }
      .surface.eraser { cursor: cell }
      [hidden] { display: none !important }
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
    root.append(svg, surface);
    document.documentElement.append(host);
    const layout = watchLayout((records) => {
      // The overlays live outside body and are not observed.
      if (records.some(({ type, attributeName }) => type !== "attributes" ||
        attributeName === "id" || attributeName === "src" || attributeName === "alt") ||
        [...anchors.values()].some(({ element }) => !element?.isConnected)) anchorsDirty = true;
      return () => paint();
    });
    return { host, group, saved, preview, surface, layout, painter: rough.svg(svg) };
  }

  function paint(): void {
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
    overlay.surface.classList.toggle("eraser", erasing);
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
      for (const id of hitText(gesture.last, next)) gesture.annotations.add(id);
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
    gesture = erasing ? { ...base, erased: new Set(), annotations: new Set() } : { ...base, capture: captureAnchor(event, last), draft: {
      ...style, id: crypto.randomUUID(), seed: (crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff) || 1,
      points: [last], color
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
    } else if (completed.id && (completed.erased.size || completed.annotations.size)) {
      void commit(completed.url, { kind: "pen-erase", id: completed.id, strokeIds: [...completed.erased], annotationIds: [...completed.annotations] });
    } else cancelGesture();
  }

  async function commit(target: string, action: WorkspaceAction): Promise<void> {
    if (saving) return;
    saving = true;
    try {
      await workspaceRequest(target, action);
      await refresh();
    } catch (error) {
      report(error);
    } finally {
      saving = false;
      cancelGesture();
      render();
    }
  }

  return {
    setTool(mode: "pen" | "eraser" | null, settings?: PenStyle, ink?: string) {
      if (active !== !!mode || erasing !== (mode === "eraser")) {
        cancelGesture();
        recent = undefined;
      }
      active = !!mode;
      erasing = mode === "eraser";
      style = settings;
      if (ink) color = ink;
      render();
    },
    history(kind: "pen-undo" | "pen-redo") {
      if (url && doodle && !gesture && pageKey(url) === pageKey(location.href)) return commit(url, { kind, id: doodle.id });
    },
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
