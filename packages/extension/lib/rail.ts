// The rail (plan §7.8, #30): Pek's controls, on the middle of one edge of the window. Drag it and let go: it goes
// to the nearest edge. One place for every site, remembered per browser, like the library panel (lib/panel.ts).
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

/** The edge nearest to where the rail was let go. On a tie, the sides before top and bottom (their middle is freer). */
export function nearestEdge(point: { x: number; y: number }, viewport: Viewport): Edge {
  const distances: [Edge, number][] = [
    ["left", point.x],
    ["right", viewport.width - point.x],
    ["top", point.y],
    ["bottom", viewport.height - point.y],
  ];
  let best = distances[0]!;
  for (const entry of distances) if (entry[1] < best[1]) best = entry;
  return best[0];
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
