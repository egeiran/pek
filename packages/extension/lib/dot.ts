// Where a pin's dot goes (plan §7.4): on the element's top-right corner, but inside the window while
// the element shows. A header at the very top or an element at the right edge would cut it in half.

import { SIZES } from "./ui/sizes";

export const DOT_SIZE = SIZES.dot;
const MARGIN = 4;

export function dotPosition(
  rect: { top: number; right: number; bottom: number; left: number },
  viewport: { width: number; height: number },
  size = DOT_SIZE,
): { top: number; left: number } {
  const half = size / 2;
  const top = rect.top - half;
  const left = rect.right - half;
  // Scrolled away: the dot goes with the element (out of sight), it does not stick to the edge.
  const visible = rect.bottom > 0 && rect.top < viewport.height && rect.right > 0 && rect.left < viewport.width;
  if (!visible) return { top, left };
  return {
    top: Math.min(Math.max(MARGIN, top), viewport.height - size - MARGIN),
    left: Math.min(Math.max(MARGIN, left), viewport.width - size - MARGIN),
  };
}
