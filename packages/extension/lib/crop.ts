// Screenshot crop geometry (plan §7.2, S6). Pure, so it is unit-tested; the canvas work is in background.ts.

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const CROP_MARGIN = 24;

/**
 * Source rectangle in device pixels. Scale is measured (bitmap width / viewport width), not
 * devicePixelRatio, so it also holds under page zoom. The margin is clamped to the viewport.
 */
export function cropRect(rect: Rect, viewport: { width: number; height: number }, bitmapWidth: number, margin = CROP_MARGIN): Rect | null {
  const scale = bitmapWidth / viewport.width;
  const x0 = Math.max(0, rect.x - margin);
  const y0 = Math.max(0, rect.y - margin);
  const x1 = Math.min(viewport.width, rect.x + rect.width + margin);
  const y1 = Math.min(viewport.height, rect.y + rect.height + margin);
  if (x1 <= x0 || y1 <= y0) return null; // element entirely outside the viewport
  const x = Math.round(x0 * scale);
  const y = Math.round(y0 * scale);
  return { x, y, width: Math.round(x1 * scale) - x, height: Math.round(y1 * scale) - y };
}
