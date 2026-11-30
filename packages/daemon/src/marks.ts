/**
 * The marks Pek's terminal reports put first on a line (`pek install`, `pek uninstall`, `pek doctor`),
 * one set for all of them: ✓ fine, → changed (or would change), ! worth a look, ✗ needs fixing, • for your information.
 */
export const MARK = { ok: "✓", change: "→", warn: "!", fail: "✗", info: "•" } as const;
export type Mark = keyof typeof MARK;

/** One report line with its indented details under it. */
export function markLine(mark: Mark, text: string, lines: readonly string[] = []): string {
  return [`${MARK[mark]} ${text}`, ...lines.map((line) => `    ${line}`)].join("\n");
}
