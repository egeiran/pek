import { execFile } from "node:child_process";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

const ENTRY = ".pek/";

/**
 * Adds `.pek/` to the repo's info/exclude (never touches .gitignore).
 * `--git-path` resolves the right file in worktrees, where `.git` is a file.
 */
export async function ensureExcluded(repo: string): Promise<void> {
  const { stdout } = await execFileP("git", ["-C", repo, "rev-parse", "--git-path", "info/exclude"], {
    timeout: 5000,
  });
  const path = resolve(repo, stdout.trim());
  let current = "";
  try {
    current = await readFile(path, "utf8");
  } catch {
    // no exclude file yet
  }
  const lines = current.split(/\r?\n/).map((line) => line.trim());
  if (lines.some((line) => line === ENTRY || line === "/.pek/" || line === ".pek" || line === "/.pek")) return;
  await mkdir(dirname(path), { recursive: true });
  const separator = current && !current.endsWith("\n") ? "\n" : "";
  await appendFile(path, `${separator}# Pek: local pins, not part of the repo\n${ENTRY}\n`);
}
