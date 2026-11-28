// ⌥ + drag and «hele siden» (plan §7.9): what an area pin records, and where it goes after reload.
import type { PinTarget } from "@pek/shared";
import { LIMITS } from "@pek/shared/limits";
import { toRect } from "./capture";
import type { Rect } from "./crop";
import { selectorFor } from "./selector";
import { visibleText } from "./text";

type AreaTarget = Extract<PinTarget, { kind: "area" }>;

/** A drag shorter than this (px) is a click; a smaller box than this is not an area. */
export const DRAG_THRESHOLD = 6;
export const MIN_AREA = 12;
/** Enough for the agent to grep; more is noise. */
export const MAX_ELEMENTS_INSIDE = 20;

export function normalizeRect(x0: number, y0: number, x1: number, y1: number): Rect {
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
}

export function dragged(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) > DRAG_THRESHOLD;
}

/** `outer` holds `inner` (with a pixel of slack for sub-pixel layouts). */
export function contains(outer: Rect, inner: Rect, slack = 1): boolean {
  return (
    inner.x >= outer.x - slack &&
    inner.y >= outer.y - slack &&
    inner.x + inner.width <= outer.x + outer.width + slack &&
    inner.y + inner.height <= outer.y + outer.height + slack
  );
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The area relative to its container, and back: so the dot follows the layout, not the scroll position. */
export function offsetIn(container: Rect, area: Rect): Rect {
  return { x: area.x - container.x, y: area.y - container.y, width: area.width, height: area.height };
}

export function fromOffset(container: Rect, offset: Rect): Rect {
  return { x: container.x + offset.x, y: container.y + offset.y, width: offset.width, height: offset.height };
}

/** The nearest element that has all of them inside (or is one of them). */
export function commonAncestor(elements: readonly Element[]): Element | null {
  const [first, ...rest] = elements;
  for (let el: Element | null = first ?? null; el; el = el.parentElement) {
    if (rest.every((other) => el.contains(other))) return el;
  }
  return null;
}

/**
 * What the area is about: the nearest common parent of what lies wholly inside it (people drag a
 * little past the last card), else the smallest element around the whole area.
 */
export function containerFor(doc: Document, area: Rect, ignore: (el: Element) => boolean): Element {
  const hits = doc.elementsFromPoint(area.x + area.width / 2, area.y + area.height / 2).filter((el) => !ignore(el));
  let outer: Element = doc.body;
  for (let el: Element | null = hits[0] ?? null; el; el = el.parentElement) {
    if (el === doc.documentElement || el === doc.body) break;
    if (contains(el.getBoundingClientRect(), area)) {
      outer = el;
      break;
    }
  }
  const inside = elementsInside(outer, area, ignore);
  const common = inside.length ? commonAncestor(inside) : null;
  return common && common !== doc.body && common !== doc.documentElement ? common : outer;
}

/** The outermost visible elements that lie wholly inside the area, in document order. */
export function elementsInside(container: Element, area: Rect, ignore: (el: Element) => boolean, max = MAX_ELEMENTS_INSIDE): Element[] {
  const found: Element[] = [];
  const queue: Element[] = [...container.children];
  while (queue.length && found.length < max) {
    const el = queue.shift();
    if (!el || ignore(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || !intersects(rect, area)) continue;
    if (contains(area, rect)) found.push(el);
    else queue.push(...el.children);
  }
  return found;
}

export function describeArea(
  doc: Document,
  container: Element,
  componentChain: string[],
  area: Rect,
  options: { wholePage: boolean; ignore: (el: Element) => boolean; scroll: { x: number; y: number } },
): AreaTarget {
  const viewportRect = toRect(area as DOMRectReadOnly);
  const documentRect = { ...viewportRect, x: viewportRect.x + options.scroll.x, y: viewportRect.y + options.scroll.y };
  if (options.wholePage) return { kind: "area", viewportRect, documentRect, elementsInside: [], wholePage: true };
  const inside = elementsInside(container, area, options.ignore);
  const texts = (inside.length ? inside : [container]).map((el) => visibleText(el)).filter((text): text is string => !!text);
  const text = texts.join(" · ").slice(0, LIMITS.label) || undefined;
  return {
    kind: "area",
    viewportRect,
    documentRect,
    elementsInside: inside.map((el) => selectorFor(el).slice(0, LIMITS.selector)),
    container: {
      selector: container === doc.body ? "body" : selectorFor(container),
      componentChain,
      offset: toRect(offsetIn(container.getBoundingClientRect(), area) as DOMRectReadOnly),
    },
    ...(text ? { text } : {}),
  };
}

/** Where an area pin is now: its container's box plus the offset. Null when the container is gone. */
export function locateArea(doc: Document, target: AreaTarget, ignore: (el: Element) => boolean): { el: Element; rect: Rect } | null {
  if (target.wholePage || !target.container) return null;
  let el: Element | null = null;
  try {
    el = [...doc.querySelectorAll(target.container.selector)].find((candidate) => !ignore(candidate)) ?? null;
  } catch {
    return null; // not a valid selector (any more)
  }
  if (!el) return null;
  return { el, rect: fromOffset(el.getBoundingClientRect(), target.container.offset) };
}
