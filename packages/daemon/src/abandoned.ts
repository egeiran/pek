// A pin left «jobber» by a session that has ended (#40 E): it stays in_progress, so neither list_pins nor the hook's
// queue line took it up again. Now both do, marked, as long as no running session holds it: two sessions must not
// take the same pin. Pure, so the daemon (GET /pins, /deliver, PATCH) and the tests share one rule.
import type { Pin } from "@pek/shared";

/** A pin begun without a session (taken via list_pins) counts as left when nothing has happened to it for this long. */
export const ABANDONED_AFTER_MS = 30 * 60 * 1000;

/** How list_pins and the hook mark such a pin. */
export const ABANDONED_NOTE = "påbegynt av en økt som ikke kjører lenger";

/** The sessions the pin was sent or delivered to («Send til økt», the hook): the ones that hold it. */
export function holders(pin: Pick<Pin, "deliverTo" | "deliveredTo">): string[] {
  return [...new Set([pin.deliverTo, pin.deliveredTo].filter((id): id is string => !!id))];
}

/**
 * An in_progress pin no running session holds: none of its sessions is in `running`, or it has none and has not
 * changed for ABANDONED_AFTER_MS. `running` null: not known which sessions run, so a pin with a session is never
 * called left (unknown is not ended).
 */
export function isAbandoned(pin: Pin, running: ReadonlySet<string> | null, now = Date.now()): boolean {
  if (pin.status !== "in_progress") return false;
  const ids = holders(pin);
  if (ids.length === 0) return now - Date.parse(pin.updatedAt) > ABANDONED_AFTER_MS;
  return running !== null && !ids.some((id) => running.has(id));
}
