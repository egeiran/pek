// Git root lookup without spawning git: the hook runs on every prompt and must stay fast.
// Daemon, MCP shim and hook all use these functions so they agree on the repo path.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

/** Nearest ancestor (inclusive) that contains `.git` (a dir, or a file in worktrees/submodules). */
export function findRepoRoot(start: string): string | null {
  let dir: string;
  try {
    dir = realpathSync(start);
  } catch {
    return null;
  }
  for (;;) {
    if (existsSync(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * For a linked worktree (`.git` is a file: `gitdir: <main>/.git/worktrees/<name>`), the main
 * checkout's root; for anything else (a normal repo, a submodule, a bare layout) null.
 */
export function mainCheckoutOf(root: string): string | null {
  try {
    const dotGit = join(root, ".git");
    if (statSync(dotGit).isDirectory()) return null;
    const match = /^gitdir:\s*(.+)\s*$/m.exec(readFileSync(dotGit, "utf8"));
    if (!match?.[1]) return null;
    const gitDir = realpathSync(resolve(root, match[1]));
    // Linked worktrees have a `commondir` file pointing at the shared .git; submodules don't.
    const common = readFileSync(join(gitDir, "commondir"), "utf8").trim();
    const commonDir = realpathSync(isAbsolute(common) ? common : resolve(gitDir, common));
    if (basename(commonDir) !== ".git") return null;
    // A crafted .git file could point anywhere: a real worktree lives in <common>/worktrees/<name>,
    // and that folder's `gitdir` file points back at this checkout's .git.
    if (dirname(gitDir) !== join(commonDir, "worktrees")) return null;
    const back = readFileSync(join(gitDir, "gitdir"), "utf8").trim();
    if (realpathSync(isAbsolute(back) ? back : resolve(gitDir, back)) !== realpathSync(dotGit)) return null;
    const main = dirname(commonDir);
    return main === root ? null : main;
  } catch {
    return null;
  }
}

/**
 * The repos a Claude session in `cwd` may work with: its own checkout, plus the main checkout
 * when it runs in a linked worktree (e.g. `claude --worktree`, or a background session). Pins are
 * stored where the dev server runs, which is usually the main checkout.
 */
export function repoFamily(cwd: string): string[] {
  const root = findRepoRoot(cwd);
  if (!root) return [];
  const main = mainCheckoutOf(root);
  return main ? [root, main] : [root];
}
