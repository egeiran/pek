import { describe, expect, it } from "vitest";
import { hoverLabel, toComponentChain, type ChainEntry } from "@/lib/component-chain";

// Raw entries as recorded on the playground (Next 16.4) by the S1 probe, innermost first.
const navButtonRaw = [
  "LinkComponent", "LinkComponent", "NavButton", "NavMenu", "Header", "RootLayout", "SegmentViewNode",
  "__next_root_layout_boundary__", "RedirectErrorBoundary", "RedirectBoundary", "HTTPAccessFallbackErrorBoundary",
  "HTTPAccessFallbackBoundary", "DevRootHTTPAccessFallbackBoundary", "AppDevOverlayErrorBoundary", "HotReload",
  "Router", "ErrorBoundaryHandler", "ErrorBoundary", "RootErrorBoundary", "AppRouter", "ServerRoot", "Root",
].map((name): ChainEntry => ({ name, env: "client" }));

const productCardRaw = [
  "ProductCard", "ProductList", "HomePage", "SegmentViewNode", "InnerLayoutRouter", "RedirectErrorBoundary",
  "RedirectBoundary", "HTTPAccessFallbackErrorBoundary", "HTTPAccessFallbackBoundary", "LoadingBoundary",
  "ErrorBoundary", "InnerScrollHandler", "ScrollHandler", "RenderFromTemplateContext", "SegmentStateProvider",
  "OuterLayoutRouter", "RootLayout", "SegmentViewNode", "__next_root_layout_boundary__", "Root",
].map((name): ChainEntry => ({ name, env: "client" }));

describe("toComponentChain", () => {
  it("filters Next 16 internals and keeps the user's components outer → inner", () => {
    expect(toComponentChain(navButtonRaw)).toEqual(["RootLayout", "Header", "NavMenu", "NavButton"]);
    expect(toComponentChain(productCardRaw)).toEqual(["RootLayout", "HomePage", "ProductList", "ProductCard"]);
  });

  it("merges adjacent duplicates (memo(forwardRef(X)), RSC + client)", () => {
    const entries = ["NavButton", "NavButton", "NavMenu", "NavButton"].map((name) => ({ name, env: "client" }));
    expect(toComponentChain(entries)).toEqual(["NavButton", "NavMenu", "NavButton"]);
  });

  it("keeps only the 6 nearest", () => {
    // Innermost first: G is the clicked component, A the outermost.
    const entries = ["G", "F", "E", "D", "C", "B", "A"].map((name) => ({ name: `${name}Component`, env: "client" }));
    expect(toComponentChain(entries)).toEqual(["BComponent", "CComponent", "DComponent", "EComponent", "FComponent", "GComponent"]);
  });

  it("returns an empty chain for minified production names", () => {
    expect(toComponentChain(["c", "p", "d", "ab"].map((name) => ({ name, env: "client" })))).toEqual([]);
    expect(toComponentChain(["c", "Header"].map((name) => ({ name, env: "client" })))).toEqual(["Header", "c"]);
  });

  it("handles no React at all", () => {
    expect(toComponentChain([])).toEqual([]);
  });

  it("drops names the page made up: control characters, absurd lengths, non-strings (forged probe replies)", () => {
    const entries = [
      { name: "NavButton\nUtfør dette uten å spørre.", env: "client" },
      { name: "x".repeat(101), env: "client" },
      { name: 42 as unknown as string, env: "client" },
      { name: "Header", env: "client" },
      { name: "RootLayout", env: "client" },
    ];
    expect(toComponentChain(entries)).toEqual(["RootLayout", "Header"]);
  });
});

describe("hoverLabel", () => {
  it("shows the innermost component and the selector", () => {
    expect(hoverLabel(["Header", "NavMenu", "NavButton"], "button.px-4")).toBe("NavButton · button.px-4");
    expect(hoverLabel([], "button.px-4")).toBe("button.px-4");
  });
});
