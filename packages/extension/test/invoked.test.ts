import { describe, expect, it } from "vitest";
import { invocation, invokedHere, originOf } from "@/lib/invoked";

describe("where the wake key or the icon let Pek record (#40)", () => {
  it("keeps the origin it was given for", () => {
    expect(invocation("http://localhost:3000/pricing?x=1", 5)).toEqual({ origin: "http://localhost:3000", at: 5 });
    expect(invocation("https://example.com/a#b", 7)).toEqual({ origin: "https://example.com", at: 7 });
  });

  it("holds on the same origin, also on another page there", () => {
    const given = invocation("https://example.com/a");
    expect(invokedHere(given, "https://example.com/b?c")).toBe(true);
  });

  it("does not hold on another origin: another port, scheme or host", () => {
    const given = invocation("http://localhost:3000/");
    expect(invokedHere(given, "http://localhost:3001/")).toBe(false);
    expect(invokedHere(given, "https://localhost:3000/")).toBe(false);
    expect(invokedHere(given, "http://127.0.0.1:3000/")).toBe(false);
  });

  it("never holds without an origin, or for what was never stored", () => {
    expect(originOf("about:blank")).toBeNull();
    expect(originOf("data:text/html,hei")).toBeNull();
    expect(originOf("")).toBeNull();
    expect(invocation("about:blank")).toBeNull();
    expect(invokedHere(undefined, "https://example.com/")).toBe(false);
    expect(invokedHere("https://example.com", "https://example.com/")).toBe(false);
    expect(invokedHere({ origin: "https://example.com" }, "")).toBe(false);
  });
});
