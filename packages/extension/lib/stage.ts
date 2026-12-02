// The pictures of a reference with several (#35): those in the window from one screenshot, the rest by scrolling to
// them, a window at a time. Only the scroll moves, and it is put back however this ends. What a page does with its
// scroll (smooth, sticky, lazy images) may cost a picture, never the reference.
import { showsIn, type Rect } from "./crop";

/** Chrome takes two screenshots a second (captureVisibleTab). */
export const ROUND_GAP_MS = 550;
/** Windows to scroll to at most, after the first. */
export const MAX_ROUNDS = 5;

export interface StageDeps {
  rectOf: (el: Element) => Rect;
  viewport: () => { width: number; height: number };
  /** Takes these in one screenshot; the ones that came out. */
  take: (shots: { index: number; rect: Rect }[]) => Promise<number[]>;
  /** The user pressed Esc, or the tab is not showing: no more pictures. */
  stopped: () => boolean;
  scrollTo: (el: Element) => void;
  /** Where everything that may scroll is now, and back there again. */
  remember: (els: readonly Element[]) => () => void;
  wait: (ms: number) => Promise<void>;
}

/** Takes a picture of each; returns the indexes that got one. */
export async function stagePictures(els: readonly Element[], deps: StageDeps): Promise<Set<number>> {
  const done = new Set<number>();
  const left = () => els.map((el, index) => ({ el, index })).filter(({ el, index }) => !done.has(index) && el.isConnected);
  const round = async (): Promise<void> => {
    if (deps.stopped()) return;
    const viewport = deps.viewport();
    const shots = left()
      .map(({ el, index }) => ({ index, rect: deps.rectOf(el) }))
      .filter(({ rect }) => showsIn(rect, viewport));
    if (shots.length > 0) for (const index of await deps.take(shots)) done.add(index);
  };
  await round();
  if (left().length === 0) return done;
  const restore = deps.remember(els);
  try {
    const tried = new Set<number>();
    for (let i = 0; i < MAX_ROUNDS; i++) {
      const next = left().find(({ index }) => !tried.has(index));
      if (!next || deps.stopped()) break;
      tried.add(next.index);
      deps.scrollTo(next.el);
      await deps.wait(ROUND_GAP_MS); // the quota, and time for what loads when it shows
      await round();
    }
  } finally {
    restore();
  }
  return done;
}

/** Positions of the window and of every scroll container round these elements. */
export function rememberScroll(els: readonly Element[]): () => void {
  const at = new Map<Element, { left: number; top: number }>();
  for (const el of els) for (let parent = el.parentElement; parent; parent = parent.parentElement) if (parent.scrollTop !== 0 || parent.scrollLeft !== 0 || parent.scrollHeight > parent.clientHeight || parent.scrollWidth > parent.clientWidth) at.set(parent, { left: parent.scrollLeft, top: parent.scrollTop });
  const x = scrollX;
  const y = scrollY;
  return () => {
    for (const [el, { left, top }] of at) el.scrollTo({ left, top, behavior: "instant" });
    window.scrollTo({ left: x, top: y, behavior: "instant" });
  };
}
