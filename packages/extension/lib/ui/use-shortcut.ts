import { useEffect, useState } from "react";
import { send } from "../send";

/** Chrome's default for the wake key (wxt.config.ts), until background has said what it is now. */
const DEFAULT_WAKE = "⌥⇧P";
let known: string | null = null;
let asking: Promise<string> | null = null;

/**
 * The wake key as Chrome has it now ("⌥⇧P"), "" when none is set (#40): it can be changed at
 * chrome://extensions/shortcuts, so no text names a fixed one. Asked of background once per page.
 */
export function useWakeShortcut(): string {
  const [shortcut, setShortcut] = useState(known ?? DEFAULT_WAKE);
  useEffect(() => {
    if (known !== null) return;
    let live = true;
    asking ??= send("wakeShortcut", {}).then((result) => (known = result.ok ? result.data.shortcut : DEFAULT_WAKE));
    void asking.then((value) => {
      if (live) setShortcut(value);
    });
    return () => {
      live = false;
    };
  }, []);
  return shortcut;
}
