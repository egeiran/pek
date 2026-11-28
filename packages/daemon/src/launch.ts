// «Send til → ny økt i Terminal» (spike S9): a .command file opened with `open -a Terminal`.
// No AppleScript, so macOS asks for no automation permission. The prompt is built here from pin
// numbers and ids only: nothing the page or the HTTP request wrote ends up on the command line.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PermissionMode, Pin } from "@pek/shared";

/** Opens a .command file in a new terminal window. PEK_TERMINAL_OPEN replaces it in tests. */
export type TerminalOpener = (commandFile: string) => Promise<void>;

export function terminalOpener(env = process.env): TerminalOpener {
  const custom = env.PEK_TERMINAL_OPEN;
  return (commandFile) =>
    new Promise((resolve, reject) => {
      const [bin, args] = custom ? [custom, [commandFile]] : ["open", ["-a", "Terminal", commandFile]];
      // Well under the extension's 10 s request timeout, so a slow `open` is reported, not «daemon down».
      execFile(bin, args, { timeout: 5000 }, (error) => (error ? reject(error) : resolve()));
    });
}

/** Single-quote for zsh. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function launchPrompt(pins: readonly Pick<Pin, "number" | "id">[]): string {
  const list = pins.map((p) => `#${p.number} (id: ${p.id})`).join(", ");
  const one = pins.length === 1;
  return (
    `Fiks Pek-${one ? "pinen" : "pinsene"} ${list} som brukeren sendte hit fra nettleseren. ` +
    `Hent detaljene med pek.get_pin, og skjermbildet med pek.get_screenshot hvis det trengs. ` +
    `Sett status in_progress når du begynner og fixed med en kort note når du er ferdig.`
  );
}

export function sessionName(pins: readonly Pick<Pin, "number">[]): string {
  return `Pek ${pins.map((p) => `#${p.number}`).join(" ")}`;
}

export function commandFileContent(options: {
  repo: string;
  claudeBin: string;
  sessionId: string;
  name: string;
  permissionMode: PermissionMode;
  prompt: string;
}): string {
  const { repo, claudeBin, sessionId, name, permissionMode, prompt } = options;
  return [
    "#!/bin/zsh -l",
    "# Startet av Pek («Send til → ny økt i Terminal»). Trygg å slette.",
    `cd ${shellQuote(repo)} || exit 1`,
    // Terminal echoes this file's path and «; exit;» first: start on a clean screen.
    "clear",
    // A stray Ctrl+C must not end this script before the shell below (claude handles its own keys).
    "trap true INT",
    `${shellQuote(claudeBin)} --session-id ${shellQuote(sessionId)} -n ${shellQuote(name)} --permission-mode ${shellQuote(permissionMode)} ${shellQuote(prompt)}`,
    // When claude ends, the window stays a normal shell in the repo instead of «[Process completed]».
    'exec "${SHELL:-/bin/zsh}" -l',
    "",
  ].join("\n");
}

const KEEP_LAUNCH_FILES_MS = 24 * 60 * 60 * 1000;

/** Writes ~/.pek/launch/<sessionId>.command (owner-only) and opens it. Old files are swept. */
export async function launchInTerminal(
  home: string,
  open: TerminalOpener,
  options: Parameters<typeof commandFileContent>[0],
): Promise<string> {
  const dir = join(home, "launch");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await sweep(dir);
  const file = join(dir, `${options.sessionId}.command`);
  const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, commandFileContent(options), { mode: 0o700 });
  await rename(tmp, file);
  await open(file);
  return file;
}

async function sweep(dir: string): Promise<void> {
  try {
    for (const name of await readdir(dir)) {
      if (!name.endsWith(".command")) continue;
      const path = join(dir, name);
      if (Date.now() - (await stat(path)).mtimeMs > KEEP_LAUNCH_FILES_MS) await rm(path, { force: true });
    }
  } catch {
    // best effort
  }
}
