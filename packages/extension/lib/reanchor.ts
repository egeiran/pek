// Find a pin's element again after reload/HMR (plan §7.4).
import { visibleText } from "./text";

export interface AnchorTarget {
  selector: string;
  tagName: string;
  text?: string;
}

/**
 * A selector that names the element (an id or a data-testid, plus classes) and has no position in it:
 * it finds the same element whatever text it shows now, so rotating or counting text keeps its pin (#8).
 * A position (`:nth-of-type`) is not stable: when a link disappears, the next one slides into its place.
 */
export function stableSelector(selector: string): boolean {
  const unquoted = selector.replace(/"(?:\\.|[^"\\])*"/g, '""'); // a test id's own text is not syntax
  return /(^|[\s>])(#-?[A-Za-z_]|\[data-testid=)/.test(unquoted) && !unquoted.includes(":nth-");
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
