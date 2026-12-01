import { describe, expect, it } from "vitest";
import { typographyLine } from "@/lib/typography";

describe("typographyLine (the library card, plan §7.12)", () => {
  it("first family, size/line height, weight, and only what is not normal", () => {
    expect(typographyLine({ fontFamily: '"Schibsted Grotesk", system-ui, sans-serif', fontSize: "48px", lineHeight: "56px", fontWeight: "700", fontStyle: "normal", letterSpacing: "-0.96px", textTransform: "none" })).toBe(
      "Schibsted Grotesk · 48px/56px · 700 · sperring -0.96px",
    );
    expect(typographyLine({ fontSize: "16px", fontStyle: "italic", letterSpacing: "normal", textTransform: "uppercase" })).toBe("16px · italic · uppercase");
    expect(typographyLine({})).toBe("");
  });
});
