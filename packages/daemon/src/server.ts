// HTTP API for the extension, the MCP shim and the hook (plan §5).
// Security: listens on 127.0.0.1 only, every call needs X-Pek-Token, Host must be the
// daemon's own address (DNS rebinding), and no CORS headers are ever sent.
import {
  BankReferenceCreate,
  BankReferenceUpdate,
  LIMITS,
  PickAnswer,
  PickCreate,
  PinCreate,
  PinElementsUpdate,
  PinMessage,
  PinReferenceInput,
  PinStatus,
  PinUpdate,
  ReferenceSuggestion,
  SendManyRequest,
  SendRequest,
  TasteUpdate,
  TextEditRequest,
  type PermissionMode,
  type Pin,
} from "@pek/shared";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { z } from "zod";
import { holders, isAbandoned } from "./abandoned.js";
import { isValidPinId } from "./ids.js";
import { PickError, type Picks } from "./picks.js";
import { RefError, type ImageVariant, type ReferenceCopy, type RefStore } from "./refs.js";
import { readTaste, writeTaste } from "./taste.js";
import type { Resolver } from "./resolve.js";
import type { SessionDirectory } from "./sessions.js";
import { MAX_PIN_FILMSTRIP_BYTES, MAX_SCREENSHOT_BYTES, PinStore, StoreError } from "./store.js";
import { EditError, type TextEdits } from "./text-edit.js";

/**
 * A pin's picture and its motion (#40 F) at their caps, base64-encoded (4 bytes per 3), with room for the rest of the
 * body: the pin's own fields are well under 1 MB.
 */
export const DEFAULT_MAX_BODY_BYTES = Math.ceil(((MAX_SCREENSHOT_BYTES + MAX_PIN_FILMSTRIP_BYTES) * 4) / 3) + 2 * 1024 * 1024;

/**
 * Bumped when the API changes in a way the hook or the extension depends on. `pek doctor` compares
 * it with its own, so a daemon started before an update says «start pek start på nytt».
 */
// 5: the reference bank (/refs) and references on pins (plan §7.11).
// 6: selected text: `target.kind: "text"` on pins, and text references with typography (plan §7.12).
// 7: the user's comment can be changed (`PATCH /pins/:id` with `comment`); an older daemon dropped it without a word.
// 8: several pins to one session (`POST /pins/send`, #31), and the agent's poster on a suggestion (#32).
// 9: several elements in one pin (`moreElements`, `PUT /pins/:id/elements`) and several pictures in one reference (#35).
// 10: who set the status (`statusBy`), reopening (`PATCH` with `reopen`), «Angre» after saving (`DELETE /pins/:id`),
//     motion on a pin (`filmstripPngBase64`, `?filmstrip=1`) and whether text edits are written (`/health`) (#40).
export const PROTOCOL = 10;

/** Starts new Claude sessions for «Send til → ny økt». Absent when `claude` is not on PATH. */
export interface Launcher {
  terminal(options: { repo: string; sessionId: string; pins: Pin[]; permissionMode: PermissionMode }): Promise<void>;
}

export interface ServerOptions {
  store: PinStore;
  /** The reference bank (~/.pek/refs). Absent: /refs answers 503 and pins get no references. */
  refs?: RefStore;
  /** «Velg referanser»: the agent's picks, shown in the library. */
  picks?: Picks;
  /** ~/.pek, for taste.md. Absent: /taste answers 503. */
  home?: string;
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

const RefQuery = z.object({
  q: z.string().max(200).optional(),
  tag: z.string().max(30).optional(),
  state: z.enum(["saved", "suggested"]).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});
const ImageQuery = z.enum(["image", "thumb", "filmstrip"]).default("image");
const ReferenceIndex = z.coerce.number().int().min(1).max(10);
/** `&item=k` (#35): the k-th picture of a reference, 1 being its own. */
const ItemIndex = z.coerce.number().int().min(1).max(LIMITS.refPictures).default(1);

function sendPng(res: ServerResponse, png: Buffer): void {
  res.writeHead(200, {
    "content-type": "image/png",
    "content-length": png.length,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(png);
}

/** What the hook needs of a pin: everything but the lazy data and the references' page content. */
function slimForHook(pin: Pin): Pin {
  return {
    ...pin,
    lazy: { hasScreenshot: pin.lazy.hasScreenshot },
    moreElements: pin.moreElements.map(({ kind, selector, tagName, componentChain, rect }) => ({ kind, selector, tagName, componentChain, rect, classes: [] })),
    references: pin.references.map((ref) => ({ url: ref.url, kind: ref.kind, tags: [], items: [], ...(ref.bankId ? { bankId: ref.bankId } : {}) })),
  };
}

/**
 * A pin for the hook's queue part: `{ id, number }`, as always. `answered` (#40 E): the user answered a question on it,
 * so the hook prints its line with the answer. `abandoned`: begun by a session that has ended.
 */
function queueEntry(pin: Pin, abandoned: boolean): { id: string; number: number; answered?: Pin; abandoned?: true } {
  return {
    id: pin.id,
    number: pin.number,
    ...(pin.thread.at(-1)?.from === "user" ? { answered: slimForHook(pin) } : {}),
    ...(abandoned ? { abandoned: true as const } : {}),
  };
}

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
  const { store, refs, picks, home, resolver, version, sessions, launcher, textEdits } = options;

  function requireRefs(): RefStore {
    if (!refs) throw new HttpError(503, "no_bank");
    return refs;
  }

  /** Copies bank references for a pin in `repo`. One that has expired meanwhile is skipped: the pin matters more. Each id once. */
  async function copies(ids: readonly { bankId: string }[], repo: string): Promise<ReferenceCopy[]> {
    if (!refs) return [];
    const result: ReferenceCopy[] = [];
    for (const bankId of new Set(ids.map((ref) => ref.bankId))) {
      const copy = await refs.copyForPin(bankId, repo);
      if (copy) result.push(copy);
      else log(`referanse ${bankId} finnes ikke lenger i banken; pinen lagres uten den`);
    }
    return result;
  }

  /**
   * In_progress pins in `repo` no running session holds (#40 E). Which sessions run is asked only when one of them has
   * a session; not known (no `claude agents` answer, no directory): those stay out.
   */
  async function abandonedPins(repo: string): Promise<Pin[]> {
    const begun = await store.list(repo, { statuses: ["in_progress"] });
    const running = begun.some((pin) => holders(pin).length) && sessions ? await sessions.running(repo).catch(() => null) : null;
    return begun.filter((pin) => isAbandoned(pin, running));
  }

  /**
   * An agent takes a pin (in_progress) that a session which has ended held (#40 E): those sessions, so the store lets go
   * of them, and the pin is not «left» to every other session's list_pins while this agent works on it. Not known
   * whether they run: none. Fast when the holder is the session asking: the hook has seen it.
   */
  async function ended(id: string, update: PinUpdate): Promise<string[]> {
    if (update.by !== "agent" || update.status !== "in_progress" || !sessions) return [];
    const pin = await store.get(id);
    const ids = pin ? holders(pin) : [];
    if (!pin || !ids.length || (await sessions.anyRunning(pin.repo, ids).catch(() => null)) !== false) return [];
    log(`pin #${pin.number}: økten den var sendt til (${ids.map((s) => s.slice(0, 8)).join(", ")}) kjører ikke lenger, en annen agent tok den`);
    return ids;
  }

  async function locate(origin: string): Promise<{ repo: string; cwd: string } | null> {
    if (resolver.locate) return resolver.locate(origin);
    const repo = await resolver.resolve(origin);
    return repo ? { repo, cwd: repo } : null;
  }
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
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
      // `textEdits.write`: whether ⌥ + double-click writes to the source (#40), so the page does not promise it.
      return send(res, 200, {
        ok: true,
        version,
        protocol: PROTOCOL,
        textEdits: { write: textEdits?.writes() ?? false },
        ...(options.build ? { build: options.build } : {}),
      });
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
        return send(res, 201, await store.create(repo, input, await copies(input.references, repo)));
      }
      if (method === "GET") {
        const repo = requireRepo(url.searchParams.get("repo"));
        const statusParam = url.searchParams.get("status");
        const statuses = statusParam ? parse(z.array(PinStatus), statusParam.split(",").filter(Boolean)) : undefined;
        const pins = await store.list(repo, { statuses });
        // `abandoned=1` (list_pins by default, #40 E): also the in_progress pins no running session holds. An older
        // daemon ignores it and sends the statuses asked for, so an in_progress pin in this answer is always such a one.
        if (url.searchParams.get("abandoned") !== "1" || !statuses || statuses.includes("in_progress")) return send(res, 200, pins);
        return send(res, 200, [...pins, ...(await abandonedPins(repo))].sort((a, b) => a.number - b.number));
      }
    }

    // ---- the reference bank (plan §7.11) ----
    if (path === "/refs") {
      if (method === "GET") {
        const query = parse(RefQuery, Object.fromEntries(url.searchParams));
        // ?repo=… may repeat: a session's repo and its worktree family.
        const repos = url.searchParams.getAll("repo").map((raw) => store.canonicalRepo(raw)).filter((repo): repo is string => repo !== null);
        return send(res, 200, await requireRefs().list({ ...query, repos }));
      }
      if (method === "POST") {
        const input = parse(BankReferenceCreate, await readJson(req, maxBodyBytes));
        return send(res, 201, await requireRefs().create(input));
      }
    }
    if (method === "POST" && path === "/refs/suggestions") {
      const input = parse(ReferenceSuggestion, await readJson(req, maxBodyBytes));
      return send(res, 201, await requireRefs().suggest(input));
    }
    if (parts[0] === "refs" && parts[1] && parts[1] !== "suggestions" && parts.length <= 3) {
      const id = requireId(parts[1]);
      const bank = requireRefs();
      if (parts[2] === undefined && method === "GET") {
        const ref = await bank.get(id);
        if (!ref) throw new HttpError(404, "not_found");
        return send(res, 200, ref);
      }
      if (parts[2] === undefined && method === "PATCH") {
        return send(res, 200, await bank.update(id, parse(BankReferenceUpdate, await readJson(req, maxBodyBytes))));
      }
      if (parts[2] === undefined && method === "DELETE") {
        if (!(await bank.remove(id))) throw new HttpError(404, "not_found");
        return send(res, 200, { ok: true });
      }
      if (parts[2] === "image" && method === "GET") {
        const variant: ImageVariant = parse(ImageQuery, url.searchParams.get("variant") ?? undefined);
        const png = await bank.image(id, variant, parse(ItemIndex, url.searchParams.get("item") ?? undefined));
        if (!png) throw new HttpError(404, "no_image");
        return sendPng(res, png);
      }
    }

    // ---- picks and taste (plan §7.11) ----
    if (path === "/picks") {
      if (!picks) throw new HttpError(503, "no_bank");
      if (method === "POST") {
        const input = parse(PickCreate, await readJson(req, maxBodyBytes));
        return send(res, 201, await picks.create({ ...input, repo: requireRepo(input.repo) }));
      }
      if (method === "GET") {
        const raw = url.searchParams.get("repo");
        return send(res, 200, picks.open(raw ? requireRepo(raw) : undefined));
      }
    }
    if (parts[0] === "picks" && parts[1] && parts.length <= 3) {
      if (!picks) throw new HttpError(503, "no_bank");
      const id = requireId(parts[1]);
      if (parts[2] === undefined && method === "GET") {
        const pick = picks.get(id);
        if (!pick) throw new HttpError(404, "not_found");
        return send(res, 200, pick);
      }
      if (parts[2] === "answer" && method === "POST") {
        const { picked } = parse(PickAnswer, await readJson(req, maxBodyBytes));
        return send(res, 200, await picks.answer(id, picked));
      }
    }
    if (path === "/taste") {
      if (!home) throw new HttpError(503, "no_bank");
      if (method === "GET") return send(res, 200, await readTaste(home));
      if (method === "PUT") {
        const { markdown } = parse(TasteUpdate, await readJson(req, maxBodyBytes));
        return send(res, 200, await writeTaste(home, markdown));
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
      // Before deliver: the asking session runs, so it never hears that its own pin was left.
      if (sessionId) sessions?.touch(sessionId, repo);
      // Which sessions run, without waiting for `claude agents` (#40 E): the hook gives up after 400 ms.
      const running = () => sessions?.runningNow(repo) ?? null;
      const { pins, waiting, abandoned } = await store.deliver(repo, sessionId, { sentOnly, running });
      // Slim: the hook prints summarizePin lines; whole references (HTML, styles) would only slow it past its timeout.
      const queue = [...waiting.map((pin) => queueEntry(pin, false)), ...abandoned.map((pin) => queueEntry(pin, true))];
      return send(res, 200, { pins: pins.map(slimForHook), waiting: queue.sort((a, b) => a.number - b.number) });
    }

    // «Send N til økt» (#31): before /pins/:id, which would take «send» for an id.
    if (method === "POST" && path === "/pins/send") {
      const { ids, send: request } = parse(SendManyRequest, await readJson(req, maxBodyBytes));
      // All checked before any is touched: the batch goes whole, or not at all.
      const before: Pin[] = [];
      for (const id of ids) {
        const pin = await store.get(id);
        if (!pin) throw new HttpError(404, "not_found", `pin ${id} finnes ikke`);
        before.push(pin);
      }
      const repo = before[0]!.repo;
      if (before.some((pin) => pin.repo !== repo)) throw new HttpError(400, "mixed_repos", "pinsene er i forskjellige repoer");
      const inactive = before.filter((pin) => !["open", "in_progress", "needs_input"].includes(pin.status));
      if (inactive.length) {
        throw new HttpError(409, "not_active", `${inactive.map((pin) => `#${pin.number}`).join(", ")} er ikke aktive; bare åpne pins kan sendes`);
      }
      const numbers = before.map((pin) => `#${pin.number}`).join(" ");
      if (request.to === "terminal" && !launcher) throw new HttpError(503, "no_claude", "fant ikke `claude` på PATH da daemonen startet");
      // One new session for all of them: its own hook delivers them together on its first prompt.
      const sessionId = request.to === "session" ? request.sessionId : randomUUID();
      // Whole or not at all: a pin that cannot be marked puts back the ones marked before it.
      const restore = async () => {
        for (const pin of before) await store.restoreDelivery(pin.id, sessionId, pin).catch(() => {});
      };
      const sent: Pin[] = [];
      try {
        for (const pin of before) sent.push(await store.sendTo(pin.id, sessionId));
      } catch (error) {
        await restore();
        throw error;
      }
      if (request.to === "session") {
        log(`pins ${numbers} sendt til økt ${sessionId.slice(0, 8)}`);
        return send(res, 200, { pins: sent, delivery: { kind: "session", sessionId } });
      }
      try {
        await launcher!.terminal({ repo, sessionId, pins: sent, permissionMode: request.permissionMode });
      } catch (error) {
        await restore();
        throw new HttpError(500, "launch_failed", `klarte ikke å åpne Terminal: ${error instanceof Error ? error.message : String(error)}`);
      }
      log(`pins ${numbers}: ny økt i Terminal (${sessionId.slice(0, 8)}, ${request.permissionMode})`);
      return send(res, 200, { pins: sent, delivery: { kind: "terminal", sessionId } });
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
        if (!update.reopen) return send(res, 200, await store.update(id, update, { release: await ended(id, update) }));
        // Reopened (#40): the session it was sent to gets it again if that session still runs; else the queue.
        const pin = await store.get(id);
        if (!pin) throw new HttpError(404, "not_found");
        const target = update.reopen === "session" ? pin.deliverTo : undefined;
        const running = target && sessions ? (await sessions.list(pin.repo)).some((session) => session.sessionId === target) : false;
        const reopened = await store.reopen(id, running && target ? target : null);
        log(`pin #${reopened.number} åpnet igjen${running ? ` for økt ${target?.slice(0, 8)}` : " i køen"}`);
        return send(res, 200, reopened);
      }
      if (sub === undefined && method === "DELETE") {
        // «Angre» right after saving (#40): only the browser; MCP never sends it.
        await store.remove(id);
        return send(res, 200, { deleted: id });
      }
      if (sub === "screenshot" && method === "GET") {
        // ?reference=n: the image of the pin's n-th reference (1-based); &filmstrip=1 for its filmstrip, &item=k for
        // one of its other pictures (#35).
        const rawIndex = url.searchParams.get("reference");
        const png = rawIndex
          ? await store.referenceImage(id, parse(ReferenceIndex, rawIndex), url.searchParams.get("filmstrip") === "1", parse(ItemIndex, url.searchParams.get("item") ?? undefined))
          : await store.screenshot(id, url.searchParams.get("filmstrip") === "1");
        if (!png) throw new HttpError(404, "no_screenshot");
        return sendPng(res, png);
      }
      if (sub === "elements" && method === "PUT") {
        // «Legg til flere» on a saved pin (#35): only the browser; MCP never sends it.
        const { moreElements, screenshotPngBase64 } = parse(PinElementsUpdate, await readJson(req, maxBodyBytes));
        return send(res, 200, await store.setElements(id, moreElements, screenshotPngBase64));
      }
      if (sub === "references" && method === "POST") {
        const { bankId } = parse(PinReferenceInput, await readJson(req, maxBodyBytes));
        const pin = await store.get(id);
        if (!pin) throw new HttpError(404, "not_found");
        if (pin.references.some((ref) => ref.bankId === bankId)) return send(res, 200, pin); // already on it
        const [copy] = await copies([{ bankId }], pin.repo);
        if (!copy) throw new HttpError(404, "no_reference", `referanse ${bankId} finnes ikke i banken`);
        // From the browser: a session that already has the pin gets it again, with the reference (#31).
        return send(res, 200, await store.addReference(id, copy, { redeliver: true }));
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
      if (error instanceof PickError) {
        const status = error.code === "not_found" ? 404 : error.code === "answered" ? 409 : error.code === "no_candidates" ? 422 : 400;
        return send(res, status, { error: error.code, message: error.message });
      }
      if (error instanceof RefError) {
        const status = error.code === "not_found" ? 404 : error.code === "bank_full" ? 409 : error.code === "bad_home" ? 500 : 400;
        return send(res, status, { error: error.code, message: error.message });
      }
      if (error instanceof StoreError) {
        const conflict = ["thread_full", "too_many_references", "not_active", "delivered", "too_late"].includes(error.code);
        const status = error.code === "not_found" ? 404 : conflict ? 409 : 400;
        return send(res, status, { error: error.code, message: error.message });
      }
      log(`intern feil: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
      send(res, 500, { error: "internal" });
    });
  });
}
