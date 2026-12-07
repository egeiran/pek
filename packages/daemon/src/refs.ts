// The reference bank in ~/.pek/refs (plan §7.11): «gjør som dette» captures from any site, global
// across repos. Like the pin store, the files are the truth: every call reads the folder, so
// deleting a file by hand never leaves a ghost. The bank cleans itself: a reference nobody has
// used for BANK.expiryDays goes (unless it is kept), and a count/size backstop removes the oldest
// unused first. Pins hold their own copy, so nothing here can break a pin.
import {
  BANK,
  BankReference,
  LIMITS,
  referenceExpiresAt,
  type BankReferenceCreate,
  type BankReferenceItem,
  type BankReferenceUpdate,
  type PinReference,
  type ReferenceSuggestion,
  type SuggestionPoster,
} from "@pek/shared";
import { lstat, mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "./fs-util.js";
import { isValidPinId, newPinId } from "./ids.js";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Per image kind: the crop is a screenshot (same cap as a pin's), the thumbnail is small by construction. */
export const MAX_IMAGE_BYTES = { image: 10 * 1024 * 1024, thumb: 512 * 1024, filmstrip: 8 * 1024 * 1024 } as const;
export type ImageVariant = keyof typeof MAX_IMAGE_BYTES;
const SUFFIX: Record<ImageVariant, string> = { image: ".png", thumb: ".thumb.png", filmstrip: ".strip.png" };
/** The other pictures of a reference (#35): the second is `.i2.png`, up to LIMITS.refPictures. */
const itemSuffix = (n: number) => `.i${n}.png`;
const ITEM_SUFFIXES = Array.from({ length: LIMITS.refPictures - 1 }, (_, i) => itemSuffix(i + 2));
/** Every file a reference can have. */
const ALL_SUFFIXES = [".json", ...Object.values(SUFFIX), ...ITEM_SUFFIXES];

export class RefError extends Error {
  constructor(
    readonly code: "not_found" | "bad_image" | "bank_full" | "bad_home",
    message: string,
  ) {
    super(message);
  }
}

export interface RefFilter {
  /** Words that must all appear in the note, description, tags, site or title. */
  q?: string;
  tag?: string;
  state?: "saved" | "suggested";
  /** Rank references used in these repos first (a session's repo and its worktree family). */
  repos?: readonly string[];
  limit?: number;
}

/** What a pin gets when a reference is attached: the copy plus its images. */
export interface ReferenceCopy {
  reference: Omit<PinReference, "screenshotFile" | "filmstripFile" | "items">;
  image: Buffer | null;
  filmstrip: Buffer | null;
  /** The other pictures (#35), in order. */
  items: { fields: Pick<BankReferenceItem, "selector" | "text" | "size">; image: Buffer | null }[];
}

export function isPng(buffer: Buffer): boolean {
  return buffer.subarray(0, 8).equals(PNG_MAGIC);
}

function decodePng(base64: string | undefined, variant: ImageVariant): Buffer | null {
  if (!base64) return null;
  const png = Buffer.from(base64, "base64");
  if (!isPng(png)) throw new RefError("bad_image", `${variant} is not a PNG`);
  return png.length > MAX_IMAGE_BYTES[variant] ? null : png;
}

/** The same page: scheme, host and path (not the #fragment or a trailing slash). */
function sameAddress(a: string, b: string): boolean {
  const key = (url: string) => {
    try {
      const u = new URL(url);
      return `${u.protocol}//${u.host}${u.pathname.replace(/\/$/, "")}${u.search}`;
    } catch {
      return url;
    }
  };
  return key(a) === key(b);
}

function hostOfUrl(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
}

export interface BankLimits {
  maxItems: number;
  maxBytes: number;
  maxSuggestions: number;
}

export class RefStore {
  private lock: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly home: string,
    private readonly log: (line: string) => void = () => {},
    private readonly now: () => number = () => Date.now(),
    private readonly limits: BankLimits = { maxItems: BANK.maxItems, maxBytes: BANK.maxBytes, maxSuggestions: BANK.maxSuggestions },
  ) {}

  /** Newest use first (references used in `repo` before the rest); expired ones are removed on the way. */
  async list(filter: RefFilter = {}): Promise<BankReference[]> {
    const all = await this.withLock(() => this.sweep());
    const words = (filter.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const tag = filter.tag?.toLowerCase();
    const matches = all.filter((ref) => {
      if (filter.state && ref.state !== filter.state) return false;
      if (tag && ![...ref.tags, ...ref.agentTags].some((t) => t.toLowerCase() === tag)) return false;
      if (words.length === 0) return true;
      const haystack = [ref.note, ref.description, ref.title, ref.text, ref.suggestedWhy, hostOfUrl(ref.url), ...ref.tags, ...ref.agentTags]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
    const inRepo = (ref: BankReference) => (filter.repos?.some((repo) => ref.repos.includes(repo)) ? 1 : 0);
    matches.sort((a, b) => inRepo(b) - inRepo(a) || Date.parse(b.lastUsedAt) - Date.parse(a.lastUsedAt));
    return filter.limit ? matches.slice(0, filter.limit) : matches;
  }

  async get(id: string): Promise<BankReference | null> {
    if (!isValidPinId(id)) return null;
    const ref = await this.read(id);
    if (!ref) return null;
    const expires = referenceExpiresAt(ref);
    return expires !== null && expires <= this.now() ? null : ref;
  }

  /** A capture from the extension. Makes room by the backstop rule, or says the bank is full. */
  async create(input: BankReferenceCreate): Promise<BankReference> {
    const image = decodePng(input.imagePngBase64, "image");
    const thumb = decodePng(input.thumbPngBase64, "thumb");
    const filmstrip = decodePng(input.filmstripPngBase64, "filmstrip");
    const items = (input.items ?? []).map(({ imagePngBase64, ...fields }) => ({ fields, image: decodePng(imagePngBase64, "image") }));
    const { imagePngBase64: _i, thumbPngBase64: _t, filmstripPngBase64: _f, items: _items, ...fields } = input;
    return this.withLock(async () => {
      const existing = await this.sweep();
      const incoming = (image?.length ?? 0) + (thumb?.length ?? 0) + (filmstrip?.length ?? 0) + items.reduce((sum, item) => sum + (item.image?.length ?? 0), 0) + 8 * 1024;
      // Decided before anything is deleted: a bank that cannot make room says so and loses nothing.
      const victims = await this.planRoom(existing.filter((ref) => ref.state === "saved"), incoming);
      const at = new Date(this.now()).toISOString();
      const ref = BankReference.parse({
        ...fields,
        items: items.map((item) => ({ ...item.fields, hasImage: item.image !== null })),
        id: await this.freshId(),
        state: "saved",
        agentTags: [],
        keep: false,
        repos: [],
        hasImage: image !== null,
        hasThumb: thumb !== null,
        hasFilmstrip: filmstrip !== null,
        pickedCount: 0,
        passedCount: 0,
        capturedAt: at,
        lastUsedAt: at,
      });
      // A suggestion for this page is done: you have captured from it.
      for (const suggestion of existing.filter((other) => other.state === "suggested" && sameAddress(other.url, ref.url))) await this.removeFiles(suggestion.id);
      // The new files first, then the old ones go: a full disk (ENOSPC) cannot cost both.
      try {
        if (image) await writeFileAtomic(this.file(ref.id, SUFFIX.image), image);
        if (thumb) await writeFileAtomic(this.file(ref.id, SUFFIX.thumb), thumb);
        if (filmstrip) await writeFileAtomic(this.file(ref.id, SUFFIX.filmstrip), filmstrip);
        for (const [i, item] of items.entries()) if (item.image) await writeFileAtomic(this.file(ref.id, itemSuffix(i + 2)), item.image);
        await this.write(ref);
      } catch (error) {
        await this.removeFiles(ref.id);
        throw error;
      }
      await this.evict(victims);
      this.log(`referanse ${ref.id} fra ${hostOfUrl(ref.url) || "ukjent side"} lagret i banken`);
      return ref;
    });
  }

  /** The agent proposes an address (plan §7.11). Only the address and why: you capture it yourself if you want it. */
  async suggest(input: ReferenceSuggestion): Promise<BankReference> {
    return this.withLock(async () => {
      const existing = await this.sweep();
      const suggestions = existing.filter((ref) => ref.state === "suggested");
      const poster = posterOf(input);
      const same = suggestions.find((ref) => ref.url === input.url && ref.selector === input.selector);
      if (same) {
        // Suggested again: the newest why and poster win (the agent may have looked closer), the age stays.
        const again = BankReference.parse({ ...same, suggestedWhy: input.why, ...(poster ? { poster } : {}) });
        await this.write(again);
        return again;
      }
      // Suggestions are cheap and the agent's: the oldest simply gives way.
      const overflow = suggestions
        .sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt))
        .slice(0, Math.max(0, suggestions.length + 1 - this.limits.maxSuggestions));
      for (const ref of overflow) await this.removeFiles(ref.id);
      const at = new Date(this.now()).toISOString();
      const ref = BankReference.parse({
        id: await this.freshId(),
        state: "suggested",
        kind: "element",
        url: input.url,
        ...(input.selector ? { selector: input.selector } : {}),
        suggestedWhy: input.why,
        ...(poster ? { poster } : {}),
        capturedAt: at,
        lastUsedAt: at,
      });
      await this.write(ref);
      return ref;
    });
  }

  async update(id: string, update: BankReferenceUpdate): Promise<BankReference> {
    if (update.state === "saved") {
      // Accepting a suggestion adds one to the bank: it has to fit like a capture, and its 60 days start now.
      return this.withLock(async () => {
        const existing = await this.sweep();
        const ref = existing.find((other) => other.id === id);
        if (!ref) throw new RefError("not_found", `reference ${id} not found`);
        if (ref.state === "saved") return this.applyUpdate(ref, { ...update, state: undefined });
        const victims = await this.planRoom(existing.filter((other) => other.state === "saved"), 8 * 1024);
        const at = new Date(this.now()).toISOString();
        const accepted = await this.applyUpdate({ ...ref, state: "saved", capturedAt: at, lastUsedAt: at }, { ...update, state: undefined });
        await this.evict(victims);
        return accepted;
      });
    }
    return this.mutate(id, (ref) => this.changed(ref, update));
  }

  /** Writes `ref` with `update` applied. Call under the lock. */
  private async applyUpdate(ref: BankReference, update: BankReferenceUpdate): Promise<BankReference> {
    const next = BankReference.parse(this.changed(ref, update));
    await this.write(next);
    return next;
  }

  private changed(ref: BankReference, update: BankReferenceUpdate): BankReference {
    const next: BankReference = { ...ref };
    if (update.note !== undefined) next.note = update.note || undefined;
    if (update.tags !== undefined) next.tags = update.tags;
    if (update.keep !== undefined) next.keep = update.keep;
    if (update.description !== undefined) next.description = update.description || undefined;
    if (update.agentTags !== undefined) next.agentTags = update.agentTags;
    // The user editing it (note, tags, «behold») or the agent reading it (`used`) is use: the clock starts again.
    // Opening it in the library is not: the extension never sends `used` (#40 E). The agent's description is not either.
    if (update.used || update.note !== undefined || update.tags !== undefined || update.keep !== undefined) {
      next.lastUsedAt = new Date(this.now()).toISOString();
    }
    return next;
  }

  async remove(id: string): Promise<boolean> {
    if (!isValidPinId(id)) return false;
    return this.withLock(async () => {
      if (!(await this.read(id))) return false;
      await this.removeFiles(id);
      this.log(`referanse ${id} fjernet fra banken`);
      return true;
    });
  }

  /** `item` 2 and up: one of a reference's other pictures (#35). */
  async image(id: string, variant: ImageVariant, item = 1): Promise<Buffer | null> {
    const ref = await this.get(id);
    if (!ref) return null;
    if (item > 1) return ref.items[item - 2]?.hasImage ? this.readPng(this.file(id, itemSuffix(item))) : null;
    const has = variant === "image" ? ref.hasImage : variant === "thumb" ? ref.hasThumb : ref.hasFilmstrip;
    return has ? this.readPng(this.file(id, SUFFIX[variant])) : null;
  }

  /**
   * Attaching to a pin: returns the copy the pin keeps, and counts as use (the clock starts again,
   * and the repo is remembered so «brukt i dette repoet» ranks it first). Null for an unknown or
   * expired id, or a suggestion (nothing captured yet).
   */
  async copyForPin(id: string, repo: string): Promise<ReferenceCopy | null> {
    const ref = await this.get(id);
    if (!ref || ref.state !== "saved") return null;
    const used = await this.mutate(id, (current) => ({
      ...current,
      lastUsedAt: new Date(this.now()).toISOString(),
      repos: [repo, ...current.repos.filter((r) => r !== repo)].slice(0, 10),
    })).catch(() => ref);
    const tags = [...used.tags, ...used.agentTags];
    return {
      reference: {
        kind: used.kind,
        url: used.url,
        ...(used.title ? { title: used.title } : {}),
        ...(used.selector ? { selector: used.selector } : {}),
        ...(used.text ? { text: used.text } : {}),
        ...(used.size ? { size: used.size } : {}),
        ...(used.typography ? { typography: used.typography } : {}),
        ...(used.computedStyles ? { computedStyles: used.computedStyles } : {}),
        ...(used.tokens ? { tokens: used.tokens } : {}),
        ...(used.outerHTML ? { outerHTML: used.outerHTML } : {}),
        ...(used.capturedOn ? { capturedOn: used.capturedOn } : {}),
        bankId: used.id,
        ...(used.note ? { note: used.note } : {}),
        ...(used.description ? { description: used.description } : {}),
        tags,
      },
      image: used.hasImage ? await this.readPng(this.file(id, SUFFIX.image)) : null,
      filmstrip: used.hasFilmstrip ? await this.readPng(this.file(id, SUFFIX.filmstrip)) : null,
      items: await Promise.all(
        used.items.map(async ({ hasImage, selector, text, size }, i) => ({
          fields: { ...(selector ? { selector } : {}), ...(text ? { text } : {}), ...(size ? { size } : {}) },
          image: hasImage ? await this.readPng(this.file(id, itemSuffix(i + 2))) : null,
        })),
      ),
    };
  }

  /** The picker's answer: picked counts as use, passed only as a «not this» for next time. */
  async recordPick(picked: readonly string[], passed: readonly string[]): Promise<void> {
    for (const id of picked) {
      await this.mutate(id, (ref) => ({ ...ref, pickedCount: ref.pickedCount + 1, lastUsedAt: new Date(this.now()).toISOString() })).catch(() => {});
    }
    for (const id of passed) {
      await this.mutate(id, (ref) => ({ ...ref, passedCount: ref.passedCount + 1 })).catch(() => {});
    }
  }

  // ---- internals ----

  /** Reads every reference, deleting the expired ones. Call under the lock. */
  private async sweep(): Promise<BankReference[]> {
    const dir = await this.dir();
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const now = this.now();
    const alive: BankReference[] = [];
    // Pictures whose reference is gone, and temp files a crash left behind (older than an hour).
    const ids = new Set(names.filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -".json".length)));
    for (const name of names) {
      const orphan = name.endsWith(".png") && !ids.has(name.split(".")[0] ?? "");
      if (orphan || name.endsWith(".tmp")) {
        const path = join(dir, name);
        // File times are real time, not the bank's clock (tests run that one fake).
        const old = name.endsWith(".tmp") ? await stat(path).then((s) => Date.now() - s.mtimeMs > 3_600_000, () => false) : true;
        if (old) await rm(path, { force: true });
      }
    }
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const id = name.slice(0, -".json".length);
      const ref = await this.read(id);
      if (!ref) continue;
      const expires = referenceExpiresAt(ref);
      if (expires !== null && expires <= now) {
        await this.removeFiles(id);
        this.log(`referanse ${id} utløp (ikke brukt på ${BANK.expiryDays} dager)`);
        continue;
      }
      alive.push(ref);
    }
    return alive;
  }

  /**
   * Backstop: which of the oldest unused, unkept references must go for one more (of `incoming` bytes)
   * to fit. Decided before anything is deleted; when even all of them would not do, bank_full and
   * nothing is lost.
   */
  private async planRoom(saved: BankReference[], incoming: number): Promise<string[]> {
    let count = saved.length;
    let bytes = 0;
    const sizes = new Map<string, number>();
    for (const ref of saved) {
      const size = await this.sizeOf(ref.id);
      sizes.set(ref.id, size);
      bytes += size;
    }
    const candidates = saved.filter((ref) => !ref.keep).sort((a, b) => Date.parse(a.lastUsedAt) - Date.parse(b.lastUsedAt));
    const victims: string[] = [];
    while (count + 1 > this.limits.maxItems || bytes + incoming > this.limits.maxBytes) {
      const victim = candidates.shift();
      if (!victim) {
        throw new RefError("bank_full", `banken er full (${saved.length} referanser): fjern noen eller ta bort «behold» på noen`);
      }
      victims.push(victim.id);
      count -= 1;
      bytes -= sizes.get(victim.id) ?? 0;
    }
    return victims;
  }

  private async evict(victims: readonly string[]): Promise<void> {
    for (const id of victims) {
      await this.removeFiles(id);
      this.log(`referanse ${id} fjernet for å gi plass (eldst ubrukt)`);
    }
  }

  private async mutate(id: string, change: (ref: BankReference) => BankReference): Promise<BankReference> {
    if (!isValidPinId(id)) throw new RefError("not_found", `reference ${id} not found`);
    return this.withLock(async () => {
      const ref = await this.read(id);
      const expires = ref ? referenceExpiresAt(ref) : null;
      if (!ref || (expires !== null && expires <= this.now())) throw new RefError("not_found", `reference ${id} not found`);
      const next = BankReference.parse(change(ref));
      await this.write(next);
      return next;
    });
  }

  /** The file's name decides its id, never its content (as for pins, plan §5). */
  private async read(id: string): Promise<BankReference | null> {
    const dir = await this.dir();
    const path = join(dir, `${id}.json`);
    let raw: string;
    try {
      if ((await lstat(path)).isSymbolicLink()) return null;
      raw = await readFile(path, "utf8");
    } catch {
      return null;
    }
    try {
      const parsed = BankReference.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        this.log(`hopper over ugyldig referanse ${path}: ${parsed.error.issues[0]?.message ?? "ukjent feil"}`);
        return null;
      }
      if (parsed.data.id !== id) {
        this.log(`hopper over ${path}: id i filen stemmer ikke med filnavnet`);
        return null;
      }
      return parsed.data;
    } catch {
      this.log(`hopper over ugyldig JSON i ${path}`);
      return null;
    }
  }

  private async write(ref: BankReference): Promise<void> {
    if (!isValidPinId(ref.id)) throw new RefError("not_found", `refusing to write reference ${JSON.stringify(ref.id)}`);
    await writeFileAtomic(this.file(ref.id, ".json"), `${JSON.stringify(ref, null, 2)}\n`);
  }

  private async readPng(path: string): Promise<Buffer | null> {
    try {
      // A refs/<id>.png -> ~/.ssh/id_rsa must not reach the agent as an "image".
      if ((await lstat(path)).isSymbolicLink()) return null;
      const png = await readFile(path);
      return isPng(png) ? png : null;
    } catch {
      return null;
    }
  }

  private async sizeOf(id: string): Promise<number> {
    let total = 0;
    for (const suffix of ALL_SUFFIXES) {
      try {
        total += (await stat(this.file(id, suffix))).size;
      } catch {
        // no such file
      }
    }
    return total;
  }

  private async removeFiles(id: string): Promise<void> {
    for (const suffix of ALL_SUFFIXES) await rm(this.file(id, suffix), { force: true });
  }

  private async freshId(): Promise<string> {
    for (;;) {
      const id = `r_${newPinId(10)}`;
      try {
        await stat(this.file(id, ".json"));
      } catch {
        return id;
      }
    }
  }

  /** ~/.pek/refs, created on first use. A symlinked refs/ would send our writes and deletes elsewhere. */
  private async dir(): Promise<string> {
    const dir = join(this.home, "refs");
    try {
      if ((await lstat(dir)).isSymbolicLink()) throw new RefError("bad_home", `${dir} er en symlink; banken rører den ikke`);
    } catch (error) {
      if (error instanceof RefError) throw error;
      await mkdir(dir, { recursive: true, mode: 0o700 });
    }
    return dir;
  }

  private file(id: string, suffix: string): string {
    return join(this.home, "refs", `${id}${suffix}`);
  }

  /** One lock for the whole bank: it is global, and writes are rare. */
  private withLock<T>(task: () => Promise<T>): Promise<T> {
    const result = this.lock.then(task, task);
    this.lock = result.catch(() => {});
    return result;
  }
}

/** The poster part of a suggestion (#32), or nothing when the agent gave none of it. */
function posterOf(input: ReferenceSuggestion): SuggestionPoster | undefined {
  const poster: SuggestionPoster = {
    ...(input.title ? { title: input.title } : {}),
    ...(input.palette?.length ? { palette: input.palette } : {}),
    ...(input.font ? { font: input.font } : {}),
  };
  return Object.keys(poster).length ? poster : undefined;
}
