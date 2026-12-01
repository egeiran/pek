// Pek's look (plan §7.8, «Sikte»): «auto» follows the page, paper or ink per panel; «dark» is always ink. Stored apart from the token, which only background reads.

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

/** One element's background: its colour and, when it has one, its `background-image` (computed values). */
export interface Background {
  color: string;
  image?: string;
}

// Colour functions inside a computed gradient. «in oklab» (an interpolation space) has no «(», so it never matches.
const COLOR_IN_GRADIENT = /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|\btransparent\b/gi;
const gradientMemo = new Map<string, { lightness: number; alpha: number } | null>();

/**
 * The average lightness and alpha of the gradients in a computed `background-image` (#12), or null when it has
 * none (`none`, only `url()` images). Each colour stop counts the same; lightness is weighted by alpha, so a
 * transparent stop does not pull a dark gradient towards black. `url()` images cannot be read: they are left out.
 */
export function gradientLightness(image: string): { lightness: number; alpha: number } | null {
  if (!image.includes("gradient(")) return null;
  const memo = gradientMemo.get(image);
  if (memo !== undefined) return memo;
  const stops = [...image.matchAll(COLOR_IN_GRADIENT)].map((match) => colorLightness(match[0])).filter((stop) => stop !== null);
  const alphaSum = stops.reduce((sum, stop) => sum + stop.alpha, 0);
  const result = stops.length ? { lightness: alphaSum ? stops.reduce((sum, stop) => sum + stop.lightness * stop.alpha, 0) / alphaSum : 0, alpha: alphaSum / stops.length } : null;
  if (gradientMemo.size >= 64) gradientMemo.clear();
  gradientMemo.set(image, result);
  return result;
}

/** What one element paints: its gradient over its colour (a background image is drawn above the colour). */
function painted(background: string | Background): { lightness: number; alpha: number } | null {
  const layer = typeof background === "string" ? { color: background } : background;
  const color = colorLightness(layer.color);
  const gradient = layer.image ? gradientLightness(layer.image) : null;
  if (!gradient) return color;
  if (!color || color.alpha === 0) return gradient;
  const alpha = gradient.alpha + (1 - gradient.alpha) * color.alpha;
  const lightness = (gradient.lightness * gradient.alpha + color.lightness * color.alpha * (1 - gradient.alpha)) / alpha;
  return { lightness, alpha };
}

/**
 * Light or dark: the first background that is mostly opaque, from the element outwards (its own,
 * its parents', then the page's). Gradients count (#12); a `url()` image does not, since its pixels cannot be
 * read here. None readable: the page's colour scheme.
 */
export function surfaceFor(backgrounds: readonly (string | Background)[], prefersDark: boolean): Surface {
  for (const background of backgrounds) {
    const paint = painted(background);
    if (paint && paint.alpha >= 0.5) return paint.lightness > 0.62 ? "light" : "dark";
  }
  return prefersDark ? "dark" : "light";
}

/**
 * Whether an element's background image paints its box, so it can decide the surface. Not for gradient *text*
 * (`background-clip: text`, Tailwind's bg-clip-text: the gradient is only in the letters) or a small, unrepeated
 * image (a gradient underline, an icon): those leave the box to what is behind it. Only the first layer is read.
 */
export function imageFillsBox(layer: { clip: string; size: string; repeat: string }, box: { width: number; height: number }): boolean {
  if (/\btext\b/.test(layer.clip)) return false;
  const [size = "auto", repeat = "repeat"] = [layer.size.split(",")[0]?.trim(), layer.repeat.split(",")[0]?.trim()];
  // Only a size that is auto both ways fills the box here: «auto 2px» is a 2 px stripe (part() reads auto as the box).
  if (!/no-repeat/.test(repeat) || /^(auto|auto auto|cover|contain)$/.test(size)) return true;
  const [w = "auto", h = w] = size.split(/\s+/);
  const part = (value: string, of: number) => (value.endsWith("%") ? (parseFloat(value) / 100) * of : value.endsWith("px") ? parseFloat(value) : of);
  return part(w, box.width) >= box.width / 2 && part(h, box.height) >= box.height / 2;
}

/** The backgrounds from `el` outwards, at most `max`, read with one getComputedStyle per element. */
export function backgroundsOf(el: Element, max = 40): Background[] {
  const out: Background[] = [];
  for (let node: Element | null = el; node && out.length < max; node = node.parentElement) {
    const style = getComputedStyle(node);
    const image = style.backgroundImage;
    const paints =
      image &&
      image !== "none" &&
      imageFillsBox(
        { clip: `${style.backgroundClip} ${style.getPropertyValue("-webkit-background-clip")}`, size: style.backgroundSize, repeat: style.backgroundRepeat },
        node.getBoundingClientRect(),
      );
    out.push(paints ? { color: style.backgroundColor, image } : { color: style.backgroundColor });
  }
  return out;
}

/** Whether the page is dark when nothing behind a panel says so: its `color-scheme`, and the OS for «light dark». */
export function pagePrefersDark(): boolean {
  const scheme = getComputedStyle(document.documentElement).colorScheme;
  return scheme.includes("dark") && (scheme.trim() === "dark" || matchMedia("(prefers-color-scheme: dark)").matches);
}
