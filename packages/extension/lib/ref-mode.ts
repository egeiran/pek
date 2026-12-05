// Shared by the overlay and the capture UI in the same content script (dev pages): while the
// capture UI is armed (⌥⇧P) or has a reference open, the overlay leaves the pointer and keys alone.
// On other sites there is no overlay; the capture UI has this to itself.
// `empty`: the open reference box has nothing that closing it would throw away; `adding`: its «＋ Flere» is on, so
// plain presses add pictures to it; `takesMore`: ⇧-presses add pictures to it (an element box, #35, #40).
export const refMode = { armed: false, drafting: false, empty: true, adding: false, takesMore: false };

/** What closing a reference box would throw away (#40): the note, more pictures, a recorded motion. */
export function refHasInput(draft: { note: string; more: readonly unknown[]; motion: { state: string } } | null): boolean {
  if (!draft) return false;
  return draft.note.trim() !== "" || draft.more.length > 0 || draft.motion.state === "done" || draft.motion.state === "countdown" || draft.motion.state === "recording";
}

/**
 * Pin Pek-modus on a dev page, with a reference box open (#40): a plain click is the mode's, so the box gives way when
 * it is empty («cancel»), and otherwise stays and says why («nudge»). The overlay asks; the capture UI answers.
 */
export type RefRequest = "cancel" | "nudge";
const refRequestSubscribers = new Set<(request: RefRequest) => void>();
export function requestRef(request: RefRequest): void {
  for (const subscriber of refRequestSubscribers) subscriber(request);
}
export function onRefRequest(subscriber: (request: RefRequest) => void): () => void {
  refRequestSubscribers.add(subscriber);
  return () => refRequestSubscribers.delete(subscriber);
}

/**
 * The wake key or the toolbar icon with a box open (#40): Chrome now lets Pek record this tab, and nothing else
 * changes (the mode stays as it is). From background via the content script, like «arm».
 */
export const INVOKED_MESSAGE = "pek:invoked";
/** Background's question before the wake key or the icon toggles anything: is a box (pin or reference) open here? */
export const BOX_OPEN_MESSAGE = "pek:box-open";
const invokedSubscribers = new Set<() => void>();
export function requestInvoked(): void {
  for (const subscriber of invokedSubscribers) subscriber();
}
export function onInvoked(subscriber: () => void): () => void {
  invokedSubscribers.add(subscriber);
  return () => invokedSubscribers.delete(subscriber);
}
export function isInvokedMessage(message: unknown): boolean {
  return (message as { type?: string } | null)?.type === INVOKED_MESSAGE;
}
export function isBoxOpenMessage(message: unknown): boolean {
  return (message as { type?: string } | null)?.type === BOX_OPEN_MESSAGE;
}

/** Pek has two hosts on a dev page (the overlay, and the capture UI with the library): neither is the page's. */
export function isPekHost(node: EventTarget | null): boolean {
  return node instanceof Element && (node.tagName === "PEK-OVERLAY" || node.tagName === "PEK-REFS");
}
/** An event in any of Pek's own UI, whichever host it is in. */
export function inPek(event: Event): boolean {
  return event.composedPath().some(isPekHost);
}

/** ⌥⇧ is «save as reference», ⌥ alone is «pin» (plan §7.11). */
export function isReferenceGesture(event: { shiftKey: boolean; altKey: boolean }): boolean {
  return event.shiftKey && event.altKey;
}

/**
 * The wake key's «arm» message comes right after background injects the script, before React has
 * mounted the capture UI. The content script registers its message listener synchronously and
 * calls requestArm; the UI picks a pending request up when it mounts (onArm).
 */
let pendingArm = false;
const armSubscribers = new Set<() => void>();

export function requestArm(): void {
  if (armSubscribers.size === 0) pendingArm = true;
  else for (const subscriber of armSubscribers) subscriber();
}

export function onArm(subscriber: () => void): () => void {
  armSubscribers.add(subscriber);
  if (pendingArm) {
    pendingArm = false;
    subscriber();
  }
  return () => armSubscribers.delete(subscriber);
}

/** For the content scripts: the listener that must exist before anything async happens. */
export function isArmMessage(message: unknown): boolean {
  return (message as { type?: string } | null)?.type === "pek:arm-capture";
}

/**
 * The library panel: «alle» in the pin popover and the library button on the rail open it in RefCapture's host
 * (#30; the toolbar icon turns on Pek-modus now). A request that comes before the UI has mounted is kept, as for «arm».
 */
/** `beside`: the rail's library button, which also closes it; with `open`, it only opens (or stays open). */
type PanelRequest = boolean | "toggle" | { pick: string } | { beside: true; open?: true };
let pendingPanel: PanelRequest | null = null;
const panelSubscribers = new Set<(open: PanelRequest) => void>();

export function requestPanel(open: PanelRequest = true): void {
  if (panelSubscribers.size === 0) pendingPanel = open;
  else for (const subscriber of panelSubscribers) subscriber(open);
}

export function onPanel(subscriber: (open: PanelRequest) => void): () => void {
  panelSubscribers.add(subscriber);
  if (pendingPanel !== null) {
    const open = pendingPanel;
    pendingPanel = null;
    subscriber(open);
  }
  return () => panelSubscribers.delete(subscriber);
}

/** The overlay hides itself for a pin's screenshot; the panel (another host) must hide too. */
const hideSubscribers = new Set<(hidden: boolean) => void>();
export function requestHide(hidden: boolean): void {
  for (const subscriber of hideSubscribers) subscriber(hidden);
}
export function onHide(subscriber: (hidden: boolean) => void): () => void {
  hideSubscribers.add(subscriber);
  return () => hideSubscribers.delete(subscriber);
}

/** The library panel was closed (#31): what it attached to (the pins picked in the list) is let go. */
const closedSubscribers = new Set<() => void>();
export function panelClosed(): void {
  for (const subscriber of closedSubscribers) subscriber();
}
export function onPanelClosed(subscriber: () => void): () => void {
  closedSubscribers.add(subscriber);
  return () => closedSubscribers.delete(subscriber);
}
