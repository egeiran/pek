// «Gjør som dette» (plan §7.11): what a reference records about an element on any site. The look
// (design styles, a token summary over the subtree, the CSS variables in use) and the address
// (url, selector, text), plus cleaned HTML. Everything here comes from someone else's page: it is
// capped and cleaned here, capped again by the daemon, and fenced for the agent.
import type { BankReferenceCreate, DesignTokens, Typography } from "@pek/shared";
import { LIMITS } from "@pek/shared/limits";
import type { Rect } from "./crop";
import { selectorFor } from "./selector";
import { visibleText } from "./text";

export type ReferenceCapture = Omit<BankReferenceCreate, "imagePngBase64" | "thumbPngBase64" | "filmstripPngBase64" | "note" | "tags" | "items">;
/** One more picture in the same reference (#35): as an element, with shorter HTML and no address of its own. */
export type ReferenceItemCapture = Omit<BankReferenceCreate["items"][number], "imagePngBase64">;

/** Wider than a pin's lazy styles (capture.ts): what makes something look the way it does. Max LIMITS.styles. */
export const REFERENCE_STYLES = [
  "display", "position", "width", "height", "box-sizing", "padding", "margin", "gap",
  "flex-direction", "align-items", "justify-content", "grid-template-columns",
  "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform", "text-align",
  "text-decoration", "color", "background-color", "background-image",
  "border", "border-color", "border-radius", "outline", "box-shadow", "opacity",
  "backdrop-filter", "filter", "transform", "transition", "animation", "cursor",
] as const;

/** Values that say nothing: left out to keep the reference small. */
const DEFAULTS = new Set(["", "none", "normal", "auto", "0px", "rgba(0, 0, 0, 0)", "static", "visible", "start", "stretch", "0s", "1"]);

export function referenceStyles(styles: CSSStyleDeclaration): Record<string, string> {
  const out: Record<string, string> = {};
  for (const property of REFERENCE_STYLES) {
    const value = styles.getPropertyValue(property).trim();
    if (!DEFAULTS.has(value) && !value.startsWith("all 0s")) out[property] = value.slice(0, LIMITS.label);
  }
  return out;
}

/** Most frequent first, capped: a tally that keeps insertion order for ties. */
class Tally {
  private counts = new Map<string, number>();
  add(value: string | undefined, max: number): void {
    const v = value?.trim();
    if (!v || DEFAULTS.has(v) || v === "transparent") return;
    const key = v.slice(0, max);
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
  }
  top(): string[] {
    return [...this.counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, LIMITS.refTokens)
      .map(([value]) => value);
  }
}

/** Token names that are about the look. `--tw-*` are Tailwind's own plumbing, not the site's tokens. */
const TOKEN_NAME = /(color|colour|bg|background|fg|text|font|radius|rounded|shadow|space|spacing|gap|border|accent|primary|secondary|brand|surface|ring|muted|foreground|card|ease|duration)/i;

/**
 * The CSS variables that matter. Chrome lists every inherited one (S10c: hundreds on a Tailwind
 * page), so: look-related names only, the ones the element overrides first, at most LIMITS.refVariables.
 */
export function pickVariables(styles: CSSStyleDeclaration, rootStyles?: CSSStyleDeclaration): Record<string, string> {
  const local: [string, string][] = [];
  const inherited: [string, string][] = [];
  for (let i = 0; i < styles.length; i++) {
    const name = styles.item(i);
    if (!name.startsWith("--") || name.startsWith("--tw-") || name.length > LIMITS.componentName) continue;
    if (!TOKEN_NAME.test(name)) continue;
    const value = styles.getPropertyValue(name).trim();
    if (!value || value.length > 120) continue;
    const entry: [string, string] = [name, value.slice(0, LIMITS.label)];
    if (rootStyles && rootStyles.getPropertyValue(name).trim() !== value) local.push(entry);
    else inherited.push(entry);
  }
  return Object.fromEntries([...local, ...inherited].slice(0, LIMITS.refVariables));
}

/** A summary over the element(s) and up to `max` visible descendants: palette, type, radii, shadows, spacing. */
export function designTokens(root: Element | readonly Element[], styleOf: (el: Element) => CSSStyleDeclaration, max = 200): DesignTokens {
  const colors = new Tally();
  const fonts = new Tally();
  const sizes = new Tally();
  const radii = new Tally();
  const shadows = new Tally();
  const spacing = new Tally();
  const queue: Element[] = Array.isArray(root) ? [...root] : [root as Element];
  let seen = 0;
  while (queue.length && seen < max) {
    const el = queue.shift();
    if (!el) break;
    seen += 1;
    const s = styleOf(el);
    if (s.display === "none" || s.visibility === "hidden") continue;
    colors.add(s.color, LIMITS.shortText);
    colors.add(s.backgroundColor, LIMITS.shortText);
    if (s.borderTopStyle && s.borderTopStyle !== "none" && s.borderTopWidth !== "0px") colors.add(s.borderTopColor, LIMITS.shortText);
    fonts.add(s.fontFamily, LIMITS.label);
    if (el.childNodes.length && [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim())) {
      sizes.add(`${s.fontSize}/${s.lineHeight} ${s.fontWeight}`, LIMITS.shortText);
    }
    radii.add(s.borderRadius, LIMITS.shortText);
    shadows.add(s.boxShadow, LIMITS.label);
    spacing.add(s.padding, LIMITS.shortText);
    if (s.gap && s.gap !== "normal") spacing.add(`gap ${s.gap}`, LIMITS.shortText);
    queue.push(...el.children);
  }
  return {
    colors: colors.top(),
    fonts: fonts.top(),
    fontSizes: sizes.top(),
    radii: radii.top(),
    shadows: shadows.top(),
    spacing: spacing.top(),
    variables: {},
  };
}

const DROP_ELEMENTS =
  'script, style, noscript, iframe, object, embed, template, link, meta, base, frame, frameset, input[type="hidden" i], input[type="password" i]';
const URL_ATTRIBUTES = new Set(["href", "src", "action", "formaction", "xlink:href", "poster", "data", "cite", "background"]);

/** An address without its query and fragment: they carry tokens (`?session=`, `#access_token=`). */
export function addressOnly(value: string): string {
  const cut = value.search(/[?#]/);
  return cut === -1 ? value : value.slice(0, cut);
}

/**
 * The element's HTML as data: no scripts, styles, frames, comments or event handlers; no
 * javascript:/data: URLs; long attributes and text cut; svg paths emptied. And nothing the user
 * typed or the page keeps for itself: no `value`s (React mirrors what was typed into it), no hidden
 * or password fields, no textarea content, no data-* values, no query or fragment on addresses.
 * Cloned into an inert document, so images in the clone do not load and the page's custom elements
 * do not run on it. At most `max` characters.
 */
export function cleanHtml(el: Element, max: number = LIMITS.refHtml): string {
  const inert = el.ownerDocument.implementation.createHTMLDocument("");
  const clone = inert.importNode(el, true) as Element;
  for (const drop of clone.querySelectorAll(DROP_ELEMENTS)) drop.remove();
  for (const area of clone.querySelectorAll("textarea")) area.textContent = "";
  const walker = clone.ownerDocument.createTreeWalker(clone, 0x80 /* SHOW_COMMENT */);
  const comments: Node[] = [];
  while (walker.nextNode()) comments.push(walker.currentNode);
  for (const comment of comments) comment.parentNode?.removeChild(comment);
  for (const node of [clone, ...clone.querySelectorAll("*")]) {
    if (node.tagName.toLowerCase() === "svg") {
      // Paths are long and say nothing the screenshot doesn't: keep the box, drop the drawing.
      node.replaceChildren();
    }
    for (const attr of [...node.attributes]) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "srcset" || name === "nonce" || name === "integrity" || name.startsWith("data-react") || name === "ping" || name === "value") {
        node.removeAttribute(attr.name);
        continue;
      }
      if (name.startsWith("data-")) {
        node.setAttribute(attr.name, "");
        continue;
      }
      if (URL_ATTRIBUTES.has(name)) {
        node.setAttribute(attr.name, /^\s*(javascript|data|vbscript):/i.test(attr.value) ? "…" : addressOnly(attr.value).slice(0, 200));
        continue;
      }
      if (attr.value.length > 200) node.setAttribute(attr.name, `${attr.value.slice(0, 199)}…`);
    }
  }
  const textWalker = clone.ownerDocument.createTreeWalker(clone, 0x4 /* SHOW_TEXT */);
  while (textWalker.nextNode()) {
    const text = textWalker.currentNode;
    const value = (text.textContent ?? "").replace(/\s+/g, " ");
    text.textContent = value.length > 120 ? `${value.slice(0, 119)}…` : value;
  }
  const html = clone.outerHTML;
  return html.length > max ? `${html.slice(0, max - 1)}…` : html;
}

/** «liker luften her #luftig #pris» → note without the tags, and the tags (lowercase, unique, capped). */
export function parseTags(raw: string): { note: string; tags: string[] } {
  const tags: string[] = [];
  const note = raw
    .replace(/(^|\s)#([\p{L}\p{N}_-]{1,30})/gu, (_match, lead: string, tag: string) => {
      const t = tag.toLowerCase();
      if (!tags.includes(t) && tags.length < LIMITS.refTags) tags.push(t);
      return lead;
    })
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, LIMITS.refNote);
  return { note, tags };
}

/** One tag typed in the library (#31), «#Luftig» or «luftig» → «luftig»; null when it is not a tag. */
export function normalizeTag(raw: string): string | null {
  const match = /^#?([\p{L}\p{N}_-]{1,30})$/u.exec(raw.trim());
  return match?.[1] ? match[1].toLowerCase() : null;
}

function pageAddress(win: Window): Pick<ReferenceCapture, "url" | "title"> {
  const title = win.document.title.trim().slice(0, LIMITS.label);
  // Background replaces it with the tab's own address (also without query and fragment).
  return { url: addressOnly(win.location.href).slice(0, LIMITS.url), ...(title ? { title } : {}) };
}

/** A reference to one element. */
export function captureElement(el: Element, win: Window = window, maxHtml: number = LIMITS.refHtml): ReferenceCapture {
  const styles = win.getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const tokens = designTokens(el, (node) => win.getComputedStyle(node));
  tokens.variables = pickVariables(styles, win.getComputedStyle(win.document.documentElement));
  const text = visibleText(el);
  return {
    kind: "element",
    ...pageAddress(win),
    selector: selectorFor(el).slice(0, LIMITS.selector),
    ...(text ? { text } : {}),
    size: { width: Math.round(rect.width), height: Math.round(rect.height) },
    computedStyles: referenceStyles(styles),
    tokens,
    outerHTML: cleanHtml(el, maxHtml),
  };
}

/** Another element in the same reference (#35): its look, without the CSS variables (the first has the page's). */
export function captureItem(el: Element, win: Window = window): ReferenceItemCapture {
  const { selector, text, size, computedStyles, tokens, outerHTML } = captureElement(el, win, LIMITS.refItemHtml);
  return {
    ...(selector ? { selector } : {}),
    ...(text ? { text } : {}),
    ...(size ? { size } : {}),
    ...(computedStyles ? { computedStyles } : {}),
    ...(tokens ? { tokens: { ...tokens, variables: {} } } : {}),
    ...(outerHTML ? { outerHTML } : {}),
  };
}

/**
 * A reference to an area (⌥⇧ + drag): only what lies in the area. The container can be the whole
 * <body> (an area across sections), so its HTML and text are never taken: those of the elements
 * inside are, and the container's own look only when it is not the page itself.
 */
export function captureArea(container: Element, inside: readonly Element[], area: Rect, win: Window = window): ReferenceCapture {
  const doc = win.document;
  const isPage = container === doc.body || container === doc.documentElement;
  const styled = isPage ? inside[0] : container;
  const tokens = designTokens(inside.length ? inside : isPage ? [] : [container], (node) => win.getComputedStyle(node));
  if (styled) tokens.variables = pickVariables(win.getComputedStyle(styled), win.getComputedStyle(doc.documentElement));
  const text = inside
    .map((el) => visibleText(el))
    .filter((t): t is string => !!t)
    .join(" · ")
    .slice(0, LIMITS.shortText);
  let html = "";
  for (const el of inside) {
    if (html.length >= LIMITS.refHtml) break;
    html += cleanHtml(el, LIMITS.refHtml - html.length);
  }
  return {
    kind: "area",
    ...pageAddress(win),
    ...(isPage ? {} : { selector: selectorFor(container).slice(0, LIMITS.selector) }),
    ...(text ? { text } : {}),
    size: { width: Math.round(area.width), height: Math.round(area.height) },
    ...(styled ? { computedStyles: referenceStyles(win.getComputedStyle(styled)) } : {}),
    tokens,
    ...(html ? { outerHTML: html.slice(0, LIMITS.refHtml) } : {}),
  };
}

const TYPOGRAPHY: readonly [keyof Typography, string][] = [
  ["fontFamily", "font-family"],
  ["fontSize", "font-size"],
  ["fontWeight", "font-weight"],
  ["fontStyle", "font-style"],
  ["lineHeight", "line-height"],
  ["letterSpacing", "letter-spacing"],
  ["textTransform", "text-transform"],
  ["color", "color"],
];

/**
 * The type the selected words are set in (plan §7.12). Every value, `normal` included: «typografi som dette»
 * needs the whole set, and `normal` line height or letter spacing is an answer too (the design styles leave
 * defaults out to stay small).
 */
export function typographyOf(el: Element, win: Window = window): Typography {
  const styles = win.getComputedStyle(el);
  const out: Typography = {};
  for (const [key, property] of TYPOGRAPHY) {
    const value = styles.getPropertyValue(property).trim();
    if (value) out[key] = value.slice(0, key === "fontFamily" ? LIMITS.label : LIMITS.shortText);
  }
  return out;
}

/**
 * A reference to selected text: the words (cut), their typography, and where they are. `styled` is the element
 * the words sit in (the first word's parent), `holder` the element around all of them (for the selector).
 */
export function captureText(exact: string, holder: Element, styled: Element, box: Rect, win: Window = window): ReferenceCapture {
  const text = exact.replace(/\s+/g, " ").trim().slice(0, LIMITS.shortText);
  return {
    kind: "text",
    ...pageAddress(win),
    selector: selectorFor(holder).slice(0, LIMITS.selector),
    ...(text ? { text } : {}),
    size: { width: Math.round(box.width), height: Math.round(box.height) },
    typography: typographyOf(styled, win),
    computedStyles: referenceStyles(win.getComputedStyle(styled)),
  };
}
