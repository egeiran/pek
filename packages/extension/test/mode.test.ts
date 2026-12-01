import { describe, expect, it } from "vitest";
import { isModeMessage, MODE_MESSAGE, onModeToggle, requestModeToggle } from "@/lib/mode";

describe("Pek-modus toggle (plan §7.12)", () => {
  it("keeps a toggle that comes before the overlay has mounted; two cancel out", () => {
    requestModeToggle();
    let toggled = 0;
    const stop = onModeToggle(() => toggled++);
    expect(toggled).toBe(1);
    requestModeToggle();
    expect(toggled).toBe(2);
    stop();
    requestModeToggle();
    requestModeToggle(); // pressed twice before anyone listened: off again
    let later = 0;
    onModeToggle(() => later++)();
    expect(later).toBe(0);
  });

  it("knows its message", () => {
    expect(isModeMessage({ type: MODE_MESSAGE })).toBe(true);
    expect(isModeMessage({ type: "pek:arm-capture" })).toBe(false);
    expect(isModeMessage(undefined)).toBe(false);
  });
});
