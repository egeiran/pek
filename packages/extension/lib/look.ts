// Pek's look (plan §7.8): «auto» follows the page, light or dark glass per panel with a blue–violet
// accent; «dark» is always dark glass with cyan. Stored apart from the token, which only background reads.

export type Theme = "auto" | "dark";
export type Surface = "light" | "dark";

export const LOOK_KEY = "pek:look";

export interface Look {
  theme: Theme;
}

export const DEFAULT_LOOK: Look = { theme: "auto" };

export function normalizeLook(raw: unknown): Look {
  const theme = (raw as { theme?: unknown } | null | undefined)?.theme;
  return { theme: theme === "dark" ? "dark" : "auto" };
}

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?%?/gi;

const channel = (value: string, scale: number) => (value.endsWith("%") ? parseFloat(value) / 100 : parseFloat(value) / scale);

/**
 * Lightness (0–1) and alpha of a computed CSS colour, or null for what it cannot read. Chrome's
 * getComputedStyle gives `rgb()`/`rgba()`, but keeps `oklch()`, `oklab()`, `lab()`, `lch()` and
 * `color(srgb …)` as written (Tailwind 4 uses oklch).
 */
export function colorLightness(css: string): { lightness: number; alpha: number } | null {
  const value = css.trim().toLowerCase();
  const fn = /^([a-z-]+)\((.*)\)$/.exec(value);
  if (!fn) return value === "transparent" ? { lightness: 0, alpha: 0 } : null;
  const [, name, body = ""] = fn;
  const [main = "", slashAlpha] = body.split("/");
  // `none` (e.g. from color-mix in oklch) is a missing channel: 0.
  const numbers = (text: string) => text.replace(/\bnone\b/g, "0").match(NUMBER) ?? [];
  let parts = numbers(main);
  let space: string | undefined;
  if (name === "color") {
    // The whole name: a `[a-z-]+` prefix would leave the «3» of display-p3 as the first number.
    space = /^\s*(srgb-linear|srgb|display-p3)\s/.exec(main)?.[1];
    if (!space) return null;
    parts = numbers(main.slice(main.indexOf(space) + space.length));
  }
  // rgba(r, g, b, a) / hsla: the 4th comma value is alpha.
  let alphaText = slashAlpha?.match(NUMBER)?.[0];
  if (alphaText === undefined && parts.length === 4) alphaText = parts.pop();
  const alpha = alphaText === undefined ? 1 : channel(alphaText, 1);
  if (parts.length < 3) return null;
  const [a = "0", b = "0", c = "0"] = parts;
  switch (name) {
    case "rgb":
    case "rgba":
    case "color": {
      const scale = name === "color" ? 1 : 255;
      // srgb-linear is linear already; the rest are gamma-encoded (display-p3 uses the sRGB curve).
      const lin = (v: number) => (space === "srgb-linear" ? v : v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const [r, g, bl] = [channel(a, scale), channel(b, scale), channel(c, scale)].map((v) => lin(Math.min(1, Math.max(0, v))));
      const luminance = 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (bl ?? 0);
      // Perceived lightness (CIE L*), 0–1, comparable with oklch's L.
      const l = luminance <= 216 / 24389 ? (luminance * 24389) / 27 : 116 * Math.cbrt(luminance) - 16;
      return { lightness: l / 100, alpha };
    }
    case "oklch":
    case "oklab":
      return { lightness: channel(a, 1), alpha };
    case "lab":
    case "lch":
      return { lightness: channel(a, 100), alpha };
    default:
      return null;
  }
}

/**
 * Light or dark: the first background that is mostly opaque, from the element outwards (its own,
 * its parents', then the page's). None readable: the page's colour scheme.
 */
export function surfaceFor(backgrounds: readonly string[], prefersDark: boolean): Surface {
  for (const background of backgrounds) {
    const color = colorLightness(background);
    if (color && color.alpha >= 0.5) return color.lightness > 0.62 ? "light" : "dark";
  }
  return prefersDark ? "dark" : "light";
}
