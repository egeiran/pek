export const MAX_TEXT = 200;

/** Visible text, whitespace collapsed, capped at 200 chars (plan §7.2). */
export function visibleText(el: Element): string | undefined {
  const html = el as HTMLElement;
  const raw = typeof html.innerText === "string" ? html.innerText : (el.textContent ?? "");
  const text = raw.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, MAX_TEXT) : undefined;
}
