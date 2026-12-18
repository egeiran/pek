// `pek hook` (plan §8), for two of Claude Code's hook events:
// - UserPromptSubmit: prints the pins sent to this session in full and mentions new queued pins in
//   one line; Claude Code adds stdout to the prompt's context.
// - Stop: when the agent finishes a turn and pins were sent here meanwhile (or the user answered a
//   question), it answers {"decision":"block","reason":…} so the agent goes on with them: pins
//   sent to a busy session are picked up without the user typing anything (plan §7.6).
// Must never fail hard: any problem (daemon down, bad stdin, no repo) → exit 0, no output.
import { summarizePin, type Pin } from "@pek/shared";
import { z } from "zod";
import { ABANDONED_NOTE } from "./abandoned.js";
import { DaemonClient, type QueueEntry } from "./client.js";
import { repoFamily } from "./repo-root.js";

/** The part of Claude Code's hook input we use; everything else is ignored. */
const HookInput = z.object({
  cwd: z.string().min(1),
  session_id: z.string().uuid().optional().catch(undefined),
  hook_event_name: z.string().optional().catch(undefined),
  stop_hook_active: z.boolean().optional().catch(undefined),
});

/**
 * Which of our two events this is. Delivering marks pins delivered, so an event whose output
 * nobody reads (the command copied to SubagentStop, SessionStart …) must deliver nothing.
 * No name at all: an older Claude Code; only Stop sends `stop_hook_active`.
 */
function hookEvent(input: z.infer<typeof HookInput>): "prompt" | "stop" | null {
  const name = input.hook_event_name ?? (input.stop_hook_active === undefined ? "UserPromptSubmit" : "Stop");
  return name === "UserPromptSubmit" ? "prompt" : name === "Stop" ? "stop" : null;
}

const DAEMON_TIMEOUT_MS = 400;
const HARD_EXIT_MS = 1500;

/** More than this and the rest is only counted: the full list is one list_pins away. */
export const MAX_HOOK_PINS = 20;

/** «#4, #5» (and « …» past MAX_HOOK_PINS). */
const numbers = (pins: readonly { number: number }[]) =>
  pins.slice(0, MAX_HOOK_PINS).map((p) => `#${p.number}`).join(", ") + (pins.length > MAX_HOOK_PINS ? " …" : "");

/**
 * `pins`: sent to this session («Send til økt»), or every new pin from a daemon/hook without
 * session ids. `waiting`: the repo's queue part, told once per session: new pins and pins begun by a session that
 * has ended (#40 E) only mentioned, and an answer on a pin sent to no running session in full (#40 E).
 */
export function formatHookOutput(
  allPins: readonly Pin[],
  waiting: readonly Omit<QueueEntry, "id">[] = [],
  sent = false,
  /** «stop»: there is no new message from the user; the pins themselves are what to do now. */
  mode: "prompt" | "stop" = "prompt",
): string {
  const lines: string[] = [];
  // A pin back here because the user answered a question on it (plan §7.10).
  const answered = allPins.filter((pin) => pin.thread?.at(-1)?.from === "user"); // `?.`: the hook must not throw on an odd pin
  const pins = allPins.filter((pin) => !answered.includes(pin));
  // The queue's answers come whole, the rest of the queue by number. `?.`: as above.
  const isReply = (w: Omit<QueueEntry, "id">): w is Omit<QueueEntry, "id"> & { answered: Pin } => w.answered?.thread?.at(-1)?.from === "user";
  const replies = waiting.filter(isReply).map((w) => w.answered);
  const queued = waiting.filter((w) => !isReply(w));
  const fresh = queued.filter((w) => !w.abandoned);
  const left = queued.filter((w) => w.abandoned);
  if (answered.length) {
    lines.push(`[Pek] Brukeren svarte i nettleseren på ${answered.length === 1 ? "spørsmålet" : "spørsmålene"} på ${answered.map((p) => `#${p.number}`).join(", ")}:`);
    lines.push(...answered.slice(0, MAX_HOOK_PINS).map(summarizePin));
  }
  if (pins.length) {
    const n = pins.length;
    lines.push(
      sent
        ? `[Pek] Brukeren sendte ${n === 1 ? "1 pin" : `${n} pins`} til denne økten fra nettleseren:`
        : n === 1
          ? "[Pek] 1 ny pin i dette repoet:"
          : `[Pek] ${n} nye pins i dette repoet:`,
    );
    lines.push(...pins.slice(0, MAX_HOOK_PINS).map(summarizePin));
    const rest = n - MAX_HOOK_PINS;
    if (rest > 0) lines.push(`… og ${rest} til. Se dem med pek.list_pins.`);
    lines.push("Bruk MCP-verktøyet pek.get_pin for detaljer og pek.get_screenshot ved behov.");
  }
  if (replies.length) {
    // Sent to no session that runs, so every session in the repo hears it once: the one that asked is among them.
    const one = replies.length === 1;
    lines.push(`[Pek] Brukeren svarte i nettleseren på ${one ? "spørsmålet" : "spørsmålene"} på ${numbers(replies)} (${one ? "en pin" : "pins"} i køen for dette repoet):`);
    lines.push(...replies.slice(0, MAX_HOOK_PINS).map(summarizePin));
    lines.push(
      `Svaret gjelder et spørsmål en agent stilte på ${one ? "pinen" : "pinene"}. Var det du som spurte, fortsett hvis det passer med det brukeren skriver nå, og sett status selv; ellers vent til brukeren ber om det.`,
    );
  }
  if (queued.length) {
    const sentences: string[] = [];
    if (fresh.length) sentences.push(`${fresh.length === 1 ? "1 ny pin venter" : `${fresh.length} nye pins venter`} i køen for dette repoet (${numbers(fresh)}).`);
    if (left.length) {
      const where = fresh.length ? "" : " i dette repoet";
      sentences.push(`${left.length === 1 ? "1 pin" : `${left.length} pins`}${where} er ${ABANDONED_NOTE} (${numbers(left)}).`);
    }
    lines.push(`[Pek] ${sentences.join(" ")} Hent dem med pek.list_pins når brukeren ber om det (f.eks. «fiks pinsene mine»).`);
  }
  if (!lines.length) return "";
  if (mode === "stop") {
    // Claude Code does not let an agent start new work from a hook without the user's yes (auto mode
    // blocked it in a real session, 28.11). So the agent asks, and the user's «ja» is the go-ahead.
    lines.push(
      pins.length
        ? "Dette kom mens du jobbet. Ikke start på det ennå: oppsummer det for brukeren på én linje og spør om du skal ta det nå (f.eks. «Skal jeg ta #4 nå?»). Vent på svaret."
        : "Svaret kom mens du jobbet. Si kort hva du vil gjøre ut fra det, og spør brukeren om du skal fortsette. Vent på svaret.",
      "",
    );
    return lines.join("\n");
  }
  if (!pins.length && !queued.length) {
    // Only answers: each says what to do with it.
    if (answered.length) lines.push("Svaret gjelder spørsmålet som ble stilt på pinen. Fortsett med den hvis det passer med det brukeren skriver nå, og sett status selv.");
    lines.push("");
    return lines.join("\n");
  }
  lines.push(
    sent && !queued.length
      ? "Brukeren valgte denne økten for dem. Følg det brukeren skriver i denne meldingen."
      : "Ikke gjør noe med dem før brukeren ber om det.",
    "",
  );
  return lines.join("\n");
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

export async function hookOutput(stdin: string, client: DaemonClient): Promise<string> {
  const input = HookInput.safeParse(JSON.parse(stdin));
  if (!input.success) return "";
  const sessionId = input.data.session_id;
  const event = hookEvent(input.data);
  if (!event) return "";
  if (event === "stop") {
    // Only pins aimed at this very session: a turn never continues for the queue (plan §7.6).
    if (!sessionId) return "";
    const settled = await Promise.allSettled(repoFamily(input.data.cwd).map((repo) => client.deliver(repo, sessionId, { sentOnly: true })));
    const pins = settled.flatMap((r) => (r.status === "fulfilled" ? r.value.pins : []));
    if (!pins.length) return "";
    return JSON.stringify({ decision: "block", reason: formatHookOutput(pins, [], true, "stop") });
  }
  // In a linked worktree, the main checkout's pins count too (that is usually where the dev server runs).
  // allSettled: one failing call (e.g. a symlinked .pek in the main checkout) must not swallow what
  // the other already marked delivered.
  const settled = await Promise.allSettled(repoFamily(input.data.cwd).map((repo) => client.deliver(repo, sessionId)));
  const results = settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const pins = results.flatMap((r) => r.pins);
  const waiting = results.flatMap((r) => r.waiting);
  return formatHookOutput(pins, waiting, sessionId !== undefined && pins.length > 0 && pins.every((p) => p.deliverTo === sessionId));
}

export async function runHook(): Promise<void> {
  // Last line of defence: whatever hangs, Claude Code gets a clean exit 0.
  setTimeout(() => process.exit(0), HARD_EXIT_MS).unref();
  process.on("uncaughtException", () => process.exit(0));
  process.on("unhandledRejection", () => process.exit(0));
  try {
    const output = await hookOutput(await readStdin(), new DaemonClient({ timeoutMs: DAEMON_TIMEOUT_MS }));
    if (output) process.stdout.write(output);
  } catch {
    // daemon down, no token, bad JSON: say nothing
  }
  process.exitCode = 0;
}
