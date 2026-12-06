// Inline text editing (plan §7.7): replace one piece of text in the source, and undo it.
// The only place the daemon writes outside .pek/. Conservative by design:
// - the file and node come from findTextInSource (never from the client), and only when unique;
// - the new text is encoded for its syntactic context (JSX text, JSX attribute, JS string,
//   template), or refused;
// - a gate parses the would-be file before anything is written: no new parse errors, the exact
//   same sequence of node types, and the node shows exactly the new text. Otherwise nothing is
//   written. Undo goes through the same gate;
// - files are re-read right before writing; no symlinks, nothing outside the repo, strict
//   UTF-8 (BOM and line endings kept); atomic write with the file's own mode.
import { randomBytes } from "node:crypto";
import { chmod, lstat, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import type { TextEditResult } from "@pek/shared";
import {
  findTextInSource,
  loadParser,
  normalize,
  parseFile,
  readSource,
  textNodes,
  walk,
  type AstNode,
  type TextContext,
} from "./text-source.js";

export type Encoded = { ok: true; value: string } | { ok: false; reason: "empty" | "jsx_markup" | "odd_characters" };

/** Every & as &amp;: SWC reads `&#…` further than Babel does (review 4: `Q&#A`, `&#;` crash it). */
const escapeAmpersands = (text: string) => text.replace(/&/g, "&amp;");
/** Control, format (bidi, zero-width, tag), private-use and unassigned code points: not ordinary text. */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/u;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * New text as it must be written between JSX tags (the only context Pek writes), or why not.
 * {…} would become code and <…> markup; backslashes, HTML comment tokens and lone surrogates are
 * not ordinary text (SWC reads `\u…`, some parsers read `<!--`).
 */
export function encodeForContext(text: string, _context: TextContext = "jsx-text"): Encoded {
  const value = text.trim();
  if (!value) return { ok: false, reason: "empty" }; // emptying is a decision for the user/agent
  const flat = value.replace(/\s*[\r\n\u2028\u2029]\s*/g, " ").replace(/\t/g, " ");
  if (LONE_SURROGATE.test(flat) || INVISIBLE.test(flat) || /<!--|-->/.test(flat) || flat.includes("\\")) return { ok: false, reason: "odd_characters" };
  if (/[{}<>]/.test(flat)) return { ok: false, reason: "jsx_markup" };
  return { ok: true, value: escapeAmpersands(flat) };
}

/**
 * Node types in source order, with the flags that change meaning without changing the type (a
 * method's kind, an operator, computed/static keys …): equal shapes mean the same structure.
 */
function shape(program: AstNode): string[] {
  const out: string[] = [];
  walk(program, (node) => {
    const flags = ["kind", "operator", "computed", "static", "method", "async", "generator", "shorthand", "optional", "prefix"]
      .map((key) => (key in node ? `${key}=${String(node[key])}` : ""))
      .filter(Boolean)
      .join(",");
    out.push(flags ? `${node.type}[${flags}]` : node.type);
  });
  return out;
}

/**
 * Would `next` still be the same program with only the one text changed? Parses both; requires no
 * new parse errors, the same node-type sequence, and the node at `nodeStart` showing `expected`.
 */
export async function gate(file: string, before: string, next: string, nodeStart: number, context: TextContext, expected: string): Promise<boolean> {
  const parser = await loadParser();
  const old = parseFile(parser, file, before);
  const now = parseFile(parser, file, next);
  if (!old || !now || now.errors > old.errors) return false;
  const a = shape(old.program);
  const b = shape(now.program);
  if (a.length !== b.length || a.some((type, i) => type !== b[i])) return false;
  const node = textNodes(now.program, next).find((n) => n.nodeStart === nodeStart && n.context === context);
  return !!node && normalize(node.value) === normalize(expected);
}

interface Edit {
  repo: string;
  file: string;
  context: TextContext;
  /** Source text before and after (the replaced range only), and what the page showed before. */
  oldSpan: string;
  newSpan: string;
  oldValue: string;
  nodeStart: number;
  start: number;
  owner: string | null;
}

const EDIT_ID = /^[a-f0-9]{16}$/;
const MAX_CANDIDATES = 10;
const MAX_EDITS = 200;

export class EditError extends Error {
  constructor(
    readonly code: "not_found" | "changed" | "unsafe_path",
    message: string,
  ) {
    super(message);
  }
}

export class TextEdits {
  private edits = new Map<string, Edit>();
  private locks = new Map<string, Promise<unknown>>();

  /**
   * @param canWrite read per request (e.g. `~/.pek/config.json` → `textEdits.write`): when false, Pek
   *   still finds the text but never writes; the edit becomes a pin with the exact location.
   */
  constructor(
    private readonly log: (line: string) => void = () => {},
    private readonly canWrite: () => boolean = () => true,
  ) {}

  /** Whether an edit would be written now (`/health`, #40): the page only promises «lagre i koden» then. */
  writes(): boolean {
    return this.canWrite();
  }

  async apply(options: { repo: string; scope: string; oldText: string; newText: string; componentChain: readonly string[] }): Promise<TextEditResult> {
    const found = await findTextInSource({
      repo: options.repo,
      scope: options.scope,
      text: options.oldText,
      componentChain: options.componentChain,
    });
    const brief = (list: { file: string; line: number }[]) => list.slice(0, MAX_CANDIDATES).map(({ file, line }) => ({ file, line }));
    const seenAt = brief(found.sightings);
    if (found.kind !== "unique") return { status: found.kind, candidates: brief(found.candidates), seenAt };
    const { match } = found;
    if (!this.canWrite()) return { status: "unsafe", reason: "disabled", candidates: brief([match]), seenAt: brief([match]) };
    const encoded = encodeForContext(options.newText, match.context);
    if (!encoded.ok) return { status: "unsafe", reason: encoded.reason, candidates: brief([match]) };
    return this.withLock(join(options.repo, match.file), async (path) => {
      await assertPlainFileInRepo(options.repo, path);
      const source = await readSource(path);
      if (source === null) return { status: "unsafe", reason: "unreadable", candidates: brief([match]) };
      // The file may have changed since the search (HMR, the user, an agent): the node must still be there.
      const now = textNodes(parseFile(await loadParser(), match.file, source)?.program ?? ({ type: "File", start: 0, end: 0 } as AstNode), source).find(
        (n) => n.nodeStart === match.nodeStart && n.context === match.context && normalize(n.value) === normalize(options.oldText),
      );
      if (!now) return { status: "none", candidates: [] };
      const oldSpan = source.slice(match.start, match.end);
      const next = source.slice(0, match.start) + encoded.value + source.slice(match.end);
      if (!(await gate(match.file, source, next, match.nodeStart, match.context, options.newText))) {
        return { status: "unsafe", reason: "gate", candidates: brief([match]) };
      }
      await writeKeepingMode(path, next);
      const id = randomBytes(8).toString("hex");
      if (this.edits.size >= MAX_EDITS) this.edits.delete(this.edits.keys().next().value ?? "");
      this.edits.set(id, {
        repo: options.repo,
        file: match.file,
        context: match.context,
        oldSpan,
        newSpan: encoded.value,
        oldValue: options.oldText,
        nodeStart: match.nodeStart,
        start: match.start,
        owner: match.owner,
      });
      // JSON.stringify: page-influenced text must not reach the terminal raw.
      this.log(`tekst endret i ${match.file}:${match.line}: ${JSON.stringify(options.oldText.slice(0, 60))} → ${JSON.stringify(encoded.value.slice(0, 60))}`);
      return { status: "applied", edit: { id, file: match.file, line: match.line } };
    });
  }

  async undo(id: string): Promise<{ file: string; line: number }> {
    const edit = EDIT_ID.test(id) ? this.edits.get(id) : undefined;
    if (!edit) throw new EditError("not_found", "ukjent endring (daemonen husker bare endringer siden den startet)");
    return this.withLock(join(edit.repo, edit.file), async (path) => {
      await assertPlainFileInRepo(edit.repo, path);
      const source = await readSource(path);
      const parsed = source === null ? null : parseFile(await loadParser(), edit.file, source);
      if (source === null || !parsed) throw new EditError("changed", `${edit.file} kan ikke leses som før`);
      // Whole text nodes only, never a substring: the one we wrote (same place), or else the only node
      // in the same component whose source is exactly our new text (lines above may have moved it).
      const ours = textNodes(parsed.program, source).filter((n) => n.context === edit.context && source.slice(n.start, n.end) === edit.newSpan);
      const sameOwner = ours.filter((n) => n.owner === edit.owner);
      const node = ours.find((n) => n.start === edit.start) ?? (sameOwner.length === 1 ? sameOwner[0] : undefined);
      if (!node) throw new EditError("changed", `${edit.file} er endret etterpå; angre selv (f.eks. med git)`);
      const next = source.slice(0, node.start) + edit.oldSpan + source.slice(node.end);
      if (!(await gate(edit.file, source, next, node.nodeStart, edit.context, edit.oldValue))) {
        throw new EditError("changed", `angre ville endret mer enn teksten i ${edit.file}; angre selv`);
      }
      await writeKeepingMode(path, next);
      this.edits.delete(id);
      const line = source.slice(0, node.start).split("\n").length;
      this.log(`angret tekstendring i ${edit.file}:${line}`);
      return { file: edit.file, line };
    });
  }

  private withLock<T>(path: string, task: (path: string) => Promise<T>): Promise<T> {
    const previous = this.locks.get(path) ?? Promise.resolve();
    const result = previous.then(
      () => task(path),
      () => task(path),
    );
    const tail = result.catch(() => {});
    this.locks.set(path, tail);
    void tail.then(() => {
      if (this.locks.get(path) === tail) this.locks.delete(path);
    });
    return result;
  }
}

/** No symlink, and really inside the repo (a symlinked folder could point anywhere). */
async function assertPlainFileInRepo(repo: string, path: string): Promise<void> {
  const info = await lstat(path);
  if (info.isSymbolicLink() || !info.isFile()) throw new EditError("unsafe_path", `${path} er ikke en vanlig fil`);
  const [realRepo, realPath] = await Promise.all([realpath(repo), realpath(path)]);
  if (!realPath.startsWith(realRepo + sep)) throw new EditError("unsafe_path", `${path} ligger utenfor repoet`);
}

/** Atomic (tmp → rename) and with the file's own permissions; writeFileAtomic would reset them. */
async function writeKeepingMode(path: string, content: string): Promise<void> {
  const { mode } = await stat(path);
  const tmp = `${path}.pek-${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, content);
  try {
    await chmod(tmp, mode & 0o7777); // explicit: the umask would otherwise trim it
    await rename(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}
