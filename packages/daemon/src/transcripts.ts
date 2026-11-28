// What a Claude Code session is about, for the «Send til økt» picker (plan §7.6): its title and
// what the user last wrote there, read from the end of the session's own transcript
// (~/.claude/projects/<folder>/<sessionId>.jsonl). Read-only and best effort: anything odd gives
// no label, never an error. The labels go only to the picker, never into hooks, MCP or pins.
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { oneLine } from "@pek/shared";

export interface SessionLabel {
  title?: string;
  lastPrompt?: string;
  /** When the transcript last changed (ms): the session's last activity. */
  lastActiveAt?: number;
}

export type LabelReader = (sessionId: string, cwd: string) => Promise<SessionLabel>;

/** Claude Code appends its title and last-prompt entries over and over, so they sit near the end. */
const TAIL_WINDOWS = [256 * 1024, 2 * 1024 * 1024];
/** A title or prompt entry is small; longer lines are tool output and are not parsed. */
const MAX_LINE = 64 * 1024;
export const TITLE_MAX = 80;
export const PROMPT_MAX = 80;
const MISS_TTL_MS = 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENTRY = /"type":"(custom-title|ai-title|summary|last-prompt)"/;

/** ~/.claude, or CLAUDE_CONFIG_DIR. */
export function claudeHome(env = process.env): string {
  return env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

/** Claude Code's folder for a working directory: every character but a letter or digit becomes «-». */
export function projectFolder(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, "-");
}

/** One line for the picker: no control, format (bidi) or private-use characters, capped. */
export function labelText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = oneLine(value.replace(/[\p{Cf}\p{Co}\p{Cn}]/gu, ""), max);
  return text || undefined;
}

interface Found {
  customTitle?: string;
  aiTitle?: string;
  summary?: string;
  lastPrompt?: string;
}

/** The newest entry of each kind in a chunk of JSON lines (the first line may be cut off). */
export function scanTail(text: string, sessionId: string, firstLineIsPartial: boolean): Found {
  const found: Found = {};
  const lines = text.split("\n");
  const first = firstLineIsPartial ? 1 : 0;
  for (let i = lines.length - 1; i >= first; i--) {
    const line = lines[i] ?? "";
    if (line.length > MAX_LINE || !ENTRY.test(line)) continue;
    let entry: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
      entry = parsed as Record<string, unknown>;
    } catch {
      continue;
    }
    if (entry.sessionId !== undefined && entry.sessionId !== sessionId) continue;
    if (entry.type === "custom-title") found.customTitle ??= labelText(entry.customTitle, TITLE_MAX);
    else if (entry.type === "ai-title") found.aiTitle ??= labelText(entry.aiTitle, TITLE_MAX);
    else if (entry.type === "summary") found.summary ??= labelText(entry.summary, TITLE_MAX);
    else if (entry.type === "last-prompt") found.lastPrompt ??= labelText(entry.lastPrompt, PROMPT_MAX);
    if (found.customTitle && found.lastPrompt) break;
  }
  return found;
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isFile();
  } catch {
    return false;
  }
}

async function readTail(path: string, size: number, sessionId: string): Promise<Omit<SessionLabel, "lastActiveAt">> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    let found: Found = {};
    for (const window of TAIL_WINDOWS) {
      const length = Math.min(window, size);
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, size - length);
      found = scanTail(buffer.subarray(0, bytesRead).toString("utf8"), sessionId, length < size);
      const title = found.customTitle ?? found.aiTitle ?? found.summary;
      if ((title && found.lastPrompt) || length === size) break;
    }
    return { title: found.customTitle ?? found.aiTitle ?? found.summary, lastPrompt: found.lastPrompt };
  } finally {
    await handle.close();
  }
}

/** Finds and reads session transcripts, cached by size and mtime (a picker opens a few at a time). */
export class TranscriptLabels {
  private paths = new Map<string, string>();
  private misses = new Map<string, number>();
  private cache = new Map<string, { size: number; mtimeMs: number; label: SessionLabel }>();

  constructor(
    private readonly home: string = claudeHome(),
    private readonly now: () => number = Date.now,
  ) {}

  read: LabelReader = async (sessionId, cwd) => {
    try {
      const path = await this.locate(sessionId, cwd);
      if (!path) return {};
      const info = await lstat(path);
      if (!info.isFile()) return {};
      const cached = this.cache.get(sessionId);
      if (cached && cached.size === info.size && cached.mtimeMs === info.mtimeMs) return cached.label;
      const label: SessionLabel = { ...(await readTail(path, info.size, sessionId)), lastActiveAt: info.mtimeMs };
      if (this.cache.size > 500) this.cache.clear();
      this.cache.set(sessionId, { size: info.size, mtimeMs: info.mtimeMs, label });
      return label;
    } catch {
      return {};
    }
  };

  private async locate(sessionId: string, cwd: string): Promise<string | null> {
    if (!UUID.test(sessionId)) return null;
    const known = this.paths.get(sessionId);
    if (known && (await isFile(known))) return known;
    const projects = join(this.home, "projects");
    const remember = (path: string) => {
      if (this.paths.size > 500) this.paths.clear();
      this.paths.set(sessionId, path);
      this.misses.delete(sessionId);
      return path;
    };
    const direct = join(projects, projectFolder(cwd), `${sessionId}.jsonl`);
    if (await isFile(direct)) return remember(direct);
    // A long path gets a shortened folder name, and the hook only knows the repo, not the session's
    // own folder: look for the id in every project folder (not too often for one that has none yet).
    const missedAt = this.misses.get(sessionId);
    if (missedAt !== undefined && this.now() - missedAt < MISS_TTL_MS) return null;
    for (const folder of await readdir(projects).catch(() => [] as string[])) {
      const candidate = join(projects, folder, `${sessionId}.jsonl`);
      if (await isFile(candidate)) return remember(candidate);
    }
    if (this.misses.size > 500) this.misses.clear();
    this.misses.set(sessionId, this.now());
    return null;
  }
}
