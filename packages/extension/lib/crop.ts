// Screenshot crop geometry (plan §7.2, S6). Pure, so it is unit-tested; the canvas work is in background.ts.

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const CROP_MARGIN = 24;

/** As many highlighter boxes as the overlay ever draws (lib/text-range.ts MAX_RECTS). */
export const MAX_MARKS = 400;

/**
 * Marks from a content script, which on another site runs in a page Pek does not trust: only finite boxes
 * with a size, at most MAX_MARKS (review 1.12). Background paints what is left.
 */
export function cleanMarks(value: unknown): Rect[] {
  if (!Array.isArray(value)) return [];
  const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  const out: Rect[] = [];
  for (const mark of value.slice(0, MAX_MARKS)) {
    const { x, y, width, height } = (mark ?? {}) as Partial<Rect>;
    if (finite(x) && finite(y) && finite(width) && finite(height) && width > 0 && height > 0) out.push({ x, y, width, height });
  }
  return out;
}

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

/** A numbered frame round one element of several (#35), in viewport CSS px. */
export interface Frame {
  rect: Rect;
  n: number;
}

/** Frames from a content script: finite boxes with a size and a number, at most ten (as `cleanMarks`). */
export function cleanFrames(value: unknown): Frame[] {
  if (!Array.isArray(value)) return [];
  const out: Frame[] = [];
  for (const entry of value.slice(0, MAX_FRAMES)) {
    const { rect, n } = (entry ?? {}) as Partial<Frame>;
    const [box] = cleanMarks([rect]);
    if (box && typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_FRAMES) out.push({ rect: box, n });
  }
  return out;
}
export const MAX_FRAMES = 10;

/** The frames in the crop's own coordinates: not clipped (a frame cut in two stays open at the edge), none outside. */
export function framesInCrop(frames: readonly Frame[], source: Rect, deviceScale: number, outputScale = 1): Frame[] {
  const width = source.width * outputScale;
  const height = source.height * outputScale;
  return frames.flatMap(({ rect, n }) => {
    const box = {
      x: (rect.x * deviceScale - source.x) * outputScale,
      y: (rect.y * deviceScale - source.y) * outputScale,
      width: rect.width * deviceScale * outputScale,
      height: rect.height * deviceScale * outputScale,
    };
    return box.x < width && box.y < height && box.x + box.width > 0 && box.y + box.height > 0 ? [{ rect: box, n }] : [];
  });
}

/** Whether enough of `rect` shows to take a picture of it: half of it, or half of the window. */
export function showsIn(rect: Rect, viewport: { width: number; height: number }): boolean {
  const width = Math.min(rect.x + rect.width, viewport.width) - Math.max(rect.x, 0);
  const height = Math.min(rect.y + rect.height, viewport.height) - Math.max(rect.y, 0);
  if (width <= 0 || height <= 0) return false;
  const shown = width * height;
  return shown >= 0.5 * rect.width * rect.height || shown >= 0.5 * viewport.width * viewport.height;
}

/** The smallest box round all of them, or null for none. */
export function around(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return { x, y, width: Math.max(...rects.map((r) => r.x + r.width)) - x, height: Math.max(...rects.map((r) => r.y + r.height)) - y };
}

/**
 * A reference's card with several pictures (#35): the first large to the left, the next two (or one) stacked beside
 * it. Cells to draw into, `cover`; `rest` is how many are not shown.
 */
export function mosaic(count: number, width: number, height: number, gap: number): { cells: Rect[]; rest: number } {
  if (count <= 1) return { cells: [{ x: 0, y: 0, width, height }], rest: 0 };
  const big = Math.round((width - gap) * (2 / 3));
  const side = width - gap - big;
  const cells: Rect[] = [{ x: 0, y: 0, width: big, height }];
  if (count === 2) cells.push({ x: big + gap, y: 0, width: side, height });
  else {
    const half = Math.round((height - gap) / 2);
    cells.push({ x: big + gap, y: 0, width: side, height: half }, { x: big + gap, y: half + gap, width: side, height: height - gap - half });
  }
  return { cells, rest: Math.max(0, count - 3) };
}

/** The part of a picture that fills a cell without being stretched: from the top left, where text begins. */
export function coverSource(picture: { width: number; height: number }, cell: { width: number; height: number }): Rect {
  const scale = Math.max(cell.width / picture.width, cell.height / picture.height);
  const width = Math.min(picture.width, cell.width / scale);
  const height = Math.min(picture.height, cell.height / scale);
  return { x: 0, y: 0, width, height };
}
