// `pek setup`: prints the commands that register Pek in Claude Code, with absolute paths
// (plan §4.2: GUI apps often lack the shell's PATH, and npx is too slow for the hook).
// `pek install` runs the same commands; both take them from setupCommands().
import { fileURLToPath } from "node:url";

/** Quote a path for a shell command line if it needs it. */
const quote = (path: string) => (/^[\w@%+=:,./-]+$/.test(path) ? path : `'${path.replace(/'/g, "'\\''")}'`);

/** The Claude Code hook events `pek hook` handles (plan §8). */
export const HOOK_EVENTS = ["UserPromptSubmit", "Stop"] as const;

/** This build's cli.js. */
export const thisCli = () => fileURLToPath(new URL("./cli.js", import.meta.url));

export function setupCommands(node = process.execPath, cli = thisCli()) {
  const hookCommand = `${quote(node)} ${quote(cli)} hook`;
  const mcpAddArgs = ["mcp", "add", "--scope", "user", "pek", "--", node, cli, "mcp"];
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
 * `pek hook`), the cli it runs; otherwise null. `self` (this cli.js) always counts as Pek's.
 * Strict on purpose: another tool's `…/cli.js hook` must never be replaced or removed.
 */
export function pekHookCli(command: string, self?: string): string | null {
  const words = shellWords(command.trim());
  if (!words || words.length < 2 || words.length > 3 || words.at(-1) !== "hook") return null;
  const cli = words.at(-2) as string;
  if (words.length === 2) return /(^|\/)pek$/.test(cli) ? cli : null;
  if (cli === self) return cli;
  const looksLikePek = /(^|[/@._-])pek([/._-]|$)/i.test(cli) || /(^|\/)daemon\/dist\/cli\.js$/.test(cli);
  return /(^|\/)cli\.js$/.test(cli) && looksLikePek ? cli : null;
}

export function printSetup(): void {
  const { mcpAdd, mcpRemove, hookSettings } = setupCommands();
  process.stdout.write(`1) MCP-server (alle prosjekter):

   ${mcpAdd}

   Fjern igjen: ${mcpRemove}

2) Hook: legg dette inn i ~/.claude/settings.json (slå sammen med eksisterende "hooks"):

${JSON.stringify(hookSettings, null, 2).replace(/^/gm, "   ")}

   Fjern igjen: slett oppføringene med "cli.js hook" under UserPromptSubmit og Stop (eller kjør \`pek uninstall\`).

3) Token til extensionen: pek token
`);
}
