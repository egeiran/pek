import { describe, expect, it } from "vitest";
import { MAX_WAITING, nextToast, NO_TOASTS, pushToast, toastMs, type ToastItem, type Toasts } from "@/lib/toast-queue";
import { TOAST_MS } from "@/lib/ui/sizes";

const undo: ToastItem = { text: "Utkastet er lukket", action: { label: "Angre", run: () => {} } };
const fixed: ToastItem = { text: "Pin #3 er fikset", action: { label: "Vis", run: () => {} } };
const plain = (text: string): ToastItem => ({ text });

describe("one toast at a time (#40, board 2 B)", () => {
  it("shows a toast at once when none is up, and a plain one gives way to the next", () => {
    let state: Toasts = pushToast(NO_TOASTS, plain("Lagret"));
    expect(state.current?.text).toBe("Lagret");
    state = pushToast(state, plain("Kopiert"));
    expect(state).toEqual({ current: plain("Kopiert"), waiting: [] });
  });

  it("never lets the polling take an «Angre» away early: it waits, then shows", () => {
    let state: Toasts = pushToast(NO_TOASTS, undo);
    state = pushToast(state, fixed, true);
    expect(state.current).toBe(undo);
    expect(state.waiting).toEqual([fixed]);
    state = nextToast(state); // its time is out, or «Angre» was pressed
    expect(state.current).toBe(fixed);
    expect(state.waiting).toEqual([]);
    expect(nextToast(state)).toEqual({ current: null, waiting: [] });
  });

  it("says the same words only once", () => {
    let state: Toasts = pushToast(NO_TOASTS, undo);
    state = pushToast(state, plain("Pin #4 er fikset"), true);
    state = pushToast(state, plain("Pin #4 er fikset"), true);
    state = pushToast(state, { ...undo }, true);
    expect(state.waiting.map((toast) => toast.text)).toEqual(["Pin #4 er fikset"]);
  });

  it("keeps at most a few waiting, dropping the oldest without a button first", () => {
    let state: Toasts = pushToast(NO_TOASTS, undo);
    state = pushToast(state, fixed, true);
    for (let i = 0; i < MAX_WAITING + 2; i++) state = pushToast(state, plain(`melding ${i}`), true);
    expect(state.waiting).toHaveLength(MAX_WAITING);
    expect(state.waiting[0]).toBe(fixed);
    expect(state.waiting.at(-1)?.text).toBe(`melding ${MAX_WAITING + 1}`);
  });

  it("shows the answer to the user's own action at once; the «Angre» it pushed aside comes right after, then the rest", () => {
    let state: Toasts = pushToast(NO_TOASTS, undo);
    state = pushToast(state, fixed, true);
    state = pushToast(state, plain("Lagre eller avbryt den åpne boksen først"));
    expect(state.current?.text).toBe("Lagre eller avbryt den åpne boksen først");
    expect(state.waiting).toEqual([undo, fixed]);
    state = nextToast(state);
    expect(state.current).toBe(undo);
  });

  it("drops a plain toast that is up when the next comes, but never one with a button", () => {
    let state: Toasts = pushToast(NO_TOASTS, plain("Kopiert"));
    state = pushToast(state, undo);
    expect(state).toEqual({ current: undo, waiting: [] });
    const removed: ToastItem = { text: "Pin #2 fjernet", action: { label: "Angre", run: () => {} } };
    state = pushToast(state, removed);
    expect(state.current).toBe(removed);
    expect(state.waiting).toEqual([undo]);
  });

  it("holds one with a button for longer", () => {
    expect(toastMs(undo)).toBe(TOAST_MS.action);
    expect(toastMs(plain("x"))).toBe(TOAST_MS.plain);
  });
});
