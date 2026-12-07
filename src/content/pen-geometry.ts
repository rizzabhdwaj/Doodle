import type { PenPoint } from "../shared/types";

const coordinates = ({ x, y }: PenPoint) => `${+x.toFixed(3)} ${+y.toFixed(3)}`;

function smoothedPoint(a: PenPoint, b: PenPoint, c: PenPoint): PenPoint {
  const dx = c.x - a.x;
  const dy = c.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (!length2) return b;
  const t = ((b.x - a.x) * dx + (b.y - a.y) * dy) / length2;
  if (t <= 0 || t >= 1) return b;
  const x = a.x + t * dx - b.x;
  const y = a.y + t * dy - b.y;
  const deviation = Math.hypot(x, y);
  const shortLeg = Math.min(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - b.x, c.y - b.y));
  // Only damp small sideways deviations; leave real bends and reversals alone.
  return deviation <= Math.min(.8, shortLeg * .24) ? { x: b.x + x * .55, y: b.y + y * .55 } : b;
}

export function penPath(points: PenPoint[], smoothing: boolean): string {
  const [first] = points;
  if (!first) return "";
  const start = `M${coordinates(first)}`;
  if (points.length === 1) return `${start}L${coordinates(first)}`; // Round caps draw a dot.
  if (!smoothing) return start + points.slice(1).map((point) => `L${coordinates(point)}`).join("");

  const path = [start];
  const filtered = points.map((point, i) => i > 0 && i < points.length - 1 ? smoothedPoint(points[i - 1], point, points[i + 1]) : point);
  for (let i = 1; i < filtered.length - 1; i++) {
    const [a, b, c] = [filtered[i - 1], filtered[i], filtered[i + 1]];
    const inX = b.x - a.x, inY = b.y - a.y;
    const outX = c.x - b.x, outY = c.y - b.y;
    const incoming = Math.hypot(inX, inY), outgoing = Math.hypot(outX, outY);
    if (!incoming || !outgoing || inX * outX + inY * outY < .5 * incoming * outgoing) {
      path.push(`L${coordinates(b)}`);
      continue;
    }
    // Keep the rounding local even for sparse input, without overshooting either segment.
    const trim = Math.min(2, incoming * .4, outgoing * .4);
    const before = { x: b.x - inX * trim / incoming, y: b.y - inY * trim / incoming };
    const after = { x: b.x + outX * trim / outgoing, y: b.y + outY * trim / outgoing };
    path.push(`L${coordinates(before)}Q${coordinates(b)} ${coordinates(after)}`);
  }
  path.push(`L${coordinates(filtered[filtered.length - 1])}`);
  return path.join("");
}

function distance(p: PenPoint, a: PenPoint, b: PenPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function side(a: PenPoint, b: PenPoint, p: PenPoint): number {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

export function eraserHits(points: PenPoint[], from: PenPoint, to: PenPoint, radius: number): boolean {
  return points.some((b, i) => {
    const a = points[Math.max(0, i - 1)];
    if (Math.max(a.x, b.x) + radius < Math.min(from.x, to.x) ||
      Math.min(a.x, b.x) - radius > Math.max(from.x, to.x) ||
      Math.max(a.y, b.y) + radius < Math.min(from.y, to.y) ||
      Math.min(a.y, b.y) - radius > Math.max(from.y, to.y)) return false;
    return (side(a, b, from) * side(a, b, to) < 0 && side(from, to, a) * side(from, to, b) < 0) ||
      Math.min(distance(from, a, b), distance(to, a, b), distance(a, from, to), distance(b, from, to)) <= radius;
  });
}
