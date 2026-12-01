import { describe, expect, it } from "vitest";
import { contentBox, cropInFrame, gridLayout } from "@/lib/filmstrip";

describe("filmstrip geometry (plan §7.11)", () => {
  it("finds the page inside a letterboxed frame (S10a2: the stream is screen-sized)", () => {
    // A 1280×800 tab in a 2940×1912 stream: scaled by 2.296875, black bars above and below.
    const box = contentBox({ width: 2940, height: 1912 }, { width: 1280, height: 800 });
    expect(box.scale).toBeCloseTo(2.296875);
    expect(box.x).toBeCloseTo(0);
    expect(box.y).toBeCloseTo((1912 - 800 * 2.296875) / 2);
    // A frame that matches the viewport exactly (2× DPR): no bars.
    expect(contentBox({ width: 2560, height: 1600 }, { width: 1280, height: 800 })).toMatchObject({ x: 0, y: 0, scale: 2 });
  });

  it("crops the element with a margin, clamped to the page", () => {
    const frame = { width: 2560, height: 1600 };
    const viewport = { width: 1280, height: 800 };
    expect(cropInFrame({ x: 100, y: 50, width: 200, height: 40 }, viewport, frame, 16)).toEqual({ x: 168, y: 68, width: 464, height: 144 });
    // At the edge: the margin stops at the page.
    expect(cropInFrame({ x: 0, y: 0, width: 100, height: 20 }, viewport, frame, 16)).toEqual({ x: 0, y: 0, width: 232, height: 72 });
    expect(cropInFrame({ x: 2000, y: 0, width: 10, height: 10 }, viewport, frame, 0)).toBeNull();
  });

  it("lays 8 frames out 4 by 2, scaled to at most 480 px wide each", () => {
    const grid = gridLayout(8, { width: 960, height: 300 });
    expect(grid.cell).toEqual({ width: 480, height: 150 });
    expect([grid.cols, grid.rows, grid.width, grid.height]).toEqual([4, 2, 4 * 480 + 3 * 4, 2 * 150 + 4]);
    expect(grid.at(5)).toEqual({ x: 484, y: 154 });
    expect(gridLayout(3, { width: 100, height: 50 })).toMatchObject({ cols: 3, rows: 1, cell: { width: 100, height: 50 } });
  });
});
