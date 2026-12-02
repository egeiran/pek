// What a pin records about the element and the page (plan §7.2). DOM-dependent but small.
import type { PinLazy, PinPage, PinTarget } from "@pek/shared";
import { LIMITS } from "@pek/shared/limits";
import type { Rect } from "./crop";
import { visibleText } from "./text";

type ElementTarget = Extract<PinTarget, { kind: "element" }>;

export function toRect(rect: DOMRectReadOnly): Rect {
  const round = (n: number) => Math.round(n * 10) / 10;
  return { x: round(rect.x), y: round(rect.y), width: round(rect.width), height: round(rect.height) };
}

export function describeTarget(el: Element, selector: string, componentChain: string[], rect: DOMRectReadOnly): ElementTarget {
  const role = el.getAttribute("role");
  const ariaLabel = el.getAttribute("aria-label");
  return {
    kind: "element",
    selector,
    tagName: el.tagName.toLowerCase().slice(0, LIMITS.shortText),
    text: visibleText(el),
    classes: [...el.classList].slice(0, LIMITS.classes).map((name) => name.slice(0, LIMITS.shortText)),
    ...(role ? { role: role.slice(0, LIMITS.shortText) } : {}),
    ...(ariaLabel ? { ariaLabel: ariaLabel.slice(0, LIMITS.label) } : {}),
    componentChain,
    rect: toRect(rect),
  };
}

/** Another element in the same pin (#35): as the first, with fewer and shorter classes. */
export function describeMore(el: Element, selector: string, componentChain: string[], rect: DOMRectReadOnly): ElementTarget {
  const target = describeTarget(el, selector, componentChain, rect);
  return { ...target, classes: target.classes.slice(0, LIMITS.moreClasses).map((name) => name.slice(0, LIMITS.moreClass)) };
}

export function describePage(win: Window = window): PinPage {
  return {
    url: win.location.href.slice(0, LIMITS.url),
    origin: win.location.origin,
    route: win.location.pathname.slice(0, LIMITS.url),
    title: win.document.title.slice(0, LIMITS.label) || undefined,
    viewport: { width: win.innerWidth, height: win.innerHeight, dpr: win.devicePixelRatio },
    colorScheme: win.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light",
  };
}

const STYLE_PROPERTIES = [
  "display", "position", "width", "height", "margin", "padding", "gap",
  "font-family", "font-size", "font-weight", "line-height", "color",
  "background-color", "border", "border-radius", "box-shadow", "opacity",
];

/** Cheap extras the agent only gets via get_pin (plan §7.2 «lazy»). Console errors: M2. */
export function lazyDetails(el: Element): Omit<PinLazy, "hasScreenshot"> {
  const styles = getComputedStyle(el);
  const computedStyles: Record<string, string> = {};
  for (const property of STYLE_PROPERTIES) {
    const value = styles.getPropertyValue(property);
    if (value) computedStyles[property] = value.slice(0, LIMITS.label);
  }
  return { computedStyles, outerHTML: el.outerHTML.slice(0, 2048) };
}
