import { pageKey, workspaceRequest } from "../shared/storage";
import type { Doodle, PenAnchor, PenPoint, PenStroke, PenStyle, WorkspaceAction } from "../shared/types";
import { eraserHits, penPath } from "./pen-geometry";
import { anchorRect, findPenAnchor, relativePoint, resolvePenAnchor } from "./pen-anchor";
import { watchLayout } from "./layout";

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
  let pendingInk: Extract<Gesture, { draft: Draft }> | undefined;
  let style: PenStyle | undefined;
  let color = "";
  let overlay: ReturnType<typeof mount> | undefined;
  let lastStrokes: PenStroke[] | undefined;
  const elements = new Map<string, SVGGElement>();
  const anchors = new Map<string, { element?: Element; origin?: PenPoint }>();
  let anchorsDirty = true;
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
        records.length && [...anchors.values()].some(({ element }) => !element?.isConnected)) anchorsDirty = true;
      return measureInk();
    });
    return { host, group, saved, preview, surface, layout, previewDraft: undefined as Draft | undefined, previewSamples: 0 };
  }

  function schedule(): void { overlay?.layout.schedule(); }

  function measureInk() {
    const layer = overlay;
    if (!layer) return;
    if (anchorsDirty) {
      anchorsDirty = false;
      const observed = new Set<Element>();
      const resolved = new Set<string>();
      for (const stroke of lastStrokes ?? []) {
        if (!stroke.anchored) continue;
        const key = anchorKey(stroke.anchored.anchor);
        const entry = anchors.get(key);
        if (!entry || resolved.has(key)) continue;
        resolved.add(key);
        entry.element = resolvePenAnchor(stroke.anchored.anchor, entry.element);
        for (let node = entry.element; node && node !== document.body; node = node.parentElement ?? undefined) {
          observed.add(node);
          if (node.previousElementSibling) observed.add(node.previousElementSibling);
        }
      }
      layer.layout.observe(observed);
    }
    const { scrollX, scrollY } = window;
    for (const entry of anchors.values()) {
      const rect = entry.element && anchorRect(entry.element);
      entry.origin = rect ? { x: rect.left + scrollX, y: rect.top + scrollY } : undefined;
    }
    return () => {
      const viewport = `translate(${-scrollX} ${-scrollY})`;
      if (layer.group.getAttribute("transform") !== viewport) layer.group.setAttribute("transform", viewport);
      for (const stroke of lastStrokes ?? []) {
        if (!stroke.anchored) continue;
        const element = elements.get(stroke.id);
        const origin = anchors.get(anchorKey(stroke.anchored.anchor))?.origin;
        if (!element) continue;
        if (origin) {
          const transform = `translate(${origin.x} ${origin.y})`;
          if (element.getAttribute("transform") !== transform) element.setAttribute("transform", transform);
        }
        // Keep unresolved drawings hidden rather than guessing their positions.
        const visibility = origin ? "" : "hidden";
        if (element.style.visibility !== visibility) element.style.visibility = visibility;
      }
      paintPreview(layer);
    };
  }

  function paintPreview(layer: NonNullable<typeof overlay>): void {
    const preview = gesture && "draft" in gesture ? gesture : pendingInk;
    if (preview && !elements.has(preview.draft.id)) {
      const { draft, capture } = preview;
      if (layer.previewDraft === draft && layer.previewSamples === draft.points.length) return;
      if (layer.previewDraft !== draft) {
        layer.preview.setAttribute("stroke", draft.color);
        layer.preview.setAttribute("stroke-width", String(draft.strokeWidth));
        layer.preview.setAttribute("opacity", String(draft.opacity));
        if (capture) layer.preview.setAttribute("transform", `translate(${capture.origin.x} ${capture.origin.y})`);
        else layer.preview.removeAttribute("transform");
      }
      const points = capture ? draft.points.map((point) => relativePoint(point, capture.origin)) : draft.points;
      layer.preview.setAttribute("d", penPath(points, draft.smoothing));
      layer.previewDraft = draft;
      layer.previewSamples = draft.points.length;
    } else if (layer.preview.hasAttribute("d")) {
      layer.preview.removeAttribute("d");
      layer.previewDraft = undefined;
    }
  }
  function render(): void {
    const strokes = view || active ? doodle?.strokes : undefined;
    if (!active && !strokes?.length) {
      if (overlay) {
        overlay.layout.dispose();
        overlay.host.remove();
        overlay = undefined;
        lastStrokes = undefined;
        anchors.clear();
        elements.clear();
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
          const { points, smoothing, color: ink, strokeWidth, opacity } = stroke;
          element = document.createElementNS(svgNS, "g");
          const path = document.createElementNS(svgNS, "path");
          path.setAttribute("d", penPath(stroke.anchored?.points ?? points, smoothing));
          path.setAttribute("fill", "none");
          path.setAttribute("stroke", ink);
          path.setAttribute("stroke-width", String(strokeWidth));
          element.append(path);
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
      // Anchored ink is revealed in the layout pass, then replaces its preview.
      if (!pendingInk?.capture) paintPreview(overlay);
      overlay.layout.observe([]);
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

  function sample(next: PenPoint, finishing = false): void {
    if (!gesture) return;
    if ("draft" in gesture) {
      const points = gesture.draft.points;
      if (Math.hypot(next.x - gesture.last.x, next.y - gesture.last.y) < (finishing ? .25 : .45)) return;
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
    if (erasing) measureInk();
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
    sample(point(event), true);
    const completed = gesture;
    gesture = undefined;
    if ("draft" in completed) {
      pendingInk = completed;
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
      pendingInk = undefined;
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
        if (doodle || pageChanged) pendingInk = undefined;
        if (doodle || pageChanged) recent = undefined;
        // Release the previous workspace's observers before installing new anchors.
        overlay?.layout.observe([]);
      }
      url = pageUrl;
      doodle = workspace;
      view = visible;
      render();
    }
  };
}
