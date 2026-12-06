// `pek doctor [url]`: one pasteable report for when the loop doesn't work.
// Read-only: it never calls /deliver (that would mark pins as delivered) and never
// changes Claude Code's config, it only reads it.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { summarizePin, type Pin } from "@pek/shared";
import { DaemonClient, DaemonError } from "./client.js";
import { daemonUrl, pekHome, readToken, tokenPath } from "./config.js";
import { markLine } from "./marks.js";
import { findRepoRoot } from "./repo-root.js";
import { PROTOCOL } from "./server.js";
import { SKILLS, skillState } from "./skills.js";
import { envText, pekEnv, pekHook, pekHookCli, sameEnv, thisCli, type PekEnv } from "./setup.js";
import { currentBuild, VERSION } from "./version.js";

export type CheckState = "ok" | "warn" | "fail" | "info";
export interface Check {
  state: CheckState;
  label: string;
  lines?: string[];
}

export interface DoctorEnv {
  client: DaemonClient;
  daemonUrl: string;
  pekHome: string;
  /** ~/.claude, or CLAUDE_CONFIG_DIR. */
  claudeDir: string;
  /** ~/.claude.json, or $CLAUDE_CONFIG_DIR/.claude.json. */
  claudeJson: string;
  cwd: string;
  /** This cli.js: registrations that point elsewhere are stale. */
  cli: string;
  /** This build's stamp; a daemon reporting another one runs an older build. */
  build?: number;
  /** PEK_PORT/PEK_HOME in this shell (pekEnv): the MCP server and the hook should run with the same (#40 E). */
  pekEnv?: PekEnv;
}

/** Where Claude Code keeps its config: ~/.claude and ~/.claude.json, or both under CLAUDE_CONFIG_DIR. */
export function claudePaths(env = process.env): Pick<DoctorEnv, "claudeDir" | "claudeJson"> {
  const configDir = env.CLAUDE_CONFIG_DIR;
  return {
    claudeDir: configDir || join(homedir(), ".claude"),
    claudeJson: configDir ? join(configDir, ".claude.json") : join(homedir(), ".claude.json"),
  };
}

export function defaultDoctorEnv(): DoctorEnv {
  return {
    client: new DaemonClient({ timeoutMs: 2000 }),
    daemonUrl: daemonUrl(),
    pekHome: pekHome(),
    ...claudePaths(),
    cwd: process.cwd(),
    cli: thisCli(),
    build: currentBuild(),
    pekEnv: pekEnv(),
  };
}

/** ~/.pek/config.json: a typo there silently turns its settings off, so say so (plan §4.3, §7.7). */
export function configCheck(pekHome: string): Check {
  const path = join(pekHome, "config.json");
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return { state: "info", label: "Tekstredigering: blir pins (direkte skriving er av, ingen config.json)" };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {
      state: "fail",
      label: `Config: ${path} er ikke gyldig JSON, så ingenting i den gjelder`,
      lines: [error instanceof Error ? error.message : String(error), 'Eksempel: { "textEdits": { "write": true } }'],
    };
  }
  return field(field(raw, "textEdits"), "write") === true
    ? { state: "info", label: "Tekstredigering: skriver direkte i koden (textEdits.write i config.json)" }
    : { state: "info", label: "Tekstredigering: blir pins (direkte skriving er av)" };
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const field = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined);

function commandLine(server: unknown): string {
  const command = field(server, "command");
  const args = field(server, "args");
  return [typeof command === "string" ? command : "", ...(Array.isArray(args) ? args.map(String) : [])].join(" ").trim();
}

export interface Registration {
  where: string;
  command: string;
  /** The environment it runs with: the server's `env`, or the assignments in front of the hook command (#40 E). */
  env: Record<string, string>;
}

/** An MCP server's `env`, its string values only. */
function envOf(server: unknown): Record<string, string> {
  const env = field(server, "env");
  return isRecord(env) ? Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === "string")) : {};
}

/** `pek` in Claude Code's MCP config: user scope, local scope (per project) or the repo's .mcp.json. */
export function findMcpRegistrations(env: Pick<DoctorEnv, "claudeJson">, repo: string | null): Registration[] {
  const found: Registration[] = [];
  const claudeJson = readJson(env.claudeJson);
  const user = field(field(claudeJson, "mcpServers"), "pek");
  if (user) found.push({ where: `user (${env.claudeJson})`, command: commandLine(user), env: envOf(user) });
  if (repo) {
    const local = field(field(field(field(claudeJson, "projects"), repo), "mcpServers"), "pek");
    if (local) found.push({ where: `local (${env.claudeJson}, ${repo})`, command: commandLine(local), env: envOf(local) });
    const project = field(field(readJson(join(repo, ".mcp.json")), "mcpServers"), "pek");
    if (project) found.push({ where: `project (${join(repo, ".mcp.json")})`, command: commandLine(project), env: envOf(project) });
  }
  return found;
}

/** One event's hooks that run Pek's `… cli.js hook` (pekHookCli), in user and project settings. */
export function findHookRegistrations(
  env: Pick<DoctorEnv, "claudeDir" | "cli">,
  repo: string | null,
  event: "UserPromptSubmit" | "Stop" = "UserPromptSubmit",
): Registration[] {
  const files = [join(env.claudeDir, "settings.json")];
  if (repo) files.push(join(repo, ".claude", "settings.json"), join(repo, ".claude", "settings.local.json"));
  const found: Registration[] = [];
  for (const file of files) {
    const groups = field(field(readJson(file), "hooks"), event);
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      const hooks = field(group, "hooks");
      if (!Array.isArray(hooks)) continue;
      for (const hook of hooks) {
        const command = field(hook, "command");
        const pek = typeof command === "string" ? pekHook(command, env.cli) : null;
        if (pek && typeof command === "string") found.push({ where: file, command, env: pek.env });
      }
    }
  }
  return found;
}

/**
 * `isStale`: the registration runs another cli.js than this one. `wanted`: PEK_PORT/PEK_HOME here (#40 E); one
 * registered with others reaches another daemon or home than this pek.
 */
function registrationCheck(name: string, registrations: Registration[], cli: string, isStale: (r: Registration) => boolean, wanted: PekEnv): Check {
  if (registrations.length === 0) return { state: "fail", label: `${name}: ikke registrert i Claude Code – kjør \`pek install\` (eller se \`pek setup\`)` };
  const stale = registrations.filter(isStale);
  const lines = registrations.map((r) => `${r.where}: ${r.command}`);
  if (stale.length) return { state: "warn", label: `${name}: peker på en annen cli.js enn denne (${cli})`, lines };
  const other = registrations.find((r) => !sameEnv(r.env, wanted));
  if (other) {
    return {
      state: "warn",
      label: `${name}: registrert med ${envText(other.env)}, men her er det ${envText(wanted)}, så Claude når en annen daemon enn denne – kjør \`pek install\` med de samme PEK_PORT/PEK_HOME som \`pek start\``,
      lines,
    };
  }
  if (registrations.length > 1) return { state: "warn", label: `${name}: registrert ${registrations.length} ganger`, lines };
  return { state: "ok", label: `${name}: registrert`, lines };
}

const MAX_PIN_LINES = 10;

export async function diagnose(env: DoctorEnv, url?: string): Promise<Check[]> {
  const checks: Check[] = [];
  const cwdRepo = findRepoRoot(env.cwd);

  const token = readToken(env.pekHome);
  checks.push(token ? { state: "ok", label: `Token: ${tokenPath(env.pekHome)}` } : { state: "fail", label: `Token: mangler (${tokenPath(env.pekHome)}) – kjør \`pek start\`` });

  let daemonUp = false;
  try {
    const health = await env.client.health();
    daemonUp = true;
    const label = `Daemon: pek ${health.version} på ${env.daemonUrl}`;
    // A daemon without a build stamp predates it, so it is older than this build too.
    const stale = (health.protocol ?? 1) < PROTOCOL || (!!env.build && health.build !== env.build);
    checks.push(
      stale
        ? { state: "warn", label: `${label} kjører et eldre bygg enn denne pek-en – stopp den og kjør \`pek start\` på nytt` }
        : { state: "ok", label },
    );
  } catch (error) {
    const unauthorized = error instanceof DaemonError && error.status === 401;
    checks.push({
      state: "fail",
      label: unauthorized ? `Daemon: svarer på ${env.daemonUrl}, men avviser tokenet i ${tokenPath(env.pekHome)}` : `Daemon: svarer ikke på ${env.daemonUrl} – kjør \`pek start\``,
    });
  }

  checks.push(configCheck(env.pekHome));
  const wanted = env.pekEnv ?? {};
  checks.push(registrationCheck("MCP", findMcpRegistrations(env, cwdRepo), env.cli, (r) => r.command.includes("cli.js") && !r.command.includes(env.cli), wanted));
  // The hook is a shell command (quoted paths), so compare the cli it actually runs.
  checks.push(registrationCheck("Hook", findHookRegistrations(env, cwdRepo), env.cli, (r) => pekHookCli(r.command, env.cli) !== env.cli, wanted));
  // Optional (plan §7.6): without it, a pin sent to a busy session waits for the user's next message.
  const stop = findHookRegistrations(env, cwdRepo, "Stop");
  checks.push(
    stop.length
      ? registrationCheck("Stop-hook", stop, env.cli, (r) => pekHookCli(r.command, env.cli) !== env.cli, wanted)
      : { state: "warn", label: "Stop-hook: ikke registrert – kjør `pek install`, så plukker en opptatt økt opp pins du sender den, uten at du skriver noe" },
  );

  // Skills (plan §7.11): optional, but `pek install` puts them in.
  const skillStates = await Promise.all(SKILLS.map(async (skill) => ({ name: skill.name, state: await skillState(env.claudeDir, skill) })));
  const needsInstall = skillStates.filter((s) => s.state === "missing" || s.state === "outdated");
  const foreign = skillStates.filter((s) => s.state === "foreign");
  checks.push(
    foreign.length
      ? { state: "warn", label: `Skills: ${foreign.map((s) => s.name).join(", ")} finnes, men er ikke Pek sine` }
      : needsInstall.length
        ? { state: "warn", label: `Skills: ${needsInstall.map((s) => `${s.name} ${s.state === "missing" ? "mangler" : "er utdatert"}`).join(", ")} – kjør \`pek install\`` }
        : { state: "ok", label: `Skills: ${SKILLS.map((s) => s.name).join(", ")}` },
  );

  let repo = cwdRepo;
  if (url) {
    let origin: string | undefined;
    try {
      origin = new URL(url).origin;
    } catch {
      checks.push({ state: "fail", label: `Ugyldig adresse: ${url}` });
    }
    if (origin && daemonUp) {
      const resolved = await env.client.resolve(origin).catch(() => null);
      checks.push(
        resolved
          ? { state: "ok", label: `${origin} → ${resolved}` }
          : { state: "fail", label: `${origin}: fant ingen dev-server i et git-repo (kjører den? ligger mappen i et git-repo?)` },
      );
      repo = resolved ?? repo;
    } else if (origin) {
      checks.push({ state: "info", label: `${origin}: kan ikke sjekkes uten daemonen` });
    }
  }

  if (!repo) {
    checks.push({ state: "info", label: `Pins: ${env.cwd} er ikke i et git-repo – kjør i repoet eller gi en adresse: \`pek doctor http://localhost:3000\`` });
  } else if (daemonUp) {
    try {
      const sessions = await env.client.sessions(repo).catch(() => []);
      checks.push({
        state: "info",
        label: sessions.length ? `Claude-økter i repoet: ${sessions.length}` : "Claude-økter i repoet: ingen funnet",
        lines: sessions.map((s) => `${s.name ?? s.sessionId.slice(0, 8)} · ${s.kind}${s.status ? ` · ${s.status}` : ""} · ${s.cwd}`),
      });
      checks.push(pinsCheck(repo, await env.client.listPins(repo)));
    } catch (error) {
      checks.push({ state: "fail", label: `Pins i ${repo}: ${error instanceof Error ? error.message : String(error)}` });
    }
  }
  return checks;
}

function pinsCheck(repo: string, pins: Pin[]): Check {
  if (pins.length === 0) return { state: "info", label: `Pins i ${repo}: ingen ennå` };
  const counts = new Map<string, number>();
  for (const pin of pins) counts.set(pin.status, (counts.get(pin.status) ?? 0) + 1);
  const pending = pins.filter((p) => !p.delivered && !p.deliverTo && (p.status === "open" || p.status === "needs_input")).length;
  const summary = [...counts].map(([status, n]) => `${n} ${status}`).join(", ");
  const latest = [...pins].sort((a, b) => b.number - a.number).slice(0, MAX_PIN_LINES);
  return {
    state: "info",
    label: `Pins i ${repo}: ${summary}; ${pending} i køen`,
    lines: latest.map((p) => `${summarizePin(p)} · ${deliveryState(p)}`),
  };
}

function deliveryState(pin: Pin): string {
  if (pin.deliverTo) return `${pin.delivered ? "levert til" : "sendt til"} økt ${pin.deliverTo.slice(0, 8)}`;
  return pin.delivered ? "levert" : "i køen";
}

export function formatReport(checks: Check[], header = `pek doctor ${VERSION} · node ${process.version}`): string {
  const body = checks.map((c) => markLine(c.state, c.label, c.lines));
  return `${header}\n\n${body.join("\n")}\n`;
}

export async function runDoctor(url?: string): Promise<void> {
  const checks = await diagnose(defaultDoctorEnv(), url);
  process.stdout.write(formatReport(checks));
  process.exitCode = checks.some((c) => c.state === "fail") ? 1 : 0;
}
