// HTTP client for the daemon, used by `pek mcp` and `pek hook`. No zod here: the hook
// imports this on every prompt and must stay light. Responses come from our own daemon,
// which validates everything it stores.
import type { Pin, PinMessage, PinStatus, PinUpdate, SessionInfo } from "@pek/shared";
import { daemonUrl, readToken } from "./config.js";

export class DaemonError extends Error {
  constructor(
    readonly kind: "down" | "no_token" | "http",
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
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
      try {
        const json = (await response.json()) as { error?: string; message?: string };
        detail = json.message ?? json.error ?? "";
      } catch {
        // not JSON
      }
      throw new DaemonError("http", `${method} ${path} → ${response.status} ${detail}`.trim(), response.status);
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

  listPins(repo: string, statuses?: readonly PinStatus[]): Promise<Pin[]> {
    const query = new URLSearchParams({ repo });
    if (statuses?.length) query.set("status", statuses.join(","));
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

  async screenshot(id: string): Promise<Buffer> {
    const response = await this.request("GET", `/pins/${encodeURIComponent(id)}/screenshot`);
    return Buffer.from(await response.arrayBuffer());
  }

  /** `waiting` is missing from a daemon older than protocol 2. */
  async deliver(repo: string, sessionId?: string, options: { sentOnly?: boolean } = {}): Promise<{ pins: Pin[]; waiting: { id: string; number: number }[] }> {
    const body = await this.json<{ pins: Pin[]; waiting?: { id: string; number: number }[] }>("POST", "/deliver", {
      repo,
      ...(sessionId ? { sessionId } : {}),
      ...(options.sentOnly ? { sentOnly: true } : {}),
    });
    return { pins: body.pins, waiting: body.waiting ?? [] };
  }
}
