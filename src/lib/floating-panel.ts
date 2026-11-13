export interface FloatingOffset {
  x: number;
  y: number;
}

/** Keep a centered floating panel inside the viewport while it is dragged. */
export function clampFloatingOffset(
  offset: FloatingOffset,
  viewport: { width: number; height: number },
  panel: { width: number; height: number },
  margin = 16,
): FloatingOffset {
  const maxX = Math.max(0, (viewport.width - panel.width) / 2 - margin);
  const maxY = Math.max(0, (viewport.height - panel.height) / 2 - margin);
  return {
    x: Math.max(-maxX, Math.min(maxX, offset.x)),
    y: Math.max(-maxY, Math.min(maxY, offset.y)),
  };
}
