import { describe, expect, it } from "vitest";
import { ERROR_TEXT, shotMissingText } from "@/lib/messages";

describe("a pin saved without its picture says so (#40)", () => {
  it("says when Chrome would not take it, every time", () => {
    expect(shotMissingText("failed", true)).toBe("uten bilde: Chrome tok det ikke");
  });

  it("says «skjermbilder er av» only the first time", () => {
    expect(shotMissingText("off", false)).toBe("uten bilde: skjermbilder er av i innstillingene");
    expect(shotMissingText("off", true)).toBeNull();
  });

  it("says nothing when the picture is there", () => {
    expect(shotMissingText(undefined, false)).toBeNull();
  });
});

describe("the error texts (#40)", () => {
  it("has one text for a pin that is no longer active, and one for a full thread", () => {
    expect(ERROR_TEXT.not_active).toBe("Pinen er ikke aktiv lenger: den er fikset eller fjernet.");
    expect(ERROR_TEXT.thread_full).toMatch(/^Tråden er full \(\d+ meldinger\)/);
    expect(ERROR_TEXT.too_many_references).toMatch(/^Pinen har allerede \d+ referanser\.$/);
  });
});
