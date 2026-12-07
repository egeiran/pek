// Pin storage in <repo>/.pek (plan §4.4). The files are the source of truth: every read goes
// to disk, so deleting .pek/ or editing a pin file by hand never leaves stale state behind.
// In memory we only keep which repos we know and which repo an id lives in.
import {
  LIMITS,
  Pin,
  PIN_SCHEMA_VERSION,
  summarizePin,
  type PinCreate,
  type PinElement,
  type PinMessage,
  type PinReference,
  type PinStatus,
  type PinUpdate,
} from "@pek/shared";
import { lstat, mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { holders, isAbandoned } from "./abandoned.js";
import { writeFileAtomic } from "./fs-util.js";
import { ensureExcluded } from "./git.js";
import { isValidPinId, newPinId } from "./ids.js";
import { MAX_IMAGE_BYTES, type ReferenceCopy } from "./refs.js";
import { findRepoRoot } from "./repo-root.js";

/** A session that has not prompted for this long is forgotten (it is told about the queue again). */
const NOTIFIED_TTL_MS = 24 * 60 * 60 * 1000;

/** Statuses the hook still delivers and QUEUE.md lists. */
const ACTIVE: readonly PinStatus[] = ["open", "in_progress", "needs_input"];

/** The user's messages after the agent's last one (all of them if the agent never asked). */
export function repliesSinceAsked(pin: Pin): PinMessage[] {
  const lastAsked = pin.thread.map((message) => message.from).lastIndexOf("agent");
  return pin.thread.slice(lastAsked + 1).filter((message) => message.from === "user");
}

/** The thread so far, if there is room for one more message (else 409 instead of a schema error). */
function threadWithRoom(pin: Pin): PinMessage[] {
  if (pin.thread.length >= LIMITS.thread) throw new StoreError("thread_full", `tråden på #${pin.number} er full (${LIMITS.thread} meldinger)`);
  return pin.thread;
}

/** «Angre» right after saving a pin (#40): this long after it was made, never once a session has had it. */
export const UNDO_CREATE_MS = 2 * 60 * 1000;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const MAX_SCREENSHOT_BYTES = 10 * 1024 * 1024;
/** The pin's motion (#40 F): the same cap as a reference's filmstrip. */
export const MAX_PIN_FILMSTRIP_BYTES = MAX_IMAGE_BYTES.filmstrip;

export class StoreError extends Error {
  constructor(
    readonly code: "not_found" | "bad_screenshot" | "bad_repo" | "bad_target" | "thread_full" | "too_many_references" | "not_active" | "delivered" | "too_late",
    message: string,
  ) {
    super(message);
  }
}

export class PinStore {
  private repos = new Set<string>();
  private idToRepo = new Map<string, string>();
  private locks = new Map<string, Promise<unknown>>();
  /**
   * Queued pins each session has already been told about (in memory: a restart tells once more). `abandoned`: pins
   * it has been told were left by a session that ended (#40 E), told apart, since a pin it heard of as new may be left later.
   */
  private notified = new Map<string, { at: number; ids: Set<string>; abandoned: Set<string> }>();

  constructor(
    private readonly home: string,
    private readonly log: (line: string) => void = () => {},
  ) {}

  /** Loads the list of known repos (so GET /pins/:id works after a restart). */
  async init(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.reposFile(), "utf8")) as unknown;
      if (Array.isArray(raw)) {
        for (const repo of raw) if (typeof repo === "string") this.repos.add(repo);
      }
    } catch {
      // first start
    }
  }

  /** Returns the canonical repo root if `path` is one, else null. */
  canonicalRepo(path: string): string | null {
    if (!path.startsWith("/")) return null;
    const root = findRepoRoot(path);
    return root === path ? root : null;
  }

  knownRepos(): string[] {
    return [...this.repos];
  }

  async list(repo: string, filter: { statuses?: readonly PinStatus[]; delivered?: boolean } = {}): Promise<Pin[]> {
    const dir = this.pinsDir(repo);
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const pins: Pin[] = [];
    if (!(await this.pekDirIsSafe(repo))) return [];
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const pin = await this.readPin(repo, name.slice(0, -".json".length));
      if (!pin) continue;
      this.idToRepo.set(pin.id, repo);
      if (filter.statuses && !filter.statuses.includes(pin.status)) continue;
      if (filter.delivered !== undefined && pin.delivered !== filter.delivered) continue;
      pins.push(pin);
    }
    return pins.sort((a, b) => a.number - b.number);
  }

  async get(id: string): Promise<Pin | null> {
    if (!isValidPinId(id)) return null;
    const repo = await this.repoOf(id);
    if (!repo) return null;
    const pin = (await this.pekDirIsSafe(repo)) ? await this.readPin(repo, id) : null;
    if (!pin) this.idToRepo.delete(id);
    return pin;
  }

  /**
   * `copies`: the references from the bank, already copied by the server (plan §7.11). Their images
   * go to shots/<id>.ref<n>.png, so the pin keeps them whatever the bank does later.
   */
  async create(repo: string, input: PinCreate, copies: readonly ReferenceCopy[] = []): Promise<Pin> {
    const png = this.decodeScreenshot(input.screenshotPngBase64);
    const strip = this.decodePng(input.filmstripPngBase64, "filmstrip");
    return this.withLock(repo, async () => {
      await this.assertPekDirSafe(repo);
      await mkdir(this.pinsDir(repo), { recursive: true });
      await this.ensureExcludedOnce(repo);
      await this.registerRepo(repo);
      const existing = await this.list(repo);
      const number = existing.reduce((max, pin) => Math.max(max, pin.number), 0) + 1;
      let id = newPinId();
      while (existing.some((pin) => pin.id === id)) id = newPinId();
      if (png || strip) await mkdir(this.shotsDir(repo), { recursive: true });
      if (png) await writeFileAtomic(this.shotFile(repo, id), png);
      if (strip) await writeFileAtomic(this.stripFile(repo, id), strip);
      const references: PinReference[] = [];
      for (const copy of copies.slice(0, LIMITS.references)) references.push(await this.storeReference(repo, id, references.length + 1, copy));
      const now = new Date().toISOString();
      const pin = Pin.parse({
        schemaVersion: PIN_SCHEMA_VERSION,
        id,
        number,
        repo,
        comment: input.comment,
        sendNow: input.sendNow,
        status: "open",
        delivered: false,
        target: input.target,
        moreElements: input.moreElements ?? [],
        page: input.page,
        lazy: { ...input.lazy, hasScreenshot: png !== null, ...(strip ? { hasFilmstrip: true } : {}) },
        references,
        thread: [],
        createdAt: now,
        updatedAt: now,
      });
      await this.writePin(pin);
      await this.writeQueue(repo);
      this.log(`pin #${pin.number} (${pin.id}) i ${repo}: «${pin.comment}»`);
      return pin;
    });
  }

  /** «Legg ved utkastet»/the bank: one more reference on a pin that is already saved. */
  /**
   * `redeliver`: the user added it (the browser, #31), so a session the pin was sent to and that has it already gets
   * it again, with the reference, like a changed comment. An answer to the agent's own pick does not: it has the answer.
   */
  async addReference(id: string, copy: ReferenceCopy, options: { redeliver?: boolean } = {}): Promise<Pin> {
    const repo = isValidPinId(id) ? await this.repoOf(id) : null;
    if (!repo) throw new StoreError("not_found", `pin ${id} not found`);
    return this.withLock(repo, async () => {
      await this.assertPekDirSafe(repo);
      const pin = await this.readPin(repo, id);
      if (!pin) throw new StoreError("not_found", `pin ${id} not found`);
      if (copy.reference.bankId && pin.references.some((ref) => ref.bankId === copy.reference.bankId)) return pin; // already on it
      if (pin.references.length >= LIMITS.references) {
        throw new StoreError("too_many_references", `#${pin.number} har allerede ${LIMITS.references} referanser`);
      }
      const reference = await this.storeReference(repo, id, pin.references.length + 1, copy);
      const again = options.redeliver && pin.deliverTo && pin.delivered && ACTIVE.includes(pin.status);
      const next = Pin.parse({ ...pin, references: [...pin.references, reference], ...(again ? { delivered: false } : {}), updatedAt: new Date().toISOString() });
      await this.writePin(next);
      await this.writeQueue(repo);
      return next;
    });
  }

  /**
   * The image of reference n (1-based) on a pin, or its filmstrip, or (`item` 2 and up, #35) one of its other pictures.
   * Found by position, never by the file's own field.
   */
  async referenceImage(id: string, n: number, filmstrip = false, item = 1): Promise<Buffer | null> {
    const pin = await this.get(id);
    const reference = pin?.references[n - 1];
    if (!pin || !reference || !Number.isInteger(n) || !Number.isInteger(item)) return null;
    const file = item > 1 ? reference.items[item - 2]?.screenshotFile : filmstrip ? reference.filmstripFile : reference.screenshotFile;
    if (!file) return null;
    const path = join(this.shotsDir(pin.repo), `${pin.id}.ref${n}${item > 1 ? `.i${item}` : filmstrip ? ".strip" : ""}.png`);
    try {
      if ((await lstat(path)).isSymbolicLink()) return null;
      const png = await readFile(path);
      return png.subarray(0, 8).equals(PNG_MAGIC) ? png : null;
    } catch {
      return null;
    }
  }

  /**
   * The other elements of a saved pin, the whole list (#35): only while the pin is still to be done. Delivered to a
   * session already: its hook brings the pin again, as after a changed comment. Without a new picture the old one
   * stays, marked as outdated: its numbers are those of the old list. The same list again changes nothing.
   */
  async setElements(id: string, moreElements: PinElement[], screenshotPngBase64?: string): Promise<Pin> {
    const png = this.decodeScreenshot(screenshotPngBase64);
    const repo = isValidPinId(id) ? await this.repoOf(id) : null;
    if (!repo) throw new StoreError("not_found", `pin ${id} not found`);
    return this.withLock(repo, async () => {
      await this.assertPekDirSafe(repo);
      const pin = await this.readPin(repo, id);
      if (!pin) throw new StoreError("not_found", `pin ${id} not found`);
      if (!ACTIVE.includes(pin.status)) throw new StoreError("not_active", `#${pin.number} er ikke aktiv`);
      if (pin.target.kind !== "element") throw new StoreError("bad_target", `#${pin.number} er ikke på et element`);
      if (JSON.stringify(moreElements) === JSON.stringify(pin.moreElements)) return pin;
      const { screenshotOutdated: _, ...lazy } = pin.lazy;
      // Checked before the picture is written: a pin that will not take the list keeps the picture it has.
      const again = pin.deliverTo && pin.delivered;
      const next = Pin.parse({
        ...pin,
        moreElements,
        lazy: { ...lazy, hasScreenshot: lazy.hasScreenshot || png !== null, ...(png === null && lazy.hasScreenshot ? { screenshotOutdated: true } : {}) },
        ...(again ? { delivered: false } : {}),
        updatedAt: new Date().toISOString(),
      });
      if (png) {
        await mkdir(this.shotsDir(repo), { recursive: true });
        await writeFileAtomic(this.shotFile(repo, id), png);
      }
      await this.writePin(next);
      await this.writeQueue(repo);
      return next;
    });
  }

  /**
   * `release` (#40 E): sessions that held the pin and have ended, checked by the server when an agent sets in_progress.
   * They no longer hold it, so the 30 minutes of ABANDONED_AFTER_MS keep it for the agent that took it, and other
   * sessions' list_pins leave it alone. A session the pin was sent to meanwhile is not one of them and stays.
   */
  async update(id: string, update: PinUpdate, options: { release?: readonly string[] } = {}): Promise<Pin> {
    const release = options.release ?? [];
    const pin = await this.mutate(id, (pin) => {
      const statusChanged = update.status !== undefined && update.status !== pin.status;
      const next: Pin = { ...pin };
      if (next.deliverTo && release.includes(next.deliverTo)) delete next.deliverTo;
      if (next.deliveredTo && release.includes(next.deliveredTo)) delete next.deliveredTo;
      if (update.comment !== undefined && update.comment !== pin.comment) {
        // The user's own words, changed in the browser: only while the pin is still to be done. Delivered to a
        // session already: that session's hook brings it again, with the new words (plan §7.6).
        if (!ACTIVE.includes(pin.status)) throw new StoreError("not_active", `#${pin.number} er ikke aktiv`);
        next.comment = update.comment;
        if (pin.deliverTo && pin.delivered) next.delivered = false;
      }
      if (update.status !== undefined) next.status = update.status;
      // Who changed it (#40): the agent's «avvist» is shown as its own, not as the user's «Fjern».
      if (statusChanged) next.statusBy = update.by ?? "user";
      if (update.statusNote !== undefined) next.statusNote = update.statusNote;
      // A note belongs to the status it was written for.
      else if (statusChanged) delete next.statusNote;
      if (update.delivered !== undefined) next.delivered = update.delivered;
      return next;
    });
    // Worked on again: should it be left once more, sessions hear of that once more.
    if (update.status === "in_progress") for (const entry of this.notified.values()) entry.abandoned.delete(id);
    return pin;
  }

  async addMessage(id: string, message: Omit<PinMessage, "at">): Promise<Pin> {
    return message.from === "agent" ? this.ask(id, message.text) : this.reply(id, message.text);
  }

  /**
   * «Hent tilbake», «Ikke fikset», «Sett tilbake i køen» (#40): open again and not delivered, so a session gets it
   * again. `session`: the running session it was sent to (its hook brings it with the next prompt there); null: it
   * goes to the queue, sent nowhere, and every session is told about it again.
   */
  async reopen(id: string, session: string | null): Promise<Pin> {
    const pin = await this.mutate(id, (current) => {
      const next: Pin = { ...current, status: "open", statusBy: "user", delivered: false };
      delete next.statusNote; // a note belongs to the status it was written for
      if (session) next.deliverTo = session;
      else {
        delete next.deliverTo;
        delete next.deliveredTo;
      }
      return next;
    });
    this.forget(id);
    return pin;
  }

  /** Every session hears of the pin again (once): it is back in the queue, or answered (#40 E), or gone. */
  private forget(id: string): void {
    for (const entry of this.notified.values()) {
      entry.ids.delete(id);
      entry.abandoned.delete(id);
    }
  }

  /**
   * «Angre» right after saving (#40): the pin goes, with its pictures, as if it had never been made. Only a pin no
   * session has had or been sent (else 409 `delivered`: «Fjern» it instead), and only for UNDO_CREATE_MS.
   */
  async remove(id: string, now = Date.now()): Promise<void> {
    const repo = isValidPinId(id) ? await this.repoOf(id) : null;
    if (!repo) throw new StoreError("not_found", `pin ${id} not found`);
    await this.withLock(repo, async () => {
      await this.assertPekDirSafe(repo);
      const pin = await this.readPin(repo, id);
      if (!pin) {
        this.idToRepo.delete(id);
        throw new StoreError("not_found", `pin ${id} not found`);
      }
      if (pin.delivered || pin.deliverTo || pin.deliveredTo) throw new StoreError("delivered", `#${pin.number} er alt sendt til en økt: fjern den i stedet`);
      if (now - Date.parse(pin.createdAt) > UNDO_CREATE_MS) throw new StoreError("too_late", `#${pin.number} ble laget for over to minutter siden: fjern den i stedet`);
      await rm(this.pinFile(repo, id), { force: true });
      // Its pictures: <id>.png, <id>.strip.png, <id>.ref<n>….png. Ids are [A-Za-z0-9_-], so «<id>.» is its own.
      const shots = await readdir(this.shotsDir(repo)).catch(() => [] as string[]);
      for (const name of shots) if (name.startsWith(`${id}.`)) await rm(join(this.shotsDir(repo), name), { force: true });
      this.idToRepo.delete(id);
      await this.writeQueue(repo);
      this.log(`pin #${pin.number} (${pin.id}) angret`);
    });
    this.forget(id);
  }

  /** The agent asks on the pin (plan §7.10): the question goes in the thread and the dot says «venter på deg». */
  async ask(id: string, question: string): Promise<Pin> {
    return this.mutate(id, (pin) => ({
      ...pin,
      status: "needs_input",
      statusBy: "agent",
      thread: [...threadWithRoom(pin), { from: "agent", text: question, at: new Date().toISOString() }],
    }));
  }

  /**
   * The user answers from the page. An answer to the agent's question (the thread's last word was the
   * agent's) brings the pin back in play: not yet delivered, aimed at the session that had it, whose
   * hook brings the answer with the next prompt there (a session cannot be woken, plan §7.6), and
   * `open` unless the agent already works on it in that session. That holds whatever the status became meanwhile:
   * the page shows the field from a poll up to 2 s old. A queue pin is told to every session again, with the
   * answer (#40 E): the agent that asked is one of them, and nobody knows which.
   * Anything else is a remark on the pin and changes nothing else.
   */
  async reply(id: string, text: string): Promise<Pin> {
    const pin = await this.mutate(id, (current) => {
      const thread = [...threadWithRoom(current), { from: "user" as const, text, at: new Date().toISOString() }];
      if (current.thread.at(-1)?.from !== "agent") return { ...current, thread };
      const session = current.deliveredTo ?? current.deliverTo;
      // in_progress only with a session to bring it to: a queue pin in_progress is in no queue line.
      const status = current.status === "in_progress" && session ? "in_progress" : "open";
      return { ...current, thread, status, statusBy: "user", delivered: false, ...(session ? { deliverTo: session } : {}) };
    });
    this.forget(id);
    return pin;
  }

  /**
   * The user's messages since the agent's last one. Reading them counts as delivery, so the hook does
   * not repeat them, but only when the delivery that is pending is the answer itself: a pin the user
   * has since sent to another session («Send til økt») is that session's to get.
   */
  async replies(id: string): Promise<{ pin: Pin; replies: PinMessage[] }> {
    const pin = await this.get(id);
    if (!pin) throw new StoreError("not_found", `pin ${id} not found`);
    const answerPending = (p: Pin) => !p.delivered && repliesSinceAsked(p).length > 0 && (p.deliverTo === undefined || p.deliverTo === p.deliveredTo);
    // Read without the lock first: get_replies polls this every second, and most polls change nothing.
    if (!answerPending(pin)) return { pin, replies: repliesSinceAsked(pin) };
    let replies: PinMessage[] = [];
    const updated = await this.mutate(id, (current) => {
      replies = repliesSinceAsked(current); // under the lock: an answer that just landed is returned too
      return answerPending(current) ? { ...current, delivered: true } : current;
    });
    return { pin: updated, replies };
  }

  /**
   * For the hook (plan §8). With a session id: returns, and marks delivered, the active pins sent to
   * that session («Send til økt»), plus the queued pins (sent nowhere) this session has not been told
   * about yet; those are only mentioned, never marked, so no session «eats» them. `abandoned` (#40 E): pins in_progress
   * that no running session holds (abandoned.ts), told once per session like the queue. `running` gives the sessions
   * that run, without waiting (null: not known); it is asked only when such a pin has a session. Without a session
   * id (an old hook): every undelivered active pin, marked delivered, as in M1.
   */
  async deliver(
    repo: string,
    sessionId?: string,
    options: { sentOnly?: boolean; running?: () => ReadonlySet<string> | null } = {},
  ): Promise<{ pins: Pin[]; waiting: Pin[]; abandoned: Pin[] }> {
    return this.withLock(repo, async () => {
      await this.assertPekDirSafe(repo);
      const active = await this.list(repo, { statuses: ACTIVE });
      const pending = active.filter((pin) => !pin.delivered);
      const now = new Date().toISOString();
      if (!sessionId) {
        const pins = pending.filter((pin) => !pin.deliverTo).map((pin) => ({ ...pin, delivered: true, updatedAt: now }));
        for (const pin of pins) await this.writePin(pin);
        return { pins, waiting: [], abandoned: [] };
      }
      const pins = pending
        .filter((pin) => pin.deliverTo === sessionId)
        .map((pin) => ({ ...pin, delivered: true, deliveredTo: sessionId, updatedAt: now }));
      for (const pin of pins) await this.writePin(pin);
      if (options.sentOnly) return { pins, waiting: [], abandoned: [] };
      const nowMs = Date.now();
      for (const [id, entry] of this.notified) if (nowMs - entry.at > NOTIFIED_TTL_MS) this.notified.delete(id);
      const told = this.notified.get(sessionId) ?? { at: nowMs, ids: new Set<string>(), abandoned: new Set<string>() };
      told.at = nowMs;
      this.notified.set(sessionId, told);
      // in_progress means some agent already took it (via list_pins): not «waiting».
      const waiting = pending.filter((pin) => !pin.deliverTo && pin.status !== "in_progress" && !told.ids.has(pin.id));
      for (const pin of waiting) told.ids.add(pin.id);
      // Left by a session that ended (#40 E). Never one this session holds: it runs, it is asking.
      let running: ReadonlySet<string> | null | undefined;
      const abandoned = active.filter((pin) => {
        if (pin.status !== "in_progress" || told.abandoned.has(pin.id)) return false;
        const ids = holders(pin);
        if (ids.includes(sessionId)) return false;
        if (ids.length && running === undefined) running = options.running?.() ?? null;
        return isAbandoned(pin, running ?? null, nowMs);
      });
      for (const pin of abandoned) told.abandoned.add(pin.id);
      return { pins, waiting, abandoned };
    });
  }

  /** «Send til økt»: only `sessionId`'s hook delivers the pin from now on (again, if it already had it). */
  async sendTo(id: string, sessionId: string): Promise<Pin> {
    return this.mutate(id, (pin) => {
      const next: Pin = { ...pin, deliverTo: sessionId, delivered: false, sendNow: true };
      delete next.deliveredTo;
      return next;
    });
  }

  /**
   * Undo sendTo(id, sessionId) after a failed launch: put back how the pin was delivered before.
   * Does nothing if the pin has been sent somewhere else in the meantime.
   */
  async restoreDelivery(id: string, sessionId: string, before: Pin): Promise<Pin> {
    return this.mutate(id, (pin) => {
      if (pin.deliverTo !== sessionId) return pin;
      const next: Pin = { ...pin, delivered: before.delivered, sendNow: before.sendNow };
      if (before.deliverTo) next.deliverTo = before.deliverTo;
      else delete next.deliverTo;
      if (before.deliveredTo) next.deliveredTo = before.deliveredTo;
      else delete next.deliveredTo;
      return next;
    });
  }

  /** The pin's picture, or with `filmstrip` its motion (#40 F). */
  async screenshot(id: string, filmstrip = false): Promise<Buffer | null> {
    const pin = await this.get(id);
    if (!pin || !(filmstrip ? pin.lazy.hasFilmstrip : pin.lazy.hasScreenshot)) return null;
    const path = filmstrip ? this.stripFile(pin.repo, pin.id) : this.shotFile(pin.repo, pin.id);
    try {
      // A committed shots/<id>.png -> ~/.ssh/id_rsa must not reach the agent as an "image".
      if ((await lstat(path)).isSymbolicLink()) return null;
      const png = await readFile(path);
      return png.subarray(0, 8).equals(PNG_MAGIC) ? png : null;
    } catch {
      return null;
    }
  }

  // ---- internals ----

  /** A screenshot as PNG bytes; null when there is none, or it is too big. */
  private decodeScreenshot(base64: string | undefined): Buffer | null {
    return this.decodePng(base64, "screenshot");
  }

  /** The pin's picture or its motion (#40 F), each with its own cap. Not a PNG: 400, the client sent something else. */
  private decodePng(base64: string | undefined, kind: "screenshot" | "filmstrip"): Buffer | null {
    if (!base64) return null;
    const png = Buffer.from(base64, "base64");
    if (!png.subarray(0, 8).equals(PNG_MAGIC)) throw new StoreError("bad_screenshot", `${kind} is not a PNG`);
    if (png.length <= (kind === "screenshot" ? MAX_SCREENSHOT_BYTES : MAX_PIN_FILMSTRIP_BYTES)) return png;
    // The comment matters more than the picture: save the pin without it.
    this.log(`${kind === "screenshot" ? "skjermbildet er for stort" : "filmstripen er for stor"} (${png.length} byte), lagrer pinen uten`);
    return null;
  }

  /** Writes a reference's images next to the pin's own screenshot and returns the pin's copy. */
  private async storeReference(repo: string, id: string, n: number, copy: ReferenceCopy): Promise<PinReference> {
    const reference: PinReference = { ...copy.reference, tags: copy.reference.tags ?? [], items: [] };
    if (copy.image || copy.filmstrip || copy.items.some((item) => item.image)) await mkdir(this.shotsDir(repo), { recursive: true });
    if (copy.image) {
      await writeFileAtomic(join(this.shotsDir(repo), `${id}.ref${n}.png`), copy.image);
      reference.screenshotFile = `shots/${id}.ref${n}.png`;
    }
    if (copy.filmstrip) {
      await writeFileAtomic(join(this.shotsDir(repo), `${id}.ref${n}.strip.png`), copy.filmstrip);
      reference.filmstripFile = `shots/${id}.ref${n}.strip.png`;
    }
    for (const [i, item] of copy.items.entries()) {
      const file = `${id}.ref${n}.i${i + 2}.png`;
      if (item.image) await writeFileAtomic(join(this.shotsDir(repo), file), item.image);
      reference.items.push({ ...item.fields, ...(item.image ? { screenshotFile: `shots/${file}` } : {}) });
    }
    return reference;
  }

  private async mutate(id: string, change: (pin: Pin) => Pin): Promise<Pin> {
    const repo = isValidPinId(id) ? await this.repoOf(id) : null;
    if (!repo) throw new StoreError("not_found", `pin ${id} not found`);
    return this.withLock(repo, async () => {
      await this.assertPekDirSafe(repo);
      const pin = await this.readPin(repo, id);
      if (!pin) {
        this.idToRepo.delete(id);
        throw new StoreError("not_found", `pin ${id} not found`);
      }
      const next = Pin.parse({ ...change(pin), updatedAt: new Date().toISOString() });
      await this.writePin(next);
      await this.writeQueue(repo);
      return next;
    });
  }

  private async repoOf(id: string): Promise<string | null> {
    const cached = this.idToRepo.get(id);
    if (cached) return cached;
    // Unknown id (e.g. after a restart): look for the file in every known repo.
    for (const repo of this.repos) {
      try {
        await stat(this.pinFile(repo, id));
        this.idToRepo.set(id, repo);
        return repo;
      } catch {
        // not in this repo
      }
    }
    return null;
  }

  /**
   * Reads <repo>/.pek/pins/<id>.json. Where a pin lives decides its `id` and `repo`, never
   * the file's content: a committed or copied pin file must not steer later writes elsewhere
   * (writePin builds its path from these two), and a moved repo keeps working.
   */
  private async readPin(repo: string, id: string): Promise<Pin | null> {
    if (!isValidPinId(id)) return null;
    const path = this.pinFile(repo, id);
    const pin = await this.readPinFile(path);
    if (!pin) return null;
    if (pin.id !== id) {
      this.log(`hopper over ${path}: id i filen (${JSON.stringify(pin.id).slice(0, 80)}) stemmer ikke med filnavnet`);
      return null;
    }
    return pin.repo === repo ? pin : { ...pin, repo };
  }

  /** A symlinked .pek/ (or pins/, shots/) would send our writes outside the repo. */
  private async pekDirIsSafe(repo: string): Promise<boolean> {
    for (const dir of [join(repo, ".pek"), this.pinsDir(repo), this.shotsDir(repo)]) {
      try {
        if ((await lstat(dir)).isSymbolicLink()) {
          this.log(`${dir} er en symlink, rører den ikke`);
          return false;
        }
      } catch {
        // does not exist yet
      }
    }
    return true;
  }

  private async assertPekDirSafe(repo: string): Promise<void> {
    if (!(await this.pekDirIsSafe(repo))) throw new StoreError("bad_repo", `${join(repo, ".pek")} (or a folder in it) is a symlink`);
  }

  private async readPinFile(path: string): Promise<Pin | null> {
    let raw: string;
    try {
      raw = await readFile(path, "utf8");
    } catch {
      return null;
    }
    try {
      const parsed = Pin.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
      this.log(`hopper over ugyldig pin-fil ${path}: ${parsed.error.issues[0]?.message ?? "ukjent feil"}`);
    } catch {
      this.log(`hopper over ugyldig JSON i ${path}`);
    }
    return null;
  }

  private async writePin(pin: Pin): Promise<void> {
    // Belt and braces: every pin here came from readPin (id and repo from its location) or create.
    if (!isValidPinId(pin.id) || !pin.repo.startsWith("/")) throw new StoreError("bad_repo", `refusing to write pin ${JSON.stringify(pin.id)}`);
    await mkdir(this.pinsDir(pin.repo), { recursive: true });
    await writeFileAtomic(this.pinFile(pin.repo, pin.id), `${JSON.stringify(pin, null, 2)}\n`);
    this.idToRepo.set(pin.id, pin.repo);
  }

  /** Human-readable overview for other agents and for the user (plan §4.4). */
  private async writeQueue(repo: string): Promise<void> {
    const active = await this.list(repo, { statuses: ACTIVE });
    const body = active.length ? active.map((pin) => `- ${summarizePin(pin)}`).join("\n") : "Ingen åpne pins.";
    const text = `# Pek – åpne pins\n\n_Generert av pek-daemonen. Endringer her overskrives._\n\n${body}\n`;
    await mkdir(join(repo, ".pek"), { recursive: true });
    await writeFileAtomic(join(repo, ".pek", "QUEUE.md"), text);
  }

  private async registerRepo(repo: string): Promise<void> {
    if (this.repos.has(repo)) return;
    this.repos.add(repo);
    await mkdir(this.home, { recursive: true, mode: 0o700 });
    await writeFileAtomic(this.reposFile(), `${JSON.stringify([...this.repos], null, 2)}\n`);
  }

  private excluded = new Set<string>();
  private async ensureExcludedOnce(repo: string): Promise<void> {
    if (this.excluded.has(repo)) return;
    try {
      await ensureExcluded(repo);
      this.excluded.add(repo);
    } catch (error) {
      this.log(`klarte ikke å legge .pek/ i info/exclude for ${repo}: ${String(error)}`);
    }
  }

  /** Serialises writes per repo so pin numbers stay unique. */
  private withLock<T>(repo: string, task: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(repo) ?? Promise.resolve();
    const result = previous.then(task, task);
    const tail = result.catch(() => {});
    this.locks.set(repo, tail);
    void tail.then(() => {
      if (this.locks.get(repo) === tail) this.locks.delete(repo);
    });
    return result;
  }

  private reposFile(): string {
    return join(this.home, "repos.json");
  }
  private pinsDir(repo: string): string {
    return join(repo, ".pek", "pins");
  }
  private shotsDir(repo: string): string {
    return join(repo, ".pek", "shots");
  }
  private pinFile(repo: string, id: string): string {
    return join(this.pinsDir(repo), `${id}.json`);
  }
  private stripFile(repo: string, id: string): string {
    return join(this.shotsDir(repo), `${id}.strip.png`);
  }

  private shotFile(repo: string, id: string): string {
    return join(this.shotsDir(repo), `${id}.png`);
  }
}
