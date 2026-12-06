import type { PenPoint } from "../shared/types";

export function penPath(points: PenPoint[], smoothing: boolean): string {
  const [first] = points;
  if (!first) return "";
  let path = `M${first.x} ${first.y}`;
  if (points.length === 1) return `${path}L${first.x + 0.1} ${first.y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const { x, y } = points[i];
    const next = points[i + 1];
    path += smoothing ? `Q${x} ${y} ${(x + next.x) / 2} ${(y + next.y) / 2}` : `L${x} ${y}`;
  }
  const last = points[points.length - 1];
  return `${path}L${last.x} ${last.y}`;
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
