import { describe, expect, it } from "vitest";
import { besideRail, DEFAULT_EDGE, horizontal, nearestEdge, normalizeEdge } from "@/lib/rail";

const viewport = { width: 1200, height: 800 };

describe("the rail's place (#30)", () => {
  it("goes to the edge nearest to where it is let go", () => {
    expect(nearestEdge({ x: 30, y: 400 }, viewport)).toBe("left");
    expect(nearestEdge({ x: 1180, y: 400 }, viewport)).toBe("right");
    expect(nearestEdge({ x: 600, y: 20 }, viewport)).toBe("top");
    expect(nearestEdge({ x: 600, y: 790 }, viewport)).toBe("bottom");
    expect(nearestEdge({ x: 100, y: 100 }, viewport)).toBe("left"); // a corner: the side wins the tie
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
