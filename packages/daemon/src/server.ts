// HTTP API for the extension, the MCP shim and the hook (plan §5).
// Security: listens on 127.0.0.1 only, every call needs X-Pek-Token, Host must be the
// daemon's own address (DNS rebinding), and no CORS headers are ever sent.
import { PinCreate, PinMessage, PinStatus, PinUpdate, SendRequest, TextEditRequest, type PermissionMode, type Pin } from "@pek/shared";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { z } from "zod";
import { isValidPinId } from "./ids.js";
import type { Resolver } from "./resolve.js";
import type { SessionDirectory } from "./sessions.js";
import { PinStore, StoreError } from "./store.js";
import { EditError, type TextEdits } from "./text-edit.js";

/**
 * Bumped when the API changes in a way the hook or the extension depends on. `pek doctor` compares
 * it with its own, so a daemon started before an update says «start pek start på nytt».
 */
export const PROTOCOL = 4;

/** Starts new Claude sessions for «Send til → ny økt». Absent when `claude` is not on PATH. */
export interface Launcher {
  terminal(options: { repo: string; sessionId: string; pins: Pin[]; permissionMode: PermissionMode }): Promise<void>;
}

export interface ServerOptions {
  store: PinStore;
  resolver: Resolver;
  sessions?: SessionDirectory;
  launcher?: Launcher;
  textEdits?: TextEdits;
  token: string;
  version: string;
  /** Build stamp the daemon started with (see version.ts). */
  build?: number;
  /** Request body cap. Screenshots arrive base64-encoded, hence the generous default. */
  maxBodyBytes?: number;
  log?: (line: string) => void;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
    readonly details?: unknown,
  ) {
    super(message ?? code);
  }
}

/** `sentOnly`: just the pins sent to this session (the Stop hook); the queue's «venter»-line is left for the next prompt. */
const DeliverBody = z.object({ repo: z.string(), sessionId: z.string().uuid().optional(), sentOnly: z.boolean().optional() });
const MessageBody = PinMessage.pick({ from: true, text: true }).refine((m) => m.text.trim().length > 0, {
  message: "text must not be empty",
  path: ["text"],
});

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(payload);
}

async function readJson(req: IncomingMessage, maxBytes: number): Promise<unknown> {
  const type = req.headers["content-type"] ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "unsupported_media_type", "Content-Type must be application/json");
  }
  const declared = Number(req.headers["content-length"] ?? 0);
  if (declared > maxBytes) throw new HttpError(413, "body_too_large");
  // Event-based on purpose: throwing out of a for-await would destroy the socket before the
  // 413 can be sent. An oversized body is drained and discarded instead.
  const body = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        reject(new HttpError(413, "body_too_large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!tooLarge) resolve(Buffer.concat(chunks));
    });
    req.on("error", reject);
  });
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid_json");
  }
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, "invalid_body", "request body failed validation", z.treeifyError(result.error));
  }
  return result.data;
}

export function createPekServer(options: ServerOptions): Server {
  const { store, resolver, version, sessions, launcher, textEdits } = options;

  async function locate(origin: string): Promise<{ repo: string; cwd: string } | null> {
    if (resolver.locate) return resolver.locate(origin);
    const repo = await resolver.resolve(origin);
    return repo ? { repo, cwd: repo } : null;
  }
  const maxBodyBytes = options.maxBodyBytes ?? 20 * 1024 * 1024;
  const log = options.log ?? (() => {});
  const tokenDigest = digest(options.token);

  function requireRepo(raw: string | null): string {
    if (!raw) throw new HttpError(400, "missing_repo", "query parameter repo is required");
    const repo = store.canonicalRepo(raw);
    if (!repo) throw new HttpError(400, "bad_repo", "repo must be the absolute path of a git repository root");
    return repo;
  }

  function requireId(id: string): string {
    if (!isValidPinId(id)) throw new HttpError(400, "bad_id");
    return id;
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // DNS rebinding: a page on evil.example resolving to 127.0.0.1 would send its own Host.
    const port = req.socket.localPort;
    const host = req.headers.host;
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
      throw new HttpError(403, "bad_host");
    }
    const token = req.headers["x-pek-token"];
    if (typeof token !== "string" || !timingSafeEqual(digest(token), tokenDigest)) {
      throw new HttpError(401, "bad_token", "missing or wrong X-Pek-Token");
    }

    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const method = req.method ?? "GET";
    const path = url.pathname;
    const parts = path.split("/").filter(Boolean);

    if (method === "GET" && path === "/health") {
      return send(res, 200, { ok: true, version, protocol: PROTOCOL, ...(options.build ? { build: options.build } : {}) });
    }

    if (method === "GET" && path === "/resolve") {
      const origin = url.searchParams.get("origin");
      if (!origin) throw new HttpError(400, "missing_origin");
      return send(res, 200, { repo: await resolver.resolve(origin) });
    }

    if (path === "/pins") {
      if (method === "POST") {
        const input = parse(PinCreate, await readJson(req, maxBodyBytes));
        // The repo is never taken from the client: it follows from the page's origin.
        const repo = await resolver.resolve(input.page.origin);
        if (!repo) {
          throw new HttpError(422, "no_repo", `fant ingen dev-server i et git-repo for ${input.page.origin}`);
        }
        return send(res, 201, await store.create(repo, input));
      }
      if (method === "GET") {
        const repo = requireRepo(url.searchParams.get("repo"));
        const statusParam = url.searchParams.get("status");
        const statuses = statusParam ? parse(z.array(PinStatus), statusParam.split(",").filter(Boolean)) : undefined;
        return send(res, 200, await store.list(repo, { statuses }));
      }
    }

    if (method === "POST" && path === "/text-edits") {
      const request = parse(TextEditRequest, await readJson(req, maxBodyBytes));
      if (!textEdits) throw new HttpError(503, "no_text_edits");
      // Repo, folder and file all follow from the page's origin; the client never names a path.
      const located = await locate(request.origin);
      if (!located) throw new HttpError(422, "no_repo", `fant ingen dev-server i et git-repo for ${request.origin}`);
      return send(res, 200, await textEdits.apply({ repo: located.repo, scope: located.cwd, ...request }));
    }

    if (method === "POST" && parts[0] === "text-edits" && parts[1] && parts[2] === "undo" && parts.length === 3) {
      if (!textEdits) throw new HttpError(503, "no_text_edits");
      return send(res, 200, await textEdits.undo(parts[1]));
    }

    if (method === "GET" && path === "/sessions") {
      const repo = requireRepo(url.searchParams.get("repo"));
      return send(res, 200, sessions ? await sessions.list(repo) : []);
    }

    if (method === "POST" && path === "/deliver") {
      const { repo: raw, sessionId, sentOnly } = parse(DeliverBody, await readJson(req, maxBodyBytes));
      const repo = requireRepo(raw);
      if (sessionId) sessions?.touch(sessionId, repo);
      const { pins, waiting } = await store.deliver(repo, sessionId, { sentOnly });
      return send(res, 200, { pins, waiting: waiting.map((pin) => ({ id: pin.id, number: pin.number })) });
    }

    if (parts[0] === "pins" && parts[1] && parts.length <= 3) {
      // Valid ids are [A-Za-z0-9_-]: nothing to decode, and a stray % (e.g. %E0) is simply invalid.
      const id = requireId(parts[1]);
      const sub = parts[2];
      if (sub === undefined && method === "GET") {
        const pin = await store.get(id);
        if (!pin) throw new HttpError(404, "not_found");
        return send(res, 200, pin);
      }
      if (sub === undefined && method === "PATCH") {
        const update = parse(PinUpdate, await readJson(req, maxBodyBytes));
        return send(res, 200, await store.update(id, update));
      }
      if (sub === "screenshot" && method === "GET") {
        const png = await store.screenshot(id);
        if (!png) throw new HttpError(404, "no_screenshot");
        res.writeHead(200, {
          "content-type": "image/png",
          "content-length": png.length,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        });
        res.end(png);
        return;
      }
      if (sub === "send" && method === "POST") {
        const request = parse(SendRequest, await readJson(req, maxBodyBytes));
        const pin = await store.get(id);
        if (!pin) throw new HttpError(404, "not_found");
        if (!["open", "in_progress", "needs_input"].includes(pin.status)) {
          throw new HttpError(409, "not_active", `pin #${pin.number} er ${pin.status}; bare åpne pins kan sendes`);
        }
        if (request.to === "session") {
          const sent = await store.sendTo(id, request.sessionId);
          log(`pin #${sent.number} sendt til økt ${request.sessionId.slice(0, 8)}`);
          return send(res, 200, { pin: sent, delivery: { kind: "session", sessionId: request.sessionId } });
        }
        if (!launcher) throw new HttpError(503, "no_claude", "fant ikke `claude` på PATH da daemonen startet");
        // Pre-targeted (spike S9): the new session's own hook delivers the pin on its first prompt.
        const sessionId = randomUUID();
        const sent = await store.sendTo(id, sessionId);
        try {
          await launcher.terminal({ repo: sent.repo, sessionId, pins: [sent], permissionMode: request.permissionMode });
        } catch (error) {
          await store.restoreDelivery(id, sessionId, pin).catch(() => {});
          throw new HttpError(500, "launch_failed", `klarte ikke å åpne Terminal: ${error instanceof Error ? error.message : String(error)}`);
        }
        log(`pin #${sent.number}: ny økt i Terminal (${sessionId.slice(0, 8)}, ${request.permissionMode})`);
        return send(res, 200, { pin: sent, delivery: { kind: "terminal", sessionId } });
      }
      if (sub === "messages" && method === "POST") {
        const message = parse(MessageBody, await readJson(req, maxBodyBytes));
        return send(res, 201, await store.addMessage(id, message));
      }
      if (sub === "replies" && method === "POST") {
        // POST: reading the replies marks them delivered (plan §7.10).
        return send(res, 200, await store.replies(id));
      }
    }

    throw new HttpError(404, "no_route", `${method} ${path}`);
  }

  return createServer((req, res) => {
    route(req, res).catch((error: unknown) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof HttpError) {
        if (error.status === 413) res.setHeader("connection", "close");
        send(res, error.status, { error: error.code, message: error.message, details: error.details });
        return;
      }
      if (error instanceof EditError) {
        const status = error.code === "not_found" ? 404 : error.code === "changed" ? 409 : 400;
        return send(res, status, { error: error.code, message: error.message });
      }
      if (error instanceof StoreError) {
        const status = error.code === "not_found" ? 404 : error.code === "thread_full" ? 409 : 400;
        return send(res, status, { error: error.code, message: error.message });
      }
      log(`intern feil: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
      send(res, 500, { error: "internal" });
    });
  });
}
