import { afterEach, describe, expect, it } from "vitest";
import { describeText, holderOf, locateText, pointInRects, quoteOf, rangeBetween, unionRect } from "@/lib/text-range";

afterEach(() => {
  document.body.innerHTML = "";
});

function page(markup: string): void {
  document.body.innerHTML = markup;
}

const textIn = (selector: string) => document.querySelector(selector)!.firstChild as Text;

describe("rangeBetween", () => {
  it("orders the carets, whichever way the pointer went", () => {
    page("<p id=a>Velg bønner, maling og hvor ofte</p>");
    const text = textIn("#a");
    const forward = rangeBetween(document, { node: text, offset: 5 }, { node: text, offset: 11 });
    const backward = rangeBetween(document, { node: text, offset: 11 }, { node: text, offset: 5 });
    expect(forward?.toString()).toBe("bønner");
    expect(backward?.toString()).toBe("bønner");
  });
});

describe("quoteOf", () => {
  it("trims the selection to its words and keeps the context from the element that holds it", () => {
    page("<section id=hero><p id=a>Velg bønner, maling og hvor ofte du vil ha dem. Vi brenner hver tirsdag.</p></section>");
    const text = textIn("#a");
    const start = text.data.indexOf(" Vi brenner");
    const selected = quoteOf(rangeBetween(document, { node: text, offset: start }, { node: text, offset: start + 12 })!)!;
    expect(selected.holder.id).toBe("a");
    expect(selected.quote.exact).toBe("Vi brenner");
    expect(selected.quote.prefix.endsWith("du vil ha dem. ")).toBe(true);
    expect(selected.quote.suffix.startsWith(" hver tirsdag.")).toBe(true);
    expect(selected.range.toString()).toBe("Vi brenner");
  });

  it("anchors a selection across two elements to their nearest common parent", () => {
    page("<section id=hero><h1 id=h>Ferskbrent kaffe</h1><p id=p>Velg bønner</p></section>");
    const range = rangeBetween(document, { node: textIn("#h"), offset: 11 }, { node: textIn("#p"), offset: 4 })!;
    const selected = quoteOf(range)!;
    expect(holderOf(range)?.id).toBe("hero");
    expect(selected.holder.id).toBe("hero");
    expect(selected.quote.exact).toBe("kaffe Velg"); // the block edge reads as a space
  });

  it("is null for a selection of nothing but whitespace", () => {
    page("<p id=a>ab    cd</p>");
    const text = textIn("#a");
    expect(quoteOf(rangeBetween(document, { node: text, offset: 2 }, { node: text, offset: 5 })!)).toBeNull();
  });
});

describe("rangeBetween when the page replaced the text mid-drag", () => {
  it("is null, not an exception", () => {
    page("<p id=a>Velg bønner</p>");
    const text = textIn("#a");
    document.querySelector("#a")!.textContent = "Ny tekst";
    expect(rangeBetween(document, { node: text, offset: 0 }, { node: textIn("#a"), offset: 3 })).toBeNull();
  });
});

describe("the context reaches past the holder (review 1.12)", () => {
  it("a price in a list item keeps its pin when an item is added at the top", () => {
    page("<ul><li>Kenya — 99 kr</li><li id=e>Etiopia — 99 kr</li></ul>");
    const text = textIn("#e");
    const at = text.data.indexOf("99");
    const selected = quoteOf(rangeBetween(document, { node: text, offset: at }, { node: text, offset: at + 5 })!)!;
    expect(selected.quote.prefix.endsWith("Kenya — 99 kr Etiopia — ")).toBe(true);
    document.querySelector("ul")!.insertAdjacentHTML("afterbegin", "<li>Brasil — 99 kr</li>");
    const found = locateText(document, { selector: "li:nth-of-type(2)", ...selected.quote })!; // the selector now hits Kenya
    expect(found.startContainer.parentElement?.id).toBe("e");
  });

  it("a whole link gets the text around it, so the right «Les mer» is found", () => {
    page("<p>Om kaffen. <a>Les mer</a></p><p id=two>Om teen. <a id=tea>Les mer</a></p>");
    const link = textIn("#tea");
    const selected = quoteOf(rangeBetween(document, { node: link, offset: 0 }, { node: link, offset: 7 })!)!;
    expect(selected.quote.prefix.endsWith("Om teen. ")).toBe(true);
    expect(locateText(document, { selector: "a", ...selected.quote })?.startContainer.parentElement?.id).toBe("tea");
  });
});

describe("locateText (after a reload)", () => {
  const target = { selector: "#a", exact: "99 kr", prefix: "Frakt: ", suffix: ". Totalt" };

  it("finds the words in the element that held them, at the repetition the context points at", () => {
    page("<p id=a>Pris: 99 kr. Frakt: 99 kr. Totalt: 198 kr.</p>");
    const range = locateText(document, target)!;
    expect(range.toString()).toBe("99 kr");
    expect(range.startOffset).toBe("Pris: 99 kr. Frakt: ".length);
  });

  it("looks in the whole page when the element is gone or no longer holds them", () => {
    page("<main><p class=moved>Frakt: 99 kr. Totalt</p></main>");
    expect(locateText(document, target)?.toString()).toBe("99 kr");
    page("<p id=a>Annen tekst</p><p>Frakt: 99 kr. Totalt</p>");
    expect(locateText(document, target)?.toString()).toBe("99 kr");
    expect(locateText(document, { ...target, selector: "::nope(" })?.toString()).toBe("99 kr");
  });

  it("is null when the words are gone: the pin goes in the list, not on other words", () => {
    page("<p id=a>Pris: 109 kr.</p>");
    expect(locateText(document, target)).toBeNull();
  });
});

describe("geometry helpers", () => {
  it("pointInRects and unionRect", () => {
    const rects = [
      { x: 10, y: 10, width: 100, height: 20 },
      { x: 10, y: 30, width: 40, height: 20 },
    ];
    expect(pointInRects({ x: 20, y: 35 }, rects)).toBe(true);
    expect(pointInRects({ x: 80, y: 35 }, rects)).toBe(false);
    expect(pointInRects({ x: 112, y: 15 }, rects, 2)).toBe(true);
    expect(unionRect(rects)).toEqual({ x: 10, y: 10, width: 100, height: 40 });
    expect(unionRect([])).toBeNull();
  });

  it("describeText builds the pin's target", () => {
    const target = describeText({ exact: "Vi brenner", prefix: "dem. ", suffix: " hver" }, "p.mt-3", "P", ["Hero"], { x: 1.234, y: 2, width: 3, height: 4 });
    expect(target).toEqual({ kind: "text", exact: "Vi brenner", prefix: "dem. ", suffix: " hver", selector: "p.mt-3", tagName: "p", componentChain: ["Hero"], rect: { x: 1.2, y: 2, width: 3, height: 4 } });
  });
});
