import { describe, expect, it } from "vitest";
import { direction, offscreen, topmost, wholeInView, type Box, type Hit } from "../lib/marker";

const box = (top: number, height = 20, left = 100, width = 80): Box => ({ top, bottom: top + height, left, right: left + width });

describe("offscreen (#39): the pills at the window's edge", () => {
  it("counts what is wholly above and below, and finds the nearest in each direction", () => {
    const placed = [
      { id: "far-up", rect: box(-900) },
      { id: "near-up", rect: box(-60) },
      { id: "in-view", rect: box(300) },
      { id: "half-out", rect: box(790) }, // partly in view: not out of sight
      { id: "near-down", rect: box(820) },
      { id: "far-down", rect: box(2400) },
    ];
    expect(offscreen(placed, 800)).toEqual({ up: { count: 2, nearest: "near-up" }, down: { count: 2, nearest: "near-down" } });
  });

  it("is empty when everything is in view, and the edges count as out of sight", () => {
    expect(offscreen([{ id: "a", rect: box(10) }], 800)).toEqual({ up: { count: 0, nearest: null }, down: { count: 0, nearest: null } });
    expect(offscreen([{ id: "touching-top", rect: box(-20) }, { id: "touching-bottom", rect: box(800) }], 800)).toEqual({
      up: { count: 1, nearest: "touching-top" },
      down: { count: 1, nearest: "touching-bottom" },
    });
  });
});

describe("wholeInView (#39): when the page stays put", () => {
  const viewport = { width: 1280, height: 800 };
  const free = (): Hit => "self";

  it("is true only for an element wholly inside the window", () => {
    expect(wholeInView(box(100), viewport, free)).toBe(true);
    expect(wholeInView(box(-5), viewport, free)).toBe(false);
    expect(wholeInView(box(790), viewport, free)).toBe(false);
    expect(wholeInView(box(100, 20, 1250, 80), viewport, free)).toBe(false);
    expect(wholeInView(box(100, 0), viewport, free)).toBe(false); // not rendered
  });

  it("is false when the page's own fixed bar covers its top or bottom edge, but Pek's pieces do not count", () => {
    const header = (x: number, y: number): Hit => (y < 60 ? "other" : "self");
    expect(wholeInView(box(40), viewport, header)).toBe(false); // under a sticky header
    expect(wholeInView(box(80), viewport, header)).toBe(true);
    const footer = (x: number, y: number): Hit => (y > 760 ? "other" : "self");
    expect(wholeInView(box(750), viewport, footer)).toBe(false);
    // Nothing hit (pointer-events: none all the way): no reason to think it is covered.
    expect(wholeInView(box(100), viewport, () => "none")).toBe(true);
  });

  it("is false when a container that scrolls or clips cuts it off, though the window would show it", () => {
    const gantt = { top: 100, bottom: 500, left: 0, right: 600 };
    expect(wholeInView(box(200, 20, 300, 80), viewport, free, [gantt])).toBe(true);
    expect(wholeInView(box(200, 20, 900, 80), viewport, free, [gantt])).toBe(false); // scrolled away sideways in it
    expect(wholeInView(box(480, 40), viewport, free, [gantt])).toBe(false); // half below its bottom
  });

  it("asks just inside the edges, in the middle", () => {
    const asked: [number, number][] = [];
    wholeInView(box(100, 40, 200, 100), viewport, (x, y) => {
      asked.push([x, y]);
      return "self";
    });
    expect(asked).toEqual([
      [250, 102],
      [250, 138],
    ]);
  });
});

describe("direction and topmost (#39)", () => {
  it("goes up for what is above the middle of the window, down for what is below", () => {
    expect(direction(box(-400), 800)).toBe("up");
    expect(direction(box(100), 800)).toBe("up");
    expect(direction(box(500), 800)).toBe("down");
    expect(direction(box(3000), 800)).toBe("down");
  });

  it("picks the one highest in the document", () => {
    expect(topmost([{ id: "b", rect: box(900) }, { id: "a", rect: box(-300) }, { id: "c", rect: box(40) }])?.id).toBe("a");
    expect(topmost([])).toBeUndefined();
  });
});
