// Selected text (plan §7.12): what a text pin remembers, and how it finds the words again after a reload.
// The model is W3C Web Annotation's TextQuoteSelector: the exact words, plus a little text before and after
// to tell repeated words apart. One whitespace model everywhere: runs of whitespace (and the edges of block
// elements) count as one space. String/offset logic only, so it is tested without layout.
import { LIMITS } from "@pek/shared/limits";

export interface TextQuote {
  exact: string;
  prefix: string;
  suffix: string;
}

/** Characters of context on each side. More than a few words rarely helps; the limit is LIMITS.quoteContext. */
export const QUOTE_CONTEXT = 32;

const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "TEXTAREA", "SELECT", "OPTION"]);
/**
 * Their edges separate words even without whitespace in the markup: `<p>a</p><p>b</p>` reads «a b». So does
 * any element the page lays out as a block (a flex or grid item is blockified: a price and a button side by
 * side), read from its computed display; the tags are for when there is none.
 */
const BLOCKS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BR", "DD", "DIV", "DL", "DT", "FIELDSET", "FIGCAPTION", "FIGURE",
  "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE",
  "SECTION", "TABLE", "TD", "TH", "TR", "UL",
]);

/**
 * The text under `root` in the whitespace model, and where each character came from. `node[i]` is an
 * index into `nodes`, `offset[i]` the character's offset in that text node; a space that stands for a
 * block edge has node -1.
 */
export interface TextIndex {
  text: string;
  nodes: Text[];
  node: number[];
  offset: number[];
}

const isSpace = (char: string) => /\s/.test(char);

/**
 * Not rendered at all (display: none, `hidden`): nothing under it is on the screen. The computed display, not
 * checkVisibility(): that is false for `display: contents` too (no box of its own), and its children are shown
 * (Astro islands, Tailwind's `contents`, `<slot>`; review 1.12).
 */
function notRendered(el: Element, display: string | undefined): boolean {
  if ((el as HTMLElement).hidden === true) return true; // Chrome's UA style; asked directly, so it holds everywhere
  return display === "none";
}

/** A box of its own on a line of its own: not inline (text, inline-block) and not `contents` (no box). */
function blockLike(name: string, display: string | undefined): boolean {
  if (BLOCKS.has(name)) return true;
  return !!display && !display.startsWith("inline") && display !== "contents";
}

/** Rendered but invisible. Inherited, so the text's own parent says it, under `display: contents` too. */
function invisible(el: Element): boolean {
  const visibility = el.ownerDocument.defaultView?.getComputedStyle(el).visibility;
  return visibility === "hidden" || visibility === "collapse";
}

/**
 * Only text the user can see: hidden text (display: none, `hidden`, visibility: hidden) is left out, so a page
 * cannot slip words into a quote that the user never saw highlighted (review 1.12). As innerText does for an
 * element pin.
 */
export function textIndex(root: Node): TextIndex {
  const shown = new Map<Element, boolean>();
  const visibleParent = (text: Text): boolean => {
    const parent = text.parentElement;
    if (!parent) return true;
    let known = shown.get(parent);
    if (known === undefined) shown.set(parent, (known = !invisible(parent)));
    return known;
  };
  const nodes: Text[] = [];
  const node: number[] = [];
  const offset: number[] = [];
  let text = "";
  let space = true; // collapse leading whitespace; set after a space so the next run is dropped
  let pendingBlock = false;

  const push = (char: string, n: number, o: number) => {
    text += char;
    node.push(n);
    offset.push(o);
  };
  const visit = (current: Node) => {
    if (current.nodeType === 3) {
      if (!visibleParent(current as Text)) return;
      const data = (current as Text).data;
      const n = nodes.length;
      nodes.push(current as Text);
      for (let i = 0; i < data.length; i += 1) {
        const char = data[i]!;
        if (isSpace(char)) {
          if (!space) push(" ", n, i);
          space = true;
          continue;
        }
        if (pendingBlock && !space) push(" ", -1, -1);
        pendingBlock = false;
        space = false;
        push(char, n, i);
      }
      return;
    }
    if (current.nodeType !== 1 && current.nodeType !== 11 && current.nodeType !== 9) return;
    const name = (current as Element).tagName;
    const display = name ? (current as Element).ownerDocument.defaultView?.getComputedStyle(current as Element).display : undefined;
    if (name && (SKIP.has(name) || notRendered(current as Element, display))) return;
    const block = name ? blockLike(name, display) : false;
    if (block) pendingBlock = true;
    for (let child = current.firstChild; child; child = child.nextSibling) visit(child);
    if (block) pendingBlock = true;
  };
  visit(root);
  return { text, nodes, node, offset };
}

/** The first character at or after a DOM boundary point, as an index into `index.text`. */
export function indexAt(index: TextIndex, container: Node, offset: number): number {
  if (container.nodeType === 3) {
    const n = index.nodes.indexOf(container as Text);
    if (n >= 0) {
      for (let i = 0; i < index.node.length; i += 1) {
        if (index.node[i] === n && index.offset[i]! >= offset) return i;
        if (index.node[i]! > n) return i;
      }
      return index.text.length;
    }
  }
  // An element boundary (or a text node we skipped): the first indexed node at or after it.
  const child = container.nodeType === 3 ? null : container.childNodes[offset] ?? null;
  const following = (from: Node, n: Node) => Boolean(from.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
  const atOrAfter = (n: Text): boolean =>
    child ? child === n || child.contains(n) || following(child, n) : !container.contains(n) && following(container, n);
  let lo = 0;
  let hi = index.nodes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (atOrAfter(index.nodes[mid]!)) hi = mid;
    else lo = mid + 1;
  }
  if (lo >= index.nodes.length) return index.text.length;
  const first = index.node.indexOf(lo);
  if (first >= 0) return first;
  // That node had only whitespace: the next character that comes from a later node.
  const later = index.node.findIndex((n) => n > lo);
  return later >= 0 ? later : index.text.length;
}

/** Without whitespace at either edge: a selection never starts or ends on a space. */
export function trimRange(text: string, start: number, end: number): [number, number] {
  let s = Math.max(0, start);
  let e = Math.min(text.length, end);
  while (s < e && isSpace(text[s]!)) s += 1;
  while (e > s && isSpace(text[e - 1]!)) e -= 1;
  return [s, e];
}

/** The quote for `text[start, end)`, trimmed and capped (LIMITS.quote), with its context. Null when empty. */
export function quoteAt(text: string, start: number, end: number, context = QUOTE_CONTEXT): TextQuote | null {
  const [s, trimmedEnd] = trimRange(text, start, end);
  let e = Math.min(trimmedEnd, s + LIMITS.quote);
  while (e > s && isSpace(text[e - 1]!)) e -= 1; // the cap can land on a space
  if (e <= s) return null;
  const width = Math.min(context, LIMITS.quoteContext);
  return { exact: text.slice(s, e), prefix: text.slice(Math.max(0, s - width), s), suffix: text.slice(e, e + width) };
}

const collapse = (value: string) => value.replace(/\s+/g, " ");

/** How many characters `a` and `b` share at the end. */
function sharedEnd(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
  return n;
}

function sharedStart(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n += 1;
  return n;
}

/** Enough to tell apart the repetitions on any real page; a page that repeats a word more, gets the first. */
const MAX_CANDIDATES = 1000;

/**
 * Where the quote is in `text`: every occurrence of `exact`, scored by how much of the prefix and suffix
 * still surround it. The best wins; on a tie, one that `prefer` likes (the element that held the words),
 * else the first. Null when the words are gone.
 */
export function findQuote(text: string, quote: TextQuote, prefer?: (start: number) => boolean): { start: number; end: number } | null {
  const exact = collapse(quote.exact).trim();
  if (!exact) return null;
  const prefix = collapse(quote.prefix);
  const suffix = collapse(quote.suffix);
  let best: { start: number; score: number; preferred: boolean } | null = null;
  let from = 0;
  for (let seen = 0; seen < MAX_CANDIDATES; seen += 1) {
    const at = text.indexOf(exact, from);
    if (at < 0) break;
    const score = sharedEnd(text.slice(Math.max(0, at - prefix.length), at), prefix) + sharedStart(text.slice(at + exact.length, at + exact.length + suffix.length), suffix);
    if (!best || score > best.score) best = { start: at, score, preferred: prefer?.(at) ?? false };
    else if (score === best.score && !best.preferred && prefer?.(at)) best = { start: at, score, preferred: true };
    from = at + 1;
  }
  return best ? { start: best.start, end: best.start + exact.length } : null;
}

/** The DOM range for `text[start, end)` in the index, or null if it is empty or only a block edge. */
export function rangeFor(index: TextIndex, start: number, end: number, doc: Document = document): Range | null {
  const [s, e] = trimRange(index.text, start, end);
  if (e <= s) return null;
  const first = index.node[s]!;
  const last = index.node[e - 1]!;
  if (first < 0 || last < 0) return null; // cannot happen after trimming; a block edge is a space
  const range = doc.createRange();
  range.setStart(index.nodes[first]!, index.offset[s]!);
  range.setEnd(index.nodes[last]!, index.offset[e - 1]! + 1);
  return range;
}
