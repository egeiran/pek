import { describe, expect, it } from "vitest";
import { around, cleanFrames, coverSource, cropRect, framesInCrop, marksInCrop, mosaic, showsIn } from "@/lib/crop";

describe("cropRect", () => {
  const viewport = { width: 1000, height: 800 };

  it("adds a 24px margin and scales to device pixels (2× Retina)", () => {
    expect(cropRect({ x: 100, y: 100, width: 50, height: 20 }, viewport, 2000)).toEqual({ x: 152, y: 152, width: 196, height: 136 });
  });

  it("measures scale from the bitmap, so page zoom works too", () => {
    expect(cropRect({ x: 100, y: 100, width: 50, height: 20 }, viewport, 1500)).toEqual({ x: 114, y: 114, width: 147, height: 102 });
  });

  it("clamps the margin to the viewport", () => {
    expect(cropRect({ x: 0, y: 790, width: 1000, height: 40 }, viewport, 1000)).toEqual({ x: 0, y: 766, width: 1000, height: 34 });
  });

  it("returns null for an element entirely outside the viewport", () => {
    expect(cropRect({ x: 0, y: 2000, width: 100, height: 40 }, viewport, 1000)).toBeNull();
  });
});

describe("marksInCrop (the highlighter painted into the picture, plan §7.12)", () => {
  it("moves the marks into the crop's device pixels, scales them, and clips what sticks out", () => {
    const viewport = { width: 1000, height: 800 };
    const source = cropRect({ x: 100, y: 100, width: 50, height: 20 }, viewport, 2000)!; // 152,152 196×136
    expect(marksInCrop([{ x: 100, y: 100, width: 50, height: 20 }], source, 2)).toEqual([{ x: 48, y: 48, width: 100, height: 40 }]);
    expect(marksInCrop([{ x: 100, y: 100, width: 50, height: 20 }], source, 2, 0.5)).toEqual([{ x: 24, y: 24, width: 50, height: 20 }]);
    expect(marksInCrop([{ x: 0, y: 100, width: 120, height: 20 }], source, 2)).toEqual([{ x: 0, y: 48, width: 88, height: 40 }]);
    expect(marksInCrop([{ x: 500, y: 500, width: 10, height: 10 }], source, 2)).toEqual([]);
  });
});

describe("several elements in one picture (#35)", () => {
  const viewport = { width: 1000, height: 800 };

  it("frames keep their number, scale with the crop, and the ones outside it are left out", () => {
    const source = cropRect({ x: 100, y: 100, width: 50, height: 20 }, viewport, 2000)!; // 152,152 196×136
    const frames = [
      { rect: { x: 100, y: 100, width: 50, height: 20 }, n: 1 },
      { rect: { x: 600, y: 100, width: 50, height: 20 }, n: 2 },
      { rect: { x: 60, y: 100, width: 30, height: 20 }, n: 3 },
    ];
    expect(framesInCrop(frames, source, 2, 0.5)).toEqual([
      { rect: { x: 24, y: 24, width: 50, height: 20 }, n: 1 },
      { rect: { x: -16, y: 24, width: 30, height: 20 }, n: 3 },
    ]);
  });

  it("frames from a page are checked: finite boxes, numbers 1–10, at most ten", () => {
    const rect = { x: 0, y: 0, width: 1, height: 1 };
    expect(cleanFrames([{ rect, n: 1 }, { rect, n: 11 }, { rect, n: 0.5 }, { rect: { ...rect, x: NaN }, n: 2 }, { rect: { ...rect, width: 0 }, n: 2 }, null, "x"])).toEqual([{ rect, n: 1 }]);
    expect(cleanFrames(Array.from({ length: 50 }, () => ({ rect, n: 2 })))).toHaveLength(10);
    expect(cleanFrames("no")).toEqual([]);
  });

  it("showsIn: half of it, or half of the window", () => {
    expect(showsIn({ x: 0, y: 750, width: 100, height: 100 }, viewport)).toBe(true);
    expect(showsIn({ x: 0, y: 760, width: 100, height: 100 }, viewport)).toBe(false);
    expect(showsIn({ x: 0, y: -2000, width: 1000, height: 5000 }, viewport)).toBe(true);
    expect(showsIn({ x: 0, y: 900, width: 100, height: 100 }, viewport)).toBe(false);
    expect(showsIn({ x: 0, y: 0, width: 0, height: 0 }, viewport)).toBe(false);
  });

  it("around is the box round all of them", () => {
    expect(around([{ x: 10, y: 20, width: 5, height: 5 }, { x: 0, y: 30, width: 40, height: 5 }])).toEqual({ x: 0, y: 20, width: 40, height: 15 });
    expect(around([])).toBeNull();
  });

  it("the mosaic fills its box without overlap: one large, then one or two beside it, and says how many are left", () => {
    expect(mosaic(1, 300, 200, 4)).toEqual({ cells: [{ x: 0, y: 0, width: 300, height: 200 }], rest: 0 });
    expect(mosaic(2, 304, 200, 4).cells).toEqual([{ x: 0, y: 0, width: 200, height: 200 }, { x: 204, y: 0, width: 100, height: 200 }]);
    const { cells, rest } = mosaic(6, 304, 204, 4);
    expect(cells).toEqual([{ x: 0, y: 0, width: 200, height: 204 }, { x: 204, y: 0, width: 100, height: 100 }, { x: 204, y: 104, width: 100, height: 100 }]);
    expect(rest).toBe(3);
  });

  it("a picture covers its cell from the top left, never stretched", () => {
    expect(coverSource({ width: 400, height: 1000 }, { width: 200, height: 200 })).toEqual({ x: 0, y: 0, width: 400, height: 400 });
    expect(coverSource({ width: 1000, height: 100 }, { width: 100, height: 100 })).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  });
});
