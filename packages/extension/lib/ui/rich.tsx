// Pek's messages mark commands with backticks («Start den med `pek start`»). On screen they are code, not
// backticks (#26: the settings and the popover showed the backticks as they were).
import type { ReactNode } from "react";

/** The message with each `command` as <code>. */
export function Rich({ text }: { text: string }): ReactNode {
  const parts = text.split(/`([^`]+)`/);
  return parts.map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part));
}

/** The same message as plain text, for a tooltip or an aria-label. */
export const plainText = (text: string): string => text.replace(/`([^`]+)`/g, "$1");
