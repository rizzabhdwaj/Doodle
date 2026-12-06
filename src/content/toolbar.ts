export const tools = ["select", "highlight", "underline", "pen", "mark", "eraser"] as const;
export type Tool = typeof tools[number];
export const toolbarPositionKey = "annotationToolbarPosition";

const icons: Record<Tool | "drag" | "undo" | "redo" | "close", string> = {
  select: "M5 3l13 9-6 .8-2.4 5.2z", highlight: "M4 15l9-10 5 4-9 10H4z M4 19h15",
  underline: "M6 4v6a5 5 0 0 0 10 0V4 M4 19q7-1 15 0", pen: "M5 16l10-11 4 4-11 10-4 1z M13 7l4 4",
  mark: "M6 4l11-.3-.4 15-5-3.9L6 19z", eraser: "M3 14L13 4l7 7-8 8H8z M8 9l8 8",
  drag: "M8 5h.1m6 0h.1M8 11h.1m6 0h.1M8 17h.1m6 0h.1", undo: "M9 6l-5 4 5 4 M4 10h9q7 0 6 7",
  redo: "M14 6l5 4-5 4 M19 10h-9q-7 0-6 7", close: "M5 5l13 13M18 5L5 18"
};

interface ToolbarState {
  tool: Tool;
  colors: { label: string; value: string }[];
  color: string;
  width: number;
  defaultWidth: number;
  undo: boolean;
  redo: boolean;
  view: boolean;
}

export function mountToolbar(events: {
  tool(tool: Tool): void;
  color(color: string): void;
  width(width: number): void;
  history(undo: boolean): void;
  visibility(): void;
  close(): void;
}) {
  const host = document.createElement("doodle-toolbar");
  Object.assign(host.style, { all: "initial", position: "fixed", zIndex: "2147483647", display: "block", left: "0px", top: "0px" });
  const root = host.attachShadow({ mode: "open" });
  const css = new CSSStyleSheet();
  css.replaceSync(`
    [hidden]{display:none!important}
    .panel{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:6px;border:1px solid #938272;
      border-radius:12px 8px 11px 7px / 8px 12px 7px 11px;box-sizing:border-box;max-width:calc(100vw - 12px);
      background:#fffaef;color:#302820;color-scheme:light dark;font:12px system-ui,sans-serif;user-select:none;overflow:auto}
    @media(prefers-color-scheme:dark){.panel{background:#302820;color:#f8eee1;border-color:#ae9985}}
    button,select{color:inherit;background:transparent;border:1px solid transparent;border-radius:6px 4px 6px 4px;font:inherit}
    button{display:grid;place-items:center;width:27px;height:27px;padding:3px;cursor:pointer}
    button:hover,button[aria-pressed=true]{background:color-mix(in srgb,currentColor 12%,transparent);border-color:color-mix(in srgb,currentColor 52%,transparent)}
    button:disabled{opacity:.38;cursor:default}button:focus-visible,select:focus-visible{outline:2px solid currentColor}
    svg{width:19px;height:19px}.drag{cursor:grab;touch-action:none;width:22px}.color{border-color:currentColor;background:var(--ink);max-width:112px}
    select{height:25px;padding:1px 4px;border-color:currentColor}option{color:CanvasText;background:Canvas}
    .prefs{display:flex;gap:4px;align-items:center}.status{font-size:11px;max-width:190px}
  `);
  root.adoptedStyleSheets = [css];
  const panel = document.createElement("div");
  panel.className = "panel";
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "Doodle annotation toolbar");
  root.append(panel);

  function button(icon: keyof typeof icons, label: string, click: () => void) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.action = icon;
    button.title = label;
    button.setAttribute("aria-label", label);
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 22 22");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    for (const [attr, value] of Object.entries({ d: icons[icon], fill: "none", stroke: "currentColor", "stroke-width": icon === "drag" ? "2.4" : "1.7", "stroke-linecap": "round", "stroke-linejoin": "round" })) path.setAttribute(attr, value);
    svg.append(path);
    button.append(svg);
    button.addEventListener("click", click);
    panel.append(button);
    return button;
  }

  const drag = button("drag", "Move toolbar (arrow keys also work)", () => {});
  drag.className = "drag";
  const labels = ["Select / browse", "Highlight", "Underline", "Pen", "Mark", "Eraser"];
  const toolButtons = tools.map((tool, i) => button(tool, labels[i], () => events.tool(tool)));
  const undo = button("undo", "Undo annotation", () => events.history(true));
  const redo = button("redo", "Redo annotation", () => events.history(false));
  const prefs = document.createElement("div");
  prefs.className = "prefs";
  const color = document.createElement("select");
  color.className = "color";
  color.title = "Annotation color";
  color.setAttribute("aria-label", color.title);
  color.addEventListener("change", () => events.color(color.value));
  const width = document.createElement("select");
  width.title = "Pen thickness";
  width.setAttribute("aria-label", width.title);
  width.addEventListener("change", () => events.width(Number(width.value)));
  prefs.append(color, width);
  panel.append(prefs);
  const view = document.createElement("button");
  view.type = "button";
  view.textContent = "◉";
  view.title = "Show or hide annotations";
  view.setAttribute("aria-label", view.title);
  view.addEventListener("click", events.visibility);
  panel.append(view);
  button("close", "Close toolbar", events.close);
  const status = document.createElement("span");
  status.className = "status";
  status.setAttribute("role", "status");
  status.hidden = true;
  panel.append(status);
  for (const type of ["pointerdown", "pointerup", "click", "dblclick", "mousedown", "mouseup", "contextmenu"]) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }
  // Clicking a tool should not collapse a selection the user already made.
  panel.addEventListener("mousedown", (event) => {
    if ((event.target as Element).closest("button")) event.preventDefault();
  });

  let position: { x: number; y: number } | undefined;
  let dragging: { id: number; x: number; y: number } | undefined;
  let palette = "";
  let widthOptions = "";
  function bounds() {
    const vv = window.visualViewport;
    panel.style.maxWidth = `${Math.max(1, (vv?.width ?? innerWidth) - 12)}px`;
    panel.style.maxHeight = `${Math.max(1, (vv?.height ?? innerHeight) - 12)}px`;
    return { left: (vv?.offsetLeft ?? 0) + 6, top: (vv?.offsetTop ?? 0) + 6,
      x: Math.max(0, (vv?.width ?? innerWidth) - panel.offsetWidth - 12),
      y: Math.max(0, (vv?.height ?? innerHeight) - panel.offsetHeight - 12) };
  }
  function place() {
    const box = bounds();
    host.style.left = `${box.left + box.x * (position?.x ?? .5)}px`;
    host.style.top = `${box.top + box.y * (position?.y ?? 1)}px`;
  }
  function move(x: number, y: number) {
    const box = bounds();
    position = { x: box.x ? Math.max(0, Math.min(1, (x - box.left) / box.x)) : 0,
      y: box.y ? Math.max(0, Math.min(1, (y - box.top) / box.y)) : 0 };
    place();
  }
  function remember() { if (position) void chrome.storage.local.set({ [toolbarPositionKey]: position }).catch(console.error); }
  drag.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    dragging = { id: event.pointerId, x: event.clientX - host.offsetLeft, y: event.clientY - host.offsetTop };
    drag.setPointerCapture(event.pointerId);
  });
  drag.addEventListener("pointermove", (event) => {
    if (dragging?.id === event.pointerId) move(event.clientX - dragging.x, event.clientY - dragging.y);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) drag.addEventListener(type, (event) => {
    if (dragging?.id === (event as PointerEvent).pointerId) { dragging = undefined; remember(); }
  });
  drag.addEventListener("keydown", (event) => {
    const deltas: Record<string, number[]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };
    const delta = deltas[event.key];
    if (!delta) return;
    event.preventDefault();
    move(host.offsetLeft + delta[0], host.offsetTop + delta[1]);
    remember();
  });
  document.documentElement.append(host);
  const resize = new ResizeObserver(place);
  resize.observe(panel);
  window.addEventListener("resize", place);
  window.visualViewport?.addEventListener("resize", place);
  window.visualViewport?.addEventListener("scroll", place);
  void chrome.storage.local.get(toolbarPositionKey).then((stored) => {
    if (!host.isConnected || dragging || position) return;
    const saved = stored[toolbarPositionKey];
    if (saved && [saved.x, saved.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) position = saved;
    place();
  }).catch(console.error);

  return {
    update(state: ToolbarState) {
      toolButtons.forEach((button, i) => button.setAttribute("aria-pressed", String(tools[i] === state.tool)));
      const next = JSON.stringify(state.colors);
      if (palette !== next) { palette = next; color.replaceChildren(...state.colors.map(({ label, value }) => new Option(label, value))); }
      color.value = state.color;
      color.style.setProperty("--ink", state.color);
      color.hidden = state.tool === "select" || state.tool === "eraser";
      const sizes = [...new Set([1.5, state.defaultWidth, 4, 7])].sort((a, b) => a - b);
      if (widthOptions !== sizes.join()) { widthOptions = sizes.join(); width.replaceChildren(...sizes.map((n) => new Option(`${n} px`, String(n)))); }
      width.value = String(state.width);
      width.hidden = state.tool !== "pen";
      prefs.hidden = color.hidden && width.hidden;
      undo.disabled = !state.undo;
      redo.disabled = !state.redo;
      view.setAttribute("aria-pressed", String(state.view));
      place();
    },
    status(message: string) { status.textContent = message; status.hidden = !message; },
    dispose() {
      resize.disconnect();
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
      host.remove();
    }
  };
}
