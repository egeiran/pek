// HTTP client for the daemon, used by `pek mcp` and `pek hook`. No zod here: the hook
// imports this on every prompt and must stay light. Responses come from our own daemon,
// which validates everything it stores.
import type { BankReference, BankReferenceUpdate, Pick, PickCreate, Pin, PinMessage, PinStatus, PinUpdate, ReferenceSuggestion, SessionInfo } from "@pek/shared";
import { daemonUrl, readToken } from "./config.js";

export class DaemonError extends Error {
  constructor(
    readonly kind: "down" | "no_token" | "http",
    message: string,
    readonly status?: number,
    /** The daemon's own code (`not_found`, `no_route`, `no_image` …), when it sent one. */
    readonly code?: string,
  ) {
    super(message);
  }
}

/**
 * A pin in the hook's queue part (/deliver). `answered`: the pin itself (slim), when the user answered a question on it
 * (#40 E). `abandoned`: begun by a session that has ended.
 */
export interface QueueEntry {
  id: string;
  number: number;
  answered?: Pin;
  abandoned?: boolean;
}

export interface ClientOptions {
  baseUrl?: string;
  token?: string | null;
  timeoutMs?: number;
}

export class DaemonClient {
  private readonly baseUrl: string;
  private readonly fixedToken: string | null | undefined;
  private readonly timeoutMs: number;

  constructor(options: ClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? daemonUrl();
    this.fixedToken = options.token;
    this.timeoutMs = options.timeoutMs ?? 5000;
  }

  /** Read per request: the MCP shim may start before `pek start` has created the token. */
  private get token(): string | null {
    return this.fixedToken === undefined ? readToken() : this.fixedToken;
  }

  private async request(method: string, path: string, body?: unknown): Promise<Response> {
    const token = this.token;
    if (!token) throw new DaemonError("no_token", "fant ingen token i ~/.pek/token – kjør `pek start` først");
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          "x-pek-token": token,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new DaemonError("down", `Pek-daemonen svarer ikke på ${this.baseUrl} (${String(error)}). Start den med \`pek start\`.`);
    }
    if (!response.ok) {
      let detail = "";
      let code: string | undefined;
      try {
        const json = (await response.json()) as { error?: string; message?: string };
        detail = json.message ?? json.error ?? "";
        code = json.error;
      } catch {
        // not JSON
      }
      throw new DaemonError("http", `${method} ${path} → ${response.status} ${detail}`.trim(), response.status, code);
    }
    return response;
  }

  private async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    return (await (await this.request(method, path, body)).json()) as T;
  }

  health(): Promise<{ ok: boolean; version: string; protocol?: number; build?: number }> {
    return this.json("GET", "/health");
  }

  sessions(repo: string): Promise<SessionInfo[]> {
    return this.json("GET", `/sessions?${new URLSearchParams({ repo })}`);
  }

  async resolve(origin: string): Promise<string | null> {
    return (await this.json<{ repo: string | null }>("GET", `/resolve?${new URLSearchParams({ origin })}`)).repo;
  }

  /** `abandoned` (#40 E): also the in_progress pins no running session holds (an older daemon leaves them out). */
  listPins(repo: string, statuses?: readonly PinStatus[], options: { abandoned?: boolean } = {}): Promise<Pin[]> {
    const query = new URLSearchParams({ repo });
    if (statuses?.length) query.set("status", statuses.join(","));
    if (options.abandoned) query.set("abandoned", "1");
    return this.json("GET", `/pins?${query}`);
  }

  getPin(id: string): Promise<Pin> {
    return this.json("GET", `/pins/${encodeURIComponent(id)}`);
  }

  updatePin(id: string, update: PinUpdate): Promise<Pin> {
    return this.json("PATCH", `/pins/${encodeURIComponent(id)}`, update);
  }

  ask(id: string, question: string): Promise<Pin> {
    return this.json("POST", `/pins/${encodeURIComponent(id)}/messages`, { from: "agent", text: question });
  }

  replies(id: string): Promise<{ pin: Pin; replies: PinMessage[] }> {
    return this.json("POST", `/pins/${encodeURIComponent(id)}/replies`);
  }

  /**
   * The pin's own screenshot, or with `filmstrip` its motion (#40 F). With `reference` (1-based): that reference's
   * image, its filmstrip, or its `item`-th picture.
   */
  async screenshot(id: string, which: { reference?: number; filmstrip?: boolean; item?: number } = {}): Promise<Buffer> {
    const params = new URLSearchParams();
    if (which.reference !== undefined) params.set("reference", String(which.reference));
    if (which.filmstrip) params.set("filmstrip", "1");
    if (which.reference !== undefined && which.item) params.set("item", String(which.item));
    const query = params.toString() ? `?${params}` : "";
    const response = await this.request("GET", `/pins/${encodeURIComponent(id)}/screenshot${query}`);
    return Buffer.from(await response.arrayBuffer());
  }

  // ---- the reference bank (plan §7.11) ----

  /** `repos`: rank references used in these first (a session's repo and its worktree family). */
  listRefs(filter: { q?: string; tag?: string; state?: "saved" | "suggested"; repos?: readonly string[]; limit?: number } = {}): Promise<BankReference[]> {
    const query = new URLSearchParams();
    const { repos, ...rest } = filter;
    for (const [key, value] of Object.entries(rest)) if (value !== undefined && value !== "") query.set(key, String(value));
    for (const repo of repos ?? []) query.append("repo", repo);
    return this.json("GET", `/refs?${query}`);
  }

  getRef(id: string): Promise<BankReference> {
    return this.json("GET", `/refs/${encodeURIComponent(id)}`);
  }

  updateRef(id: string, update: BankReferenceUpdate): Promise<BankReference> {
    return this.json("PATCH", `/refs/${encodeURIComponent(id)}`, update);
  }

  suggestRef(suggestion: ReferenceSuggestion): Promise<BankReference> {
    return this.json("POST", "/refs/suggestions", suggestion);
  }

  createPick(input: PickCreate): Promise<Pick> {
    return this.json("POST", "/picks", input);
  }

  getPick(id: string): Promise<Pick> {
    return this.json("GET", `/picks/${encodeURIComponent(id)}`);
  }

  getTaste(): Promise<{ markdown: string; updatedAt: string | null }> {
    return this.json("GET", "/taste");
  }

  putTaste(markdown: string): Promise<{ markdown: string; updatedAt: string | null }> {
    return this.json("PUT", "/taste", { markdown });
  }

  async refImage(id: string, variant: "image" | "thumb" | "filmstrip", item?: number): Promise<Buffer> {
    const response = await this.request("GET", `/refs/${encodeURIComponent(id)}/image?variant=${variant}${item ? `&item=${item}` : ""}`);
    return Buffer.from(await response.arrayBuffer());
  }

  /** `waiting` is missing from a daemon older than protocol 2, and `answered`/`abandoned` in it before #40 E. */
  async deliver(repo: string, sessionId?: string, options: { sentOnly?: boolean } = {}): Promise<{ pins: Pin[]; waiting: QueueEntry[] }> {
    const body = await this.json<{ pins: Pin[]; waiting?: QueueEntry[] }>("POST", "/deliver", {
      repo,
      ...(sessionId ? { sessionId } : {}),
      ...(options.sentOnly ? { sentOnly: true } : {}),
    });
    return { pins: body.pins, waiting: body.waiting ?? [] };
  }
}
