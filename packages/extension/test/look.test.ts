// «auto» look (plan §7.8): is the page behind a panel light or dark?
import { describe, expect, it } from "vitest";
import { colorLightness, gradientLightness, imageFillsBox, normalizeLook, surfaceFor } from "@/lib/look";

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

  // Computed values as Chrome for Testing gives them (read from the playground and a test page, 30.11).
  const HERO = "linear-gradient(to right bottom, lab(38.4009 52.6132 -92.3857) 0%, lab(41.088 68.9966 -91.995) 100%)";

  it("reads gradients (#12): the playground hero is dark, even on a light page", () => {
    expect(gradientLightness(HERO)?.lightness).toBeCloseTo(0.397, 2);
    expect(surfaceFor([{ color: "rgba(0, 0, 0, 0)", image: HERO }, "rgb(248, 250, 252)"], false)).toBe("dark");
    // Before #12 the colour alone decided: transparent, so the light page behind won.
    expect(surfaceFor(["rgba(0, 0, 0, 0)", "rgb(248, 250, 252)"], false)).toBe("light");
  });

  it("puts a gradient over its element's own colour, and lets a thin one through", () => {
    const scrim = 'linear-gradient(rgba(0, 0, 0, 0.6), rgba(0, 0, 0, 0.6)), url("http://localhost:3100/x.png")';
    expect(surfaceFor([{ color: "rgba(0, 0, 0, 0)", image: scrim }, "rgb(255, 255, 255)"], false)).toBe("dark");
    // A 30 % black wash over white is still light.
    expect(surfaceFor([{ color: "rgb(255, 255, 255)", image: "linear-gradient(rgba(0, 0, 0, 0.3), rgba(0, 0, 0, 0.3))" }], true)).toBe("light");
    // A faint gradient (alpha 0.2) on a transparent element: not enough, the next one out decides.
    expect(surfaceFor([{ color: "rgba(0, 0, 0, 0)", image: "linear-gradient(rgba(0, 0, 0, 0.2), rgba(0, 0, 0, 0.2))" }, "rgb(255, 255, 255)"], true)).toBe("light");
  });

  it("ignores url() images and keyword spaces, and handles repeating and radial gradients", () => {
    expect(gradientLightness('url("a.png")')).toBeNull();
    expect(gradientLightness("none")).toBeNull();
    expect(surfaceFor([{ color: "rgba(0, 0, 0, 0)", image: 'url("hero.jpg")' }, "rgb(12, 13, 16)"], false)).toBe("dark");
    const stripes = "repeating-linear-gradient(45deg, rgb(255, 255, 255) 0px, rgb(255, 255, 255) 10px, rgb(238, 238, 238) 10px, rgb(238, 238, 238) 20px)";
    expect(gradientLightness(stripes)?.alpha).toBe(1);
    expect(surfaceFor([{ color: "rgba(0, 0, 0, 0)", image: stripes }], true)).toBe("light");
    // A stop that fades to transparent does not darken it: lightness is weighted by alpha.
    const fade = "radial-gradient(circle, oklch(0.9 0.01 250), rgba(0, 0, 0, 0))";
    expect(gradientLightness(fade)).toEqual({ lightness: 0.9, alpha: 0.5 });
    expect(gradientLightness("linear-gradient(in oklab to right, oklch(0.2 0 0), oklch(0.4 0 0))")?.lightness).toBeCloseTo(0.3);
  });

  it("leaves gradient text and small unrepeated images out: they do not paint the box (review 30.11)", () => {
    const box = { width: 400, height: 60 };
    // Tailwind's bg-clip-text text-transparent: the gradient is only in the letters, the page behind decides.
    expect(imageFillsBox({ clip: "text text", size: "auto", repeat: "repeat" }, box)).toBe(false);
    expect(imageFillsBox({ clip: "border-box ", size: "auto", repeat: "repeat" }, box)).toBe(true);
    // A gradient underline: 0–100 % wide, 2 px high, not repeated.
    expect(imageFillsBox({ clip: "border-box", size: "100% 2px", repeat: "no-repeat" }, box)).toBe(false);
    expect(imageFillsBox({ clip: "border-box", size: "0px 2px", repeat: "no-repeat" }, box)).toBe(false);
    expect(imageFillsBox({ clip: "border-box", size: "auto 2px", repeat: "no-repeat" }, box)).toBe(false); // an underline
    expect(imageFillsBox({ clip: "border-box", size: "auto 100%", repeat: "no-repeat" }, box)).toBe(true);
    expect(imageFillsBox({ clip: "border-box", size: "auto auto", repeat: "no-repeat" }, box)).toBe(true);
    // A full background that does not repeat, or one sized to cover, still counts.
    expect(imageFillsBox({ clip: "border-box", size: "cover", repeat: "no-repeat" }, box)).toBe(true);
    expect(imageFillsBox({ clip: "padding-box", size: "100% 100%", repeat: "no-repeat" }, box)).toBe(true);
    expect(imageFillsBox({ clip: "border-box", size: "12px 12px", repeat: "repeat" }, box)).toBe(true); // a pattern
  });
});
