// `pek setup`: prints the commands that register Pek in Claude Code, with absolute paths
// (plan §4.2: GUI apps often lack the shell's PATH, and npx is too slow for the hook).
// `pek install` runs the same commands; both take them from setupCommands().
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_PORT } from "./config.js";

/** Quote a path for a shell command line if it needs it. */
const quote = (path: string) => (/^[\w@%+=:,./-]+$/.test(path) ? path : `'${path.replace(/'/g, "'\\''")}'`);

/** The Claude Code hook events `pek hook` handles (plan §8). */
export const HOOK_EVENTS = ["UserPromptSubmit", "Stop"] as const;

/** This build's cli.js. */
export const thisCli = () => fileURLToPath(new URL("./cli.js", import.meta.url));

/** The variables the MCP server and the hook take along (#40 E), in this order. */
export const PEK_ENV_KEYS = ["PEK_PORT", "PEK_HOME"] as const;
export type PekEnv = Partial<Record<(typeof PEK_ENV_KEYS)[number], string>>;

/**
 * PEK_PORT and PEK_HOME as `env` has them (the installing shell, or a registration), for the MCP server and the hook
 * (#40 E): only a valid port and an absolute home, and only where they differ from the defaults (4747, ~/.pek), so a
 * plain install stays as before. Two of these are equal exactly when Claude reaches the same daemon and home.
 */
export function pekEnv(env: Readonly<Record<string, string | undefined>> = process.env): PekEnv {
  const out: PekEnv = {};
  const port = Number(env.PEK_PORT);
  if (env.PEK_PORT && Number.isInteger(port) && port > 0 && port < 65536 && port !== DEFAULT_PORT) out.PEK_PORT = String(port);
  const home = env.PEK_HOME ? resolve(env.PEK_HOME) : null;
  if (home && home !== join(homedir(), ".pek")) out.PEK_HOME = home;
  return out;
}

export const sameEnv = (a: Readonly<Record<string, string | undefined>>, b: Readonly<Record<string, string | undefined>>) =>
  JSON.stringify(pekEnv(a)) === JSON.stringify(pekEnv(b));

/** «PEK_PORT=4848 PEK_HOME=/x», or «standard port og hjem». */
export function envText(env: Readonly<Record<string, string | undefined>>): string {
  const own = Object.entries(pekEnv(env)).map(([key, value]) => `${key}=${value}`);
  return own.length ? own.join(" ") : "standard port og hjem";
}

export function setupCommands(node = process.execPath, cli = thisCli(), env: PekEnv = {}) {
  const vars = PEK_ENV_KEYS.flatMap((key) => (env[key] ? [[key, env[key]] as const] : []));
  // Only the value is quoted: `PEK_HOME='/a b' node …` is an assignment, `'PEK_HOME=/a b' node …` a command.
  const hookCommand = `${vars.map(([key, value]) => `${key}=${quote(value)} `).join("")}${quote(node)} ${quote(cli)} hook`;
  // `-e` after the name: it takes several values, and before the name it would take the name too (`claude mcp add --help`).
  const mcpAddArgs = ["mcp", "add", "--scope", "user", "pek", ...vars.flatMap(([key, value]) => ["-e", `${key}=${value}`]), "--", node, cli, "mcp"];
  const mcpRemoveArgs = ["mcp", "remove", "--scope", "user", "pek"];
  return {
    mcpAddArgs,
    mcpRemoveArgs,
    mcpAdd: ["claude", ...mcpAddArgs].map(quote).join(" "),
    mcpRemove: ["claude", ...mcpRemoveArgs].join(" "),
    hookCommand,
    hookSettings: {
      // The same command for both: it reads which event it is from stdin (plan §8).
      hooks: {
        UserPromptSubmit: [{ hooks: [{ type: "command", command: hookCommand }] }],
        Stop: [{ hooks: [{ type: "command", command: hookCommand }] }],
      } satisfies Record<(typeof HOOK_EVENTS)[number], unknown>,
    },
  };
}

/**
 * Splits a hook command into words like a POSIX shell would (quotes and backslashes only).
 * Returns null for anything with expansions or operators: that is not a command Pek wrote.
 */
export function shellWords(command: string): string[] | null {
  const words: string[] = [];
  let word: string | null = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i] as string;
    if (c === " " || c === "\t") {
      if (word !== null) words.push(word);
      word = null;
    } else if (c === "'") {
      const end = command.indexOf("'", i + 1);
      if (end < 0) return null;
      word = (word ?? "") + command.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      let text = "";
      for (i++; i < command.length && command[i] !== '"'; i++) {
        const d = command[i] as string;
        if (d === "$" || d === "`") return null;
        if (d === "\\" && i + 1 < command.length && '"\\$`'.includes(command[i + 1] as string)) text += command[++i];
        else text += d;
      }
      if (i >= command.length) return null;
      word = (word ?? "") + text;
    } else if (c === "\\") {
      if (i + 1 >= command.length) return null;
      word = (word ?? "") + command[++i];
    } else if (/[;&|<>()$`*?\n]/.test(c)) {
      return null;
    } else {
      word = (word ?? "") + c;
    }
  }
  if (word !== null) words.push(word);
  return words;
}

/**
 * If `command` runs Pek's hook (`<node> <…/cli.js> hook` from a Pek checkout or package, or
 * `pek hook`), the cli it runs and the PEK_PORT/PEK_HOME set in front of it (#40 E); otherwise null.
 * `self` (this cli.js) always counts as Pek's. Strict on purpose: another tool's `…/cli.js hook` must
 * never be replaced or removed, and only Pek's own two variables may stand in front.
 */
export function pekHook(command: string, self?: string): { cli: string; env: PekEnv } | null {
  const all = shellWords(command.trim());
  if (!all) return null;
  const env: PekEnv = {};
  let first = 0;
  for (; first < all.length; first++) {
    const assignment = /^(PEK_PORT|PEK_HOME)=(.*)$/s.exec(all[first] as string);
    if (!assignment) break;
    const key = assignment[1] as keyof PekEnv;
    if (key in env) return null;
    env[key] = assignment[2] as string;
  }
  const words = all.slice(first);
  if (words.length < 2 || words.length > 3 || words.at(-1) !== "hook") return null;
  const cli = words.at(-2) as string;
  if (words.length === 2) return /(^|\/)pek$/.test(cli) ? { cli, env } : null;
  if (cli === self) return { cli, env };
  const looksLikePek = /(^|[/@._-])pek([/._-]|$)/i.test(cli) || /(^|\/)daemon\/dist\/cli\.js$/.test(cli);
  return /(^|\/)cli\.js$/.test(cli) && looksLikePek ? { cli, env } : null;
}

/** The cli.js (or `pek`) of Pek's hook command, see pekHook. */
export function pekHookCli(command: string, self?: string): string | null {
  return pekHook(command, self)?.cli ?? null;
}

export function printSetup(): void {
  // With this shell's PEK_PORT/PEK_HOME (#40 E), so Claude reaches the same daemon as `pek start` from here.
  const { mcpAdd, mcpRemove, hookSettings } = setupCommands(process.execPath, thisCli(), pekEnv());
  process.stdout.write(`1) MCP-server (alle prosjekter):

   ${mcpAdd}

   Fjern igjen: ${mcpRemove}

2) Hook: legg dette inn i ~/.claude/settings.json (slå sammen med eksisterende "hooks"):

${JSON.stringify(hookSettings, null, 2).replace(/^/gm, "   ")}

   Fjern igjen: slett oppføringene med "cli.js hook" under UserPromptSubmit og Stop (eller kjør \`pek uninstall\`).

3) Token til extensionen: pek token
`);
}
