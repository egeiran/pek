import { beforeEach, describe, expect, it } from "vitest";
import { reanchor, stableSelector } from "@/lib/reanchor";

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

  it("does not trust a positional selector hit whose text changed", () => {
    const el = reanchor(document, { selector: "a.px-4:nth-of-type(2)", tagName: "a", text: "Kontakt" });
    expect(el).toBeNull();
  });

  it("trusts a stable selector (id or data-testid, no position) when the text rotates (#8)", () => {
    document.body.innerHTML = `<h1>Kaffe <span data-testid="hero-word">mandag</span></h1><p id="count">3 i kurven</p>`;
    expect(reanchor(document, { selector: '[data-testid="hero-word"]', tagName: "span", text: "tirsdag" })?.textContent).toBe("mandag");
    expect(reanchor(document, { selector: "#count", tagName: "p", text: "2 i kurven" })?.id).toBe("count");
  });

  it("a selector anchored on an ancestor is not trusted: a new button before the pinned one does not take it", () => {
    document.body.innerHTML = `<div data-testid="card"><button class="rounded-lg">Favoritt</button><button class="rounded-lg">Kjøp</button></div>`;
    const el = reanchor(document, { selector: '[data-testid="card"] button.rounded-lg', tagName: "button", text: "Kjøp" });
    expect(el?.textContent).toBe("Kjøp");
  });

  it("stableSelector: an anchor of its own, without a position", () => {
    expect(stableSelector("#count")).toBe(true);
    expect(stableSelector('[data-testid="hero-word"]')).toBe(true);
    expect(stableSelector('[data-testid="product-kenya"] button.rounded-lg')).toBe(false); // the anchor is an ancestor's
    expect(stableSelector('main > [data-testid="hero-word"]')).toBe(true);
    expect(stableSelector("main > #list > li:nth-of-type(2)")).toBe(false);
    expect(stableSelector("a.px-4")).toBe(false);
    expect(stableSelector("button.px-4")).toBe(false);
    expect(stableSelector('[data-testid="a:nth-of-type(1)"]')).toBe(true); // inside the quotes it is the test id's text
    expect(stableSelector('[data-x="#y"]')).toBe(false);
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
