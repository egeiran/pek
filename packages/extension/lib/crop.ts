// Screenshot crop geometry (plan §7.2, S6). Pure, so it is unit-tested; the canvas work is in background.ts.

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const CROP_MARGIN = 24;

/**
 * The highlighter in the picture (plan §7.12): the overlay is hidden while the tab is captured, so the
 * marks are painted onto the crop. Viewport CSS px → device px (`deviceScale`) → the crop's own
 * coordinates → the output size (`outputScale`, below 1 when scaled down). Clipped; empty ones dropped.
 */
export function marksInCrop(marks: readonly Rect[], source: Rect, deviceScale: number, outputScale = 1): Rect[] {
  const width = source.width * outputScale;
  const height = source.height * outputScale;
  const out: Rect[] = [];
  for (const mark of marks) {
    const x0 = Math.max(0, (mark.x * deviceScale - source.x) * outputScale);
    const y0 = Math.max(0, (mark.y * deviceScale - source.y) * outputScale);
    const x1 = Math.min(width, ((mark.x + mark.width) * deviceScale - source.x) * outputScale);
    const y1 = Math.min(height, ((mark.y + mark.height) * deviceScale - source.y) * outputScale);
    if (x1 > x0 && y1 > y0) out.push({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  }
  return out;
}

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
