// Inline text editing (plan §7.7): where does a piece of visible text live in the source?
// Read-only. Files are parsed with @babel/parser. Direct editing is allowed in exactly one place,
// chosen so that "this is only shown text" holds by construction:
//
//   JSX text that is the only meaningful child of a plain HTML element from a fixed allowlist
//   (<h1>, <p>, <button> …), inside a component, in a client-side source file.
//
// Everything else — JS strings, templates, attributes, children of components (<Link>, <Script>,
// <Trans> …), data objects — is never edited: three reviews showed that whether such a string is
// only shown text depends on where the value flows, which syntax cannot tell. Those edits become
// a pin, with the likely file:line when the text was found.
//
// Renaming such a text changes only that text: other strings with the same words (a tab id, a
// comparison, a cookie name) are separate values and stay as they are.
import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";

/** The only context Pek writes itself. */
export type TextContext = "jsx-text";

export interface TextMatch {
  /** Relative to the repo. */
  file: string;
  /** The range to replace (the text without surrounding whitespace). */
  start: number;
  end: number;
  /** Where the JSXText node starts, to find it again after a write. */
  nodeStart: number;
  line: number;
  context: TextContext;
  /** The innermost component (by declaration) that contains the node. */
  owner: string | null;
}

/** Where the text was seen but is not editable (for the pin: «står trolig i …»). */
export interface Sighting {
  file: string;
  line: number;
}

export type MatchResult =
  | { kind: "unique"; match: TextMatch; candidates: TextMatch[]; sightings: Sighting[] }
  | { kind: "ambiguous"; candidates: TextMatch[]; sightings: Sighting[] }
  | { kind: "none"; candidates: []; sightings: Sighting[] };

export const PARSED_EXTENSIONS = new Set([".tsx", ".jsx", ".ts", ".js", ".mjs"]);
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TEXT = 500;
/** PascalCase with a lower-case letter: `HeroPreview`, not `GET`, `ROOT` or `FEATURES`. */
const COMPONENT_NAME = /^[A-Z][A-Za-z0-9_$]*[a-z][A-Za-z0-9_$]*$/;

/**
 * Plain HTML elements whose text children are just text. Exact names, an allowlist on purpose:
 * no option/textarea (their text is a form value), title, script, style, code, pre, or anything
 * capitalised (components decide themselves what children mean).
 */
export const EDITABLE_TAGS: ReadonlySet<string> = new Set([
  "h1", "h2", "h3", "h4", "h5", "h6", "p", "span", "div", "a", "button", "li", "label", "legend",
  "strong", "em", "b", "i", "u", "small", "mark", "sup", "sub", "s", "del", "ins", "abbr", "time",
  "blockquote", "q", "cite", "figcaption", "caption", "th", "td", "dt", "dd", "summary",
]);

/**
 * Link components from routers that render their children straight into an <a>. Identified by
 * where they are imported from (a local component called Link proves nothing).
 */
const LINK_IMPORTS: Record<string, ReadonlySet<string>> = {
  "next/link": new Set(["default"]),
  "react-router-dom": new Set(["Link", "NavLink"]),
  "react-router": new Set(["Link", "NavLink"]),
  "@remix-run/react": new Set(["Link", "NavLink"]),
};

/** Local names in this file that are one of LINK_IMPORTS. */
function linkComponents(program: AstNode): Set<string> {
  const names = new Set<string>();
  for (const statement of (program.body as AstNode[] | undefined) ?? []) {
    if (statement.type !== "ImportDeclaration" || statement.importKind === "type") continue;
    const allowed = LINK_IMPORTS[String((statement.source as AstNode).value)];
    if (!allowed) continue;
    for (const spec of (statement.specifiers as AstNode[]) ?? []) {
      const local = String((spec.local as AstNode).name);
      const imported = spec.type === "ImportDefaultSpecifier" ? "default" : spec.type === "ImportSpecifier" ? String((spec.imported as AstNode).name ?? (spec.imported as AstNode).value) : "";
      if (allowed.has(imported)) names.add(local);
    }
  }
  return names;
}

/** Server-side code is never edited from the browser. */
const SERVER_FILE = /(^|\/)(middleware|instrumentation)\.[jt]sx?$|(^|\/)route\.[jt]sx?$|(^|\/)pages\/api\/|(^|\/)app\/api\/|\.server\.[jt]sx?$/;
const SERVER_SOURCE = /["']use server["']|["'](node:)?child_process["']|["']server-only["']/;

// ---- parsing ----

/** The minimal shape of a Babel node we use. */
export interface AstNode {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

type BabelParser = typeof import("@babel/parser");
let babel: BabelParser | undefined;
export async function loadParser(): Promise<BabelParser> {
  babel ??= await import("@babel/parser");
  return babel;
}

/** Parse a source file the way its extension says; null when Babel gives up entirely. */
export function parseFile(parser: BabelParser, file: string, source: string): { program: AstNode; errors: number } | null {
  const ext = extname(file);
  const plugins: ("jsx" | "typescript")[] = ext === ".ts" ? ["typescript"] : ext === ".tsx" ? ["jsx", "typescript"] : ["jsx"];
  try {
    const ast = parser.parse(source, { sourceType: "unambiguous", plugins, errorRecovery: true, allowReturnOutsideFunction: true });
    return { program: ast.program as unknown as AstNode, errors: ast.errors?.length ?? 0 };
  } catch {
    return null;
  }
}

const isNode = (value: unknown): value is AstNode =>
  typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";

const SKIP_KEYS = new Set(["loc", "extra", "leadingComments", "trailingComments", "innerComments"]);

/** Depth-first walk with the parent chain; skips location and comment bookkeeping. */
export function walk(node: AstNode, visit: (node: AstNode, parents: AstNode[]) => void, parents: AstNode[] = []): void {
  visit(node, parents);
  const next = [...parents, node];
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue;
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) if (isNode(child)) walk(child, visit, next);
    } else if (isNode(value)) {
      walk(value, visit, next);
    }
  }
}

const jsxInside = new WeakMap<AstNode, boolean>();
function containsJsx(node: AstNode): boolean {
  let found = jsxInside.get(node);
  if (found === undefined) {
    let any = false;
    walk(node, (n) => {
      if (n.type === "JSXElement" || n.type === "JSXFragment") any = true;
    });
    found = any;
    jsxInside.set(node, found);
  }
  return found;
}

/** A component: a PascalCase function/class, or a const bound to a function or memo(…)/forwardRef(…), that renders JSX. */
function componentName(node: AstNode): string | null {
  let name: unknown;
  if (node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") name = (node.id as AstNode | null | undefined)?.name;
  else if (node.type === "VariableDeclarator") {
    const init = node.init as AstNode | null | undefined;
    if (init && /Function|Arrow|Call/.test(init.type)) name = (node.id as AstNode | undefined)?.name;
  }
  return typeof name === "string" && COMPONENT_NAME.test(name) && containsJsx(node) ? name : null;
}

function owner(parents: AstNode[]): string | null {
  for (let i = parents.length - 1; i >= 0; i--) {
    const parent = parents[i];
    const name = parent ? componentName(parent) : null;
    if (name) return name;
  }
  return null;
}

/**
 * Icon fonts write the icon's id as text (`<span className="material-symbols-outlined">delete</span>`),
 * and icons are usually aria-hidden: their "text" is not something people read.
 */
function looksLikeIcon(element: AstNode): boolean {
  const attributes = ((element.openingElement as AstNode | undefined)?.attributes as AstNode[] | undefined) ?? [];
  return attributes.some((attr) => {
    if (attr.type !== "JSXAttribute") return true; // {...spread}: unknown props, be careful
    const name = (attr.name as AstNode | undefined)?.name;
    const value = attr.value as AstNode | null | undefined;
    const literal = value?.type === "StringLiteral" ? String(value.value) : null;
    if (name === "aria-hidden") return true;
    return (name === "className" || name === "class") && literal !== null && /icon|symbol/i.test(literal);
  });
}

function elementName(element: AstNode | undefined): string | null {
  const name = (element?.openingElement as AstNode | undefined)?.name as AstNode | undefined;
  return name?.type === "JSXIdentifier" ? String(name.name) : null;
}

/** React's JSX whitespace rule: trim each line (not the outer edges of the first/last), drop empty lines, join with spaces. */
export function jsxTextValue(value: string): string {
  const lines = value.split(/\r\n|\r|\n/);
  const kept: string[] = [];
  lines.forEach((line, i) => {
    let part = line.replace(/\t/g, " ");
    if (i > 0) part = part.replace(/^ +/, "");
    if (i < lines.length - 1) part = part.replace(/ +$/, "");
    if (part) kept.push(part);
  });
  return kept.join(" ");
}

/** Whitespace-collapsed, trimmed: how the page's textContent compares with a source value. */
export const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

export interface TextNode {
  context: TextContext;
  /** The value the page shows. */
  value: string;
  start: number;
  end: number;
  nodeStart: number;
  owner: string | null;
}

/** Where else the file has the words, for the pin's «står trolig i …». */
export interface Mentions {
  /** Positions of non-editable occurrences (strings, templates, names, other JSX text), by normalized value. */
  at: Map<string, number[]>;
}

/** The editable text nodes of a parsed file. With `mentions`, also everything else that could collide. */
export function textNodes(program: AstNode, source: string, mentions?: Mentions): TextNode[] {
  const out: TextNode[] = [];
  const links = linkComponents(program);
  const mention = (value: string, start: number) => {
    if (!mentions) return;
    const key = normalize(value);
    if (!key) return;
    const list = mentions.at.get(key) ?? [];
    list.push(start);
    mentions.at.set(key, list);
  };
  walk(program, (node, parents) => {
    const parent = parents[parents.length - 1];
    switch (node.type) {
      case "JSXText": {
        const value = jsxTextValue(String(node.value));
        if (!value) return;
        const tag = parent?.type === "JSXElement" ? elementName(parent) : null;
        const siblings = parent?.type === "JSXElement" ? (parent.children as AstNode[]).filter((c) => !(c.type === "JSXText" && !String(c.value).trim())) : [];
        const plainElement = tag !== null && (EDITABLE_TAGS.has(tag) || links.has(tag));
        const editable = plainElement && siblings.length === 1 && !looksLikeIcon(parent as AstNode);
        if (!editable) {
          mention(value, node.start);
          return;
        }
        const raw = source.slice(node.start, node.end);
        const lead = raw.length - raw.trimStart().length;
        const trail = raw.length - raw.trimEnd().length;
        out.push({ context: "jsx-text", value, start: node.start + lead, end: node.end - trail, nodeStart: node.start, owner: owner(parents) });
        return;
      }
      case "StringLiteral":
        mention(String(node.value), node.start);
        return;
      case "TemplateElement": {
        const cooked = (node.value as { cooked?: string | null } | undefined)?.cooked;
        if (typeof cooked === "string") mention(cooked, node.start);
        return;
      }
      case "Identifier":
        mention(String(node.name), node.start);
        return;
      case "JSXIdentifier":
        // Element names (<Link>, <Hero>) are not values; attribute and member names are.
        if (parent?.type !== "JSXOpeningElement" && parent?.type !== "JSXClosingElement") mention(String(node.name), node.start);
        return;
    }
  });
  return out;
}

/** Components declared in a parsed file. */
function declaredComponents(program: AstNode): Set<string> {
  const names = new Set<string>();
  walk(program, (node) => {
    const name = componentName(node);
    if (name) names.add(name);
  });
  return names;
}

// ---- files ----

/** Tracked and untracked-but-not-ignored source files under `scope` (a folder in the repo). */
export async function sourceFiles(repo: string, scope = repo): Promise<string[]> {
  const real = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  };
  const prefix = relative(real(repo), real(scope));
  if (prefix.startsWith("..")) return [];
  const out = await new Promise<string>((resolve, reject) =>
    execFile(
      "git",
      ["-C", repo, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", prefix || "."],
      { maxBuffer: 64 * 1024 * 1024, timeout: 10_000 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    ),
  );
  return [...new Set(out.split("\0").filter((f) => f && PARSED_EXTENSIONS.has(extname(f))))]
    .filter((f) => !f.split("/").some((part) => part === "node_modules" || part === "public" || part === "dist" || part === "build" || part.startsWith(".")))
    .filter((f) => !/\.min\.js$|service-worker|(^|\/)sw\.js$|\.d\.ts$/.test(f));
}

/** A regular file (no symlink, FIFO, device), not too big, valid UTF-8 (BOM kept); else null. */
export async function readSource(path: string): Promise<string | null> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > MAX_FILE_BYTES) return null;
    const bytes = await readFile(path);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null; // unreadable, or not UTF-8: never rewrite it
  }
}

// ---- search ----

const lineAt = (source: string, index: number) => source.slice(0, index).split("\n").length;

export async function findTextInSource(options: {
  repo: string;
  /** Where the dev server runs (a monorepo app); defaults to the repo. */
  scope?: string;
  text: string;
  componentChain?: readonly string[];
  files?: string[];
}): Promise<MatchResult> {
  const wanted = normalize(options.text);
  if (!wanted || wanted.length > MAX_TEXT) return { kind: "none", candidates: [], sightings: [] };
  // Page-controlled names: identifiers only; anything else could steer the match.
  const chain = (options.componentChain ?? []).filter((name) => COMPONENT_NAME.test(name));
  const parser = await loadParser();
  const files = options.files ?? (await sourceFiles(options.repo, options.scope));
  // Prefilter before parsing: the longest plain word of the text must be in the file somewhere.
  const word = wanted
    .split(" ")
    .filter((w) => /^[\p{L}\p{N}]+$/u.test(w))
    .sort((a, b) => b.length - a.length)[0];

  const candidates: TextMatch[] = [];
  const sightings: Sighting[] = [];
  const declaredIn = new Map<string, Set<string>>(); // component → files that declare it
  for (const file of files) {
    const source = await readSource(join(options.repo, file.split("/").join(sep)));
    if (source === null) continue;
    const mentionsChain = chain.some((name) => source.includes(name));
    if (!mentionsChain && word && !source.includes(word)) continue;
    const parsed = parseFile(parser, file, source);
    if (!parsed) continue;
    const server = SERVER_FILE.test(file) || SERVER_SOURCE.test(source);
    const declared = declaredComponents(parsed.program);
    for (const name of chain) {
      if (!declared.has(name)) continue;
      const set = declaredIn.get(name) ?? new Set<string>();
      set.add(file);
      declaredIn.set(name, set);
    }
    const mentions: Mentions = { at: new Map() };
    const nodes = textNodes(parsed.program, source, mentions);
    for (const start of mentions.at.get(wanted) ?? []) sightings.push({ file, line: lineAt(source, start) });
    if (server) continue; // never edited
    for (const node of nodes) {
      if (normalize(node.value) !== wanted) continue;
      candidates.push({ file, start: node.start, end: node.end, nodeStart: node.nodeStart, line: lineAt(source, node.start), context: node.context, owner: node.owner });
    }
  }
  return { ...resolve(candidates, chain, declaredIn), sightings: sightings.slice(0, 10) } as MatchResult;
}

/**
 * Innermost component first: the text is most likely written in the component that rendered it.
 * One candidate owned by that component → unique; several, or the component declared in more
 * than one file → ambiguous. Without a usable chain, or with matches only outside it, nothing is
 * unique.
 */
export function resolve(
  candidates: TextMatch[],
  chain: readonly string[],
  declaredIn = new Map<string, Set<string>>(),
): { kind: "unique"; match: TextMatch; candidates: TextMatch[] } | { kind: "ambiguous"; candidates: TextMatch[] } | { kind: "none"; candidates: [] } {
  if (!candidates.length) return { kind: "none", candidates: [] };
  for (let i = chain.length - 1; i >= 0; i--) {
    const name = chain[i] ?? "";
    const owned = candidates.filter((c) => c.owner === name);
    if (!owned.length) continue;
    const declaredOnce = (declaredIn.get(name)?.size ?? 1) <= 1;
    if (owned.length === 1 && owned[0] && declaredOnce) return { kind: "unique", match: owned[0], candidates };
    return { kind: "ambiguous", candidates: owned };
  }
  return { kind: "ambiguous", candidates };
}
