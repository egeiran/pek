import { useCallback, useEffect, useState } from "react";
import { nextToast, NO_TOASTS, pushToast, toastMs, type ToastItem, type Toasts } from "../toast-queue";
import type { Surface } from "../look";
import { Rich } from "./rich";

/** The toast queue of one host (lib/toast-queue.ts): `show` adds one, `done` takes the current away. */
export function useToasts(): {
  toasts: Toasts<ToastItem>;
  show: (text: string, action?: ToastItem["action"], wait?: boolean) => void;
  done: () => void;
} {
  const [toasts, setToasts] = useState<Toasts<ToastItem>>(NO_TOASTS);
  const show = useCallback(
    (text: string, action?: ToastItem["action"], wait = false) => setToasts((state) => pushToast(state, { text, action }, wait)),
    [],
  );
  const done = useCallback(() => setToasts((state) => nextToast(state)), []);
  const current = toasts.current;
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => setToasts((state) => (state.current === current ? nextToast(state) : state)), toastMs(current));
    return () => clearTimeout(timer);
  }, [current]);
  return { toasts, show, done };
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
