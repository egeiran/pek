/**
 * A click from a real pointer. Not a page script's `click()` or dispatched event (not trusted), and not keyboard
 * activation (detail 0): a page script can focus our button and wait for the user's next Enter, which Chrome turns
 * into a trusted click.
 */
export function realPointerClick(event: { isTrusted: boolean; detail: number }): boolean {
  return event.isTrusted && event.detail > 0;
}
