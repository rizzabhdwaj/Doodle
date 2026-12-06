export interface MarkRect { left: number; top: number; right: number; bottom: number }
interface Viewport { left: number; top: number; width: number; height: number }

export const bookmarkSize = { width: 12, height: 14 };

export function intersects(a: MarkRect, b: MarkRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function bookmarkPosition(lastRect: MarkRect): MarkRect {
  const { width, height } = bookmarkSize;
  const top = lastRect.top - height / 2;
  return { left: lastRect.right - width, top, right: lastRect.right, bottom: top + height };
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
