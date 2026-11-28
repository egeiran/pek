// Find a pin's element again after reload/HMR (plan §7.4).
import { visibleText } from "./text";

export interface AnchorTarget {
  selector: string;
  tagName: string;
  text?: string;
}

/**
 * 1. The selector, if what it finds still has the same text.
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
  if (bySelector && (!target.text || visibleText(bySelector) === target.text)) return bySelector;
  if (!target.text) return null;
  for (const candidate of doc.getElementsByTagName(target.tagName)) {
    if (ignore?.(candidate)) continue;
    if (visibleText(candidate) === target.text) return candidate;
  }
  return null;
}
