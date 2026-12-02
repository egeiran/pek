import type { Pin } from "@pek/shared";
import { describe, expect, it } from "vitest";
import { counts, elementsLabel, groupPins, matches, pinWhere, routeUrl, whereLabel } from "@/lib/pin-list";

const rect = { x: 0, y: 0, width: 1, height: 1 };
function pin(number: number, route: string, status: Pin["status"], target: Partial<Pin["target"]> = {}): Pin {
  return {
    id: `p${number}`,
    number,
    status,
    comment: `pin ${number}`,
    page: { url: `http://localhost:3000${route}`, origin: "http://localhost:3000", route, viewport: { width: 1, height: 1, dpr: 1 } },
    target: { kind: "element", selector: "b", tagName: "button", classes: [], componentChain: ["Header", "NavButton"], rect, ...target },
  } as unknown as Pin;
}

const pins = [pin(1, "/", "open"), pin(2, "/pricing", "needs_input"), pin(3, "/", "fixed"), pin(4, "/", "in_progress"), pin(5, "/pricing", "open"), pin(6, "/om", "wontfix")];

describe("the pin list on the rail (#30)", () => {
  it("this page first, then the others by page, newest first", () => {
    const groups = groupPins(pins, "/", "active");
    expect(groups.here.map((p) => p.number)).toEqual([4, 1]);
    expect(groups.elsewhere).toEqual([{ route: "/pricing", pins: [pins[4], pins[1]] }]);
  });

  it("filters: active, waiting for you, fixed; removed pins never show", () => {
    expect(groupPins(pins, "/", "waiting").elsewhere[0]?.pins.map((p) => p.number)).toEqual([2]);
    expect(groupPins(pins, "/", "fixed").here.map((p) => p.number)).toEqual([3]);
    expect(counts(pins)).toEqual({ active: 4, waiting: 1, fixed: 1 });
    expect(matches(pins[5]!, "active")).toBe(false);
  });

  it("says in a few words what a pin points at", () => {
    expect(whereLabel(pins[0]!.target)).toBe("NavButton");
    expect(whereLabel({ kind: "text", exact: "Vi brenner hver tirsdag, også i romjula", prefix: "", suffix: "", selector: "p", tagName: "p", componentChain: ["Hero"], rect })).toBe(
      "«Vi brenner hver tirsdag, og…» i Hero",
    );
    expect(whereLabel({ kind: "area", viewportRect: rect, documentRect: rect, elementsInside: [], wholePage: true })).toBe("hele siden");
    expect(whereLabel({ kind: "area", viewportRect: rect, documentRect: rect, elementsInside: [], container: { selector: "ul", componentChain: ["ProductList"], offset: rect } })).toBe("område i ProductList");
  });

  it("goes to another page on this origin only, at the path of the pin's address (the one it is listed under)", () => {
    const origin = "http://localhost:3000";
    expect(routeUrl(pin(1, "/pricing", "open"), origin)).toBe("http://localhost:3000/pricing");
    // A pin file whose route says something else than its address: the address, the way it is listed.
    expect(routeUrl({ page: { ...pins[0]!.page, url: "http://localhost:3000/pricing?x=1#y", route: "/api/reset?all=1" } }, origin)).toBe("http://localhost:3000/pricing");
    const at = (url: string) => routeUrl({ page: { ...pins[0]!.page, url } }, origin);
    expect(at("http://localhost:3000//evil.test/x")).toBeNull();
    expect(at("http://localhost:3000/..//evil.test")).toBeNull();
    expect(at("http://localhost:3000/%2F%2Fevil.test")).toBeNull();
    expect(at("http://localhost:3000/%2Fsafe")).toBeNull(); // decodes to //safe
    expect(at("javascript:alert(1)")).toBeNull();
    expect(at("not a url")).toBeNull();
  });
});

describe("several elements in one pin (#35)", () => {
  const element = (...componentChain: string[]) => ({ kind: "element" as const, selector: "b", tagName: "button", classes: [], componentChain, rect: { x: 0, y: 0, width: 1, height: 1 } });

  it("says how many and what, each name once", () => {
    expect(elementsLabel([element("Card", "Buy"), element("Buy"), element()])).toBe("3 elementer · Buy, button");
    expect(elementsLabel([element("A"), element("B"), element("C")])).toBe("3 elementer · A, B, …");
    expect(pinWhere({ target: element("Buy"), moreElements: [element("Buy")] })).toBe("2 elementer · Buy");
    expect(pinWhere({ target: element("Buy"), moreElements: [] })).toBe("Buy");
    // From a daemon that does not know it.
    expect(pinWhere({ target: element("Buy") } as never)).toBe("Buy");
  });
});
