// Origin → repo (plan §4.3): which process listens on the port, what is its cwd, which git
// repo is that in. macOS/Linux via lsof + ps.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { findRepoRoot } from "./repo-root.js";

export interface Resolver {
  resolve(origin: string): Promise<string | null>;
  /** The repo and the dev server's own folder (a monorepo app); `cwd` is the repo when unknown. */
  locate?(origin: string): Promise<{ repo: string; cwd: string } | null>;
}

export interface ResolverDeps {
  /** Runs a command; stdout on success, null on non-zero exit or error. */
  run(cmd: string, args: string[]): Promise<string | null>;
  repoRoot(dir: string): string | null;
  now(): number;
}

function run(cmd: string, args: string[]): Promise<string | null> {
  return new Promise((done) => {
    execFile(cmd, args, { encoding: "utf8", timeout: 3000 }, (error, stdout) => {
      // lsof exits 1 when nothing matches; that is "no answer", not a failure.
      done(error ? null : stdout.trim());
    });
  });
}

const defaultDeps: ResolverDeps = { run, repoRoot: findRepoRoot, now: () => Date.now() };

/** Port of a local dev origin, or null for anything that is not localhost. */
export function localPort(origin: string): number | null {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname;
  const isLocal =
    host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
  if (!isLocal) return null;
  if (url.port) return Number(url.port);
  return url.protocol === "https:" ? 443 : 80;
}

const POSITIVE_TTL_MS = 30_000;
// Short, so starting the dev server after the extension asked is picked up almost at once.
const NEGATIVE_TTL_MS = 2_000;
const MAX_DEPTH = 6;

/**
 * `~/.pek/config.json` → `{ "origins": { "https://preview.example": "/abs/repo" } }` (plan §4.3).
 * Read on every lookup (tiny file), so edits apply without a restart. Wins over the port lookup.
 */
/**
 * Direct text edits are OFF unless `~/.pek/config.json` says `{ "textEdits": { "write": true } }`
 * (read on every edit). Off, an edit becomes a pin with the exact file and line. Off by default
 * since the fourth review (plan §7.7, §12).
 */
export function textEditsAllowed(configPath: string): boolean {
  try {
    const raw = JSON.parse(readFileSync(configPath, "utf8")) as { textEdits?: { write?: unknown } };
    return raw.textEdits?.write === true;
  } catch {
    return false; // no config, or invalid JSON: the default
  }
}

export function configuredOrigins(configPath: string): Map<string, string> {
  const map = new Map<string, string>();
  try {
    const raw = JSON.parse(readFileSync(configPath, "utf8")) as { origins?: unknown };
    if (raw.origins && typeof raw.origins === "object") {
      for (const [origin, repo] of Object.entries(raw.origins as Record<string, unknown>)) {
        if (typeof repo !== "string") continue;
        try {
          map.set(new URL(origin).origin, repo);
        } catch {
          // not a URL
        }
      }
    }
  } catch {
    // no config, or invalid JSON
  }
  return map;
}

export class PortResolver implements Resolver {
  private cache = new Map<number, { found: { repo: string; cwd: string } | null; at: number }>();

  constructor(
    private deps: ResolverDeps = defaultDeps,
    private configPath: string | null = null,
  ) {}

  async resolve(origin: string): Promise<string | null> {
    return (await this.locate(origin))?.repo ?? null;
  }

  async locate(origin: string): Promise<{ repo: string; cwd: string } | null> {
    if (this.configPath) {
      let normalized: string | null = null;
      try {
        normalized = new URL(origin).origin;
      } catch {
        return null;
      }
      const mapped = configuredOrigins(this.configPath).get(normalized);
      if (mapped) {
        const repo = this.deps.repoRoot(mapped);
        return repo ? { repo, cwd: repo } : null;
      }
    }
    const port = localPort(origin);
    if (port === null) return null;
    const hit = this.cache.get(port);
    const now = this.deps.now();
    if (hit && now - hit.at < (hit.found ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS)) return hit.found;
    const found = await this.resolvePort(port);
    this.cache.set(port, { found, at: now });
    return found;
  }

  private async resolvePort(port: number): Promise<{ repo: string; cwd: string } | null> {
    const out = await this.deps.run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]);
    const pids = out ? [...new Set(out.split("\n").map(Number).filter((pid) => pid > 1))] : [];
    for (const pid of pids) {
      // Walk up from the listener only while its cwd tells us nothing (unreadable, or "/" as
      // for processes that chdir away). A concrete cwd outside any repo means "no repo":
      // walking further would pick up whatever repo the parent (shell, IDE, test runner) is in.
      for (let current = pid, depth = 0; current > 1 && depth < MAX_DEPTH; depth++) {
        const cwd = await this.cwdOf(current);
        const repo = cwd ? this.deps.repoRoot(cwd) : null;
        if (repo && cwd) return { repo, cwd };
        if (cwd && cwd !== "/") break;
        const parent = Number((await this.deps.run("ps", ["-o", "ppid=", "-p", String(current)])) ?? 0);
        if (!parent || parent === current) break;
        current = parent;
      }
    }
    return null;
  }

  private async cwdOf(pid: number): Promise<string | null> {
    const out = await this.deps.run("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]);
    const line = out?.split("\n").find((l) => l.startsWith("n"));
    return line ? line.slice(1) : null;
  }
}
