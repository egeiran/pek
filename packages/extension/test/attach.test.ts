import { describe, expect, it } from "vitest";
import { attachAnswer } from "@/lib/attach";

const refs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));

describe("a reference saved elsewhere on the newest draft (#40: no false «lagt ved»)", () => {
  it("is added while there is room", () => {
    expect(attachAnswer(refs(2), "ny", 10)).toBe("added");
  });

  it("is full at the limit, and says so instead of «lagt ved»", () => {
    expect(attachAnswer(refs(10), "ny", 10)).toBe("full");
  });

  it("is already there, also on a full draft", () => {
    expect(attachAnswer(refs(10), "r3", 10)).toBe("already");
  });
});
