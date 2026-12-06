import type { Pin, PinStatus } from "@pek/shared";
import type { DaemonContact, PekErrorCode } from "./messages";

export const STATUS_LABEL: Record<PinStatus, string> = {
  open: "Åpen",
  in_progress: "Agenten jobber",
  needs_input: "Venter på deg",
  fixed: "Fikset",
  verified: "Verifisert",
  wontfix: "Avvist",
};

/**
 * #25: the hook has handed the pin to a Claude session (it is in a prompt there), but the agent has not said it
 * works on it yet. Only sent pins are ever delivered; a queue pin is just mentioned (plan §7.6). An answer from the
 * page puts the pin back in play, undelivered, until the hook or get_replies brings it.
 */
export function pickedUp(pin: Pick<Pin, "status" | "delivered">): boolean {
  return pin.status === "open" && pin.delivered;
}

/** The pin's state in words, for the dot's tooltip, the card's chip and the lists on the rail. */
export function pinStateLabel(pin: Pick<Pin, "status" | "delivered">): string {
  return pickedUp(pin) ? "Plukket opp" : STATUS_LABEL[pin.status];
}

/** Errors that mean Pek cannot reach its daemon at all, as opposed to one request going wrong. */
const DAEMON_PROBLEMS: readonly PekErrorCode[] = ["daemon_down", "no_token", "bad_token", "old_daemon"];

/**
 * What the overlay should warn about after a call to the daemon (#26): a daemon problem from a failed call,
 * nothing after a call that worked, and no change after any other error (one bad request says nothing about
 * the daemon).
 */
export function daemonProblemAfter(current: PekErrorCode | null, result: { ok: true } | { ok: false; error: PekErrorCode }): PekErrorCode | null {
  if (result.ok) return null;
  return DAEMON_PROBLEMS.includes(result.error) ? result.error : current;
}

/**
 * The rail's warning after background says how the daemon last answered (#40): the new problem, or none when it
 * answered. «For gammel» stays until a check of its version says otherwise (an answer is no proof of the version).
 */
export function contactProblemAfter(current: PekErrorCode | null, contact: DaemonContact): PekErrorCode | null {
  return contact === null && current === "old_daemon" ? current : contact;
}

/** The daemon gone or refusing us: what the library shows with «Prøv igjen» (#40). */
export const CONTACT_PROBLEMS: readonly PekErrorCode[] = ["daemon_down", "no_token", "bad_token"];

/** The library's error line after a contact report (#40): a new contact problem, cleared when it answers again. */
export function libraryErrorAfter(current: PekErrorCode | null, contact: DaemonContact): PekErrorCode | null {
  if (contact) return contact;
  return current && CONTACT_PROBLEMS.includes(current) ? null : current;
}

/** Statuses that keep the page polling (plan §7.5). */
export const ACTIVE_STATUSES: readonly PinStatus[] = ["open", "in_progress", "needs_input"];

/**
 * Dots on the page: the active pins, and the fixed ones only when the user asks to see them («Vis N
 * fikset»). Verified and wontfix (also what «Fjern» sets) are done and never shown.
 */
export function shownOnPage(status: PinStatus, showFixed: boolean): boolean {
  return ACTIVE_STATUSES.includes(status) || (showFixed && status === "fixed");
}

/**
 * What «Fjern» sets: a fixed pin is done (verified), anything else is dropped (wontfix). Both are
 * hidden everywhere (dots, the hook, list_pins by default), the file stays, and «Angre» sets the old status back.
 */
export function removedStatus(status: PinStatus): PinStatus {
  return status === "fixed" ? "verified" : "wontfix";
}

/**
 * Pins the agent marked fixed since the last poll, for the «Pin #3 er fikset» toast: also one it marked verified
 * straight away (#40). The user's own «Fjern» on a fixed pin (verified) is not news.
 */
export function newlyFixed(before: readonly Pin[], after: readonly Pin[]): Pin[] {
  const was = new Map(before.map((pin) => [pin.id, pin.status]));
  return after.filter((pin) => {
    if (!was.has(pin.id)) return false;
    const previous = was.get(pin.id);
    if (pin.status === "fixed") return previous !== "fixed";
    return pin.status === "verified" && pin.statusBy === "agent" && previous !== "fixed" && previous !== "verified";
  });
}

/** Pins the agent turned down since the last poll (#40): «Agenten avviste #3: …». Never the user's own «Fjern». */
export function newlyRejected(before: readonly Pin[], after: readonly Pin[]): Pin[] {
  const was = new Map(before.map((pin) => [pin.id, pin.status]));
  return after.filter((pin) => pin.status === "wontfix" && pin.statusBy === "agent" && was.has(pin.id) && was.get(pin.id) !== "wontfix");
}

/** «Agenten avviste #3: Fonten kommer fra temaet». */
export function rejectToast(pin: Pick<Pin, "number" | "statusNote">): string {
  const note = pin.statusNote?.trim() ?? "";
  return `Agenten avviste #${pin.number}${note ? `: ${note.length > 90 ? `${note.slice(0, 89)}…` : note}` : ""}`;
}

/** Pins where the agent just asked the user something (plan §7.10), for the «agenten spør» toast. */
export function newlyAsking(before: readonly Pin[], after: readonly Pin[]): Pin[] {
  const was = new Map(before.map((pin) => [pin.id, pin.thread?.length ?? 0]));
  return after.filter((pin) => {
    const last = pin.thread?.at(-1);
    const seen = was.get(pin.id);
    return pin.status === "needs_input" && last?.from === "agent" && seen !== undefined && seen < (pin.thread?.length ?? 0);
  });
}

/** «#3: Tallet eller hele kortet?» */
export function askToast(pin: Pin): string {
  const question = pin.thread?.at(-1)?.text.trim() ?? "";
  return `#${pin.number}: ${question.length > 90 ? `${question.slice(0, 89)}…` : question}`;
}

/** «Pin #3 er fikset: Mindre padding» / «Pin #1 og #3 er fikset». */
export function fixedToast(pins: readonly Pin[]): string {
  const numbers = pins.map((pin) => `#${pin.number}`);
  const list = numbers.length > 1 ? `${numbers.slice(0, -1).join(", ")} og ${numbers.at(-1)}` : numbers[0];
  const note = pins.length === 1 ? pins[0]?.statusNote?.trim() : undefined;
  return `Pin ${list} er fikset${note ? `: ${note.length > 80 ? `${note.slice(0, 79)}…` : note}` : ""}`;
}
