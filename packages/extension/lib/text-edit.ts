// Inline text editing (plan §7.7): which elements can be edited in place, and what to say when the
// daemon will not write the change itself. Pure (apart from reading an element), so it is unit-tested.
import type { TextEditResult } from "@pek/shared";
import { LIMITS } from "@pek/shared/limits";

/**
 * The element's text as written in the source: `textContent`, not `innerText` (CSS such as
 * text-transform changes the latter). Only leaf elements: text mixed with child elements or
 * expressions is a job for an agent.
 */
export function editableText(el: Element): string | null {
  if (el.childElementCount > 0) return null;
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  return text.length > 0 && text.length <= LIMITS.editText ? text : null;
}

type NotApplied = Exclude<TextEditResult, { status: "applied" }>;

/** Where the text probably lives, for the agent: «(står trolig i app/page.tsx:28)». */
export function whereSeen(result: NotApplied): string {
  const seen = result.seenAt ?? [];
  if (!seen.length) return "";
  return ` (står trolig i ${seen.slice(0, 2).map((s) => `${s.file}:${s.line}`).join(" eller ")})`;
}

/** The pin comment used when Pek does not write the edit itself. */
export function fallbackComment(oldText: string, newText: string, result?: NotApplied): string {
  return `Endre teksten «${oldText}» til «${newText.trim()}»${result ? whereSeen(result) : ""}`;
}

/** Why the edit became a pin, for the line above the comment field. */
export function fallbackReason(result: NotApplied): string {
  const places = (n: number) => (n === 1 ? "1 sted" : `${n} steder`);
  if (result.status === "none") {
    return result.seenAt?.length
      ? "Teksten står i data, et attributt eller en komponent. Det skriver ikke Pek selv; agenten gjør det."
      : "Fant ikke teksten i koden (den kan være satt sammen av flere deler).";
  }
  if (result.status === "ambiguous") {
    const where = result.candidates.slice(0, 3).map((c) => `${c.file.split("/").pop()}:${c.line}`).join(", ");
    return `Fant teksten ${places(result.candidates.length)} (${where}), så jeg rører den ikke.`;
  }
  const reason = result.status === "unsafe" ? result.reason : "";
  if (reason === "jsx_markup") return "Den nye teksten har { } < >, som ville blitt kode eller markup i JSX.";
  if (reason === "attr_quote") return "Teksten står i et attributt, og der kan anførselstegnet ikke skrives.";
  if (reason === "newline") return "Linjeskift kan ikke skrives trygt der teksten står.";
  if (reason === "empty") return "Tom tekst endrer ikke Pek selv.";
  if (reason === "disabled") return "Pek skriver ikke i koden selv (av som standard). Pinen sier nøyaktig hvor teksten står, så agenten gjør det raskt.";
  if (reason === "odd_characters") return "Teksten har tegn Pek ikke skriver selv (\\, <!--, eller ugyldige tegn).";
  return "Teksten kan ikke skrives trygt rett i koden.";
}

/** Whitespace-insensitive comparison of what the page shows with what was written. */
export function sameText(a: string | null | undefined, b: string): boolean {
  return (a ?? "").replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
}
