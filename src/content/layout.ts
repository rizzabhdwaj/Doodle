type Measure = (mutations: MutationRecord[]) => void | (() => void);

const listeners = new Set<Measure>();
const observed = new Map<Element, number>();
let resize: ResizeObserver;
let frame: number | undefined;
let records: MutationRecord[] = [];
let cleanup: (() => void) | undefined;
const transitions = new Set<Element>();

function schedule(): void {
  if (listeners.size) frame ??= requestAnimationFrame(update);
}

function update(): void {
  frame = undefined;
  const batch = records;
  records = [];
  const writes: (() => void)[] = [];
  for (const measure of [...listeners]) {
    if (!listeners.has(measure)) continue;
    const write = measure(batch);
    if (write) writes.push(() => { if (listeners.has(measure)) write(); });
  }
  for (const target of transitions) {
    if (!target.isConnected || !target.getAnimations().some((animation) =>
      "transitionProperty" in animation && (animation.pending || animation.playState === "running"))) transitions.delete(target);
  }
  for (const write of writes) write();
  if (transitions.size) schedule();
}

function start(): () => void {
  const events = new AbortController();
  const signal = events.signal;
  resize = new ResizeObserver(schedule);
  resize.observe(document.documentElement);
  resize.observe(document.body);
  const mutations = new MutationObserver((batch) => { records.push(...batch); schedule(); });
  // Overlay nodes are siblings of body; their drawing writes must not trigger a new frame.
  const attributeFilter = ["class", "style", "id", "hidden", "open", "checked", "aria-expanded", "src", "alt", "dir"];
  mutations.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter });
  mutations.observe(document.documentElement, { attributes: true, attributeFilter });
  window.addEventListener("resize", schedule, { signal });
  window.addEventListener("scroll", schedule, { signal, capture: true, passive: true });
  window.visualViewport?.addEventListener("resize", schedule, { signal });
  window.visualViewport?.addEventListener("scroll", schedule, { signal });
  document.fonts.addEventListener("loadingdone", schedule, { signal });
  for (const type of ["load", "toggle", "change", "transitionend", "transitioncancel", "animationend"]) {
    document.addEventListener(type, schedule, { signal, capture: true });
  }
  document.addEventListener("transitionrun", (event) => {
    if (event.target instanceof Element && (document.body.contains(event.target) || event.target === document.documentElement)) {
      transitions.add(event.target);
      schedule();
    }
  }, { signal, capture: true });
  return () => {
    events.abort();
    resize.disconnect();
    mutations.disconnect();
    transitions.clear();
    records = [];
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };
}

export function watchLayout(measure: Measure) {
  cleanup ??= start();
  listeners.add(measure);
  let nodes = new Set<Element>();
  function observe(elements: Iterable<Element>) {
    const next = new Set(elements);
    next.delete(document.body);
    next.delete(document.documentElement);
    for (const node of nodes) {
      if (next.has(node)) continue;
      const count = observed.get(node)!;
      if (count === 1) { observed.delete(node); resize.unobserve(node); }
      else observed.set(node, count - 1);
    }
    for (const node of next) {
      if (nodes.has(node)) continue;
      const count = observed.get(node) ?? 0;
      if (!count) resize.observe(node);
      observed.set(node, count + 1);
    }
    nodes = next;
  }
  schedule();
  return { observe, schedule, dispose() {
    if (!listeners.delete(measure)) return;
    observe([]);
    if (!listeners.size) { cleanup?.(); cleanup = undefined; }
  } };
}
