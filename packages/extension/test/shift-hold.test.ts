import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOLD_MS, ShiftHold } from "@/lib/shift-hold";

describe("ShiftHold (#35)", () => {
  let seen: boolean[];
  let hold: ShiftHold;
  beforeEach(() => {
    vi.useFakeTimers();
    seen = [];
    hold = new ShiftHold((held) => seen.push(held));
  });
  afterEach(() => vi.useRealTimers());

  it("holding it is enough, without moving the mouse; letting go ends it", () => {
    hold.down();
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual([true]);
    hold.up();
    expect(seen).toEqual([true, false]);
  });

  it("a capital letter never shows it, however long ⇧ stays down and whatever the mouse does", () => {
    hold.down();
    vi.advanceTimersByTime(100);
    hold.typed();
    hold.moved();
    vi.advanceTimersByTime(5000);
    hold.up();
    expect(seen).toEqual([]);
  });

  it("a letter after it has shown takes it back at once, until the next press", () => {
    hold.down();
    vi.advanceTimersByTime(HOLD_MS);
    hold.typed();
    hold.moved();
    expect(seen).toEqual([true, false]);
    hold.up();
    hold.down();
    vi.advanceTimersByTime(HOLD_MS);
    expect(seen).toEqual([true, false, true]);
  });

  it("a nudge of the mouse in the middle of a capital letter does not show it", () => {
    hold.down();
    hold.moved();
    expect(seen).toEqual([]);
  });

  it("⇧ that went down in another window counts from the first move over the page", () => {
    hold.moved();
    hold.moved();
    expect(seen).toEqual([true]);
    hold.up();
    hold.up();
    expect(seen).toEqual([true, false]);
  });

  it("other keys without ⇧ are nothing to it", () => {
    hold.typed();
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([]);
  });
});
