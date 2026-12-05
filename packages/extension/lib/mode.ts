// Pek-modus on dev pages (plan §7.12): ⌥⇧P makes a plain click and a plain drag point, without holding a key,
// until Esc or ⌥⇧P again. Background sends the toggle; it can come before React has mounted the overlay,
// so it is kept until the overlay subscribes (as the capture UI's «arm», lib/ref-mode.ts).
let pending = false;
const subscribers = new Set<() => void>();

/**
 * What the overlay has on (#40), for the capture UI beside it and the content script's answer to background:
 * `on`, pin Pek-modus; `box`, a pin box (a draft, or a saved pin taking more elements).
 */
export const pinMode = { on: false, box: false };

export function requestModeToggle(): void {
  if (subscribers.size === 0) pending = !pending; // two presses before the overlay is up: off again
  else for (const subscriber of subscribers) subscriber();
}

export function onModeToggle(subscriber: () => void): () => void {
  subscribers.add(subscriber);
  if (pending) {
    pending = false;
    subscriber();
  }
  return () => subscribers.delete(subscriber);
}

export const MODE_MESSAGE = "pek:toggle-mode";

/** For the content script: the listener that must exist before anything async happens. */
export function isModeMessage(message: unknown): boolean {
  return (message as { type?: string } | null)?.type === MODE_MESSAGE;
}
