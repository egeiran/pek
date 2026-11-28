import type { Pin, PinStatus } from "@pek/shared";

export const STATUS_LABEL: Record<PinStatus, string> = {
  open: "Åpen",
  in_progress: "Agenten jobber",
  needs_input: "Venter på deg",
  fixed: "Fikset",
  verified: "Verifisert",
  wontfix: "Avvist",
};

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

/** Pins the agent marked fixed since the last poll, for the «Pin #3 er fikset» toast. */
export function newlyFixed(before: readonly Pin[], after: readonly Pin[]): Pin[] {
  const was = new Map(before.map((pin) => [pin.id, pin.status]));
  return after.filter((pin) => pin.status === "fixed" && was.has(pin.id) && was.get(pin.id) !== "fixed");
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
