import { afterEach, describe, expect, it } from "vitest";
import { ESC_ORDER, escIsOurs, escLayer, onEscKey, pressEsc, topLayer, type EscLayer } from "@/lib/esc";

afterEach(() => {
  for (const layer of ESC_ORDER) escLayer(layer, null);
});

const key = (init: Partial<KeyboardEvent> & { key: string }) => {
  let prevented = false;
  let stopped = false;
  const event = {
    isTrusted: true,
    isComposing: false,
    repeat: false,
    ...init,
    preventDefault: () => (prevented = true),
    stopImmediatePropagation: () => (stopped = true),
  } as unknown as KeyboardEvent;
  return { event, prevented: () => prevented, stopped: () => stopped };
};

describe("Esc closes the top of Pek's layers (#40)", () => {
  it("orders the layers: a box before its card, the card before the list, the mode last", () => {
    expect(topLayer(["mode", "list", "pin"])).toBe("pin");
    expect(topLayer(["mode", "library", "list"])).toBe("list");
    expect(topLayer(["mode", "library"])).toBe("library");
    expect(topLayer(["pin", "ref-box"])).toBe("ref-box"); // a reference started on an open pin box
    expect(topLayer(["pin", "pick-bar", "picker"])).toBe("picker");
    expect(topLayer(["pin", "field"])).toBe("field");
    expect(topLayer([])).toBeNull();
  });

  it("closes one layer per press, across both hosts, until nothing of Pek's is open", () => {
    const closed: EscLayer[] = [];
    const open = (layer: EscLayer) => escLayer(layer, () => {
      closed.push(layer);
      escLayer(layer, null);
    });
    open("mode");
    open("pin");
    open("library");
    expect(escIsOurs()).toBe(true);
    expect(pressEsc()).toBe(true);
    expect(pressEsc()).toBe(true);
    expect(pressEsc()).toBe(true);
    expect(closed).toEqual(["pin", "library", "mode"]);
    expect(escIsOurs()).toBe(false);
    expect(pressEsc()).toBe(false);
  });

  it("takes a real Esc from the page while something is open, and only then", () => {
    let closed = 0;
    const esc = key({ key: "Escape" });
    expect(onEscKey(esc.event)).toBe(false); // nothing open: the page's
    expect(esc.prevented()).toBe(false);
    escLayer("pin", () => closed++);
    const real = key({ key: "Escape" });
    expect(onEscKey(real.event)).toBe(true);
    expect(real.prevented() && real.stopped()).toBe(true);
    expect(closed).toBe(1);
    expect(onEscKey(key({ key: "Escape", isTrusted: false }).event)).toBe(false); // a page script's
    expect(onEscKey(key({ key: "Escape", isComposing: true }).event)).toBe(false); // ends the composition
    expect(onEscKey(key({ key: "Enter" }).event)).toBe(false);
    const held = key({ key: "Escape", repeat: true });
    expect(onEscKey(held.event)).toBe(true); // held: still Pek's, but closes nothing more
    expect(closed).toBe(1);
  });
});
