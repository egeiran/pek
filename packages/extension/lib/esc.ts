// Esc (#40): one rule for both hosts (the overlay and the capture UI with the library). Each host says what it has
// open; Esc closes the top one, whichever field has focus. Anything that would be lost (a box with words, more
// elements or references; a saved pin's elements changed) comes back with «Angre» in the toast. With nothing of
// Pek's open, Esc is the page's.

/** Pek's layers, top first. */
export const ESC_ORDER = [
  "ref-box", //  a reference box (its «＋ Flere» first goes back to the box)
  "picker", //   «Send til økt»
  "pick-bar", // «＋ Flere» on a pin box (back to the box), or more elements on a saved pin (as it was, with «Angre»)
  "field", //    a field on a card: the comment being changed, «Hva er fortsatt galt?»
  "pin", //      the pin box or a dot's card, whichever is in front
  "list", //     the pin list or the daemon panel beside the rail
  "library", //  the library panel
  "captured", // «Fanget her» on another site
  "mode", //     Pek-modus for pins (the overlay, a dev page)
  "ref-mode", // Pek-modus for references (the capture UI, another site)
] as const;
export type EscLayer = (typeof ESC_ORDER)[number];

/** The top of what is open, or null when nothing is. */
export function topLayer(open: Iterable<EscLayer>): EscLayer | null {
  const set = new Set(open);
  return ESC_ORDER.find((layer) => set.has(layer)) ?? null;
}

// Both hosts live in one content script (dev pages): one registry, so whichever key listener runs first closes the
// top layer of either, once.
const closers = new Map<EscLayer, () => void>();

/**
 * Open (with how to close it) or closed (null). A host keeps its own layers up to date, in a layout effect: a passive
 * effect may run after the next key press, and an Esc right after a box opened then went to the layer below (#40).
 */
export function escLayer(layer: EscLayer, close: (() => void) | null): void {
  if (close) closers.set(layer, close);
  else closers.delete(layer);
}

/** Whether Esc is Pek's now. */
export function escIsOurs(): boolean {
  return closers.size > 0;
}

/** Close the top layer. False when nothing of Pek's is open. */
export function pressEsc(): boolean {
  const top = topLayer(closers.keys());
  if (!top) return false;
  closers.get(top)?.();
  return true;
}

/** Esc pressed in the library panel (an extension frame the content script cannot hear), passed on by background. */
export const ESC_MESSAGE = "pek:esc";

export function isEscMessage(message: unknown): boolean {
  return (message as { type?: string } | null)?.type === ESC_MESSAGE;
}

/** A host's key listener: Esc is Pek's while something of Pek's is open (never one being composed, never a script's). */
export function onEscKey(event: KeyboardEvent): boolean {
  if (event.key !== "Escape" || !event.isTrusted || event.isComposing || !escIsOurs()) return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (!event.repeat) pressEsc();
  return true;
}
