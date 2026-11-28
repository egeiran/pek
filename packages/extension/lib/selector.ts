// Stable CSS selector for an element (plan §7.2): id → data-testid → classes → nth-of-type.
// Prefers short selectors the agent can also grep for, e.g. `button.px-4`.

import { LIMITS } from "@pek/shared/limits";

const SAFE_IDENT = /^-?[A-Za-z_][A-Za-z0-9_-]*$/;
const MAX_CLASSES = 2;
/** Longer ids and test ids are data, not names: skip them (the page controls them). */
const MAX_ANCHOR = 100;

function escapeAttr(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** Generated ids (React useId ":r1:", "radix-123", "ember1234") are not stable across reloads. */
function usableId(id: string): boolean {
  return id.length <= MAX_ANCHOR && SAFE_IDENT.test(id) && !/\d{3,}/.test(id);
}

function isUnique(doc: Document, selector: string, el: Element): boolean {
  try {
    const matches = doc.querySelectorAll(selector);
    return matches.length === 1 && matches[0] === el;
  } catch {
    return false;
  }
}

function anchorOf(doc: Document, el: Element): string | null {
  if (el.id && usableId(el.id)) {
    const selector = `#${el.id}`;
    if (isUnique(doc, selector, el)) return selector;
  }
  const testId = el.getAttribute("data-testid");
  if (testId && testId.length <= MAX_ANCHOR) {
    const selector = `[data-testid="${escapeAttr(testId)}"]`;
    if (isUnique(doc, selector, el)) return selector;
  }
  return null;
}

/** tag + up to two classes that need no escaping (skips Tailwind variants like `hover:bg-x`). */
function segmentOf(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const classes = [...el.classList].filter((name) => name.length <= MAX_ANCHOR && SAFE_IDENT.test(name)).slice(0, MAX_CLASSES);
  return tag + classes.map((name) => `.${name}`).join("");
}

function withPosition(el: Element, segment: string): string {
  const parent = el.parentElement;
  if (!parent) return segment;
  const sameTag = [...parent.children].filter((child) => child.tagName === el.tagName);
  return sameTag.length > 1 ? `${segment}:nth-of-type(${sameTag.indexOf(el) + 1})` : segment;
}

export function selectorFor(el: Element): string {
  const doc = el.ownerDocument;
  const anchor = anchorOf(doc, el);
  if (anchor) return anchor;

  const own = segmentOf(el);
  if (isUnique(doc, own, el)) return own;

  // Nearest ancestor with an id/test id: `[data-testid="product-kenya"] button.rounded-lg`.
  for (let parent = el.parentElement; parent && parent !== doc.documentElement; parent = parent.parentElement) {
    const parentAnchor = anchorOf(doc, parent);
    if (!parentAnchor) continue;
    const scoped = `${parentAnchor} ${own}`;
    if (isUnique(doc, scoped, el)) return scoped;
    break;
  }

  // Exact child path, positioned where siblings share a tag, until it is unique.
  const parts = [withPosition(el, own)];
  for (let current = el.parentElement; current && current !== doc.documentElement; current = current.parentElement) {
    const candidate = parts.join(" > ");
    if (isUnique(doc, candidate, el)) return fit(parts);
    const currentAnchor = anchorOf(doc, current);
    if (currentAnchor) {
      parts.unshift(currentAnchor);
      break;
    }
    parts.unshift(withPosition(current, segmentOf(current)));
  }
  return fit(parts);
}

/** A very deep path: keep the innermost parts that fit (not unique, but re-anchoring also uses text). */
function fit(parts: string[]): string {
  const kept = [...parts];
  while (kept.length > 1 && kept.join(" > ").length > LIMITS.selector) kept.shift();
  return kept.join(" > ").slice(0, LIMITS.selector);
}
