// ⌥ + drag (plan §7.9): geometry, what an area records, and finding it again.
import { afterEach, describe, expect, it, vi } from "vitest";
import { commonAncestor, contains, containerFor, describeArea, dragged, elementsInside, fromOffset, locateArea, normalizeRect, offsetIn } from "@/lib/area";

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect;

/** happy-dom has no layout: give each element a fixed box. */
function layout(boxes: Record<string, DOMRect>) {
  for (const [selector, rect] of Object.entries(boxes)) {
    const el = document.querySelector(selector);
    if (el) vi.spyOn(el, "getBoundingClientRect").mockReturnValue(rect);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("area geometry", () => {
  it("normalizes a drag in any direction and tells a drag from a jittery click", () => {
    expect(normalizeRect(300, 200, 100, 50)).toEqual({ x: 100, y: 50, width: 200, height: 150 });
    expect(dragged({ x: 10, y: 10 }, { x: 13, y: 14 })).toBe(false); // 5 px: still a click
    expect(dragged({ x: 10, y: 10 }, { x: 20, y: 10 })).toBe(true);
  });

  it("stores the area relative to its container, so the dot follows the layout", () => {
    const offset = offsetIn({ x: 100, y: 300, width: 800, height: 400 }, { x: 150, y: 320, width: 200, height: 100 });
    expect(offset).toEqual({ x: 50, y: 20, width: 200, height: 100 });
    expect(fromOffset({ x: 100, y: -200, width: 800, height: 400 }, offset)).toEqual({ x: 150, y: -180, width: 200, height: 100 });
    expect(contains({ x: 0, y: 0, width: 100, height: 100 }, { x: 0.5, y: 0, width: 100, height: 100 })).toBe(true); // sub-pixel slack
    expect(contains({ x: 0, y: 0, width: 100, height: 100 }, { x: 10, y: 0, width: 100, height: 100 })).toBe(false);
  });
});

describe("what an area records", () => {
  it("lists the outermost elements wholly inside, with their text, under the container's component chain", () => {
    document.body.innerHTML = `
      <section id="list">
        <article class="card"><b>Etiopia</b><span>189 kr</span></article>
        <article class="card"><b>Colombia</b><span>169 kr</span></article>
        <article class="card"><b>Kenya</b><span>199 kr</span></article>
      </section>`;
    const [a, b, c] = [...document.querySelectorAll("article")];
    layout({ "#list": box(0, 500, 1200, 200) });
    if (a && b && c) {
      vi.spyOn(a, "getBoundingClientRect").mockReturnValue(box(0, 520, 380, 160));
      vi.spyOn(b, "getBoundingClientRect").mockReturnValue(box(400, 520, 380, 160));
      vi.spyOn(c, "getBoundingClientRect").mockReturnValue(box(800, 520, 380, 160));
    }
    const container = document.querySelector("#list");
    if (!container) throw new Error("no container");
    const area = { x: 390, y: 510, width: 800, height: 180 }; // cards 2 and 3
    const target = describeArea(document, container, ["HomePage", "ProductList"], area, { wholePage: false, ignore: () => false, scroll: { x: 0, y: 300 } });
    expect(elementsInside(container, area, () => false)).toEqual([b, c]);
    // Dragged a little past the last card, so only <main> holds the whole box: the list is still what it is about.
    document.body.innerHTML = `<main id="main">${document.body.innerHTML}</main>`;
    const main = document.querySelector("#main");
    const list = document.querySelector("#list");
    const [b2, c2] = [...document.querySelectorAll("article")].slice(1);
    if (!main || !list || !b2 || !c2) throw new Error("no main");
    vi.spyOn(main, "getBoundingClientRect").mockReturnValue(box(0, 0, 1400, 1200));
    vi.spyOn(list, "getBoundingClientRect").mockReturnValue(box(0, 500, 1180, 200));
    vi.spyOn(b2, "getBoundingClientRect").mockReturnValue(box(400, 520, 380, 160));
    vi.spyOn(c2, "getBoundingClientRect").mockReturnValue(box(800, 520, 380, 160));
    document.elementsFromPoint = () => [list, main, document.body];
    expect(containerFor(document, { x: 390, y: 510, width: 800, height: 200 }, () => false)).toBe(list);
    expect(commonAncestor([c2])).toBe(c2);
    expect(target).toMatchObject({
      kind: "area",
      viewportRect: area,
      documentRect: { ...area, y: 810 },
      elementsInside: [expect.stringContaining("article"), expect.stringContaining("article")],
      container: { selector: "#list", componentChain: ["HomePage", "ProductList"], offset: { x: 390, y: 10, width: 800, height: 180 } },
      text: "Colombia169 kr · Kenya199 kr",
    });
    // A whole-page pin records the viewport and nothing else.
    expect(describeArea(document, document.body, [], { x: 0, y: 0, width: 1440, height: 900 }, { wholePage: true, ignore: () => false, scroll: { x: 0, y: 0 } })).toEqual({
      kind: "area",
      viewportRect: { x: 0, y: 0, width: 1440, height: 900 },
      documentRect: { x: 0, y: 0, width: 1440, height: 900 },
      elementsInside: [],
      wholePage: true,
    });
  });

  it("finds the area again through its container, and gives up when the container is gone", () => {
    document.body.innerHTML = `<section id="list"></section>`;
    layout({ "#list": box(0, 100, 1200, 200) });
    const target = {
      kind: "area" as const,
      viewportRect: box(390, 510, 800, 180),
      documentRect: box(390, 810, 800, 180),
      elementsInside: [],
      container: { selector: "#list", componentChain: [], offset: { x: 390, y: 10, width: 800, height: 180 } },
    };
    expect(locateArea(document, target, () => false)?.rect).toEqual({ x: 390, y: 110, width: 800, height: 180 });
    expect(locateArea(document, { ...target, container: { ...target.container, selector: "#gone" } }, () => false)).toBeNull();
    expect(locateArea(document, { ...target, container: { ...target.container, selector: "a[" } }, () => false)).toBeNull();
    expect(locateArea(document, { ...target, wholePage: true }, () => false)).toBeNull();
  });
});
