import { describe, expect, it } from "vitest";
import { coverage, shownOnly, span, toggle, toggleAll } from "@/lib/selection";

const order = ["a", "b", "c", "d", "e"];

describe("picking several at once (#31)", () => {
  it("a click picks one more, or one less", () => {
    expect(toggle([], "a")).toEqual(["a"]);
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
  });

  it("⇧-click picks the span from the last one clicked, either way, and unpicks it from a picked one", () => {
    expect(span(order, ["b"], "b", "d")).toEqual(["b", "c", "d"]);
    expect(span(order, ["d"], "d", "b")).toEqual(["d", "b", "c"]);
    expect(span(order, ["a", "b", "c", "d"], "a", "c")).toEqual(["d"]);
    // No anchor, or one that is no longer shown: just this one.
    expect(span(order, [], null, "c")).toEqual(["c"]);
    expect(span(order, ["x"], "x", "c")).toEqual(["x", "c"]);
  });

  it("«velg alle» picks all of a group, or none when all are picked; the box shows all, some or none", () => {
    expect(toggleAll(["x"], ["a", "b"])).toEqual(["x", "a", "b"]);
    expect(toggleAll(["x", "a", "b"], ["a", "b"])).toEqual(["x"]);
    expect(toggleAll(["a"], ["a", "b"])).toEqual(["a", "b"]);
    expect(toggleAll([], [])).toEqual([]);
    expect(coverage(["a"], ["a", "b"])).toBe("some");
    expect(coverage(["a", "b"], ["a", "b"])).toBe("all");
    expect(coverage(["x"], ["a", "b"])).toBe("none");
  });

  it("acts only on what is shown", () => {
    expect(shownOnly(["a", "x", "c"], order)).toEqual(["a", "c"]);
  });
});
