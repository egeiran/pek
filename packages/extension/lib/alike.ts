// «＋ N like til» (#35, plan §7.13): the elements on the page that are the same thing as the ones picked: the same
// button in every card, the other links in a menu. Read from the DOM alone, and only a suggestion: the user sees
// which they are before taking them. The page decides what matches, so every walk is bounded.

/** How far up a repeated ancestor (a card, a row) is looked for. */
const MAX_DEPTH = 8;
/** At most this many siblings are compared (a long table). */
const MAX_SIBLINGS = 400;
/** At most this many children, classes and elements with the same class are looked at. */
const MAX_CHILDREN = 1000;
const MAX_CLASSES = 40;
const MAX_SAME_CLASS = 2000;

interface Step {
  tag: string;
  /** Which of the siblings with this tag. */
  index: number;
}

/** The same tag, and at least half of the classes in common (a selected tab, a sold-out card differ in a few). */
export function similar(a: Element, b: Element): boolean {
  if (a.tagName !== b.tagName) return false;
  if (a.classList.length === 0 && b.classList.length === 0) return true;
  if (a.classList.length > MAX_CLASSES || b.classList.length > MAX_CLASSES) return false;
  const all = new Set([...a.classList, ...b.classList]);
  let common = 0;
  for (const name of a.classList) if (b.classList.contains(name)) common++;
  return common / all.size >= 0.5;
}

/** Null when it is too far down a long list to look for in others. */
function stepTo(el: Element): Step | null {
  let index = 0;
  let seen = 0;
  for (let prev = el.previousElementSibling; prev; prev = prev.previousElementSibling) {
    if (++seen > MAX_CHILDREN) return null;
    if (prev.tagName === el.tagName) index++;
  }
  return { tag: el.tagName, index };
}

/** The element at the same place in `from`, if it looks like `el`. */
function follow(from: Element, path: readonly Step[], el: Element): Element | null {
  let current = from;
  for (const step of path) {
    let index = 0;
    let next: Element | null = null;
    let seen = 0;
    for (let child = current.firstElementChild; child && ++seen <= MAX_CHILDREN + 1; child = child.nextElementSibling) {
      if (child.tagName !== step.tag || index++ !== step.index) continue;
      next = child;
      break;
    }
    if (!next) return null;
    current = next;
  }
  return similar(current, el) ? current : null;
}

/** The siblings of `el`, those after it first: what the user sees next comes before what is above. */
function siblingsOf(el: Element): Element[] {
  const found: Element[] = [];
  for (let next = el.nextElementSibling; next && found.length < MAX_SIBLINGS; next = next.nextElementSibling) found.push(next);
  for (let prev = el.previousElementSibling; prev && found.length < MAX_SIBLINGS; prev = prev.previousElementSibling) found.push(prev);
  return found;
}

/** Everything that is the same thing as `el`, without `el`: nearest repetition first, else the same classes anywhere. */
function others(el: Element): Element[] {
  const doc = el.ownerDocument;
  const path: Step[] = [];
  let repeated = el;
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const parent: Element | null = repeated.parentElement;
    if (!parent || repeated === doc.body || repeated === doc.documentElement) break;
    const found = siblingsOf(repeated)
      .filter((sibling) => similar(sibling, repeated))
      .flatMap((sibling) => follow(sibling, path, el) ?? []);
    if (found.length > 0) return found;
    const step = stepTo(repeated);
    if (!step) break;
    path.unshift(step);
    repeated = parent;
  }
  // No card or row around it: the same element elsewhere («Bestill» in the hero and at the bottom).
  const classes = el.getAttribute("class")?.trim();
  if (!classes) return [];
  const same: Element[] = [];
  let seen = 0;
  for (const candidate of doc.getElementsByClassName(classes)) {
    if (same.length >= MAX_SIBLINGS || ++seen > MAX_SAME_CLASS) break;
    if (candidate !== el && candidate.tagName === el.tagName && candidate.classList.length === el.classList.length) same.push(candidate);
  }
  return same;
}

export interface AlikeOptions {
  /** Pek's own host, and anything else that is not the page's. */
  ignore: (el: Element) => boolean;
  /** Shown on the page right now (it has a box). */
  visible: (el: Element) => boolean;
  /** How many to offer at most: what there is room for. */
  max: number;
}

/**
 * What to offer next to `picked` (in the order they were picked): nothing when they are not the same thing, or when
 * none is left. Never an element inside or around one that is picked.
 */
export function alike(picked: readonly Element[], { ignore, visible, max }: AlikeOptions): Element[] {
  const [first, ...rest] = picked;
  if (!first?.isConnected || max <= 0) return [];
  const candidates = others(first);
  if (rest.some((el) => !candidates.includes(el))) return [];
  const taken = new Set(picked);
  const offer: Element[] = [];
  for (const el of candidates) {
    if (offer.length >= max) break;
    if (taken.has(el) || ignore(el) || picked.some((other) => other.contains(el) || el.contains(other)) || !visible(el)) continue;
    offer.push(el);
  }
  return offer;
}
