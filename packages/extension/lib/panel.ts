// The library panel's place on the page (plan §7.11): dragged by its bar, it snaps to an edge when
// let go near one, folds into a pill, and remembers where it was (per browser, not per site).
import { SIZES } from "./ui/sizes";

export const PANEL_KEY = "pek:panel";
export const PANEL_WIDTH = SIZES.panelWidth;
export const PANEL_MAX_HEIGHT = 580;
/** Distance kept from the window's edges, and how close counts as «at the edge». */
const MARGIN = 12;
const SNAP = 28;

export interface Viewport {
  width: number;
  height: number;
}

export interface PanelPlace {
  x: number;
  y: number;
  collapsed: boolean;
}

export function panelSize(viewport: Viewport, collapsed = false): { width: number; height: number } {
  if (collapsed) return { width: 132, height: 36 };
  return { width: Math.min(PANEL_WIDTH, viewport.width - 2 * MARGIN), height: Math.max(240, Math.min(PANEL_MAX_HEIGHT, viewport.height - 2 * MARGIN)) };
}

/** Right edge, vertically centred: out of the way of most pages' content. */
export function defaultPlace(viewport: Viewport): PanelPlace {
  const size = panelSize(viewport);
  return { x: viewport.width - size.width - MARGIN, y: Math.max(MARGIN, Math.round((viewport.height - size.height) / 2)), collapsed: false };
}

/** Inside the window, whatever the window did since (resized, a smaller screen). */
export function clampPlace(place: PanelPlace, viewport: Viewport): PanelPlace {
  const size = panelSize(viewport, place.collapsed);
  const x = Math.min(Math.max(MARGIN, place.x), Math.max(MARGIN, viewport.width - size.width - MARGIN));
  const y = Math.min(Math.max(MARGIN, place.y), Math.max(MARGIN, viewport.height - size.height - MARGIN));
  return { ...place, x: Math.round(x), y: Math.round(y) };
}

/** Let go within SNAP px of an edge: onto the edge (with the margin). */
export function snapPlace(place: PanelPlace, viewport: Viewport): PanelPlace {
  const size = panelSize(viewport, place.collapsed);
  const clamped = clampPlace(place, viewport);
  let { x, y } = clamped;
  const right = viewport.width - size.width - MARGIN;
  const bottom = viewport.height - size.height - MARGIN;
  if (x - MARGIN < SNAP) x = MARGIN;
  else if (right - x < SNAP) x = right;
  if (y - MARGIN < SNAP) y = MARGIN;
  else if (bottom - y < SNAP) y = bottom;
  return { ...clamped, x, y };
}

export function normalizePlace(raw: unknown, viewport: Viewport): PanelPlace {
  const value = (raw ?? {}) as Partial<Record<keyof PanelPlace, unknown>>;
  if (typeof value.x !== "number" || typeof value.y !== "number" || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return defaultPlace(viewport);
  return clampPlace({ x: value.x, y: value.y, collapsed: value.collapsed === true }, viewport);
}

/** «utløper om 3 d», «beholdes»: what the library says about a reference's expiry. */
export function expiryLabel(expiresAt: number | null, now: number): { text: string; soon: boolean } {
  if (expiresAt === null) return { text: "beholdes", soon: false };
  const days = Math.max(0, Math.ceil((expiresAt - now) / 86_400_000));
  return { text: days <= 1 ? "utløper i dag" : `utløper om ${days} d`, soon: days <= 7 };
}
