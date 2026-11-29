// Motion as a filmstrip (plan §7.11): Claude reads images, not video, so a few frames of the
// element over ~2 s are stitched into one picture, left to right, top to bottom. The tab's stream
// is letterboxed to its own size (S10a2), so the element is found inside the picture first.
import type { Rect } from "./crop";

export const FILMSTRIP = { frames: 8, intervalMs: 250, columns: 4, maxFrameWidth: 480, margin: 16 } as const;

export interface Size {
  width: number;
  height: number;
}

/** Where the page is in a captured frame: scaled to fit, centred, black bars around. */
export function contentBox(frame: Size, viewport: Size): Rect & { scale: number } {
  const scale = Math.min(frame.width / viewport.width, frame.height / viewport.height);
  const width = viewport.width * scale;
  const height = viewport.height * scale;
  return { x: (frame.width - width) / 2, y: (frame.height - height) / 2, width, height, scale };
}

/** The element (CSS px in the viewport, with a margin) in frame pixels, clamped to the page. Null if nothing is left. */
export function cropInFrame(rect: Rect, viewport: Size, frame: Size, margin: number = FILMSTRIP.margin): Rect | null {
  const box = contentBox(frame, viewport);
  const x0 = Math.max(0, rect.x - margin);
  const y0 = Math.max(0, rect.y - margin);
  const x1 = Math.min(viewport.width, rect.x + rect.width + margin);
  const y1 = Math.min(viewport.height, rect.y + rect.height + margin);
  if (x1 <= x0 || y1 <= y0) return null;
  return {
    x: Math.round(box.x + x0 * box.scale),
    y: Math.round(box.y + y0 * box.scale),
    width: Math.max(1, Math.round((x1 - x0) * box.scale)),
    height: Math.max(1, Math.round((y1 - y0) * box.scale)),
  };
}

/** The stitched picture: `count` frames of `crop` size, scaled so none is wider than maxFrameWidth. */
export function gridLayout(count: number, crop: Size, columns: number = FILMSTRIP.columns, maxFrameWidth: number = FILMSTRIP.maxFrameWidth) {
  const scale = Math.min(1, maxFrameWidth / crop.width);
  const cell = { width: Math.max(1, Math.round(crop.width * scale)), height: Math.max(1, Math.round(crop.height * scale)) };
  const gap = 4;
  const cols = Math.min(columns, Math.max(1, count));
  const rows = Math.ceil(count / cols);
  const at = (index: number) => ({ x: (index % cols) * (cell.width + gap), y: Math.floor(index / cols) * (cell.height + gap) });
  return { cell, cols, rows, width: cols * cell.width + (cols - 1) * gap, height: rows * cell.height + (rows - 1) * gap, at };
}
