import { describe, expect, it } from "vitest";
import { cropRect, marksInCrop } from "@/lib/crop";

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
