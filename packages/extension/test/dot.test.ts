// A pin's dot stays inside the window while its element shows (plan §7.4).
import { describe, expect, it } from "vitest";
import { dotPosition } from "@/lib/dot";

const viewport = { width: 1280, height: 800 };
const rect = (top: number, left: number, width = 100, height = 40) => ({ top, left, right: left + width, bottom: top + height });

describe("dotPosition", () => {
  it("sits on the element's top-right corner when there is room", () => {
    expect(dotPosition(rect(100, 200), viewport)).toEqual({ top: 89, left: 289 });
  });

  it("moves inside the window for a header at the very top or an element at the right edge", () => {
    expect(dotPosition(rect(0, 1150, 130, 40), viewport)).toEqual({ top: 4, left: 1254 }); // «Logg inn» top right
    expect(dotPosition(rect(790, 20, 100, 40), viewport).top).toBe(774);
  });

  it("goes with the element when it is scrolled out of sight", () => {
    expect(dotPosition(rect(-200, 200), viewport)).toEqual({ top: -211, left: 289 });
    expect(dotPosition(rect(900, 200), viewport)).toEqual({ top: 889, left: 289 });
  });
});
