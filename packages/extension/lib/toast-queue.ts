// Toasts (#40, board 2 B): one at a time. What the polling has to say («Pin #3 er fikset», «agenten spør») waits while a
// toast with a button («Angre», «Vis», «Svar») is up, and that toast shows «+N». The answer to what you just did
// yourself shows at once (you have moved on), and a toast with a button it pushes aside comes back right after it:
// an «Angre» is never lost before its time is out.
import { TOAST_MS } from "./ui/sizes";

export interface ToastItem {
  text: string;
  action?: { label: string; run: () => void };
}

export interface Toasts<T extends ToastItem = ToastItem> {
  current: T | null;
  waiting: T[];
}

export const NO_TOASTS: Toasts<never> = { current: null, waiting: [] };

/** How many may wait: more than this is noise, the oldest without a button go first. */
export const MAX_WAITING = 4;

/** A toast with a button is held for its time. */
export function held(toast: ToastItem): boolean {
  return toast.action !== undefined;
}

export function toastMs(toast: ToastItem): number {
  return held(toast) ? TOAST_MS.action : TOAST_MS.plain;
}

/**
 * A new toast. `wait` (from the polling): shown at once unless one with a button is up, else it waits (the same words
 * only once). Without: the answer to the user's own action, shown at once; one with a button that was up comes first
 * after it.
 */
export function pushToast<T extends ToastItem>(state: Toasts<T>, next: T, wait = false): Toasts<T> {
  const current = state.current;
  if (!current) return { current: next, waiting: state.waiting };
  if (!held(current)) return { current: next, waiting: state.waiting };
  if (!wait) return { current: next, waiting: capped([current, ...state.waiting]) };
  if (current.text === next.text || state.waiting.some((toast) => toast.text === next.text)) return state;
  return { current, waiting: capped([...state.waiting, next]) };
}

/** At most MAX_WAITING: the oldest without a button goes first; with only buttons left, the newest. */
function capped<T extends ToastItem>(waiting: T[]): T[] {
  const kept = [...waiting];
  while (kept.length > MAX_WAITING) {
    const plain = kept.findIndex((toast) => !held(toast));
    kept.splice(plain >= 0 ? plain : kept.length - 1, 1);
  }
  return kept;
}

/** The current one is done (its time is out, or its button was pressed): the next that waits. */
export function nextToast<T extends ToastItem>(state: Toasts<T>): Toasts<T> {
  const [current = null, ...waiting] = state.waiting;
  return { current, waiting };
}
