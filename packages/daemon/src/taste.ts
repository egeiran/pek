// ~/.pek/taste.md (plan §7.11): the agent's short summary of what the user likes and doesn't, kept
// up to date by the agent (`taste` in MCP) and editable by hand. Capped at BANK.taste characters.
import { BANK } from "@pek/shared";
import { lstat, mkdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "./fs-util.js";

export interface Taste {
  markdown: string;
  updatedAt: string | null;
}

function file(home: string): string {
  return join(home, "taste.md");
}

export async function readTaste(home: string): Promise<Taste> {
  const path = file(home);
  try {
    if ((await lstat(path)).isSymbolicLink()) return { markdown: "", updatedAt: null };
    const markdown = (await readFile(path, "utf8")).slice(0, BANK.taste);
    return { markdown, updatedAt: (await stat(path)).mtime.toISOString() };
  } catch {
    return { markdown: "", updatedAt: null };
  }
}

export async function writeTaste(home: string, markdown: string): Promise<Taste> {
  const path = file(home);
  try {
    // A symlink would send the write elsewhere: refuse it (rename would replace the link, but not silently).
    if ((await lstat(path)).isSymbolicLink()) throw new Error(`${path} er en symlink`);
  } catch (error) {
    if (error instanceof Error && error.message.endsWith("symlink")) throw error;
    // no file yet
  }
  await mkdir(home, { recursive: true, mode: 0o700 });
  await writeFileAtomic(path, markdown.slice(0, BANK.taste));
  return readTaste(home);
}
