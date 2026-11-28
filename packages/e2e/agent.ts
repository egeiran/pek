// Optional: the done-criterion (plan §3) with a REAL agent. Costs tokens. Four scenarios
// (AGENT_SCENARIOS=3,4 runs only those):
//   1. Queue: ⌥-click «Priser» → Enter → `claude -p "fiks pinsene mine"`. The hook only mentions the
//      queued pin, so the agent has to fetch it with list_pins.
//   2. «Send til økt»: ⌥-click «Se utvalget» → Enter → send it to a session id we pick → `claude -p
//      --session-id <id> "<the daemon's launch prompt>"`, as «Ny økt i Terminal» does.
//   3. Area (plan §7.9): ⌥ + drag over two product cards → «fiks pinsene mine». The agent must find
//      ProductList from «område … i ProductList – «text»» alone.
//   4. A question in the thread (plan §7.10): an ambiguous pin; the agent asks with pek.ask and waits
//      with pek.get_replies; we answer in Chrome like the user would (toast «Svar», type, Enter).
// The agent edits a throwaway COPY of the playground (pins are mapped to the copy with
// config.json origins), so your repo is untouched. Needs a running playground dev server and `claude`
// logged in. AGENT_MODEL=haiku|sonnet|opus (default sonnet).
//   pnpm -r build && pnpm --filter extension build:e2e && pnpm --filter e2e agent
import { execFileSync, spawn, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pin } from "@pek/shared";
import { chromium, type Page } from "playwright-core";
import { findChrome } from "./chrome.ts";
import { runningPlayground } from "./playground.ts";

declare const chrome: { storage: { local: { set(items: Record<string, unknown>): Promise<void> } } };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CLI = join(ROOT, "packages/daemon/dist/cli.js");
const EXT = join(ROOT, "packages/extension/.output/chrome-mv3-e2e");
const APP = runningPlayground(join(ROOT, "examples/playground"));
if (!APP) {
  console.error("Start playground først: pnpm --filter playground dev");
  process.exit(1);
}
const PORT = 4793;
const temp = (prefix: string) => realpathSync(mkdtempSync(join(tmpdir(), prefix)));

const home = temp("pek-agent-home-");
const copy = temp("pek-agent-repo-");
for (const part of ["app", "components", "package.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs", "AGENTS.md"]) {
  cpSync(join(ROOT, "examples/playground", part), join(copy, part), { recursive: true });
}
execFileSync("git", ["init", "-q", copy]);
execFileSync("git", ["-C", copy, "add", "-A"]);
execFileSync("git", ["-C", copy, "-c", "user.name=pek", "-c", "user.email=pek@localhost", "commit", "-qm", "playground"]);
writeFileSync(join(home, "config.json"), JSON.stringify({ origins: { [APP]: copy } }));
const env = { ...process.env, PEK_HOME: home, PEK_PORT: String(PORT) };
const daemon = spawn(process.execPath, [CLI, "start"], { env, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const token = readFileSync(join(home, "token"), "utf8").trim();

const context = await chromium.launchPersistentContext(temp("pek-agent-profile-"), {
  executablePath: findChrome(),
  headless: process.env.PEK_E2E_HEADED !== "1",
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await worker.evaluate(async ([t, port]) => chrome.storage.local.set({ "pek:settings": { token: t, port } }), [token, PORT] as const);
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(`${APP}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500); // hydration
  const hook = `PEK_HOME=${home} PEK_PORT=${PORT} ${process.execPath} ${CLI} hook`;
  writeFileSync(join(home, "settings.json"), JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: hook }] }] } }));
  writeFileSync(join(home, "mcp.json"), JSON.stringify({ mcpServers: { pek: { command: process.execPath, args: [CLI, "mcp"], env: { PEK_HOME: home, PEK_PORT: String(PORT) } } } }));
  const tools = ["mcp__pek__list_pins", "mcp__pek__get_pin", "mcp__pek__get_screenshot", "mcp__pek__set_status", "mcp__pek__ask", "mcp__pek__get_replies", "Read", "Grep", "Glob", "Edit"];
  const only = (process.env.AGENT_SCENARIOS ?? "1,2,3,4").split(",").map((n) => n.trim());
  const daemonApi = async <T>(path: string, init: RequestInit = {}): Promise<T> =>
    (await (await fetch(`http://127.0.0.1:${PORT}${path}`, { ...init, headers: { "x-pek-token": token, "content-type": "application/json" } })).json()) as T;

  async function pinFromChrome(p: Page, selector: string, comment: string): Promise<Pin> {
    const box = await p.locator(selector).boundingBox();
    if (!box) throw new Error(`fant ikke ${selector}`);
    await p.keyboard.down("Alt");
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await p.keyboard.up("Alt");
    await p.locator("pek-overlay textarea").waitFor();
    await p.keyboard.type(comment);
    await p.keyboard.press("Enter");
    await p.locator("pek-overlay .pek-toast").waitFor();
    const pins = await daemonApi<Pin[]>(`/pins?repo=${encodeURIComponent(copy)}`);
    const pin = pins.find((x) => x.comment === comment);
    if (!pin) throw new Error("pinen ble ikke lagret");
    console.log(`✓ pin #${pin.number} lagret fra Chrome: «${comment}»`);
    return pin;
  }

  const claudeArgs = (prompt: string, extra: string[]) => [
    "-p", prompt, ...extra, "--settings", join(home, "settings.json"), "--mcp-config", join(home, "mcp.json"), "--strict-mcp-config",
    "--permission-mode", "acceptEdits", "--allowedTools", ...tools, "--model", process.env.AGENT_MODEL ?? "sonnet",
  ];
  const logRun = (started: number, run: Pick<SpawnSyncReturns<string>, "status" | "stdout" | "stderr">) =>
    console.log(`\n---- claude (${Math.round((Date.now() - started) / 1000)} s, exit ${run.status})\n${run.stdout}${run.stderr}`);

  function claude(prompt: string, extra: string[] = []): void {
    const started = Date.now();
    const run = spawnSync("claude", claudeArgs(prompt, extra), { cwd: copy, encoding: "utf8", input: "", timeout: 600_000 });
    logRun(started, run);
  }

  /** `claude -p` in the background, so the test can answer on the page while the agent waits. */
  function claudeAsync(prompt: string, extra: string[] = []): Promise<void> {
    const started = Date.now();
    const child = spawn("claude", claudeArgs(prompt, extra), { cwd: copy, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    const timer = setTimeout(() => child.kill(), 600_000);
    return new Promise((done) =>
      child.on("close", (status) => {
        clearTimeout(timer);
        logRun(started, { status, stdout, stderr });
        done();
      }),
    );
  }

  async function dotStatus(pin: Pin): Promise<string | null> {
    await page.waitForTimeout(2500); // one poll
    return page.locator(`pek-overlay .pek-dot[data-pin-id="${pin.id}"]`).getAttribute("data-status");
  }

  const results: [string, boolean][] = [];

  const commit = (message: string) =>
    execFileSync("git", ["-C", copy, "-c", "user.name=pek", "-c", "user.email=pek@localhost", "commit", "-qam", message, "--allow-empty"]);
  const { launchPrompt } = (await import(join(ROOT, "packages/daemon/dist/launch.js"))) as { launchPrompt(p: Pin[]): string };

  // 1. The queue: the hook only mentions the pin; «fiks pinsene mine» → list_pins.
  if (only.includes("1")) {
    const queued = await pinFromChrome(page, "nav a:has-text('Priser')", "gjør denne mindre og mer diskret");
    claude("fiks pinsene mine");
    const diff1 = execFileSync("git", ["-C", copy, "diff", "--name-only"], { encoding: "utf8" }).trim();
    const status1 = await dotStatus(queued);
    console.log(`---- endrede filer: ${diff1 || "(ingen)"} · prikken: ${status1}`);
    results.push(["1. kø → «fiks pinsene mine»", status1 === "fixed" && diff1.length > 0]);
    commit("scenario 1");
  }

  // 2. «Send til økt»: pre-targeted session + the daemon's own launch prompt (what Terminal runs).
  if (only.includes("2")) {
    const sent = await pinFromChrome(page, "a:has-text('Se utvalget')", "gjør denne knappen mindre fremtredende enn «Bestill nå»");
    const sessionId = randomUUID();
    await daemonApi(`/pins/${sent.id}/send`, { method: "POST", body: JSON.stringify({ to: "session", sessionId }) });
    claude(launchPrompt([sent]), ["--session-id", sessionId]);
    const diff2 = execFileSync("git", ["-C", copy, "diff"], { encoding: "utf8" });
    const status2 = await dotStatus(sent);
    console.log(`---- git diff (scenario 2)\n${diff2 || "(ingen endringer)"}\n---- prikken: ${status2}`);
    const after = await daemonApi<Pin>(`/pins/${sent.id}`);
    results.push(["2. send til økt → oppstartsprompt", status2 === "fixed" && diff2.length > 0 && after.deliveredTo === sessionId]);
    commit("scenario 2");
  }

  // 3. An area over two product cards: only «område … i ProductList – «text»» tells the agent where.
  if (only.includes("3")) {
    const first = await page.locator("li:has(h3:has-text('Etiopia'))").boundingBox();
    const last = await page.locator("li:has(h3:has-text('Kenya Nyeri'))").boundingBox();
    if (!first || !last) throw new Error("fant ikke produktkortene");
    await page.keyboard.down("Alt");
    await page.mouse.move(first.x - 12, first.y - 12, { steps: 2 });
    await page.mouse.down();
    await page.mouse.move(last.x + last.width + 12, last.y + last.height + 12, { steps: 10 });
    await page.mouse.up();
    await page.keyboard.up("Alt");
    await page.locator("pek-overlay .pek-popover textarea").waitFor();
    await page.keyboard.type("for lite luft mellom kortene, dobbel avstand");
    await page.keyboard.press("Enter");
    await page.locator("pek-overlay .pek-toast").waitFor();
    const pins = await daemonApi<Pin[]>(`/pins?repo=${encodeURIComponent(copy)}`);
    const area = pins.find((x) => x.target.kind === "area");
    if (!area) throw new Error("område-pinen ble ikke lagret");
    console.log(`✓ område-pin #${area.number}: ${JSON.stringify(area.target.kind === "area" ? area.target.container : null)}`);
    claude("fiks pinsene mine");
    const files = execFileSync("git", ["-C", copy, "diff", "--name-only"], { encoding: "utf8" }).trim();
    const status3 = (await daemonApi<Pin>(`/pins/${area.id}`)).status;
    console.log(`---- endrede filer: ${files || "(ingen)"} · status: ${status3}`);
    results.push(["3. område → riktig komponent (ProductList)", status3 === "fixed" && files.includes("ProductList")]);
    commit("scenario 3");
  }

  // 4. The agent asks on the pin and waits; we answer on the page like the user would.
  if (only.includes("4")) {
    const asked = await pinFromChrome(page, "button:has-text('Bestill nå')", "gjør den mer synlig");
    const sessionId = randomUUID();
    await daemonApi(`/pins/${asked.id}/send`, { method: "POST", body: JSON.stringify({ to: "session", sessionId }) });
    const run = claudeAsync(
      `${launchPrompt([asked])} Kommentaren er tvetydig: før du endrer noe, still ett kort spørsmål med pek.ask og vent på svaret med pek.get_replies (wait_seconds 45).`,
      ["--session-id", sessionId],
    );
    // Wait for the question, then answer it through the overlay: toast «Svar» → type → Enter.
    let question: string | undefined;
    for (let i = 0; i < 240 && !question; i++) {
      await page.waitForTimeout(1000);
      const pin = await daemonApi<Pin>(`/pins/${asked.id}`);
      if (pin.status === "needs_input" && pin.thread.at(-1)?.from === "agent") question = pin.thread.at(-1)?.text;
    }
    if (question) {
      console.log(`✓ agenten spurte: «${question}»`);
      await page.locator("pek-overlay .pek-toast__action", { hasText: "Svar" }).click({ timeout: 10_000 });
      await page.locator("pek-overlay textarea[data-reply-pin]").waitFor();
      await page.keyboard.type("Større skrift og mer padding, behold fargen");
      await page.keyboard.press("Enter");
      console.log("✓ svarte på siden");
    } else console.log("✗ agenten spurte ikke");
    await run;
    const done = await daemonApi<Pin>(`/pins/${asked.id}`);
    const diff4 = execFileSync("git", ["-C", copy, "diff"], { encoding: "utf8" });
    console.log(`---- git diff (scenario 4)\n${diff4 || "(ingen endringer)"}\n---- status: ${done.status} · tråd: ${JSON.stringify(done.thread.map((m) => [m.from, m.text]))}`);
    results.push(["4. spørsmål i tråden → svar fra siden → fikset", !!question && done.status === "fixed" && done.thread.some((m) => m.from === "user") && diff4.length > 0]);
  }

  console.log("");
  for (const [name, ok] of results) console.log(`${ok ? "✓" : "✗"} ${name}`);
  process.exitCode = results.every(([, ok]) => ok) ? 0 : 1;
} finally {
  await context.close();
  daemon.kill();
  rmSync(home, { recursive: true, force: true });
  if (!process.env.PEK_E2E_KEEP) rmSync(copy, { recursive: true, force: true });
}
