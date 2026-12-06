import { useCallback, useSyncExternalStore } from "react";
import { held, nextToast, pushToast, toastMs, type ToastItem, type Toasts } from "../toast-queue";
import { TOAST_MS } from "./sizes";
import type { Surface } from "../look";
import { Rich } from "./rich";

// One queue for the content script (#40): on a dev page both hosts (the overlay and the capture UI) live in it, and
// their toasts sit in the same place, so a toast from one must not cover an «Angre» from the other. Each toast says
// which host shows it.
type HostToast = ToastItem & { host: string };
const EMPTY: Toasts<HostToast> = { current: null, waiting: [] };
let state: Toasts<HostToast> = EMPTY;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
/**
 * When a toast's time is out, counted from when it was first shown. A toast with a button that was pushed aside and
 * comes back gets what is left of it (at least a moment to press it); one whose time ran out meanwhile does not come.
 */
const deadlines = new WeakMap<HostToast, number>();

function update(next: Toasts<HostToast>): void {
  if (next === state) return;
  const now = Date.now();
  while (next.current && held(next.current) && (deadlines.get(next.current) ?? Infinity) <= now) next = nextToast(next);
  const changed = next.current !== state.current;
  state = next;
  if (changed) {
    clearTimeout(timer);
    const current = state.current;
    if (current) {
      const deadline = deadlines.get(current);
      if (deadline === undefined) deadlines.set(current, now + toastMs(current));
      const ms = deadline === undefined ? toastMs(current) : Math.max(deadline - now, TOAST_MS.plain);
      timer = setTimeout(() => state.current === current && update(nextToast(state)), ms);
    }
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The queue as one host sees it: the current toast when it is this host's (`show` adds one, `done` takes it away). */
export function useToasts(host: string): {
  toasts: Toasts<ToastItem>;
  show: (text: string, action?: ToastItem["action"], wait?: boolean) => void;
  done: () => void;
} {
  const all = useSyncExternalStore(subscribe, () => state);
  const show = useCallback(
    (text: string, action?: ToastItem["action"], wait = false) => update(pushToast(state, { text, action, host }, wait)),
    [host],
  );
  const done = useCallback(() => update(nextToast(state)), []);
  return { toasts: all.current?.host === host ? all : EMPTY, show, done };
}

/** The toast at the bottom of the window, with its button and «+N» when more wait. Only a real click presses it. */
export function ToastView({ toasts, done, surface }: { toasts: Toasts<ToastItem>; done: () => void; surface: Surface }) {
  const toast = toasts.current;
  if (!toast) return null;
  return (
    <div className="pek-toast" data-surface={surface} role="status" data-testid="toast">
      <span className="pek-toast__text">
        <Rich text={toast.text} />
      </span>
      {toast.action && (
        <button
          type="button"
          className="pek-toast__action pek-button pek-button--soft pek-button--sm pek-button--round"
          tabIndex={-1}
          onClick={(event) => {
            if (!event.isTrusted || event.detail === 0) return;
            const run = toast.action?.run;
            done();
            run?.();
          }}
        >
          {toast.action.label}
        </button>
      )}
      {toasts.waiting.length > 0 && (
        <span className="pek-toast__more" data-testid="toast-more" title={`${toasts.waiting.length} til venter`}>
          +{toasts.waiting.length}
        </span>
      )}
    </div>
  );
}
