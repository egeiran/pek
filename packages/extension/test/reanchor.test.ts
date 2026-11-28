import { beforeEach, describe, expect, it } from "vitest";
import { reanchor } from "@/lib/reanchor";

beforeEach(() => {
  document.body.innerHTML = `
    <nav>
      <a class="px-4" href="/">Hjem</a>
      <a class="px-4" href="/pricing">Priser</a>
    </nav>`;
});

describe("reanchor", () => {
  it("uses the selector when the text still matches", () => {
    const el = reanchor(document, { selector: "a.px-4:nth-of-type(2)", tagName: "a", text: "Priser" });
    expect(el?.textContent).toBe("Priser");
  });

  it("falls back to tag + text when the classes changed (e.g. after the agent's fix)", () => {
    document.querySelectorAll("a").forEach((a) => (a.className = "px-3"));
    const el = reanchor(document, { selector: "a.px-4:nth-of-type(2)", tagName: "a", text: "Priser" });
    expect(el?.getAttribute("href")).toBe("/pricing");
  });

  it("does not trust a selector hit whose text changed", () => {
    const el = reanchor(document, { selector: "a.px-4:nth-of-type(2)", tagName: "a", text: "Kontakt" });
    expect(el).toBeNull();
  });

  it("returns null for a vanished element (it goes to the loose list)", () => {
    document.body.innerHTML = "<p>tomt</p>";
    expect(reanchor(document, { selector: "a.px-4", tagName: "a", text: "Priser" })).toBeNull();
    expect(reanchor(document, { selector: "a.px-4", tagName: "a" })).toBeNull();
  });

  it("survives an invalid selector and skips ignored elements", () => {
    const ignored = document.querySelectorAll("a")[1]!;
    expect(reanchor(document, { selector: "a[", tagName: "a", text: "Priser" })).toBe(ignored);
    expect(reanchor(document, { selector: "a[", tagName: "a", text: "Priser" }, (el) => el === ignored)).toBeNull();
  });
});
