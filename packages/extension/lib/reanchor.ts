// Find a pin's element again after reload/HMR (plan §7.4).
import { visibleText } from "./text";

export interface AnchorTarget {
  selector: string;
  tagName: string;
  text?: string;
}

/**
 * A selector that names the element itself (its own id or data-testid) and has no position in it: it finds
 * the same element whatever text it shows now, so rotating or counting text keeps its pin (#8). Only when
 * the anchor is on the element, not an ancestor: `[data-testid="card"] button.rounded-lg` matches by tag and
 * class, and a new button before it would take the pin (review 1.12). A position is not stable either: when
 * a link disappears, the next one slides into its place.
 */
export function stableSelector(selector: string): boolean {
  const unquoted = selector.replace(/"(?:\\.|[^"\\])*"/g, '""'); // a test id's own text is not syntax
  if (unquoted.includes(":nth-")) return false;
  const last = unquoted.split(/[\s>+~]+/).filter(Boolean).at(-1) ?? "";
  return /^(#-?[A-Za-z_]|\[data-testid=)/.test(last);
}

/**
 * 1. The selector, if what it finds still has the same text, or the selector is stable (#8).
 * 2. Otherwise an element with the same tag and text (classes often change when the agent fixes the pin).
 * 3. Otherwise null: the pin goes in the "loose pins" list instead of being placed wrong.
 */
export function reanchor(doc: Document, target: AnchorTarget, ignore?: (el: Element) => boolean): Element | null {
  let bySelector: Element | null = null;
  try {
    bySelector = doc.querySelector(target.selector);
  } catch {
    // selector no longer valid
  }
  if (bySelector && (!target.text || stableSelector(target.selector) || visibleText(bySelector) === target.text)) return bySelector;
  if (!target.text) return null;
  for (const candidate of doc.getElementsByTagName(target.tagName)) {
    if (ignore?.(candidate)) continue;
    if (visibleText(candidate) === target.text) return candidate;
  }
  return null;
}
