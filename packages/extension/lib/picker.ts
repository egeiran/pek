// «Send til økt» picker (plan §7.6): which rows it shows and how they read. Pure, so it is unit-tested.
import type { PermissionMode, SessionInfo } from "@pek/shared";

export type PickerOption = { kind: "session"; session: SessionInfo } | { kind: "terminal" };

/** What the picker cycles through for a new session. `plan` exists in the API, not in the picker. */
export const PERMISSION_MODES: readonly PermissionMode[] = ["auto", "acceptEdits", "manual"];

export const PERMISSION_LABEL: Record<PermissionMode, string> = {
  auto: "auto",
  acceptEdits: "redigerer fritt",
  manual: "spør om alt",
  plan: "bare plan",
};

/**
 * Existing sessions first (the daemon sorts them best first), then «Ny økt i Terminal». Background
 * sessions are left out for now: nothing wakes them with a pin, and finished ones stay listed (plan §7.6).
 */
export function pickerOptions(sessions: readonly SessionInfo[]): PickerOption[] {
  const usable = sessions.filter((session) => session.kind !== "background");
  return [...usable.map((session): PickerOption => ({ kind: "session", session })), { kind: "terminal" }];
}

/** The pins the picker sends (#31): «#3», «#3 og #4», «#3, #4 og #5»; more than four: «7 pins». */
export function pinsLabel(numbers: readonly number[]): string {
  if (numbers.length > 4) return `${numbers.length} pins`;
  const tags = numbers.map((n) => `#${n}`);
  return tags.length <= 1 ? (tags[0] ?? "") : `${tags.slice(0, -1).join(", ")} og ${tags.at(-1)}`;
}

export function nextPermission(mode: PermissionMode): PermissionMode {
  const index = PERMISSION_MODES.indexOf(mode);
  return PERMISSION_MODES[(index + 1) % PERMISSION_MODES.length] ?? "auto";
}

/** The session's own title (/rename, or the one Claude gives it), else Claude Code's name for it. */
export function sessionTitle(session: SessionInfo): string {
  return session.title || session.name || `Økt ${session.sessionId.slice(0, 8)}`;
}

/** What the user last wrote there, quoted: tells two sessions in the same repo apart. */
export function sessionPrompt(session: SessionInfo): string | undefined {
  const text = session.lastPrompt?.trim();
  if (!text) return undefined;
  return `«${text.length > 80 ? `${text.slice(0, 79)}…` : text}»`;
}

/**
 * The card's line about where a sent pin is: a session's name, never its id (plan §7.6). `listed`:
 * the session list was fetched, so a name that is missing means the session is gone.
 */
export function deliveryLabel(delivered: boolean, name: string | undefined, listed: boolean, status?: SessionInfo["status"]): string {
  // #25: what the session does right now («jobber», «venter på deg», «ledig»), when Claude Code says.
  const now = status ? ` · ${STATUS_LABEL[status]}` : "";
  if (name) return `${delivered ? "levert til" : "i kø hos"} «${name}»${now}`;
  if (delivered) return `levert${now}`;
  return listed ? "i kø hos en økt som ikke kjører lenger" : "i kø";
}

export function ago(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return "nå";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min siden`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} t siden`;
  return `${Math.round(hours / 24)} d siden`;
}

const STATUS_LABEL: Record<NonNullable<SessionInfo["status"]>, string> = { busy: "jobber", idle: "ledig", waiting: "venter på svar" };

/**
 * «terminal · ledig · aktiv 3 min siden · butikk-40». `unknown` = seen by the hook only,
 * e.g. VS Code. Claude Code's own name comes last when the row shows a title instead.
 */
export function sessionMeta(session: SessionInfo, now: number): string {
  const kind = session.kind === "interactive" ? "terminal" : session.kind === "background" ? "bakgrunn" : "annen app";
  const status = session.status ? STATUS_LABEL[session.status] : undefined;
  const active = Math.max(session.lastPromptAt ?? 0, session.lastActiveAt ?? 0);
  const when = active ? `aktiv ${ago(active, now)}` : session.startedAt ? `startet ${ago(session.startedAt, now)}` : undefined;
  const name = session.title && session.name && session.name !== session.title ? session.name : undefined;
  return [kind, status, when, name].filter(Boolean).join(" · ");
}
