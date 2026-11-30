// The look (plan §7.8) as React state: read from storage and followed live, so a change on the settings page
// reaches every open overlay, capture UI and library without a reload (#26; before, only the overlay followed).
import { useEffect, useState } from "react";
import { DEFAULT_LOOK, LOOK_KEY, normalizeLook, type Surface, type Theme } from "@/lib/look";

export function useLook(): Theme {
  const [theme, setTheme] = useState<Theme>(DEFAULT_LOOK.theme);
  useEffect(() => {
    let alive = true;
    void browser.storage.local.get(LOOK_KEY).then((stored) => alive && setTheme(normalizeLook(stored[LOOK_KEY]).theme));
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === "local" && changes[LOOK_KEY]) setTheme(normalizeLook(changes[LOOK_KEY].newValue).theme);
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => {
      alive = false;
      browser.storage.onChanged.removeListener(onChanged);
    };
  }, []);
  return theme;
}

/**
 * The surface for Pek's own pages (settings, the library in settings mode), which have no page behind them:
 * «Alltid mørkt» is dark; «Følger siden» follows the system's light or dark mode, live.
 */
export function usePageSurface(theme: Theme): Surface {
  const [prefersDark, setPrefersDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setPrefersDark(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return pageSurface(theme, prefersDark);
}

export function pageSurface(theme: Theme, prefersDark: boolean): Surface {
  return theme === "dark" || prefersDark ? "dark" : "light";
}
