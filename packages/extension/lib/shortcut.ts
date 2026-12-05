// The wake key (Pek-modus) is the user's to change at chrome://extensions/shortcuts, or to leave unset (#40): the texts
// name the one Chrome has, not a fixed ⌥⇧P.

export const WAKE_COMMAND = "wake-capture";

/** The wake key as Chrome shows it ("⌥⇧P" on a Mac), "" when none is set. */
export function wakeShortcut(commands: readonly { name?: string; shortcut?: string }[]): string {
  return commands.find((command) => command.name === WAKE_COMMAND)?.shortcut ?? "";
}

/** «⌥⇧P eller Pek-ikonet»; just «Pek-ikonet» when no key is set. */
export function wakeHint(shortcut: string): string {
  return shortcut ? `${shortcut} eller Pek-ikonet` : "Pek-ikonet";
}

/** The toolbar icon's title. */
export function actionTitle(shortcut: string): string {
  return shortcut ? `Pek-modus (${shortcut})` : "Pek-modus";
}
