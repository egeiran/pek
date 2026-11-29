// «auto» look (plan §7.8): is the page behind a panel light or dark?
import { describe, expect, it } from "vitest";
import { colorLightness, normalizeLook, surfaceFor } from "@/lib/look";

describe("look", () => {
  it("defaults to auto and only accepts the known themes", () => {
    expect(normalizeLook(undefined)).toEqual({ theme: "auto" });
    expect(normalizeLook({ theme: "dark" })).toEqual({ theme: "dark" });
    expect(normalizeLook({ theme: "pink" })).toEqual({ theme: "auto" });
  });

  it("reads the colour formats getComputedStyle returns, including Tailwind 4's oklch", () => {
    expect(colorLightness("rgb(255, 255, 255)")).toEqual({ lightness: 1, alpha: 1 });
    expect(colorLightness("rgba(0, 0, 0, 0)")).toEqual({ lightness: 0, alpha: 0 });
    expect(colorLightness("rgb(12 13 16 / 0.5)")?.alpha).toBe(0.5);
    expect(colorLightness("oklch(0.985 0.002 247.839)")?.lightness).toBeCloseTo(0.985);
    expect(colorLightness("oklch(21% 0.034 264.665 / 80%)")).toEqual({ lightness: 0.21, alpha: 0.8 });
    expect(colorLightness("lab(98 0 0)")?.lightness).toBeCloseTo(0.98);
    expect(colorLightness("color(srgb 1 1 1)")?.lightness).toBeCloseTo(1);
    expect(colorLightness("transparent")).toEqual({ lightness: 0, alpha: 0 });
    expect(colorLightness("color(xyz 0.5 0.5 0.5)")).toBeNull();
    // display-p3: the «3» is part of the name, not a channel (it used to make blue the alpha).
    expect(colorLightness("color(display-p3 0 0 0)")).toEqual({ lightness: 0, alpha: 1 });
    expect(colorLightness("color(display-p3 0.067 0.067 0.074)")?.alpha).toBe(1);
    expect(colorLightness("color(display-p3 1 1 1 / 0.4)")).toEqual({ lightness: 1, alpha: 0.4 });
    // srgb-linear is not gamma-decoded twice: linear 0.2 is about L* 0.52.
    expect(colorLightness("color(srgb-linear 0.2 0.2 0.2)")?.lightness).toBeCloseTo(0.52, 2);
    // `none` from color-mix(in oklch, white, black) is a 0 channel, not unreadable.
    expect(colorLightness("oklch(0.499997 0.0000249 none)")).toEqual({ lightness: 0.499997, alpha: 1 });
    expect(colorLightness("url(x.png)")).toBeNull();
  });

  it("takes the first mostly opaque background, else the page's scheme", () => {
    expect(surfaceFor(["rgba(0, 0, 0, 0)", "rgb(245, 244, 240)", "rgb(0, 0, 0)"], true)).toBe("light");
    expect(surfaceFor(["rgba(255, 255, 255, 0.1)", "rgb(12, 13, 16)"], false)).toBe("dark");
    expect(surfaceFor(["oklch(0.21 0.03 264)"], false)).toBe("dark");
    expect(surfaceFor(["rgb(128, 128, 128)"], false)).toBe("dark"); // mid grey: dark glass reads better
    expect(surfaceFor(["rgba(0, 0, 0, 0)"], true)).toBe("dark");
    expect(surfaceFor([], false)).toBe("light");
  });
});
