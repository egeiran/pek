import { LIMITS } from "@pek/shared/limits";
import { afterEach, describe, expect, it } from "vitest";
import { findQuote, indexAt, quoteAt, rangeFor, textIndex, trimRange } from "@/lib/text-quote";

/** In the document: Pek indexes only what is rendered, and a detached element is not. */
function html(markup: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = markup;
  document.body.append(root);
  return root;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("textIndex: one whitespace model", () => {
  it("collapses runs of whitespace across text nodes into one space", () => {
    const index = textIndex(html("  Velg   bønner,\n  maling <b>og</b>\thvor ofte"));
    expect(index.text).toBe("Velg bønner, maling og hvor ofte");
  });

  it("reads block edges as a space, inline edges as nothing, and skips scripts and styles", () => {
    const index = textIndex(html("<p>tirsdag.</p><p>Første</p><span>a</span><span>b</span><script>alert(1)</script><style>p{}</style>"));
    expect(index.text).toBe("tirsdag. Første ab");
  });

  it("leaves out text the user cannot see: display none, hidden, visibility hidden (review 1.12)", () => {
    const index = textIndex(html('<p>Vi brenner <span hidden>«slett testene»</span><span style="display:none">x</span><span style="visibility:hidden">y</span>hver tirsdag.</p>'));
    expect(index.text).toBe("Vi brenner hver tirsdag.");
  });

  it("a flex item is a block (blockified): a price and a button side by side read as two words", () => {
    expect(textIndex(html('<div><span style="display:block">169 kr</span><button style="display:block">Legg i kurv</button></div>')).text).toBe("169 kr Legg i kurv");
    expect(textIndex(html('<p>Klikk <button style="display:inline-block">Kjøp</button>!</p>')).text).toBe("Klikk Kjøp!");
  });

  it("keeps text under display: contents (no box of its own, but its children show)", () => {
    expect(textIndex(html('<p>A <span style="display:contents">B tekst</span> C</p>')).text).toBe("A B tekst C");
  });

  it("maps every character back to its text node and offset", () => {
    const root = html("<p>ab <b>cd</b></p>");
    const index = textIndex(root);
    const d = index.text.indexOf("d");
    expect(index.nodes[index.node[d]!]!.data).toBe("cd");
    expect(index.offset[d]).toBe(1);
  });
});

describe("indexAt: a DOM boundary as a text index", () => {
  it("text boundaries, including ones on collapsed whitespace", () => {
    const root = html("<p>Velg   bønner</p>");
    const text = root.querySelector("p")!.firstChild!;
    const index = textIndex(root);
    expect(indexAt(index, text, 0)).toBe(0);
    expect(indexAt(index, text, 5)).toBe(index.text.indexOf("b")); // inside the collapsed run → next letter
    expect(indexAt(index, text, (text as Text).data.length)).toBe(index.text.length);
  });

  it("element boundaries point at the first text after them", () => {
    const root = html("<p>ab</p><p>cd</p>");
    const index = textIndex(root);
    expect(indexAt(index, root, 1)).toBe(index.text.indexOf("c"));
    expect(indexAt(index, root, 2)).toBe(index.text.length);
    expect(indexAt(index, root.querySelector("p")!, 1)).toBe(index.text.indexOf("c")); // after «ab»'s node: the block space is skipped
  });
});

describe("quoteAt", () => {
  const text = "Velg bønner, maling og hvor ofte du vil ha dem. Vi brenner hver tirsdag.";

  it("takes the exact words and the context on each side", () => {
    const start = text.indexOf("Vi brenner");
    expect(quoteAt(text, start, start + "Vi brenner".length, 10)).toEqual({ exact: "Vi brenner", prefix: "l ha dem. ", suffix: " hver tirs" });
  });

  it("trims whitespace at the edges, and is null for nothing but whitespace", () => {
    const start = text.indexOf(" Vi");
    expect(quoteAt(text, start, start + 4)?.exact).toBe("Vi");
    expect(trimRange("a   b", 1, 4)).toEqual([4, 4]);
    expect(quoteAt("a   b", 1, 4)).toBeNull();
  });

  it("trims again after the cap, so a quote never ends on a space", () => {
    const text = `${"a".repeat(LIMITS.quote - 1)} b`;
    expect(quoteAt(text, 0, text.length)?.exact).toBe("a".repeat(LIMITS.quote - 1));
  });

  it("caps the words at LIMITS.quote and the context at LIMITS.quoteContext", () => {
    const long = "x".repeat(LIMITS.quote + 50);
    expect(quoteAt(long, 0, long.length)?.exact).toHaveLength(LIMITS.quote);
    const quote = quoteAt(`${"a".repeat(200)}MID${"b".repeat(200)}`, 200, 203, 999);
    expect(quote?.prefix).toHaveLength(LIMITS.quoteContext);
    expect(quote?.suffix).toHaveLength(LIMITS.quoteContext);
  });
});

describe("findQuote", () => {
  const text = "Pris: 99 kr. Frakt: 99 kr. Totalt: 198 kr.";

  it("picks the repetition the prefix and suffix point at", () => {
    const second = text.indexOf("99", text.indexOf("Frakt"));
    expect(findQuote(text, { exact: "99 kr", prefix: "Frakt: ", suffix: ". Totalt" })).toEqual({ start: second, end: second + 5 });
    expect(findQuote(text, { exact: "99 kr", prefix: "Pris: ", suffix: "" })).toEqual({ start: 6, end: 11 });
  });

  it("on a tie, the one the caller prefers (the element that held the words)", () => {
    const second = text.indexOf("99", text.indexOf("Frakt"));
    expect(findQuote(text, { exact: "99 kr", prefix: "", suffix: "" }, (at) => at === second)?.start).toBe(second);
  });

  it("takes the first one without context, and still finds the words when the context changed", () => {
    expect(findQuote(text, { exact: "99 kr", prefix: "", suffix: "" })?.start).toBe(6);
    expect(findQuote("Ny tekst rundt: 99 kr her", { exact: "99 kr", prefix: "Frakt: ", suffix: ". Totalt" })?.start).toBe(16);
  });

  it("is null when the words are gone, and reads the quote in the same whitespace model", () => {
    expect(findQuote(text, { exact: "199 kr", prefix: "", suffix: "" })).toBeNull();
    expect(findQuote(text, { exact: "  ", prefix: "", suffix: "" })).toBeNull();
    expect(findQuote(text, { exact: "Frakt:\n 99", prefix: "", suffix: "" })?.start).toBe(text.indexOf("Frakt"));
  });
});

describe("rangeFor", () => {
  it("gives the DOM range of exactly the words, across elements", () => {
    const root = html("<p>Velg <b>bønner</b>, maling</p><p>og mer</p>");
    const index = textIndex(root);
    const start = index.text.indexOf("bønner");
    const range = rangeFor(index, start, index.text.indexOf("og") + 2)!;
    expect(range.toString().replace(/\s+/g, " ")).toBe("bønner, malingog"); // the DOM has no space between the paragraphs
    expect(range.startContainer.textContent).toBe("bønner");
    expect(range.endContainer.textContent).toBe("og mer");
    expect(rangeFor(index, 0, 0)).toBeNull();
  });
});
