// `pek mcp`: stdio MCP server, started by Claude Code in the project directory (S4: cwd is
// reliable in Terminal, VS Code and desktop). A thin proxy to the daemon with `repo` fixed.
// Stdout is the JSON-RPC channel: never write anything else to it.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { LIMITS, oneLine, PinStatus, summarizePin, type Pin } from "@pek/shared";
import { z } from "zod";
import { DaemonClient, DaemonError } from "./client.js";
import { findRepoRoot, repoFamily } from "./repo-root.js";
import { VERSION } from "./version.js";

const DEFAULT_STATUSES: PinStatus[] = ["open", "needs_input"];

function text(value: string): CallToolResult {
  return { content: [{ type: "text", text: value }] };
}

function failure(value: string): CallToolResult {
  return { content: [{ type: "text", text: value }], isError: true };
}

/** Thrown inside a tool to end it with a readable error result. */
class ToolFailure extends Error {}

/** The repo this session works in: git root of cwd, with CLAUDE_PROJECT_DIR as a fallback. */
export function sessionRepo(cwd = process.cwd(), env = process.env): string | null {
  return findRepoRoot(cwd) ?? (env.CLAUDE_PROJECT_DIR ? findRepoRoot(env.CLAUDE_PROJECT_DIR) : null);
}

/** sessionRepo, plus the main checkout when the session runs in a linked worktree. */
export function sessionRepos(cwd = process.cwd(), env = process.env): string[] {
  const own = repoFamily(cwd);
  if (own.length) return own;
  return env.CLAUDE_PROJECT_DIR ? repoFamily(env.CLAUDE_PROJECT_DIR) : [];
}

export function createMcpServer(client: DaemonClient, repoOrFamily: string | readonly string[] | null): McpServer {
  const repos: readonly string[] = repoOrFamily === null ? [] : typeof repoOrFamily === "string" ? [repoOrFamily] : repoOrFamily;
  const repo = repos[0] ?? null;
  const server = new McpServer({ name: "pek", version: VERSION });

  const noRepo = () =>
    failure(`Fant ikke noe git-repo for denne økten (cwd: ${process.cwd()}). Pek-pins hører til et git-repo.`);

  async function guarded(task: () => Promise<CallToolResult>): Promise<CallToolResult> {
    try {
      return await task();
    } catch (error) {
      if (error instanceof ToolFailure) return failure(error.message);
      if (error instanceof DaemonError) {
        if (error.status === 404) return failure("Fant ingen pin med den id-en.");
        return failure(error.message);
      }
      return failure(`Uventet feil: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Pins from other repos are not this session's business. */
  async function pinInRepo(id: string): Promise<Pin> {
    const pin = await client.getPin(id);
    if (!repos.includes(pin.repo)) throw new ToolFailure(`Pin ${id} hører til et annet repo (${pin.repo}).`);
    return pin;
  }

  server.registerTool(
    "list_pins",
    {
      title: "List Pek pins",
      description:
        "List the user's Pek pins for this repo: elements they pointed at in the browser, each with a comment " +
        "describing what to change. Returns one line per pin: number, comment, React component chain " +
        "(innermost first, parents in parentheses), CSS selector, route, status and id. " +
        "Use the component names, visible text and classes to find the code with search. " +
        `Defaults to status ${DEFAULT_STATUSES.join(" and ")}.`,
      inputSchema: {
        status: z.array(PinStatus).optional().describe("Statuses to include. Default: open, needs_input."),
      },
    },
    ({ status }) =>
      guarded(async () => {
        if (!repo) return noRepo();
        const lists = await Promise.all(repos.map((r) => client.listPins(r, status ?? DEFAULT_STATUSES)));
        const pins = lists.flat();
        if (pins.length === 0) return text("Ingen pins med den statusen i dette repoet.");
        return text(pins.map(summarizePin).join("\n"));
      }),
  );

  server.registerTool(
    "get_pin",
    {
      title: "Get a Pek pin",
      description:
        "Full details of one pin as JSON: comment, target (selector, tag, text, classes, role, component chain, " +
        "rect), page (url, route, viewport, color scheme), lazy data, references and the message thread. " +
        "lazy.hasScreenshot says whether get_screenshot will return an image.",
      inputSchema: { id: z.string().describe("Pin id, as shown in list_pins (id: …).") },
    },
    ({ id }) =>
      guarded(async () => {
        if (!repo) return noRepo();
        const pin = await pinInRepo(id);
        return text(JSON.stringify(pin, null, 2));
      }),
  );

  server.registerTool(
    "get_screenshot",
    {
      title: "Get a pin's screenshot",
      description:
        "PNG crop of the pinned element with a small margin, as the user saw it. " +
        "Only fetch the screenshot when the comment is about appearance or layout, or the text is not enough.",
      inputSchema: { id: z.string().describe("Pin id.") },
    },
    ({ id }) =>
      guarded(async () => {
        if (!repo) return noRepo();
        const pin = await pinInRepo(id);
        if (!pin.lazy.hasScreenshot) return failure("Denne pinen har ikke noe skjermbilde.");
        const png = await client.screenshot(id);
        return { content: [{ type: "image", data: png.toString("base64"), mimeType: "image/png" }] };
      }),
  );

  server.registerTool(
    "set_status",
    {
      title: "Set a pin's status",
      description:
        "Update a pin's status; the user sees it as the colour of the dot in the browser. " +
        "Set in_progress when you start on a pin and fixed with a short note when done. " +
        "Fix what the pin asks for and nothing more. Use verified only after checking it visually; " +
        "wontfix (with a note) if the pin should not be done.",
      inputSchema: {
        id: z.string().describe("Pin id."),
        status: PinStatus,
        note: z.string().max(280).optional().describe("Short note shown to the user on the pin, e.g. what changed."),
      },
    },
    ({ id, status, note }) =>
      guarded(async () => {
        if (!repo) return noRepo();
        const pin = await pinInRepo(id);
        const updated = await client.updatePin(id, { status, ...(note === undefined ? {} : { statusNote: note }) });
        return text(summarizePin(updated));
      }),
  );

  server.registerTool(
    "ask",
    {
      title: "Ask the user on a pin",
      description:
        "Ask the user a short, concrete question on the pin itself, in the browser, when the comment is ambiguous " +
        "and you cannot pick a reasonable reading (e.g. «the number or the whole card?»). The dot turns amber and the " +
        "question shows on it. Then wait for the answer with get_replies (wait_seconds), or end your turn: the answer " +
        "also arrives with the user's next message in this session. Don't ask what you can find out yourself.",
      inputSchema: {
        id: z.string().describe("Pin id."),
        question: z.string().min(1).max(LIMITS.message).describe("One short question, in the user's language."),
      },
    },
    ({ id, question }) =>
      guarded(async () => {
        if (!repo) return noRepo();
        await pinInRepo(id);
        const pin = await client.ask(id, question);
        return text(`Spørsmålet står på pin #${pin.number} i nettleseren. Hent svaret med get_replies, eller vent på brukerens neste melding.`);
      }),
  );

  server.registerTool(
    "get_replies",
    {
      title: "Get the user's replies on a pin",
      description:
        "The user's replies on the pin since your last question (ask). With wait_seconds (up to 45), waits that long " +
        "for an answer if there is none yet. Once you have the answer, set in_progress and carry on.",
      inputSchema: {
        id: z.string().describe("Pin id."),
        wait_seconds: z.number().int().min(0).max(45).optional().describe("How long to wait for an answer. Default 0."),
      },
    },
    ({ id, wait_seconds }, { signal }) =>
      guarded(async () => {
        if (!repo) return noRepo();
        await pinInRepo(id);
        const deadline = Date.now() + (wait_seconds ?? 0) * 1000;
        // Reading the replies counts as delivered: a call the client cancelled must stop asking,
        // or it takes an answer that arrives later, and the hook never brings it.
        for (;;) {
          if (signal.aborted) throw new ToolFailure("Avbrutt.");
          const { pin, replies } = await client.replies(id);
          if (replies.length) return text(replies.map((reply) => `Brukeren svarte på #${pin.number}: «${oneLine(reply.text, LIMITS.message)}»`).join("\n"));
          if (Date.now() >= deadline) return text(`Ingen svar på #${pin.number} ennå.`);
          await new Promise<void>((resolve) => {
            const done = () => {
              clearTimeout(timer);
              signal.removeEventListener("abort", done);
              resolve();
            };
            const timer = setTimeout(done, 1000);
            signal.addEventListener("abort", done);
          });
        }
      }),
  );

  return server;
}

export async function runMcp(): Promise<void> {
  const server = createMcpServer(new DaemonClient(), sessionRepos());
  await server.connect(new StdioServerTransport());
}
