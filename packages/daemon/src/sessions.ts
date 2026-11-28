// Which Claude Code sessions run in a repo, for «Send til økt» (plan §7.6, spikes S7–S9).
// Two sources: `claude agents --json` (verified for terminal and background sessions) and the
// sessions the hook has reported (covers any surface that runs hooks, e.g. VS Code).
import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import type { SessionInfo } from "@pek/shared";
import { z } from "zod";
import { repoFamily } from "./repo-root.js";
import type { LabelReader, SessionLabel } from "./transcripts.js";

/** One entry of `claude agents --json`. Lenient: unknown fields are ignored, bad entries skipped. */
const AgentEntry = z.object({
  sessionId: z.string().uuid(),
  cwd: z.string(),
  kind: z.string().optional(),
  name: z.string().optional(),
  status: z.string().optional(),
  startedAt: z.number().optional(),
});

export type AgentsRunner = () => Promise<string>;

interface Seen {
  cwd: string;
  lastPromptAt: number;
}

/** Hook reports older than this without `claude agents` confirming the session are dropped. */
const SEEN_TTL_MS = 2 * 60 * 60 * 1000;
const AGENTS_CACHE_MS = 2000;

/** `claude` on PATH (the daemon is started from the user's shell), or PEK_CLAUDE_BIN for tests. */
export function findClaudeBin(env = process.env): string | null {
  if (env.PEK_CLAUDE_BIN) return env.PEK_CLAUDE_BIN;
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    // A relative entry (e.g. node_modules/.bin) would resolve against the repo the .command file cd's into.
    if (!dir || !isAbsolute(dir)) continue;
    const candidate = join(dir, "claude");
    try {
      accessSync(candidate, constants.X_OK);
      if (!statSync(candidate).isFile()) continue;
      return candidate;
    } catch {
      // not here
    }
  }
  return null;
}

export function agentsRunner(claudeBin: string | null): AgentsRunner {
  return () =>
    new Promise((resolve, reject) => {
      if (!claudeBin) return reject(new Error("claude not found on PATH"));
      execFile(claudeBin, ["agents", "--json"], { timeout: 4000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) =>
        error ? reject(error) : resolve(stdout),
      );
    });
}

export class SessionDirectory {
  private seen = new Map<string, Seen>();
  private cache: { at: number; ok: boolean; entries: z.infer<typeof AgentEntry>[] } | null = null;
  private pending: Promise<{ ok: boolean; entries: z.infer<typeof AgentEntry>[] }> | null = null;

  constructor(
    private readonly runAgents: AgentsRunner,
    private readonly now: () => number = Date.now,
    /** Title, last prompt and last activity from the session's transcript (absent in most tests). */
    private readonly labels?: LabelReader,
  ) {}

  /** Called by /deliver: the hook just ran in this session. */
  touch(sessionId: string, cwd: string): void {
    this.seen.set(sessionId, { cwd, lastPromptAt: this.now() });
    const cutoff = this.now() - SEEN_TTL_MS;
    for (const [id, seen] of this.seen) if (seen.lastPromptAt < cutoff) this.seen.delete(id);
  }

  lastPromptAt(sessionId: string): number | undefined {
    return this.seen.get(sessionId)?.lastPromptAt;
  }

  /** `ok`: `claude agents` answered, so a session it does not list has most likely ended. */
  private async agents(): Promise<{ ok: boolean; entries: z.infer<typeof AgentEntry>[] }> {
    if (this.cache && this.now() - this.cache.at < AGENTS_CACHE_MS) return this.cache;
    // Several pickers opening at once share one `claude agents` run.
    this.pending ??= (async () => {
      const entries: z.infer<typeof AgentEntry>[] = [];
      let ok = false;
      try {
        const raw = JSON.parse(await this.runAgents()) as unknown;
        if (Array.isArray(raw)) {
          ok = true;
          for (const item of raw) {
            const parsed = AgentEntry.safeParse(item);
            if (parsed.success) entries.push(parsed.data);
          }
        }
      } catch {
        // no claude, old version, timeout: fall back to what the hook has seen
      }
      this.cache = { at: this.now(), ok, entries };
      return this.cache;
    })().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  /**
   * Sessions working in `repo` (directly, in a subfolder, or in one of its worktrees), best first:
   * most recent activity (last prompt, the transcript of a session that is not busy, else start), idle before busy.
   */
  async list(repo: string): Promise<SessionInfo[]> {
    // repoFamily covers subfolders and worktrees, but not a nested repo or submodule: its hook only
    // delivers for the inner repo, so a pin sent there would never arrive.
    const belongs = (cwd: string) => repoFamily(cwd).includes(repo);
    const byId = new Map<string, SessionInfo>();
    const agents = await this.agents();
    for (const entry of agents.entries) {
      if (!belongs(entry.cwd)) continue;
      byId.set(entry.sessionId, {
        sessionId: entry.sessionId,
        name: entry.name?.slice(0, 200),
        kind: entry.kind === "interactive" || entry.kind === "background" ? entry.kind : "unknown",
        status: entry.status === "busy" || entry.status === "idle" || entry.status === "waiting" ? entry.status : undefined,
        cwd: entry.cwd,
        startedAt: entry.startedAt,
        lastPromptAt: this.seen.get(entry.sessionId)?.lastPromptAt,
      });
    }
    const cutoff = this.now() - SEEN_TTL_MS;
    for (const [sessionId, seen] of this.seen) {
      if (byId.has(sessionId) || seen.lastPromptAt < cutoff || !belongs(seen.cwd)) continue;
      byId.set(sessionId, { sessionId, kind: "unknown", cwd: seen.cwd, lastPromptAt: seen.lastPromptAt });
    }
    const labels = this.labels;
    if (labels) {
      await Promise.all(
        [...byId.values()].map(async (session) => {
          const label = await labels(session.sessionId, session.cwd).catch((): SessionLabel => ({}));
          if (label.title) session.title = label.title;
          if (label.lastPrompt) session.lastPrompt = label.lastPrompt;
          if (label.lastActiveAt) session.lastActiveAt = label.lastActiveAt;
        }),
      );
    }
    // A busy session writes its transcript all the time, so its transcript time is not the user's
    // focus: rank it by the last prompt (or start) only, and the idle one just typed in stays on top.
    const activity = (s: SessionInfo) =>
      Math.max(s.lastPromptAt ?? 0, s.status === "busy" ? 0 : (s.lastActiveAt ?? 0), s.startedAt ?? 0);
    // Seen by the hook only: maybe VS Code or desktop (S7), maybe ended. Never ahead of a live one.
    const doubtful = (s: SessionInfo) => (agents.ok && s.kind === "unknown" ? 1 : 0);
    return [...byId.values()].sort((a, b) => {
      if (doubtful(a) !== doubtful(b)) return doubtful(a) - doubtful(b);
      if (activity(b) !== activity(a)) return activity(b) - activity(a);
      return (a.status === "busy" ? 1 : 0) - (b.status === "busy" ? 1 : 0);
    });
  }
}
