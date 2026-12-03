import { describe, expect, it } from "vitest";
import { besideRail, DEFAULT_EDGE, horizontal, nearestPlace, normalizeEdge, restOf, THROW_MAX } from "@/lib/rail";

const viewport = { width: 1200, height: 800 };

describe("the rail's place (#30)", () => {
  it("goes to the nearest of the four places", () => {
    expect(nearestPlace({ x: 30, y: 400 }, viewport)).toBe("left");
    expect(nearestPlace({ x: 1180, y: 400 }, viewport)).toBe("right");
    expect(nearestPlace({ x: 600, y: 20 }, viewport)).toBe("top");
    expect(nearestPlace({ x: 600, y: 790 }, viewport)).toBe("bottom");
    expect(nearestPlace({ x: 400, y: 400 }, { width: 800, height: 800 })).toBe("left"); // the middle: a side wins the tie
  });

  it("to the places, not the edges: along the bottom towards the right, it goes to the right (3.12)", () => {
    const wide = { width: 1700, height: 900 };
    expect(nearestPlace({ x: 1600, y: 870 }, wide)).toBe("right"); // 30 px from the bottom edge, 100 from the right
    expect(nearestPlace({ x: 100, y: 870 }, wide)).toBe("left");
    expect(nearestPlace({ x: 1300, y: 60 }, wide)).toBe("top");
    expect(nearestPlace({ x: 1600, y: 60 }, wide)).toBe("right");
    expect(nearestPlace({ x: 900, y: 600 }, wide)).toBe("bottom");
  });

  it("a throw carries it on, a still hand does not, and never out of the window", () => {
    const at = (x: number, y: number, t: number) => ({ x, y, t });
    // 2 px/ms to the right, let go while moving: on by 2 × 140.
    expect(restOf([at(400, 400, 0), at(480, 400, 40)], 45, viewport)).toEqual({ x: 760, y: 400 });
    // Held still before letting go: where it is.
    expect(restOf([at(400, 400, 0), at(480, 400, 40)], 400, viewport)).toEqual({ x: 480, y: 400 });
    expect(restOf([at(400, 400, 0), at(480, 400, 40), at(480, 400, 300)], 305, viewport)).toEqual({ x: 480, y: 400 });
    // A very fast one: no further than the limit, and inside.
    expect(restOf([at(0, 400, 0), at(300, 400, 10)], 12, viewport)).toEqual({ x: 300 + THROW_MAX, y: 400 });
    expect(restOf([at(1000, 400, 0), at(1100, 400, 10)], 12, viewport)).toEqual({ x: 1200, y: 400 });
    expect(restOf([], 0, viewport)).toEqual({ x: 0, y: 0 });
  });

  it("remembers only a real edge; anything else is the right edge", () => {
    expect(normalizeEdge({ edge: "top" })).toBe("top");
    expect(normalizeEdge({ edge: "middle" })).toBe(DEFAULT_EDGE);
    expect(normalizeEdge(null)).toBe("right");
    expect(normalizeEdge("left")).toBe("right");
    expect(horizontal("bottom")).toBe(true);
    expect(horizontal("left")).toBe(false);
  });

  it("opens the library beside the rail, towards the middle, never on it", () => {
    const size = { width: 360, height: 500 };
    const right = besideRail("right", viewport, size);
    expect(right.x + size.width).toBeLessThanOrEqual(viewport.width - 44 - 10);
    expect(right.y).toBe(150);
    expect(besideRail("left", viewport, size).x).toBeGreaterThanOrEqual(10 + 44);
    const top = besideRail("top", viewport, size);
    expect(top.x).toBe(420);
    expect(top.y).toBeGreaterThanOrEqual(10 + 44);
    const bottom = besideRail("bottom", viewport, size);
    expect(bottom.y + size.height).toBeLessThanOrEqual(viewport.height - 44 - 10);
  });
});
