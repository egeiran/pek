import { describe, expect, it } from "vitest";
import { componentName, readChainEntries } from "@/lib/fiber";

function NavButton() {}
function Header() {}
const Memo = { $$typeof: Symbol.for("react.memo"), type: { $$typeof: Symbol.for("react.forward_ref"), render: function Inner() {} } };
const Named = Object.assign(() => {}, { displayName: "Pretty" });

describe("componentName", () => {
  it("reads function names, displayName, memo and forwardRef", () => {
    expect(componentName(NavButton)).toBe("NavButton");
    expect(componentName(Named)).toBe("Pretty");
    expect(componentName(Memo)).toBe("Inner");
    expect(componentName("div")).toBeNull();
    expect(componentName(null)).toBeNull();
  });
});

describe("readChainEntries", () => {
  it("walks fiber.return for component tags and adds Server Components from _debugInfo", () => {
    const root = { tag: 3, type: null, return: null };
    const header = { tag: 0, type: Header, return: root, _debugInfo: [{ name: "RootLayout", env: "Server" }] };
    const host = { tag: 5, type: "div", return: header };
    const button = { tag: 15, type: NavButton, return: host, _debugInfo: [{ name: "NavMenu", env: "Server" }, { name: "NavButton", env: "Server" }] };
    const dom = { tag: 5, type: "button", return: button };

    const el = document.createElement("button");
    const wrapper = document.createElement("span");
    el.append(wrapper);
    (el as unknown as Record<string, unknown>)["__reactFiber$abc"] = dom;

    // The fiber is found on the nearest ancestor that has one.
    expect(readChainEntries(wrapper)).toEqual([
      { name: "NavButton", env: "client" },
      { name: "NavButton", env: "Server" },
      { name: "NavMenu", env: "Server" },
      { name: "Header", env: "client" },
      { name: "RootLayout", env: "Server" },
    ]);
  });

  it("returns nothing for non-React elements and stops on cycles", () => {
    expect(readChainEntries(document.createElement("div"))).toEqual([]);
    const loop: { tag: number; type: unknown; return: unknown } = { tag: 0, type: NavButton, return: null };
    loop.return = loop;
    const el = document.createElement("div");
    (el as unknown as Record<string, unknown>)["__reactFiber$x"] = loop;
    expect(readChainEntries(el, 10)).toHaveLength(10);
  });
});
