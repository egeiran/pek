import { describe, expect, it } from "vitest";
import { actionTitle, wakeHint, wakeShortcut } from "@/lib/shortcut";

describe("the wake key as Chrome has it (#40)", () => {
  it("reads the wake command's shortcut, empty when none is set", () => {
    expect(wakeShortcut([{ name: "_execute_action", shortcut: "" }, { name: "wake-capture", shortcut: "⌥⇧P" }])).toBe("⌥⇧P");
    expect(wakeShortcut([{ name: "wake-capture", shortcut: "" }])).toBe("");
    expect(wakeShortcut([{ name: "wake-capture" }])).toBe("");
    expect(wakeShortcut([])).toBe("");
  });

  it("names the icon when no key is set", () => {
    expect(wakeHint("⌥⇧P")).toBe("⌥⇧P eller Pek-ikonet");
    expect(wakeHint("⌘⇧K")).toBe("⌘⇧K eller Pek-ikonet");
    expect(wakeHint("")).toBe("Pek-ikonet");
    expect(actionTitle("⌥⇧P")).toBe("Pek-modus (⌥⇧P)");
    expect(actionTitle("")).toBe("Pek-modus");
  });
});
