import { describe, expect, it } from "vitest";
import { isArmMessage, isReferenceGesture, onArm, requestArm } from "@/lib/ref-mode";

describe("the wake key's arm message (plan §7.11)", () => {
  it("is kept when it arrives before the capture UI has mounted, and delivered once", () => {
    requestArm();
    let armed = 0;
    const stop = onArm(() => armed++);
    expect(armed).toBe(1);
    requestArm();
    expect(armed).toBe(2);
    stop();
    requestArm(); // nobody listening: kept for the next one
    let later = 0;
    onArm(() => later++)();
    expect(later).toBe(1);
    expect(armed).toBe(2);
  });

  it("knows its message and the ⌥⇧ gesture", () => {
    expect(isArmMessage({ type: "pek:arm-capture" })).toBe(true);
    expect(isArmMessage({ type: "pek:attach-reference" })).toBe(false);
    expect(isArmMessage(null)).toBe(false);
    expect(isReferenceGesture({ shiftKey: true, altKey: true })).toBe(true);
    expect(isReferenceGesture({ shiftKey: false, altKey: true })).toBe(false);
  });
});
