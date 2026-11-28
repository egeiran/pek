import { describe, expect, it } from "vitest";
import { editableText, fallbackComment, fallbackReason, sameText } from "@/lib/text-edit";

describe("inline text editing helpers", () => {
  it("edits only leaf elements, using the source text rather than what CSS shows", () => {
    document.body.innerHTML = `<h2 style="text-transform: uppercase">
        Ukas   bønner
      </h2><p>Hei <b>du</b></p><span>   </span>`;
    expect(editableText(document.querySelector("h2")!)).toBe("Ukas bønner");
    expect(editableText(document.querySelector("p")!)).toBeNull();
    expect(editableText(document.querySelector("span")!)).toBeNull();
    const long = document.createElement("p");
    long.textContent = "x".repeat(501);
    expect(editableText(long)).toBeNull();
  });

  it("explains the fallback to a pin", () => {
    expect(fallbackComment("Ukas bønner", " Ukens bønner ")).toBe("Endre teksten «Ukas bønner» til «Ukens bønner»");
    expect(fallbackComment("Kaffe", "Te", { status: "none", candidates: [], seenAt: [{ file: "app/page.tsx", line: 28 }] })).toBe(
      "Endre teksten «Kaffe» til «Te» (står trolig i app/page.tsx:28)",
    );
    expect(fallbackReason({ status: "none", candidates: [], seenAt: [{ file: "a.ts", line: 1 }] })).toMatch(/data, et attributt/);
    expect(fallbackReason({ status: "none", candidates: [] })).toMatch(/Fant ikke/);
    expect(fallbackReason({ status: "ambiguous", candidates: [{ file: "a/B.tsx", line: 3 }, { file: "c/D.tsx", line: 9 }] })).toBe(
      "Fant teksten 2 steder (B.tsx:3, D.tsx:9), så jeg rører den ikke.",
    );
    expect(fallbackReason({ status: "unsafe", reason: "jsx_markup", candidates: [] })).toMatch(/\{ \} < >/);
    expect(fallbackReason({ status: "unsafe", reason: "empty", candidates: [] })).toMatch(/Tom tekst/);
    expect(fallbackReason({ status: "unsafe", reason: "gate", candidates: [] })).toMatch(/trygt/);
    expect(sameText(" a\n  b ", "a b")).toBe(true);
  });
});
