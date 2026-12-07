import rough from "roughjs";

export const tools = ["select", "highlight", "underline", "pen", "mark", "eraser"] as const;
export type Tool = typeof tools[number];
export const toolbarPositionKey = "annotationToolbarPosition";

const icons: Record<Tool | "drag" | "undo" | "redo" | "close", string> = {
  select: "M5 3l13 9-6 .8-2.4 5.2z", highlight: "M4 15l9-10 5 4-9 10H4z M4 19h15",
  underline: "M6 4v6a5 5 0 0 0 10 0V4 M4 19q7-1 15 0", pen: "M5 16l10-11 4 4-11 10-4 1z M13 7l4 4",
  mark: "M6 4l11-.3-.4 15-5-3.9L6 19z", eraser: "M3 14L13 4l7 7-8 8H8z M8 9l8 8",
  drag: "M7 6l2 .2m4 -.2l2 .2M7 11l2 .2m4 -.2l2 .2M7 16l2 .2m4 -.2l2 .2", undo: "M9 6l-5 4 5 4 M4 10h9q7 0 6 7",
  redo: "M14 6l5 4-5 4 M19 10h-9q-7 0-6 7", close: "M5 5l13 13M18 5L5 18"
};

const sketch = { roughness: .7, bowing: .5, strokeWidth: 1.2, disableMultiStroke: true, fillStyle: "solid" };

function drawing(viewBox: string, className = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.setAttribute("class", className);
  return svg;
}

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
    .panel{--paper:#FAF7ED;--ink:#49443C;--edge:#A59A87;position:relative;
      border-radius:10px;box-sizing:border-box;max-width:calc(100vw - 12px);
      background:var(--paper);color:var(--ink);color-scheme:light;font:12px system-ui,sans-serif;user-select:none}
    @media(prefers-color-scheme:dark){.panel{--paper:#232427;--ink:#DDD9D0;--edge:#77736B;color-scheme:dark}}
    .contents{box-sizing:border-box;max-height:inherit;overflow:auto;padding:6px 7px}
    .row{display:flex;align-items:center;gap:2px;width:max-content;min-width:100%;box-sizing:border-box}
    .top{padding-bottom:3px}
    .prefs{padding-top:2px}
    button,select{color:inherit;background:transparent;border:0;border-radius:4px;font:inherit}
    button{position:relative;display:grid;place-items:center;width:25px;height:26px;padding:0;cursor:pointer;flex:none}
    button:not(:disabled):hover{background:color-mix(in srgb,currentColor 8%,transparent)}
    button:disabled{opacity:.38;cursor:default}button:focus-visible,select:focus-visible{outline:2px solid currentColor;outline-offset:-1px}
    svg{width:19px;height:19px;pointer-events:none;stroke-linecap:round;stroke-linejoin:round}
    .border{position:absolute;inset:0;width:100%;height:100%;color:var(--edge)}
    .separator{color:var(--edge);width:6px;height:19px;flex:none}
    .rule{display:block;width:100%;height:4px;color:var(--edge)}
    .drag{cursor:grab;touch-action:none;width:19px}.drag:active{cursor:grabbing}
    .active-mark{position:absolute;width:19px;height:5px;bottom:-1px;visibility:hidden}
    button[aria-pressed=true] .active-mark,button[aria-pressed=true] .selection-ring{visibility:visible}
    .palette{display:flex;align-items:center;gap:1px}
    .swatch{width:22px;height:23px}.swatch svg{width:21px;height:21px}.selection-ring{visibility:hidden}
    .settings{display:flex;align-items:center;gap:3px;margin-left:auto;padding-left:5px}
    select{height:23px;padding:0 2px;color:var(--ink);background:var(--paper);border:1px solid var(--edge)}
    .status{display:block;font-size:11px;max-width:240px;padding:3px 2px 0;overflow-wrap:anywhere}
  `);
  root.adoptedStyleSheets = [css];
  const panel = document.createElement("div");
  panel.className = "panel";
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "Doodle annotation toolbar");
  root.append(panel);
  const border = drawing("0 0 1 1", "border");
  const contents = document.createElement("div");
  contents.className = "contents";
  const top = document.createElement("div");
  top.className = "row top";
  const rule = drawing("0 0 260 4", "rule");
  rule.setAttribute("preserveAspectRatio", "none");
  rule.append(rough.svg(rule).line(1, 2, 259, 2, { ...sketch, stroke: "currentColor", bowing: .12, strokeWidth: .8, seed: 101 }));
  const prefs = document.createElement("div");
  prefs.className = "row prefs";
  contents.append(top, rule, prefs);
  panel.append(contents, border);

  function button(icon: keyof typeof icons, label: string, click: () => void) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.action = icon;
    button.title = label;
    button.setAttribute("aria-label", label);
    const seed = Object.keys(icons).indexOf(icon) + 1;
    const svg = drawing("0 0 22 22");
    svg.append(rough.svg(svg).path(icons[icon], { ...sketch, stroke: "currentColor", seed,
      strokeWidth: icon === "drag" ? 1.8 : 1.4, maxRandomnessOffset: .65, preserveVertices: true }));
    button.append(svg);
    button.addEventListener("click", click);
    top.append(button);
    return button;
  }

  const drag = button("drag", "Move toolbar (arrow keys also work)", () => {});
  drag.className = "drag";
  function separator(seed: number) {
    const svg = drawing("0 0 6 19", "separator");
    svg.append(rough.svg(svg).line(3, 3, 3, 16, { ...sketch, stroke: "currentColor", strokeWidth: .9, seed }));
    top.append(svg);
  }
  separator(102);
  const labels = ["Select / browse", "Highlight", "Underline", "Pen", "Mark", "Eraser"];
  const toolButtons = tools.map((tool, i) => {
    const control = button(tool, labels[i], () => events.tool(tool));
    const mark = drawing("0 0 20 5", "active-mark");
    mark.append(rough.svg(mark).path("M2 2.7 Q9 .8 18 2.5 L13 3.1", { ...sketch, stroke: "currentColor",
      strokeWidth: 1.25, maxRandomnessOffset: .5, seed: 31 + i }));
    control.append(mark);
    return control;
  });
  separator(103);
  const undo = button("undo", "Undo annotation", () => events.history(true));
  const redo = button("redo", "Redo annotation", () => events.history(false));
  separator(104);
  button("close", "Close toolbar", events.close);
  const colors = document.createElement("div");
  colors.className = "palette";
  colors.setAttribute("role", "group");
  colors.setAttribute("aria-label", "Annotation colour");
  const settings = document.createElement("div");
  settings.className = "settings";
  const width = document.createElement("select");
  width.title = "Pen thickness";
  width.setAttribute("aria-label", width.title);
  width.addEventListener("change", () => events.width(Number(width.value)));
  const view = document.createElement("button");
  view.type = "button";
  view.title = "Show or hide annotations";
  view.setAttribute("aria-label", view.title);
  view.addEventListener("click", events.visibility);
  const eye = drawing("0 0 22 22");
  const eyePainter = rough.svg(eye);
  eye.append(eyePainter.path("M3 11 Q11 2 19 11 Q11 20 3 11 Z M13 11 A2 2 0 1 1 9 11 A2 2 0 1 1 13 11", {
    ...sketch, stroke: "currentColor", maxRandomnessOffset: .5, seed: 105
  }));
  const slash = eyePainter.line(5, 17, 17, 5, { ...sketch, stroke: "currentColor", seed: 106 });
  eye.append(slash);
  view.append(eye);
  settings.append(width, view);
  prefs.append(colors, settings);
  const status = document.createElement("span");
  status.className = "status";
  status.setAttribute("role", "status");
  status.hidden = true;
  contents.append(status);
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
  let swatches: HTMLButtonElement[] = [];
  let widthOptions = "";
  let borderSize = "";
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
    const w = panel.offsetWidth;
    const h = panel.offsetHeight;
    if (w >= 20 && h >= 20 && borderSize !== `${w} ${h}`) {
      borderSize = `${w} ${h}`;
      border.setAttribute("viewBox", `0 0 ${w} ${h}`);
      border.replaceChildren(rough.svg(border).path(
        `M10 2 H${w - 10} Q${w - 2} 2 ${w - 2} 10 V${h - 10} Q${w - 2} ${h - 2} ${w - 10} ${h - 2} H10 Q2 ${h - 2} 2 ${h - 10} V10 Q2 2 10 2 Z`,
        { ...sketch, stroke: "currentColor", bowing: .2, maxRandomnessOffset: .75, seed: 107 }
      ));
    }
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
      if (palette !== next) {
        palette = next;
        swatches = state.colors.map(({ label, value }, i) => {
          const swatch = document.createElement("button");
          swatch.type = "button";
          swatch.className = "swatch";
          swatch.title = label;
          swatch.setAttribute("aria-label", label);
          swatch.value = value;
          swatch.addEventListener("click", () => events.color(value));
          const svg = drawing("0 0 22 22");
          const painter = rough.svg(svg);
          const paint = painter.polygon([[5, 4.6], [17.1, 5], [17.6, 17.2], [4.6, 17.6]], {
            ...sketch, fill: value, stroke: value, maxRandomnessOffset: .75, seed: 50 + i
          });
          const ring = painter.polygon([[2.7, 2.3], [19.3, 2.8], [19.8, 19.5], [2.4, 19.8]], {
            ...sketch, stroke: "currentColor", maxRandomnessOffset: .65, seed: 70 + i
          });
          ring.classList.add("selection-ring");
          svg.append(paint, ring);
          swatch.append(svg);
          return swatch;
        });
        colors.replaceChildren(...swatches);
      }
      for (const swatch of swatches) swatch.setAttribute("aria-pressed", String(swatch.value === state.color));
      const sizes = [...new Set([1.5, state.defaultWidth, 4, 7])].sort((a, b) => a - b);
      if (widthOptions !== sizes.join()) { widthOptions = sizes.join(); width.replaceChildren(...sizes.map((n) => new Option(`${n} px`, String(n)))); }
      width.value = String(state.width);
      width.hidden = state.tool !== "pen";
      undo.disabled = !state.undo;
      redo.disabled = !state.redo;
      view.setAttribute("aria-pressed", String(state.view));
      slash.style.display = state.view ? "none" : "";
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
