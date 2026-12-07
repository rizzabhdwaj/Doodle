export interface Rect { left: number; top: number; right: number; bottom: number }
type Span = [left: number, right: number];
type Point = [x: number, y: number];
type Edge = { from: Point; to: Point; direction: number };
export type HighlightShape = Rect & { path?: string };

function subtract(spans: Span[], mask: Span[]): Span[] {
  const result: Span[] = [];
  let i = 0;
  for (const [start, end] of spans) {
    let left = start;
    while (i < mask.length && mask[i][1] <= left) i++;
    while (i < mask.length && mask[i][0] < end) {
      const [a, b] = mask[i];
      if (a > left) result.push([left, a]);
      left = Math.max(left, b);
      if (left >= end) break;
      i++;
    }
    if (left < end) result.push([left, end]);
  }
  return result;
}

function perimeter(boxes: Rect[], origin: Rect): string {
  const events = new Map<number, { enter: Rect[]; leave: Rect[] }>();
  const at = (y: number) => {
    if (!events.has(y)) events.set(y, { enter: [], leave: [] });
    return events.get(y)!;
  };
  for (const box of boxes) {
    at(box.top).enter.push(box);
    at(box.bottom).leave.push(box);
  }
  const outgoing = new Map<string, Edge[]>();
  const edges: Edge[] = [];
  const key = ([x, y]: Point) => `${x},${y}`;
  function edge(from: Point, to: Point, direction: number) {
    const segment = { from, to, direction };
    const start = key(from);
    if (!outgoing.has(start)) outgoing.set(start, []);
    outgoing.get(start)!.push(segment);
    edges.push(segment);
  }
  const active = new Set<Rect>();
  let above: Span[] = [];
  let previousY = 0;
  // Sweep from top to bottom. Only differences between neighbouring bands
  // create horizontal edges; shared edges never reach the painter.
  for (const [y, { enter, leave }] of [...events].sort(([a], [b]) => a - b)) {
    for (const [left, right] of above) {
      edge([left, y], [left, previousY], 3);
      edge([right, previousY], [right, y], 1);
    }
    for (const box of leave) active.delete(box);
    for (const box of enter) active.add(box);
    const below: Span[] = [];
    for (const { left, right } of [...active].sort((a, b) => a.left - b.left)) {
      const last = below[below.length - 1];
      if (last && left <= last[1]) last[1] = Math.max(last[1], right);
      else below.push([left, right]);
    }
    for (const [left, right] of subtract(below, above)) edge([left, y], [right, y], 0);
    for (const [left, right] of subtract(above, below)) edge([right, y], [left, y], 2);
    above = below;
    previousY = y;
  }

  const visited = new Set<Edge>();
  const loops: string[] = [];
  for (const start of edges) {
    if (visited.has(start)) continue;
    const loop: Edge[] = [];
    let current: Edge | undefined = start;
    while (current && !visited.has(current)) {
      visited.add(current);
      loop.push(current);
      const candidates: Edge[] = outgoing.get(key(current.to)) ?? [];
      const direction: number = current.direction;
      // Keep the painted region on the right, even when two corners meet.
      current = [1, 0, 3, 2].map((turn) => candidates.find((next) => next.direction === (direction + turn) % 4))
        .find((next) => next && (next === start || !visited.has(next)));
    }
    const corners = loop.filter(({ direction }, i) => direction !== loop[(i + loop.length - 1) % loop.length].direction);
    if (corners.length) loops.push(corners.map(({ from: [x, y] }, i) =>
      `${i ? "L" : "M"}${+(x - origin.left).toFixed(3)} ${+(y - origin.top).toFixed(3)}`).join(" ") + " Z");
  }
  return loops.join(" ");
}

export function highlightShapes(lines: Rect[], paddingX: number, paddingY: number): HighlightShape[] {
  const parents = lines.map((_, i) => i);
  const bridges: { index: number; box: Rect }[] = [];
  function root(i: number): number {
    while (parents[i] !== i) i = parents[i] = parents[parents[i]];
    return i;
  }
  for (const [i, a] of lines.entries()) {
    for (let j = i + 1; j < lines.length; j++) {
      const b = lines[j];
      const gap = b.top - a.bottom;
      if (gap > 8) break; // Lines are sorted top to bottom.
      const left = Math.max(a.left, b.left);
      const right = Math.min(a.right, b.right);
      // Join only across ordinary line spacing, and only over selected text
      // shared by both lines. Padding alone must never connect columns.
      if (right <= left || gap > .45 * Math.min(a.bottom - a.top, b.bottom - b.top)) continue;
      parents[root(j)] = root(i);
      if (gap > 0) bridges.push({ index: i, box: { left, right, top: a.bottom, bottom: b.top } });
    }
  }
  const groups = new Map<number, Rect[]>();
  for (const [i, line] of lines.entries()) {
    const id = root(i);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(line);
  }
  const connectors = new Map<number, Rect[]>();
  for (const { index, box } of bridges) {
    const id = root(index);
    if (!connectors.has(id)) connectors.set(id, []);
    connectors.get(id)!.push(box);
  }
  return Array.from(groups, ([id, group]) => {
    if (group.length === 1) return group[0];
    const bounds = group.reduce((a, b) => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top),
      right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) }));
    const padded = group.map(({ left, right, top, bottom }) => ({
      left: left - paddingX, right: right + paddingX, top: top - paddingY, bottom: bottom + paddingY
    }));
    return { ...bounds, path: perimeter([...padded, ...connectors.get(id) ?? []], bounds) };
  });
}
