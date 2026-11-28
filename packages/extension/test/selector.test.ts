import { beforeEach, describe, expect, it } from "vitest";
import { selectorFor } from "@/lib/selector";

const $ = (selector: string) => {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};

function expectRoundTrip(el: Element) {
  const selector = selectorFor(el);
  const matches = document.querySelectorAll(selector);
  expect(matches.length, selector).toBe(1);
  expect(matches[0], selector).toBe(el);
  return selector;
}

beforeEach(() => {
  document.body.innerHTML = `
    <header>
      <nav aria-label="Hovedmeny">
        <a class="rounded-lg px-4 py-2 hover:bg-slate-100" href="/">Hjem</a>
        <a class="rounded-lg px-4 py-2 hover:bg-slate-100" href="/pricing">Priser</a>
        <a class="rounded-lg px-4 bg-indigo-600" href="/start">Kom i gang</a>
      </nav>
    </header>
    <main>
      <h1 id="title">Kaffe</h1>
      <div id=":r1:"><span class="x">generated id</span></div>
      <ul>
        <li data-testid="product-etiopia"><button class="rounded-lg bg-slate-900">Legg i kurv</button></li>
        <li data-testid="product-kenya"><button class="rounded-lg bg-slate-900">Legg i kurv</button></li>
      </ul>
      <section><p>Første</p><p>Andre</p></section>
      <section><p>Første</p><p>Andre</p></section>
      <div class="price" data-testid='a "quoted" id'>99</div>
    </main>`;
});

describe("selectorFor", () => {
  it("uses a stable id", () => {
    expect(expectRoundTrip($("#title"))).toBe("#title");
  });

  it("uses data-testid, escaping quotes", () => {
    expect(expectRoundTrip($("li[data-testid=product-kenya]"))).toBe('[data-testid="product-kenya"]');
    expectRoundTrip($(".price"));
  });

  it("prefers a short tag.class selector when it is unique", () => {
    expect(expectRoundTrip($("a.bg-indigo-600"))).toBe("a.rounded-lg.px-4:nth-of-type(3)");
  });

  it("scopes to the nearest ancestor with a test id", () => {
    expect(expectRoundTrip($("li[data-testid=product-kenya] button"))).toBe('[data-testid="product-kenya"] button.rounded-lg.bg-slate-900');
  });

  it("skips classes that need escaping (Tailwind variants) and generated ids", () => {
    const selector = expectRoundTrip($("nav a:nth-of-type(2)"));
    expect(selector).not.toContain("hover:");
    expect(expectRoundTrip($(".x"))).toBe("span.x");
    expect(selectorFor($(".x").parentElement!)).not.toContain(":r1:");
  });

  it("ignores absurdly long test ids and never exceeds the selector limit", () => {
    document.body.innerHTML = `<ul><li data-testid="${"x".repeat(5000)}"><button class="b">Kjøp</button></li><li><button class="b">Kjøp</button></li></ul>`;
    const selector = expectRoundTrip(document.querySelectorAll("button")[0]!);
    expect(selector).not.toContain("xxxx");

    let html = "<span>mål</span>";
    for (let i = 0; i < 60; i++) html = `<div class="level"><div class="level"></div>${html}</div>`;
    document.body.innerHTML = html + html;
    const deep = selectorFor(document.querySelectorAll("span")[1]!);
    expect(deep.length).toBeLessThanOrEqual(1000);
    expect(document.querySelectorAll(deep).length).toBeGreaterThan(0);
  });

  it("falls back to a positioned child path for identical structures", () => {
    const second = document.querySelectorAll("section")[1]!.querySelectorAll("p")[1]!;
    expect(expectRoundTrip(second)).toBe("section:nth-of-type(2) > p:nth-of-type(2)");
  });
});
