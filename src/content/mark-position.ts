export function notePosition(
  anchor: { left: number; top: number; bottom: number },
  viewport: { left: number; top: number; width: number; height: number },
  width: number,
  height: number
) {
  const margin = 8;
  const gap = 6;
  const bottom = viewport.top + viewport.height - margin;
  const below = anchor.bottom + gap;
  const above = anchor.top - gap - height;
  return {
    left: Math.max(viewport.left + margin, Math.min(anchor.left, viewport.left + viewport.width - width - margin)),
    top: Math.max(viewport.top + margin, Math.min(below + height <= bottom ? below : above, bottom - height))
  };
}
