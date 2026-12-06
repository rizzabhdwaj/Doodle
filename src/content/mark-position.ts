export interface MarkRect { left: number; top: number; right: number; bottom: number }
interface Viewport { left: number; top: number; width: number; height: number }

export const bookmarkSize = { width: 16, height: 18 };

export function intersects(a: MarkRect, b: MarkRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function bookmarkPosition(anchor: MarkRect, viewport: Viewport, rtl: boolean, blocked: (box: MarkRect) => boolean) {
  const { width, height } = bookmarkSize;
  const end = rtl ? anchor.left : anchor.right;
  const left = Math.round(end + (rtl ? -width - 2 : 2));
  const top = Math.round(anchor.top - height * 0.65);
  const edge = viewport.left + viewport.width;
  const bottom = viewport.top + viewport.height;
  const checked = new Set<string>();

  function fit(x: number, y: number, margin = false) {
    const box = { left: x, top: y, right: x + width, bottom: y + height };
    if (x < viewport.left || box.right > edge || y < viewport.top || box.bottom > bottom) return;
    const key = `${x}:${y}`;
    if (checked.has(key)) return;
    checked.add(key);
    if (!blocked(box)) return { box, margin };
  }

  for (const dy of [0, -8, 8, -16, 16, -24, 24, 32, -32]) {
    for (const dx of [0, 8, -8, 16, -16, 24, -24, 32, -32]) {
      const found = fit(left + (rtl ? -dx : dx), top + dy);
      if (found) return found;
    }
  }

  // Try the closest viewport gutter first, with a small inset for the hit area.
  const gutters = [Math.ceil(viewport.left) + 2, Math.floor(edge) - width - 2]
    .sort((a, b) => Math.abs(a + width / 2 - end) - Math.abs(b + width / 2 - end));
  for (const dy of [0, -8, 8, -16, 16, -24, 24, -40, 40, -56, 56]) {
    for (const x of gutters) {
      const found = fit(x, Math.round(anchor.top) + dy, true);
      if (found) return found;
    }
  }
}

export function notePosition(
  anchor: { left: number; top: number; bottom: number },
  viewport: Viewport,
  width: number,
  height: number,
  passage: MarkRect[] = []
) {
  const margin = 8;
  const gap = 6;
  const bottom = viewport.top + viewport.height - margin;
  const below = anchor.bottom + gap;
  const above = anchor.top - gap - height;
  const clampX = (x: number) => Math.max(viewport.left + margin, Math.min(x, viewport.left + viewport.width - width - margin));
  const clampY = (y: number) => Math.max(viewport.top + margin, Math.min(y, bottom - height));
  const preferred = below + height <= bottom ? below : above;
  const fallback = { left: clampX(anchor.left), top: clampY(preferred) };
  if (!passage.length) return fallback;

  const candidates = [fallback,
    { left: fallback.left, top: clampY(preferred === below ? above : below) },
    { left: clampX(anchor.left + bookmarkSize.width + gap), top: clampY(anchor.top) },
    { left: clampX(anchor.left - width - gap), top: clampY(anchor.top) }];
  return candidates.reduce((best, point) => overlap(point) < overlap(best) ? point : best);

  function overlap({ left, top }: { left: number; top: number }): number {
    return passage.reduce((sum, box) => sum +
      Math.max(0, Math.min(left + width, box.right) - Math.max(left, box.left)) *
      Math.max(0, Math.min(top + height, box.bottom) - Math.max(top, box.top)), 0);
  }
}
