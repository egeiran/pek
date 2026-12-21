// Taking you to a pin (#39, plan §7.5): the pills at the window's edge for pins out of sight, whether an element is
// already wholly in view (then the page stays put), and which of several to go to. Pure: rectangles and the window in,
// answers out; the overlay measures. Only the window counts, not a container that scrolls inside the page (6.12).

export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface Side {
  /** Pins with a dot whose element is wholly beyond this edge. */
  count: number;
  /** The nearest of them: where a click on the pill goes. */
  nearest: string | null;
}

/** How many placed pins are above and below the window, and the nearest in each direction. */
export function offscreen(placed: readonly { id: string; rect: Box }[], viewportHeight: number): { up: Side; down: Side } {
  const up = { count: 0, nearest: null as string | null, at: -Infinity };
  const down = { count: 0, nearest: null as string | null, at: Infinity };
  for (const { id, rect } of placed) {
    if (rect.bottom <= 0) {
      up.count++;
      if (rect.bottom > up.at) Object.assign(up, { at: rect.bottom, nearest: id });
    } else if (rect.top >= viewportHeight) {
      down.count++;
      if (rect.top < down.at) Object.assign(down, { at: rect.top, nearest: id });
    }
  }
  return { up: { count: up.count, nearest: up.nearest }, down: { count: down.count, nearest: down.nearest } };
}

/** What is at a point of the page, Pek's own pieces left out: the element itself (or inside it), something else, nothing. */
export type Hit = "self" | "other" | "none";

/**
 * Wholly in the window, not cut off by a container that scrolls or clips (`clips`: their boxes, innermost first), and
 * not under something fixed of the page's own (a sticky header or footer): then Pek does not scroll, the sight just
 * blinks (decided 6.12). `hitAt` is asked just inside the top and bottom edge, in the middle.
 */
export function wholeInView(
  rect: Box,
  viewport: { width: number; height: number },
  hitAt: (x: number, y: number) => Hit,
  clips: readonly Box[] = [],
): boolean {
  if (rect.top < 0 || rect.left < 0 || rect.bottom > viewport.height || rect.right > viewport.width) return false;
  const SLACK = 1; // sub-pixel layout
  for (const clip of clips) {
    if (rect.top < clip.top - SLACK || rect.left < clip.left - SLACK || rect.bottom > clip.bottom + SLACK || rect.right > clip.right + SLACK) return false;
  }
  if (rect.bottom - rect.top < 1 || rect.right - rect.left < 1) return false;
  const x = (rect.left + rect.right) / 2;
  const inset = Math.min(2, (rect.bottom - rect.top) / 2);
  return hitAt(x, rect.top + inset) !== "other" && hitAt(x, rect.bottom - inset) !== "other";
}

/** Which way the page moves to bring this into view: up when it is above the middle of the window. */
export function direction(rect: Box, viewportHeight: number): "up" | "down" {
  return (rect.top + rect.bottom) / 2 < viewportHeight / 2 ? "up" : "down";
}

/** Several pins at once (✓, «Vis» on a toast about several): the one highest in the document, which is where to go. */
export function topmost<T extends { rect: Box }>(targets: readonly T[]): T | undefined {
  let best: T | undefined;
  for (const target of targets) if (!best || target.rect.top < best.rect.top) best = target;
  return best;
}

/** An element taller than the window less this is brought in at its top instead of its middle. */
export const TALL_MARGIN = 120;
