// Collects the third review's cases (c1-cases, c2-controls, c3-more, copied unchanged apart from
// the import) instead of running them, so vitest can run each against TextEdits.
export const cases = [];
export async function run(name, files, req, expect = "?") {
  cases.push({ name, files, req, expect });
  return { status: "collected" };
}
