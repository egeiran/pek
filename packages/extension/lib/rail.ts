// The rail (plan §7.8, #30): Pek's controls, on the middle of one edge of the window. Drag it and let go: it goes
// to the nearest of the four places. One for every site, remembered per browser, like the library panel (lib/panel.ts).
import type { PanelPlace, Viewport } from "./panel";

export type Edge = "left" | "right" | "top" | "bottom";

export const RAIL_KEY = "pek:rail";
export const DEFAULT_EDGE: Edge = "right";
/** The rail's thickness and its distance from the edge (style.css `.pek-dock`), for what opens beside it. */
export const RAIL_THICKNESS = 44;
export const RAIL_GAP = 10;
/** A press on the rail that moves less than this is a click on one of its buttons, not a drag. */
export const DRAG_SLOP = 4;

const EDGES: readonly Edge[] = ["left", "right", "top", "bottom"];

export function normalizeEdge(raw: unknown): Edge {
  const edge = (raw as { edge?: unknown } | null)?.edge;
  return EDGES.includes(edge as Edge) ? (edge as Edge) : DEFAULT_EDGE;
}

export interface Point {
  x: number;
  y: number;
}

/** The places the rail can be: the middle of each edge (the middle of the rail there). */
export function railPlaces(viewport: Viewport): Record<Edge, Point> {
  const off = RAIL_GAP + RAIL_THICKNESS / 2;
  return {
    left: { x: off, y: viewport.height / 2 },
    right: { x: viewport.width - off, y: viewport.height / 2 },
    top: { x: viewport.width / 2, y: off },
    bottom: { x: viewport.width / 2, y: viewport.height - off },
  };
}

/**
 * The place nearest to where the rail is. To the places, not the edges (3.12): along the bottom, the bottom edge is
 * always the nearest, so a rail dragged to the right down there used to go back to where it came from. On a tie, the
 * sides before top and bottom (their middle is freer).
 */
export function nearestPlace(point: Point, viewport: Viewport): Edge {
  const places = railPlaces(viewport);
  let best: Edge = "left";
  for (const edge of EDGES) if (Math.hypot(point.x - places[edge].x, point.y - places[edge].y) < Math.hypot(point.x - places[best].x, point.y - places[best].y)) best = edge;
  return best;
}

/** How far a throw carries: this many ms at the speed it was let go with, and no further than `THROW_MAX`. */
export const THROW_MS = 140;
export const THROW_MAX = 320;
/** The moves that say how fast it was going: the last of them. Held still before letting go is no throw. */
export const THROW_WINDOW_MS = 80;

/** Where the rail would come to rest: let go in the middle of a movement, it goes on a little (a throw), inside the window. */
export function restOf(moves: readonly (Point & { t: number })[], now: number, viewport: Viewport): Point {
  const last = moves.at(-1) ?? { x: 0, y: 0, t: now };
  const first = moves.find((move) => now - move.t <= THROW_WINDOW_MS);
  if (!first || last.t <= first.t) return { x: last.x, y: last.y };
  const vx = (last.x - first.x) / (last.t - first.t);
  const vy = (last.y - first.y) / (last.t - first.t);
  const far = Math.hypot(vx, vy) * THROW_MS;
  const scale = far > THROW_MAX ? THROW_MAX / far : 1;
  const inside = (value: number, max: number) => Math.min(Math.max(0, value), max);
  return { x: inside(last.x + vx * THROW_MS * scale, viewport.width), y: inside(last.y + vy * THROW_MS * scale, viewport.height) };
}

export function horizontal(edge: Edge): boolean {
  return edge === "top" || edge === "bottom";
}

/**
 * Where the library panel opens when the rail opens it: beside the rail, towards the middle of the page, never on top
 * of it (#30). `size` is the panel's; the result is kept inside the window by the panel itself (clampPlace).
 */
export function besideRail(edge: Edge, viewport: Viewport, size: { width: number; height: number }, collapsed = false): PanelPlace {
  const off = RAIL_GAP + RAIL_THICKNESS + RAIL_GAP;
  const middleX = Math.round((viewport.width - size.width) / 2);
  const middleY = Math.round((viewport.height - size.height) / 2);
  switch (edge) {
    case "left":
      return { x: off, y: middleY, collapsed };
    case "right":
      return { x: viewport.width - size.width - off, y: middleY, collapsed };
    case "top":
      return { x: middleX, y: off, collapsed };
    case "bottom":
      return { x: middleX, y: viewport.height - size.height - off, collapsed };
  }
}
