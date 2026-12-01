// Selected text in the page (plan §7.12): Pek builds the range itself, from where a real pointer went
// down and came up (caretPositionFromPoint). It never reads getSelection(): the page can set that.
// Spike S11 (spikes/s11-text-selection) checked this in Chrome under the overlay, over links, with the press cancelled.
import type { PinTarget } from "@pek/shared";
import { LIMITS } from "@pek/shared/limits";
import type { Rect } from "./crop";
import { findQuote, indexAt, quoteAt, rangeFor, textIndex, trimRange, type TextIndex, type TextQuote } from "./text-quote";

type TextTarget = Extract<PinTarget, { kind: "text" }>;

export interface Caret {
  node: Node;
  offset: number;
}

interface CaretDocument {
  caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?(x: number, y: number): Range | null;
}

export function caretAt(doc: Document, x: number, y: number): Caret | null {
  const carets = doc as unknown as CaretDocument; // both are real Chrome APIs; the DOM typings lack the first in some versions
  if (typeof carets.caretPositionFromPoint === "function") {
    const position = carets.caretPositionFromPoint.call(doc, x, y);
    return position ? { node: position.offsetNode, offset: position.offset } : null;
  }
  if (typeof carets.caretRangeFromPoint === "function") {
    const range = carets.caretRangeFromPoint.call(doc, x, y);
    return range ? { node: range.startContainer, offset: range.startOffset } : null;
  }
  return null;
}

export function pointInRects(point: { x: number; y: number }, rects: readonly Rect[], slack = 0): boolean {
  return rects.some((r) => point.x >= r.x - slack && point.x <= r.x + r.width + slack && point.y >= r.y - slack && point.y <= r.y + r.height + slack);
}

function selectable(el: Element | null): boolean {
  if (!el) return false;
  const style = getComputedStyle(el) as CSSStyleDeclaration & { webkitUserSelect?: string };
  return (style.userSelect || style.webkitUserSelect) !== "none";
}

/**
 * The pointer is on a letter of selectable text: a drag from here marks text, not an area. Not just
 * «there is a caret»: Chrome gives one to the right of a line too, and inside `user-select: none` (S11).
 */
export function startsOnText(doc: Document, x: number, y: number): boolean {
  const caret = caretAt(doc, x, y);
  if (!caret || caret.node.nodeType !== 3) return false;
  const text = caret.node as Text;
  if (!selectable(text.parentElement)) return false;
  for (const at of [caret.offset - 1, caret.offset]) {
    if (at < 0 || at >= text.data.length || /\s/.test(text.data[at]!)) continue;
    const glyph = doc.createRange();
    glyph.setStart(text, at);
    glyph.setEnd(text, at + 1);
    if (pointInRects({ x, y }, [...glyph.getClientRects()].map(plain))) return true;
  }
  return false;
}

/**
 * The range between two carets, in document order whichever way the pointer went. Null when one of them is
 * no longer in the page (the page replaced the text mid-drag): there is nothing to select then.
 */
export function rangeBetween(doc: Document, a: Caret, b: Caret): Range | null {
  if (!a.node.isConnected || !b.node.isConnected) return null;
  try {
    const range = doc.createRange();
    range.setStart(a.node, a.offset);
    range.collapse(true);
    const other = doc.createRange();
    other.setStart(b.node, b.offset);
    other.collapse(true);
    if (range.compareBoundaryPoints(Range.START_TO_START, other) <= 0) range.setEnd(b.node, b.offset);
    else {
      range.setStart(b.node, b.offset);
      range.setEnd(a.node, a.offset);
    }
    return range;
  } catch {
    return null; // an offset past the end, or two roots
  }
}

const plain = (r: DOMRectReadOnly): Rect => ({ x: r.x, y: r.y, width: r.width, height: r.height });

/** A highlighter does not need more; a page with thousands of selected lines gets the first ones. */
export const MAX_RECTS = 400;

/**
 * The boxes of the selected letters, viewport coordinates. Text nodes only: Range.getClientRects()
 * also returns the whole box of every element fully inside, which would paint a paragraph's padding.
 */
export function textRects(range: Range): Rect[] {
  const root = range.commonAncestorContainer;
  const doc = root.ownerDocument ?? (root as Document);
  const rects: Rect[] = [];
  const add = (node: Text, start: number, end: number) => {
    if (end <= start || !/\S/.test(node.data.slice(start, end))) return;
    const part = doc.createRange();
    part.setStart(node, start);
    part.setEnd(node, end);
    for (const r of part.getClientRects()) if (r.width > 0 && r.height > 0 && rects.length < MAX_RECTS) rects.push(plain(r));
  };
  if (root.nodeType === 3) {
    add(root as Text, range.startOffset, range.endOffset);
    return rects;
  }
  // From where the range starts, not the top of the holder (often <body>), and only until it ends.
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  walker.currentNode = range.startContainer;
  let node = (range.startContainer.nodeType === 3 ? range.startContainer : walker.nextNode()) as Text | null;
  for (; node && rects.length < MAX_RECTS; node = walker.nextNode() as Text | null) {
    if (!range.intersectsNode(node)) {
      if (range.comparePoint(node, 0) > 0) break; // past the end
      continue; // before the start, inside the start element
    }
    add(node, node === range.startContainer ? range.startOffset : 0, node === range.endContainer ? range.endOffset : node.data.length);
  }
  return rects;
}

export function unionRect(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.width));
  const y1 = Math.max(...rects.map((r) => r.y + r.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The element that holds all of the range: the anchor a text pin is found from, like an area's container. */
export function holderOf(range: Range): Element | null {
  const common = range.commonAncestorContainer;
  return common.nodeType === 1 ? (common as Element) : common.parentElement;
}

/** Where quotes are read and found: the whole page, so the context reaches past the holder's edges. */
function pageOf(holder: Element): Node {
  const body = holder.ownerDocument.body;
  return body && body.contains(holder) ? body : holder;
}

/**
 * What a selection says: its holder, the quote (trimmed, capped at LIMITS.quote) and the range of exactly
 * those words. The prefix and suffix come from the page around it, not just the holder: a price in a list
 * item, or a whole link, would otherwise have no context to tell it from the next one (review 1.12).
 * Null when nothing but whitespace is selected.
 */
export function quoteOf(range: Range): { holder: Element; quote: TextQuote; range: Range } | null {
  const holder = holderOf(range);
  if (!holder) return null;
  const index = textIndex(pageOf(holder));
  const start = indexAt(index, range.startContainer, range.startOffset);
  const end = indexAt(index, range.endContainer, range.endOffset);
  const [from, to] = trimRange(index.text, start, end);
  const quote = quoteAt(index.text, from, to);
  if (!quote) return null;
  const words = rangeFor(index, from, from + quote.exact.length, holder.ownerDocument);
  return words ? { holder, quote, range: words } : null;
}

export function describeText(quote: TextQuote, selector: string, tagName: string, componentChain: string[], rect: Rect): TextTarget {
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    kind: "text",
    exact: quote.exact,
    prefix: quote.prefix,
    suffix: quote.suffix,
    selector,
    tagName: tagName.toLowerCase().slice(0, LIMITS.shortText),
    componentChain,
    rect: { x: round(rect.x), y: round(rect.y), width: round(rect.width), height: round(rect.height) },
  };
}

/**
 * A text pin after a reload: its words on the page, where the prefix and suffix fit best; on a tie, the
 * repetition inside the element that held them. Never «the first hit in the holder» whatever its context:
 * a list that got an item at the top would put the pin on the neighbour's price (review 1.12). Null when the
 * words are gone: the pin goes in the list of pins without an element rather than on the wrong words.
 * `index` is the page's text index, shared by all pins for one DOM version.
 */
export function locateText(doc: Document, target: Pick<TextTarget, "selector" | "exact" | "prefix" | "suffix">, index?: TextIndex): Range | null {
  if (!doc.body) return null;
  let holder: Element | null = null;
  try {
    holder = doc.querySelector(target.selector);
  } catch {
    // no longer a valid selector
  }
  const page = index ?? textIndex(doc.body);
  const inHolder = (start: number) => {
    const node = page.nodes[page.node[start] ?? -1];
    return !!holder && !!node && holder.contains(node);
  };
  const hit = findQuote(page.text, target, inHolder);
  return hit ? rangeFor(page, hit.start, hit.end, doc) : null;
}
