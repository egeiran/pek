// Background service worker: the only place that talks to the daemon (S5: host_permissions
// let it skip CORS), and the only place that can take screenshots.
import { referenceExpiresAt, type BankReference, type Pick, type Pin } from "@pek/shared";
import { LIMITS } from "@pek/shared/limits";
import { cleanFrames, cleanMarks, coverSource, cropRect, framesInCrop, marksInCrop, mosaic, type Frame, type Rect } from "@/lib/crop";
import type { CapturedItem, DaemonContact, DraftTarget, LibraryItem, Message, MotionBox, PekErrorCode, PinCrop, ReferenceChip, RequestMap, RequestType, Result, ShotMissing, SuggestionItem } from "@/lib/messages";
import { addressOnly } from "@/lib/design-capture";
import { invocation, invokedHere } from "@/lib/invoked";
import { MODE_MESSAGE } from "@/lib/mode";
import { BOX_OPEN_MESSAGE, INVOKED_MESSAGE } from "@/lib/ref-mode";
import { ESC_MESSAGE } from "@/lib/esc";
import { actionTitle, wakeShortcut } from "@/lib/shortcut";
import { isDevUrl, isNeverHere, listenerExcludes, normalizeRefSettings, REF_SETTINGS_KEY } from "@/lib/ref-settings";
import { DEV_MATCHES, normalizeSettings, SCREENSHOT_ORIGINS, SETTINGS_KEY } from "@/lib/settings";

class PekError extends Error {
  constructor(
    readonly code: PekErrorCode,
    message: string,
  ) {
    super(message);
  }
}

async function settings() {
  const stored = await browser.storage.local.get(SETTINGS_KEY);
  return normalizeSettings(stored[SETTINGS_KEY]);
}

/** How the last call to the daemon went (#40), sent with every answer so every surface shows the same. */
let contact: DaemonContact | undefined;

async function daemon<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    const answer = await callDaemon<T>(path, init);
    contact = null;
    return answer;
  } catch (error) {
    if (error instanceof PekError && (error.code === "daemon_down" || error.code === "no_token" || error.code === "bad_token")) contact = error.code;
    else if (error instanceof PekError) contact = null; // it answered, with an error about this request
    throw error;
  }
}

async function callDaemon<T>(path: string, init: RequestInit): Promise<T> {
  const { token, port } = await settings();
  if (!token) throw new PekError("no_token", "no token configured");
  let response: Response;
  try {
    response = await fetch(`http://127.0.0.1:${port}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), "x-pek-token": token },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new PekError("daemon_down", String(error));
  }
  if (response.status === 401) throw new PekError("bad_token", "daemon rejected the token");
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
    const code: PekErrorCode =
      body.error === "no_repo"
        ? "no_repo"
        : body.error === "no_claude"
          ? "no_claude"
          : body.error === "launch_failed"
            ? "launch_failed"
            : body.error === "not_active"
              ? "not_active"
            : body.error === "bank_full"
              ? "bank_full"
            : body.error === "too_many_references"
              ? "too_many_references"
            : body.error === "delivered" || body.error === "too_late"
              ? "too_late"
            : body.error === "thread_full"
              ? "thread_full"
            : body.error === "no_route"
              ? "old_daemon" // a daemon from before /sessions and /send
              : response.status === 400
                ? "invalid"
                : "unknown";
    throw new PekError(code, body.message ?? `HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** The daemon's raw answer (images): same token and errors as `daemon`. */
async function daemonPng(path: string): Promise<string | null> {
  const { token, port } = await settings();
  if (!token) return null;
  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { "x-pek-token": token }, signal: AbortSignal.timeout(10_000) });
    return response.ok ? `data:image/png;base64,${toBase64(await response.arrayBuffer())}` : null;
  } catch {
    return null;
  }
}

/**
 * The highlighter painted into a picture of selected text (plan §7.12): lime for a pin, blue for a reference,
 * as the overlay draws it while you select (`--highlight-strong` and `--highlight-ref-strong` in lib/ui/tokens.css).
 */
const MARK_FILL = { pin: "rgb(217 255 99 / 0.6)", ref: "rgb(42 127 255 / 0.34)" } as const;
type Marks = { rects: Rect[]; kind: keyof typeof MARK_FILL };

/** A numbered frame's colours (`--lime` and its ink in lib/ui/tokens.css), with a dark line so it shows on any page. */
const FRAME = { line: "rgb(217 255 99)", ink: "rgb(20 22 15)" } as const;

/** Crop a captured tab to `rect` as PNG base64, scaled down to `maxWidth` device px if wider. */
async function cropToPng(bitmap: ImageBitmap, rect: Rect, viewport: { width: number; height: number }, maxWidth?: number, marks?: Marks, frames?: Frame[]): Promise<string | null> {
  const canvas = cropToCanvas(bitmap, rect, viewport, maxWidth, marks, frames);
  return canvas ? toBase64(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer()) : null;
}

function cropToCanvas(bitmap: ImageBitmap, rect: Rect, viewport: { width: number; height: number }, maxWidth?: number, marks?: Marks, frames?: Frame[], margin?: number): OffscreenCanvas | null {
  const source = cropRect(rect, viewport, bitmap.width, margin);
  if (!source) return null;
  const scale = maxWidth && source.width > maxWidth ? maxWidth / source.width : 1;
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.imageSmoothingEnabled = scale !== 1; // crisp 1:1 crops, smooth when scaled down
  context.drawImage(bitmap, source.x, source.y, source.width, source.height, 0, 0, width, height);
  if (marks && marks.rects.length > 0) {
    context.fillStyle = MARK_FILL[marks.kind];
    for (const mark of marksInCrop(marks.rects, source, bitmap.width / viewport.width, scale)) context.fillRect(mark.x, mark.y, mark.width, mark.height);
  }
  if (frames?.length) paintFrames(context, framesInCrop(frames, source, bitmap.width / viewport.width, scale), (bitmap.width / viewport.width) * scale);
  return canvas;
}

/** Several elements in one pin (#35): a frame round each with its number, as they stand while you pick them. */
function paintFrames(context: OffscreenCanvasRenderingContext2D, frames: readonly Frame[], px: number): void {
  const { width, height } = context.canvas;
  const badge = 18 * px;
  for (const { rect } of frames) {
    for (const [line, colour] of [[4, FRAME.ink], [2, FRAME.line]] as const) {
      context.lineWidth = line * px;
      context.strokeStyle = colour;
      context.strokeRect(rect.x, rect.y, rect.width, rect.height);
    }
  }
  context.font = `700 ${Math.round(11 * px)}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const { rect, n } of frames) {
    const x = Math.min(Math.max(0, rect.x - badge / 2), Math.max(0, width - badge));
    const y = Math.min(Math.max(0, rect.y - badge / 2), Math.max(0, height - badge));
    context.fillStyle = FRAME.ink;
    context.fillRect(x, y, badge, badge);
    context.fillStyle = FRAME.line;
    context.fillRect(x + px, y + px, badge - 2 * px, badge - 2 * px);
    context.fillStyle = FRAME.ink;
    context.fillText(String(n), x + badge / 2, y + badge / 2 + px / 2);
  }
}

/** Chrome takes two screenshots a second and refuses the third: wait for the next second rather than lose the picture. */
const QUOTA_WAIT_MS = 600;
/** A recording that failed to start waits this long before the one more try (#40 F, 18.12). */
const RECORD_RETRY_MS = 500;
async function shoot(windowId: number, tries = 3): Promise<string> {
  try {
    return await browser.tabs.captureVisibleTab(windowId, { format: "png" });
  } catch (error) {
    if (tries <= 1 || !String(error).includes("MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND")) throw error;
    await new Promise((resolve) => setTimeout(resolve, QUOTA_WAIT_MS));
    return shoot(windowId, tries - 1);
  }
}

/**
 * A screenshot of the tab that asked, and of no other: captureVisibleTab takes whichever tab shows in the window, so
 * a tab that is switched away from (a save that scrolls takes seconds, #35) gets none instead of someone else's.
 */
async function captureTab(tabId: number, windowId: number): Promise<ImageBitmap> {
  const showing = async () => {
    const tab = await browser.tabs.get(tabId);
    return tab.active && tab.windowId === windowId ? { site: tab.url ? new URL(tab.url).origin : "" } : null;
  };
  const before = await showing();
  if (!before) throw new Error("the tab is not showing");
  const dataUrl = await shoot(windowId);
  const after = await showing();
  if (!after || after.site !== before.site) throw new Error("the tab was switched while it was captured");
  return createImageBitmap(await (await fetch(dataUrl)).blob());
}

/**
 * A reference's image and thumbnail (plan §7.11). No permission check first: after the wake key
 * Chrome grants activeTab, which is enough for captureVisibleTab (S6), even without `<all_urls>`.
 */
async function referenceShots(tabId: number, windowId: number, rect: Rect, viewport: { width: number; height: number }, marks?: Rect[]): Promise<{ image: string | null; thumb: string | null }> {
  try {
    const bitmap = await captureTab(tabId, windowId);
    const highlight = marks ? { rects: marks, kind: "ref" as const } : undefined;
    return { image: await cropToPng(bitmap, rect, viewport, 1600, highlight), thumb: await cropToPng(bitmap, rect, viewport, 320, highlight) };
  } catch (error) {
    console.warn("[pek] reference screenshot failed, saving it without", error);
    return { image: null, thumb: null };
  }
}

/**
 * The pictures of a reference with several (#35), between `stageShots` and the save right after it: memory is enough,
 * the messages keep the service worker awake. Only the newest save's are kept.
 */
interface Staged {
  tabId: number;
  /** The save they belong to, and the document it came from: never anyone else's, in the same tab or not. */
  save: string;
  document: string | undefined;
  at: number;
  pictures: Map<number, { png: Blob; small: ImageBitmap }>;
}
let staged: Staged | null = null;
const STAGED_MS = 30_000;
/** One picture: as wide as a lone reference's, or smaller until it fits (six go in one body of 20 MB). */
const ITEM_WIDTHS = [1600, 1200, 900, 600] as const;
const ITEM_BYTES = 1_800_000;
const SMALL_WIDTH = 480;
/** The card: the proportions of a thumbnail in the library. */
const MOSAIC = { width: 320, height: 240, gap: 4 } as const;
/** What one save may weigh as base64, of the daemon's 20 MB. */
const SAVE_BUDGET = 17_000_000;

async function stageRound(tabId: number, windowId: number, save: string, document: string | undefined, shots: readonly { index: number; rect: Rect }[], viewport: { width: number; height: number }): Promise<number[]> {
  const same = staged && staged.tabId === tabId && staged.save === save && staged.document === document && Date.now() - staged.at <= STAGED_MS;
  const round: Staged = same ? staged! : { tabId, save, document, at: Date.now(), pictures: new Map() };
  staged = round;
  const bitmap = await captureTab(tabId, windowId);
  const taken: number[] = [];
  for (const { index, rect } of shots) {
    const small = cropToCanvas(bitmap, rect, viewport, SMALL_WIDTH, undefined, undefined, 0); // no margin: the cell is small
    if (!small) continue;
    for (const width of ITEM_WIDTHS) {
      const png = await cropToCanvas(bitmap, rect, viewport, width)?.convertToBlob({ type: "image/png" });
      if (!png || (png.size > ITEM_BYTES && width !== ITEM_WIDTHS.at(-1))) continue;
      round.pictures.set(index, { png, small: small.transferToImageBitmap() });
      taken.push(index);
      break;
    }
  }
  round.at = Date.now();
  return taken;
}

/** What was staged for this save, once. */
function takeStaged(tabId: number, save: string | undefined, document: string | undefined): Staged["pictures"] {
  const round = staged;
  staged = null;
  return round && round.tabId === tabId && round.save === save && round.document === document && Date.now() - round.at <= STAGED_MS ? round.pictures : new Map();
}

/** The card of a reference with several pictures: the first large, the next two beside it, «+2» for the rest. */
async function mosaicPng(pictures: readonly ImageBitmap[], total: number): Promise<string | null> {
  if (pictures.length === 0) return null;
  const { cells } = mosaic(pictures.length, MOSAIC.width, MOSAIC.height, MOSAIC.gap);
  const canvas = new OffscreenCanvas(MOSAIC.width, MOSAIC.height);
  const context = canvas.getContext("2d");
  if (!context) return null;
  for (const [i, cell] of cells.entries()) {
    const picture = pictures[i];
    if (!picture) continue;
    const from = coverSource(picture, cell);
    context.drawImage(picture, from.x, from.y, from.width, from.height, cell.x, cell.y, cell.width, cell.height);
  }
  const rest = total - cells.length;
  const last = cells.at(-1);
  if (rest > 0 && last && cells.length > 1) {
    context.fillStyle = "rgb(10 12 16 / 0.62)";
    context.fillRect(last.x, last.y, last.width, last.height);
    context.fillStyle = "white";
    context.font = "600 22px system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(`+${rest}`, last.x + last.width / 2, last.y + last.height / 2);
  }
  return toBase64(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
}

/** captureVisibleTab → crop with OffscreenCanvas → PNG base64. Null without the optional permission. */
async function screenshot(tabId: number, windowId: number, rect: Rect, viewport: { width: number; height: number }, maxWidth?: number, marks?: Rect[], frames?: Frame[]): Promise<string | null> {
  if (!(await browser.permissions.contains({ origins: SCREENSHOT_ORIGINS }))) return null;
  try {
    const bitmap = await captureTab(tabId, windowId);
    return await cropToPng(bitmap, rect, viewport, maxWidth, marks ? { rects: marks, kind: "pin" } : undefined, frames);
  } catch (error) {
    console.warn("[pek] screenshot failed, saving the pin without one", error);
    return null;
  }
}

// ---- «Gjør som dette» (plan §7.11) ----

/** Pin drafts open in localhost tabs: a capture elsewhere can attach to the newest. Mirrored in session storage. */
const DRAFTS_KEY = "pek:drafts";
async function draftTargets(): Promise<Record<string, { origin: string; at: number }>> {
  const stored = await browser.storage.session.get(DRAFTS_KEY);
  return (stored[DRAFTS_KEY] as Record<string, { origin: string; at: number }> | undefined) ?? {};
}

/** Whether the overlay in `tabId` still has a pin draft open (it may have navigated or reloaded since). */
async function stillDrafting(tabId: number): Promise<boolean> {
  const answer = browser.tabs.sendMessage(tabId, { type: "pek:has-draft" }).catch(() => false);
  const timeout = new Promise<false>((resolve) => setTimeout(() => resolve(false), 400));
  return (await Promise.race([answer, timeout])) === true;
}

/** The references on the draft in `tabId`, or null when it has none open. */
async function draftRefs(tabId: number): Promise<string[] | null> {
  const answer = browser.tabs.sendMessage(tabId, { type: "pek:draft-refs" }).catch(() => null);
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 400));
  const ids = await Promise.race([answer, timeout]);
  return Array.isArray(ids) ? (ids as string[]) : null;
}

type TabTarget =
  | { kind: "draft"; tabId: number; origin: string; attached: string[] }
  | { kind: "pins"; tabId: number; origin: string; ids: string[]; numbers: number[]; attached: string[] };

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

/** What the overlay in `tabId` (a dev page) has for the library (#31): its draft, or the pins picked in its list. */
async function ownTarget(tabId: number, origin: string): Promise<TabTarget | null> {
  const answer = browser.tabs.sendMessage(tabId, { type: "pek:library-target" }).catch(() => null);
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 400));
  const data = (await Promise.race([answer, timeout])) as { kind?: unknown; refs?: unknown; ids?: unknown; numbers?: unknown; attached?: unknown } | null;
  if (data?.kind === "draft" && strings(data.refs)) return { kind: "draft", tabId, origin, attached: data.refs };
  if (data?.kind === "pins" && strings(data.ids) && strings(data.attached) && Array.isArray(data.numbers) && data.numbers.every((n) => Number.isInteger(n))) {
    // Ids and numbers belong together, in the same order: cut alike.
    return { kind: "pins", tabId, origin, ids: data.ids.slice(0, LIMITS.sendMany), numbers: (data.numbers as number[]).slice(0, LIMITS.sendMany), attached: data.attached };
  }
  return null;
}

/** For the library: what the panel's own tab has (a draft, or picked pins), else the newest draft anywhere. */
async function libraryTarget(tabId: number | undefined): Promise<TabTarget | null> {
  if (tabId !== undefined) {
    const tab = await browser.tabs.get(tabId).catch(() => null);
    const own = tab?.url && isDevUrl(tab.url) ? await ownTarget(tabId, new URL(tab.url).origin) : null;
    if (own) return own;
  }
  const newest = await newestDraft();
  if (!newest) return null;
  const attached = await draftRefs(newest.tabId);
  return attached ? { kind: "draft", ...newest, attached } : null;
}

/** A bank reference onto each of these pins (#31); a pin that has it already counts. `skipped`: those that were full. */
async function attachToPins(target: Extract<TabTarget, { kind: "pins" }>, bankIds: string[]): Promise<{ attached: string[]; skipped: number }> {
  const attached = new Set(target.attached);
  let skipped = 0;
  for (const bankId of bankIds) {
    if (attached.has(bankId)) continue;
    let all = true;
    for (const pinId of target.ids) {
      try {
        await daemon(`/pins/${encodeURIComponent(pinId)}/references`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ bankId }),
        });
      } catch (error) {
        if (!(error instanceof PekError) || error.code !== "too_many_references") throw error;
        all = false;
        skipped++;
      }
    }
    if (all) attached.add(bankId);
  }
  // The overlay shows the pins again, with their references.
  await browser.tabs.sendMessage(target.tabId, { type: "pek:pins-changed" }).catch(() => null);
  return { attached: [...attached], skipped };
}

async function newestDraft(): Promise<{ tabId: number; origin: string } | null> {
  const drafts = await draftTargets();
  const entries = Object.entries(drafts).sort((a, b) => b[1].at - a[1].at);
  let changed = false;
  let found: { tabId: number; origin: string } | null = null;
  for (const [tabId, draft] of entries) {
    if (await stillDrafting(Number(tabId))) {
      found = { tabId: Number(tabId), origin: draft.origin };
      break;
    }
    delete drafts[tabId];
    changed = true;
  }
  if (changed) await browser.storage.session.set({ [DRAFTS_KEY]: drafts });
  return found;
}

/**
 * A tab's latest filmstrip per box (#40 F: the pin box and a reference box can be open at once), waiting for its save
 * (two minutes at most). In session storage, so it survives the service worker going to sleep while the note is typed;
 * in memory if that is full.
 */
const filmstrips = new Map<string, { png: string; at: number }>();
const MOTION_BOXES: readonly MotionBox[] = ["pin", "ref"];
const stripKey = (tabId: number, box: MotionBox) => `pek:strip:${tabId}:${box}`;
/** From a page Pek does not trust: only the two boxes there are. */
const motionBox = (box: unknown): MotionBox => (box === "pin" ? "pin" : "ref");

async function keepFilmstrip(tabId: number, box: MotionBox, png: string): Promise<void> {
  const key = stripKey(tabId, box);
  const entry = { png, at: Date.now() };
  try {
    await browser.storage.session.set({ [key]: entry });
    filmstrips.delete(key);
  } catch {
    filmstrips.set(key, entry);
  }
}

async function takeFilmstrip(tabId: number, box: MotionBox): Promise<string | null> {
  const key = stripKey(tabId, box);
  const stored = (await browser.storage.session.get(key))[key] as { png: string; at: number } | undefined;
  const entry = stored ?? filmstrips.get(key);
  await browser.storage.session.remove(key);
  filmstrips.delete(key);
  return entry && Date.now() - entry.at < 120_000 ? entry.png : null;
}

/** One offscreen document; two tabs recording at once must not both create it. */
let offscreenReady: Promise<void> | null = null;
function ensureOffscreen(): Promise<void> {
  offscreenReady ??= (async () => {
    if (await browser.offscreen.hasDocument()) return;
    await browser.offscreen.createDocument({
      url: "/offscreen.html",
      reasons: ["USER_MEDIA"],
      justification: "Records a few frames of the element the user chose, for a reference's filmstrip.",
    });
  })().catch((error: unknown) => {
    offscreenReady = null;
    throw error;
  });
  return offscreenReady;
}

/**
 * One-time keys for the library page (B1): issued to our own scripts, claimed by one library
 * document. The same document may ask again (React's StrictMode runs effects twice in a dev build);
 * any other document, a reload included, may not. Unclaimed keys lapse after two minutes.
 */
const panelKeys = new Map<string, { at: number; document?: string }>();
function issueKey(): string {
  const now = Date.now();
  for (const [key, entry] of panelKeys) if (now - entry.at > (entry.document ? 86_400_000 : 120_000)) panelKeys.delete(key);
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const key = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  panelKeys.set(key, { at: now });
  return key;
}

function claimKey(key: string, sender: Browser.runtime.MessageSender): boolean {
  const entry = panelKeys.get(key);
  if (!entry) return false;
  const document = (sender as { documentId?: string }).documentId;
  if (entry.document) return entry.document === document;
  if (Date.now() - entry.at > 120_000) {
    panelKeys.delete(key);
    return false;
  }
  if (document) entry.document = document;
  else panelKeys.delete(key); // no document id (an older Chrome): strictly once
  return true;
}

/**
 * References a tab saved in the last two minutes: the only ones its «Angre» may delete (plan §7.11). In the session
 * store with the time of each save, not in memory: the service worker sleeps after ~30 s on another site, and a map
 * in memory then forgot them well inside the two minutes; and the age is checked at delete time (review 1.12).
 */
const UNDO_MS = 120_000;
function recentKey(tabId: number): string {
  return `pek:recent:${tabId}`;
}
async function rememberRecent(tabId: number, id: string): Promise<void> {
  const now = Date.now();
  const key = recentKey(tabId);
  const ids = ((await browser.storage.session.get(key))[key] ?? {}) as Record<string, number>;
  const kept = Object.fromEntries(Object.entries(ids).filter(([, at]) => typeof at === "number" && now - at <= UNDO_MS));
  await browser.storage.session.set({ [key]: { ...kept, [id]: now } });
}
/** Whether this tab saved `id` in the last two minutes. */
async function isRecent(tabId: number, id: string): Promise<boolean> {
  const key = recentKey(tabId);
  const at = (((await browser.storage.session.get(key))[key] ?? {}) as Record<string, number>)[id];
  return typeof at === "number" && Date.now() - at <= UNDO_MS;
}
/** After the delete went through: a daemon that was down meanwhile leaves «Angre» possible again. */
async function forgetRecent(tabId: number, id: string): Promise<void> {
  const key = recentKey(tabId);
  const ids = ((await browser.storage.session.get(key))[key] ?? {}) as Record<string, number>;
  delete ids[id];
  await browser.storage.session.set({ [key]: ids });
}

/** «N nye» (#31): the pins made in Pek-modus in a tab, newest last. More than a session can take is plenty. */
const FRESH_MAX = 50;
function freshKey(tabId: number): string {
  return `pek:fresh:${tabId}`;
}

/** An older daemon (started before an update) that lacks what this needs: «Daemonen er eldre enn extensionen». */
async function needProtocol(protocol: number, what: string): Promise<void> {
  const health = await daemon<{ protocol?: number }>("/health");
  if ((health.protocol ?? 1) < protocol) throw new PekError("old_daemon", `the daemon predates ${what}`);
}

/** "example.com": for captions, without port or www. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** A reference as the library shows it, with its thumbnail. */
async function libraryItem(ref: BankReference): Promise<LibraryItem> {
  return {
    id: ref.id,
    kind: ref.kind,
    host: hostOf(ref.url),
    url: ref.url,
    ...(ref.typography ? { typography: ref.typography } : {}),
    ...(ref.note ? { note: ref.note } : {}),
    ...(ref.description ? { description: ref.description } : {}),
    tags: [...new Set([...ref.tags, ...ref.agentTags])],
    keep: ref.keep,
    expiresAt: referenceExpiresAt(ref),
    capturedAt: ref.capturedAt,
    thumb: ref.hasThumb ? await daemonPng(`/refs/${encodeURIComponent(ref.id)}/image?variant=thumb`) : null,
    pictures: (ref.items?.length ?? 0) + 1,
  };
}

async function chipOf(ref: BankReference, thumb?: string | null): Promise<ReferenceChip> {
  return {
    id: ref.id,
    host: hostOf(ref.url),
    ...(ref.note ? { note: ref.note } : {}),
    thumb: thumb !== undefined ? thumb : ref.hasThumb ? await daemonPng(`/refs/${encodeURIComponent(ref.id)}/image?variant=thumb`) : null,
    ...(ref.items?.length ? { pictures: ref.items.length + 1 } : {}),
  };
}

/** Load the capture UI in a tab that is not a dev page (from the wake key or the idle listener). */
async function injectCapture(tabId: number, arm: boolean): Promise<void> {
  await browser.scripting.executeScript({ target: { tabId }, files: ["/content-scripts/ref-capture.js"] as never[] });
  if (arm) await browser.tabs.sendMessage(tabId, { type: "pek:arm-capture" }).catch(() => {});
}

/**
 * Where the wake key or the icon was used, per tab (#40): Chrome lets Pek record a tab (tabCapture) only after that,
 * and only while it stays on that origin. In the session store, so a sleeping service worker does not forget it.
 */
function invokedKey(tabId: number): string {
  return `pek:invoked:${tabId}`;
}

/**
 * The address of the tab the wake key or the icon was used in. Chrome gives it with the tab (activeTab); if it did
 * not, the page is asked, which activeTab allows too. Empty where Pek cannot run.
 */
async function invokedUrl(tab: Browser.tabs.Tab & { id: number }): Promise<string> {
  if (tab.url) return tab.url;
  try {
    const [frame] = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: () => location.href });
    return typeof frame?.result === "string" ? frame.result : "";
  } catch {
    return "";
  }
}

/** Whether a box (pin or reference) is open in the tab: then the wake key and the icon only let Pek record (#40). */
async function boxOpen(tabId: number): Promise<boolean> {
  const answer = browser.tabs.sendMessage(tabId, { type: BOX_OPEN_MESSAGE }).catch(() => false);
  const timeout = new Promise<false>((resolve) => setTimeout(() => resolve(false), 400));
  return (await Promise.race([answer, timeout])) === true;
}

/** The overlay's content scripts in one dev tab that does not have them (opened before an install, a dead script). */
async function injectOverlay(tabId: number): Promise<void> {
  for (const script of browser.runtime.getManifest().content_scripts ?? []) {
    if (!script.js?.length) continue;
    const world = (script as { world?: "MAIN" | "ISOLATED" }).world ?? "ISOLATED";
    // The manifest's own content script paths; WXT types `files` as its known public paths.
    await browser.scripting.executeScript({ target: { tabId }, files: script.js as never[], world });
  }
}

/** A page Pek cannot run on (chrome://, the Web Store, a PDF): the icon says so for a moment, instead of nothing. */
async function cannotRunHere(tabId: number): Promise<void> {
  await browser.action.setBadgeText({ tabId, text: "×" }).catch(() => {});
  await browser.action.setTitle({ tabId, title: "Pek kan ikke kjøre på denne siden (chrome://, Chrome Web Store og PDF-er er stengt for utvidelser)" }).catch(() => {});
  setTimeout(() => {
    void browser.action.setBadgeText({ tabId, text: "" }).catch(() => {});
    void browser.commands.getAll().then((commands) => browser.action.setTitle({ tabId, title: actionTitle(wakeShortcut(commands)) })).catch(() => {});
  }, 4000);
}

/**
 * The wake key and the toolbar icon (#30, #40), one way for both: Pek-modus in this tab, on or off. With a box open,
 * only the permission to record is given (the mode is left as it is, and nothing under the box changes). Not set up
 * yet: the settings, where the token goes. A page Pek cannot run on: the icon says so.
 */
async function invoke(tab: Browser.tabs.Tab | undefined): Promise<void> {
  if (tab?.id === undefined || tab.incognito) return;
  const tabId = tab.id;
  if (!(await settings()).token) {
    await browser.runtime.openOptionsPage();
    return;
  }
  const url = await invokedUrl({ ...tab, id: tabId });
  const given = invocation(url);
  if (given) await browser.storage.session.set({ [invokedKey(tabId)]: given });
  if (await boxOpen(tabId)) {
    await browser.tabs.sendMessage(tabId, { type: INVOKED_MESSAGE }).catch(() => {});
    return;
  }
  if (isDevUrl(url)) {
    // Your own page: Pek-modus for pins (plan §7.12). ⌥⇧ still captures a reference there.
    const toggled = await browser.tabs.sendMessage(tabId, { type: MODE_MESSAGE }).then(
      () => true,
      () => false,
    );
    if (toggled) return;
    // No overlay to answer (a tab from before an install, or an orphaned script): put it there, then toggle.
    try {
      await injectOverlay(tabId);
      await browser.tabs.sendMessage(tabId, { type: MODE_MESSAGE });
    } catch (error) {
      console.warn("[pek] could not start Pek-modus in this tab", error);
      await cannotRunHere(tabId);
    }
    return;
  }
  try {
    await injectCapture(tabId, true);
  } catch (error) {
    console.warn("[pek] cannot capture in this tab (chrome:// pages, the Web Store and PDFs are closed to extensions)", error);
    await cannotRunHere(tabId);
  }
}

/** The toolbar icon's title names the wake key Chrome has now (#40); it can be changed at chrome://extensions/shortcuts. */
async function titleIcon(): Promise<void> {
  const shortcut = wakeShortcut(await browser.commands.getAll());
  await browser.action.setTitle({ title: actionTitle(shortcut) }).catch(() => {});
}

/** «Fanget her» per tab (#40): what it saved, on which page. Lost with the tab, kept over a reload. */
function capturedKey(tabId: number): string {
  return `pek:captured:${tabId}`;
}
const CAPTURED_MAX = 20;
/** A line for «Fanget her» from a page Pek does not trust: only the shape it should have, cut to size. */
function cleanCaptured(item: CapturedItem): CapturedItem | null {
  if (!item || typeof item.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(item.id) || typeof item.at !== "number") return null;
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
  const tags = Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === "string").slice(0, LIMITS.refTags).map((tag) => tag.slice(0, 40)) : [];
  return { id: item.id, label: text(item.label, 200), note: text(item.note, LIMITS.refNote), tags, at: item.at };
}

/** Which pin a tab should open once its page has loaded (the pin list, #30). */
function openKey(tabId: number): string {
  return `pek:open:${tabId}`;
}

const LISTENER_ID = "pek-ref-listener";

/**
 * «Fang på alle sider» (off by default): a tiny listener on every page that does nothing until ⌥⇧.
 * Registered only with the setting on and `<all_urls>` granted; «aldri her» goes in excludeMatches.
 */
let listenerSync: Promise<void> = Promise.resolve();
/** One at a time: install, startup, a settings change and a permission change can all fire together. */
function syncListener(): Promise<void> {
  listenerSync = listenerSync.then(applyListener).catch((error: unknown) => console.warn("[pek] could not update the capture listener", error));
  return listenerSync;
}

async function applyListener(): Promise<void> {
  const stored = await browser.storage.local.get(REF_SETTINGS_KEY);
  const refSettings = normalizeRefSettings(stored[REF_SETTINGS_KEY]);
  const granted = await browser.permissions.contains({ origins: SCREENSHOT_ORIGINS });
  const registered = (await browser.scripting.getRegisteredContentScripts({ ids: [LISTENER_ID] })).length > 0;
  if (!refSettings.allSites || !granted) {
    if (registered) await browser.scripting.unregisterContentScripts({ ids: [LISTENER_ID] });
    return;
  }
  const script = {
    id: LISTENER_ID,
    matches: ["<all_urls>"],
    excludeMatches: listenerExcludes(refSettings),
    js: ["/content-scripts/ref-listener.js"],
    runAt: "document_start" as const,
    persistAcrossSessions: true,
  };
  if (registered) await browser.scripting.updateContentScripts([script]);
  else await browser.scripting.registerContentScripts([script]);
}

/** The screenshot for a pin, from the tab that asks; null without the permission, or without a crop. */
async function pinShot(crop: PinCrop | null, sender: Browser.runtime.MessageSender): Promise<{ png: string | null; missing?: ShotMissing }> {
  const { id: tabId, windowId } = sender.tab ?? {};
  if (!crop || tabId === undefined || windowId === undefined) return { png: null };
  // Said in the save toast (#40): without the permission, or when Chrome would not take it.
  if (!(await browser.permissions.contains({ origins: SCREENSHOT_ORIGINS }))) return { png: null, missing: "off" };
  const png = await screenshot(tabId, windowId, crop.rect, crop.viewport, crop.maxWidth, crop.marks ? cleanMarks(crop.marks) : undefined, crop.frames ? cleanFrames(crop.frames) : undefined);
  return png ? { png } : { png: null, missing: "failed" };
}

type Handler<K extends RequestType> = (
  request: Extract<Message, { type: K }>,
  sender: Browser.runtime.MessageSender,
) => Promise<RequestMap[K]["response"]>;

const handlers: { [K in RequestType]: Handler<K> } = {
  health: () => daemon("/health"),
  resolve: ({ origin }) => daemon(`/resolve?origin=${encodeURIComponent(origin)}`),
  listPins: ({ repo }) => daemon<Pin[]>(`/pins?repo=${encodeURIComponent(repo)}`),
  createPin: async ({ draft, crop, filmstrip }, sender) => {
    // Area and whole-page pins need protocol 3: an older daemon would drop their new fields without a word.
    if (draft.target.kind !== "element" || draft.references.length > 0) {
      const health = await daemon<{ protocol?: number }>("/health");
      if ((health.protocol ?? 1) < 3) throw new PekError("old_daemon", "the daemon predates area pins");
      // References need protocol 5: an older daemon would reject them as invalid.
      if (draft.references.length > 0 && (health.protocol ?? 1) < 5) throw new PekError("old_daemon", "the daemon predates references");
      // Selected text needs protocol 6 (plan §7.12): an older daemon rejects the new kind.
      if (draft.target.kind === "text" && (health.protocol ?? 1) < 6) throw new PekError("old_daemon", "the daemon predates text pins");
    }
    // Protocol 9 (#35): an older daemon would drop the other elements without a word.
    if (draft.moreElements?.length) await needProtocol(9, "several elements in one pin");
    // Protocol 10 (#40 F): an older daemon would drop the motion without a word.
    if (filmstrip) await needProtocol(10, "motion on a pin");
    const tabId = sender.tab?.id;
    const motion = filmstrip && tabId !== undefined ? await takeFilmstrip(tabId, "pin") : null;
    const { png, missing } = await pinShot(crop, sender);
    const pin = await daemon<Pin>("/pins", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...draft, ...(png ? { screenshotPngBase64: png } : {}), ...(motion ? { filmstripPngBase64: motion } : {}) }),
    });
    // Asked for and not there (#40): over two minutes old, or more than the daemon takes. Said in the toast.
    const lost = filmstrip && !pin.lazy.hasFilmstrip;
    return { ...pin, ...(missing ? { shotMissing: missing } : {}), ...(lost ? { filmstripLost: true as const } : {}) };
  },
  updatePinElements: async ({ id, moreElements, crop }, sender) => {
    await needProtocol(9, "several elements in one pin");
    const { png } = await pinShot(crop, sender);
    return daemon<Pin>(`/pins/${encodeURIComponent(id)}/elements`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ moreElements, ...(png ? { screenshotPngBase64: png } : {}) }),
    });
  },
  listSessions: ({ repo }) => daemon(`/sessions?repo=${encodeURIComponent(repo)}`),
  sendPin: ({ id, send }) =>
    daemon(`/pins/${encodeURIComponent(id)}/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(send),
    }),
  replyToPin: ({ id, text }) =>
    daemon<Pin>(`/pins/${encodeURIComponent(id)}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ from: "user", text }),
    }),
  sendPins: async ({ ids, send }) => {
    // Protocol 8: an older daemon has no /pins/send (it would take «send» for a pin id and answer 404).
    await needProtocol(8, "sending several pins at once");
    return daemon(`/pins/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids, send }),
    });
  },
  freshPins: async (request, sender) => {
    const tabId = sender.tab?.id;
    if (tabId === undefined) return [];
    const key = freshKey(tabId);
    const ids = ((await browser.storage.session.get(key))[key] ?? []) as string[];
    if (request.op === "get") return ids;
    const next = [...ids.filter((id) => id !== request.id), request.id].slice(-FRESH_MAX);
    await browser.storage.session.set({ [key]: next });
    return next;
  },
  editPinComment: async ({ id, comment }) => {
    // Protocol 7: an older daemon would drop `comment` without a word, and the edit would seem to have worked.
    await needProtocol(7, "changing a comment");
    return daemon<Pin>(`/pins/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ comment }),
    });
  },
  setPinStatus: ({ id, status }) =>
    daemon<Pin>(`/pins/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    }),
  reopenPin: async ({ id, to }) => {
    // Protocol 10 (#40): an older daemon would drop `reopen` and answer with the pin as it was.
    await needProtocol(10, "reopening a pin");
    return daemon<Pin>(`/pins/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reopen: to }),
    });
  },
  undoPin: async ({ id }, sender) => {
    await needProtocol(10, "undoing a saved pin");
    await daemon<{ deleted: string }>(`/pins/${encodeURIComponent(id)}`, { method: "DELETE" });
    // No longer one of the tab's new pins («Send N nye»).
    const tabId = sender.tab?.id;
    if (tabId !== undefined) {
      const key = freshKey(tabId);
      const ids = ((await browser.storage.session.get(key))[key] ?? []) as string[];
      if (ids.includes(id)) await browser.storage.session.set({ [key]: ids.filter((fresh) => fresh !== id) });
    }
    return null;
  },
  editText: ({ edit }) =>
    daemon("/text-edits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(edit) }),
  undoTextEdit: ({ id }) => daemon(`/text-edits/${encodeURIComponent(id)}/undo`, { method: "POST" }),
  openOptions: async () => {
    await browser.runtime.openOptionsPage();
    return null;
  },
  // The pin list on the rail (#30): which pin to open when the page it is on has loaded in this tab. Per tab, in the
  // session store (the service worker may sleep during the navigation), and taken once.
  openAfterLoad: async ({ id }, sender) => {
    const tabId = sender.tab?.id;
    if (tabId === undefined || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new PekError("not_allowed", "a pin id, from a tab");
    await browser.storage.session.set({ [openKey(tabId)]: { id, at: Date.now() } });
    return null;
  },
  takeOpenAfterLoad: async (_request, sender) => {
    const tabId = sender.tab?.id;
    if (tabId === undefined) return null;
    const key = openKey(tabId);
    const stored = (await browser.storage.session.get(key))[key] as { id?: unknown; at?: unknown } | undefined;
    if (stored) await browser.storage.session.remove(key);
    return stored && typeof stored.id === "string" && typeof stored.at === "number" && Date.now() - stored.at < 30_000 ? stored.id : null;
  },

  recordFilmstrip: async ({ rect, viewport, box }, sender) => {
    const tab = sender.tab;
    if (!tab || tab.id === undefined || tab.incognito) throw new PekError("not_allowed", "a normal tab only");
    const tabId = tab.id;
    const attempt = async () => {
      let streamId: string;
      try {
        // Chrome allows this only after the user invoked Pek in the tab (wake key, toolbar icon), S10a.
        streamId = await browser.tabCapture.getMediaStreamId({ targetTabId: tabId });
      } catch (error) {
        // What background thought was given is gone (another origin since, a restart): the box asks for the key again.
        await browser.storage.session.remove(invokedKey(tabId));
        throw new PekError("not_invoked", error instanceof Error ? error.message : String(error));
      }
      await ensureOffscreen();
      return (await browser.runtime.sendMessage({ type: "pek:record-filmstrip", streamId, rect, viewport })) as
        | { ok: true; png: string; frames: number }
        | { ok: false; message: string }
        | undefined;
    };
    let result = await attempt();
    if (!result?.ok) {
      // Right after another recording in the tab (a reference box over a pin box, #40 F), Chrome may not have let go of
      // the last stream yet and the new one fails to start (seen 18.12 with Chrome 159): once more, with a fresh id.
      console.warn(`Pek: recording failed, trying once more: ${result?.message ?? "no answer"}`);
      await new Promise((resolve) => setTimeout(resolve, RECORD_RETRY_MS));
      result = await attempt();
    }
    if (!result?.ok) throw new PekError("unknown", result?.message ?? "the recording failed");
    await keepFilmstrip(tab.id, motionBox(box), result.png);
    return { frames: result.frames };
  },
  canRecord: async ({ verify }, sender) => {
    const tabId = sender.tab?.id;
    if (tabId === undefined || sender.tab?.incognito) return { ok: false };
    const key = invokedKey(tabId);
    if (!invokedHere((await browser.storage.session.get(key))[key], sender.url ?? "")) return { ok: false };
    if (!verify) return { ok: true };
    try {
      // Before the countdown, so a «no» from Chrome comes at once. The id is never used: it lapses by itself, and the
      // recording asks for its own (both in one e2e run, #40).
      await browser.tabCapture.getMediaStreamId({ targetTabId: tabId });
      return { ok: true };
    } catch {
      await browser.storage.session.remove(key);
      return { ok: false };
    }
  },
  wakeShortcut: async () => ({ shortcut: wakeShortcut(await browser.commands.getAll()) }),
  capturedHere: async (request, sender) => {
    const tabId = sender.tab?.id;
    const page = addressOnly(sender.url ?? "");
    if (tabId === undefined || !page) return [];
    const key = capturedKey(tabId);
    const stored = ((await browser.storage.session.get(key))[key] ?? {}) as { page?: string; items?: CapturedItem[] };
    // Only this page's: another page in the same tab starts its own list.
    let items = stored.page === page && Array.isArray(stored.items) ? stored.items : [];
    if (request.op === "get") return items;
    if (request.op === "add") {
      const item = cleanCaptured(request.item);
      if (item) items = [item, ...items.filter((known) => known.id !== item.id)].slice(0, CAPTURED_MAX);
    } else items = items.filter((known) => known.id !== request.id);
    await browser.storage.session.set({ [key]: { page, items } });
    return items;
  },
  stageShots: async ({ save, shots, viewport }, sender) => {
    const tab = sender.tab;
    if (!tab || tab.id === undefined || tab.windowId === undefined || tab.incognito) throw new PekError("not_allowed", "references are captured from a normal tab");
    // From a page Pek does not trust: indexes of a reference's pictures, and finite boxes.
    const wanted = (Array.isArray(shots) ? shots : []).slice(0, LIMITS.refPictures).flatMap(({ index, rect }) => {
      const [box] = cleanMarks([rect]);
      return box && Number.isInteger(index) && index >= 0 && index < LIMITS.refPictures ? [{ index, rect: box }] : [];
    });
    if (wanted.length === 0 || typeof save !== "string" || save.length === 0 || save.length > 64) return { taken: [] };
    try {
      return { taken: await stageRound(tab.id, tab.windowId, save, sender.documentId, wanted, viewport) };
    } catch (error) {
      console.warn("[pek] reference screenshot failed, saving it without", error);
      return { taken: [] };
    }
  },
  saveReference: async ({ capture, note, tags, crop, attach, filmstrip, items, save }, sender) => {
    const tab = sender.tab;
    if (!tab || tab.id === undefined || tab.incognito) throw new PekError("not_allowed", "references are captured from a normal tab");
    if (capture.kind === "text") {
      // A text reference needs protocol 6 (plan §7.12): an older daemon rejects the kind as invalid.
      const health = await daemon<{ protocol?: number }>("/health");
      if ((health.protocol ?? 1) < 6) throw new PekError("old_daemon", "the daemon predates text references");
    }
    const several = Array.isArray(items) && items.length > 0 ? items.slice(0, LIMITS.refPictures - 1) : null;
    const pictures = several ? takeStaged(tab.id, save, sender.documentId) : null;
    // Protocol 9 (#35): an older daemon would drop the other pictures without a word.
    if (several) await needProtocol(9, "several pictures in one reference");
    const shots = pictures
      ? {
          image: pictures.has(0) ? toBase64(await pictures.get(0)!.png.arrayBuffer()) : null,
          thumb: await mosaicPng([...pictures].sort(([a], [b]) => a - b).map(([, picture]) => picture.small), several!.length + 1),
        }
      : tab.windowId !== undefined
        ? await referenceShots(tab.id, tab.windowId, crop.rect, crop.viewport, crop.marks ? cleanMarks(crop.marks) : undefined)
        : { image: null, thumb: null };
    // The address is the tab's, as Chrome reports it, without query or fragment (tokens live there).
    const url = addressOnly(sender.url ?? tab.url ?? capture.url).slice(0, 4096);
    const motion = filmstrip ? await takeFilmstrip(tab.id, "ref") : null;
    // Six pictures in one body of 20 MB: what does not fit is left out, from the last.
    let left = SAVE_BUDGET - (shots.image?.length ?? 0) - (shots.thumb?.length ?? 0) - (motion?.length ?? 0);
    const extra: Record<string, unknown>[] = [];
    for (const [i, item] of (several ?? []).entries()) {
      const blob = pictures?.get(i + 1)?.png;
      const image = blob && blob.size * 1.34 < left ? toBase64(await blob.arrayBuffer()) : null;
      left -= image?.length ?? 0;
      extra.push({ ...item, ...(image ? { imagePngBase64: image } : {}) });
    }
    const ref = await daemon<BankReference>("/refs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...capture,
        url,
        ...(note ? { note } : {}),
        tags,
        ...(shots.image ? { imagePngBase64: shots.image } : {}),
        ...(shots.thumb ? { thumbPngBase64: shots.thumb } : {}),
        ...(motion ? { filmstripPngBase64: motion } : {}),
        ...(extra.length ? { items: extra } : {}),
        // Where: a dev page (your own) or another site (where the page could have typed the note).
        capturedOn: senderKind(sender) === "dev" ? "dev" : "other",
      }),
    });
    await rememberRecent(tab.id, ref.id);
    let attachedTo: string | null = null;
    let attachFull = false;
    if (attach) {
      const target = await newestDraft();
      if (target) {
        const chip = await chipOf(ref, shots.thumb ? `data:image/png;base64,${shots.thumb}` : null);
        const delivered = await browser.tabs.sendMessage(target.tabId, { type: "pek:attach-reference", chip }).catch(() => false);
        if (delivered === true) attachedTo = target.origin;
        else if (delivered === "full") attachFull = true;
      }
    }
    return { ref, attachedTo, ...(attachFull ? { attachFull } : {}), ...(filmstrip && !motion ? { filmstripLost: true } : {}) };
  },
  deleteReference: async ({ id }, sender) => {
    // A page's «Angre» may only delete what that tab just saved; the panel and settings may delete anything.
    const tabId = sender.tab?.id;
    const fromPage = senderKind(sender) !== "extension";
    if (fromPage && (tabId === undefined || !(await isRecent(tabId, id)))) throw new PekError("not_allowed", "only a reference this tab saved in the last two minutes");
    await daemon(`/refs/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (fromPage && tabId !== undefined) await forgetRecent(tabId, id);
    return null;
  },
  recentReferences: async ({ limit }) => {
    const refs = await daemon<BankReference[]>(`/refs?state=saved&limit=${Math.min(Math.max(1, limit), 24)}`);
    return Promise.all(refs.map((ref) => chipOf(ref)));
  },
  referenceChip: async ({ id }) => chipOf(await daemon<BankReference>(`/refs/${encodeURIComponent(id)}`)),
  setDraftTarget: async ({ open }, sender) => {
    const tabId = sender.tab?.id;
    if (tabId === undefined || !sender.url) return null;
    const drafts = await draftTargets();
    if (open) drafts[String(tabId)] = { origin: new URL(sender.url).origin, at: Date.now() };
    else delete drafts[String(tabId)];
    await browser.storage.session.set({ [DRAFTS_KEY]: drafts });
    return null;
  },
  draftTarget: async (): Promise<DraftTarget | null> => {
    const target = await newestDraft();
    // Only the origin: the draft's label (component names) is the dev page's business.
    return target ? { origin: target.origin } : null;
  },
  issuePanelKey: async () => ({ key: issueKey() }),
  claimPanelKey: async ({ key }, sender) => ({ ok: claimKey(key, sender) }),
  wakeCapture: async (_request, sender) => {
    // Asked again here: a tab opened while «Fang på alle sider» was on still has the listener after it is switched off.
    const tab = sender.tab;
    const url = sender.url ?? tab?.url ?? "";
    const stored = await browser.storage.local.get(REF_SETTINGS_KEY);
    const refSettings = normalizeRefSettings(stored[REF_SETTINGS_KEY]);
    const allowed =
      tab?.id !== undefined &&
      !tab.incognito &&
      refSettings.allSites &&
      !isDevUrl(url) &&
      !isNeverHere(refSettings, url) &&
      (await browser.permissions.contains({ origins: SCREENSHOT_ORIGINS }));
    if (!allowed || tab?.id === undefined) throw new PekError("not_allowed", "capture on all sites is off here");
    await injectCapture(tab.id, false);
    return null;
  },

  libraryReferences: async ({ q, tag, limit }) => {
    const query = new URLSearchParams({ state: "saved" });
    if (q?.trim()) query.set("q", q.trim().slice(0, 200));
    if (tag) query.set("tag", tag.slice(0, 30));
    const refs = await daemon<BankReference[]>(`/refs?${query}`);
    const shown = refs.slice(0, Math.min(Math.max(1, limit), 200));
    const tagCounts = new Map<string, number>();
    for (const ref of refs) for (const t of [...ref.tags, ...ref.agentTags]) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    const items = await Promise.all(shown.map(libraryItem));
    const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t]) => t);
    return { items, total: refs.length, tags };
  },
  escInLibrary: async (_request, sender) => {
    // Only the library panel's own frame asks (EXTENSION_ONLY); the tab's top frame is where Pek's layers are.
    if (sender.tab?.id !== undefined) await browser.tabs.sendMessage(sender.tab.id, { type: ESC_MESSAGE }, { frameId: 0 }).catch(() => {});
    return null;
  },
  updateReference: async ({ id, keep, note, tags }) => {
    // Only what was changed: the note and tags from the library's own field (#40), or «behold».
    const update = { ...(keep === undefined ? {} : { keep }), ...(note === undefined ? {} : { note }), ...(tags === undefined ? {} : { tags }) };
    await daemon(`/refs/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(update) });
    return null;
  },
  libraryDraft: async (_request, sender) => {
    const target = await libraryTarget(sender.tab?.id);
    const tab = sender.tab?.id !== undefined ? await browser.tabs.get(sender.tab.id).catch(() => null) : null;
    return {
      target: !target
        ? null
        : target.kind === "draft"
          ? { kind: "draft", origin: target.origin, attached: target.attached }
          : { kind: "pins", numbers: target.numbers, attached: target.attached },
      devTab: Boolean(tab?.url && isDevUrl(tab.url)),
    };
  },
  librarySuggestions: async () => {
    const refs = await daemon<BankReference[]>("/refs?state=suggested");
    return refs.map((ref): SuggestionItem => {
      // The poster's colours go into a style on the card: #rrggbb or nothing, whatever the file says (#32).
      const palette = (ref.poster?.palette ?? []).filter((color) => /^#[0-9a-f]{6}$/i.test(color)).slice(0, LIMITS.posterColors);
      return {
        id: ref.id,
        url: ref.url,
        host: hostOf(ref.url),
        why: ref.suggestedWhy ?? "",
        expiresAt: referenceExpiresAt(ref),
        ...(ref.poster?.title ? { title: ref.poster.title.slice(0, LIMITS.posterTitle) } : {}),
        ...(palette.length ? { palette } : {}),
        ...(ref.poster?.font ? { font: ref.poster.font.slice(0, LIMITS.posterFont) } : {}),
      };
    });
  },
  openPicks: ({ repo }) => daemon<Pick[]>(repo ? `/picks?repo=${encodeURIComponent(repo)}` : "/picks"),
  pickCandidates: async ({ id }) => {
    const pick = await daemon<Pick>(`/picks/${encodeURIComponent(id)}`);
    const refs = await Promise.all(pick.candidates.map((ref) => daemon<BankReference>(`/refs/${encodeURIComponent(ref)}`).catch(() => null)));
    return { pick, items: await Promise.all(refs.filter((ref): ref is BankReference => ref !== null).map(libraryItem)) };
  },
  answerPick: ({ id, picked }) =>
    daemon<Pick>(`/picks/${encodeURIComponent(id)}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ picked }) }),
  getTaste: () => daemon("/taste"),
  setTaste: ({ markdown }) => daemon("/taste", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ markdown }) }),
  toggleOnDraft: async ({ id }, sender) => {
    const target = await libraryTarget(sender.tab?.id);
    if (!target) throw new PekError("not_allowed", "no pin draft is open");
    if (target.kind === "pins") return attachToPins(target, [id]);
    const chip = await chipOf(await daemon<BankReference>(`/refs/${encodeURIComponent(id)}`));
    const attached = await browser.tabs.sendMessage(target.tabId, { type: "pek:toggle-reference", chip }).catch(() => null);
    if (!strings(attached)) throw new PekError("not_allowed", "the draft is gone");
    // Asked on, and not on: the draft was full (#40). Said, not left for the library to show nothing.
    if (!target.attached.includes(id) && !attached.includes(id)) throw new PekError("too_many_references", "the draft is full");
    return { attached, skipped: 0 };
  },
  attachMany: async ({ ids }, sender) => {
    const target = await libraryTarget(sender.tab?.id);
    if (!target) throw new PekError("not_allowed", "no pin draft is open");
    const wanted = [...new Set(ids)].slice(0, LIMITS.references);
    if (target.kind === "pins") return attachToPins(target, wanted);
    // The draft: only on, never off (a toggle would take off one that was there already).
    let attached = target.attached;
    for (const id of wanted) {
      if (attached.includes(id)) continue;
      if (attached.length >= LIMITS.references) break;
      const chip = await chipOf(await daemon<BankReference>(`/refs/${encodeURIComponent(id)}`));
      const next = await browser.tabs.sendMessage(target.tabId, { type: "pek:toggle-reference", chip }).catch(() => null);
      if (!strings(next)) throw new PekError("not_allowed", "the draft is gone");
      attached = next;
    }
    return { attached, skipped: wanted.filter((id) => !attached.includes(id)).length };
  },
  newPinWith: async ({ ids }, sender) => {
    const tabId = sender.tab?.id;
    const tab = tabId !== undefined ? await browser.tabs.get(tabId).catch(() => null) : null;
    if (tabId === undefined || !tab?.url || !isDevUrl(tab.url)) throw new PekError("not_allowed", "the library is not on a dev page");
    const chips = await Promise.all([...new Set(ids)].slice(0, LIMITS.references).map(async (id) => chipOf(await daemon<BankReference>(`/refs/${encodeURIComponent(id)}`))));
    const started = await browser.tabs.sendMessage(tabId, { type: "pek:new-pin-with", chips }).catch(() => false);
    if (started !== true) throw new PekError("not_allowed", "a draft is open there already");
    return null;
  },
  bulkReferences: async ({ ids, keep, addTag, removeTag, remove }) => {
    let done = 0;
    let skipped = 0;
    let failed = 0;
    // Each card on its own: one that is gone already (swept, deleted elsewhere) does not stop the rest.
    for (const id of [...new Set(ids)].slice(0, 200)) {
      const path = `/refs/${encodeURIComponent(id)}`;
      try {
        if (remove) {
          await daemon(path, { method: "DELETE" });
          done++;
          continue;
        }
        const patch: { keep?: boolean; tags?: string[]; agentTags?: string[] } = {};
        if (keep !== undefined) patch.keep = keep;
        if (addTag || removeTag) {
          const ref = await daemon<BankReference>(path);
          let tags = ref.tags.filter((t) => t !== removeTag);
          if (addTag && !tags.includes(addTag)) {
            if (tags.length >= LIMITS.refTags) skipped++;
            else tags = [...tags, addTag];
          }
          if (tags.length !== ref.tags.length || tags.some((t, i) => t !== ref.tags[i])) patch.tags = tags;
          // The library shows the agent's tags with yours: taken off, it goes from both.
          if (removeTag && ref.agentTags.includes(removeTag)) patch.agentTags = ref.agentTags.filter((t) => t !== removeTag);
        }
        if (Object.keys(patch).length) {
          await daemon(path, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
          done++;
        }
      } catch (error) {
        if (error instanceof PekError && ["daemon_down", "no_token", "bad_token"].includes(error.code)) throw error;
        failed++;
      }
    }
    return { done, skipped, failed };
  },
};

/** Only our own extension pages (the library panel, settings) may ask for these. */
const EXTENSION_ONLY: ReadonlySet<RequestType> = new Set<RequestType>([
  "escInLibrary",
  "libraryReferences",
  "updateReference",
  "libraryDraft",
  "toggleOnDraft",
  "attachMany",
  "newPinWith",
  "bulkReferences",
  "librarySuggestions",
  "pickCandidates",
  "answerPick",
  "getTaste",
  "setTaste",
  "claimPanelKey",
]);

/** Messages a page that is not a local dev page may send (its content scripts run in a page we don't trust). */
const FOREIGN_ALLOWED: ReadonlySet<RequestType> = new Set<RequestType>([
  "canRecord",
  "wakeShortcut",
  "capturedHere",
  "saveReference",
  "stageShots",
  "deleteReference",
  "draftTarget",
  "wakeCapture",
  "recordFilmstrip",
  "issuePanelKey",
]);

/** Who sent it: our own extension pages (panel, settings), a content script on a dev page, or one on any other page. */
function senderKind(sender: Browser.runtime.MessageSender): "extension" | "dev" | "foreign" {
  if (sender.id !== browser.runtime.id) return "foreign";
  const url = sender.url ?? "";
  if (url.startsWith(browser.runtime.getURL("/"))) return "extension";
  return isDevUrl(url) ? "dev" : "foreign";
}

async function handle(message: Message, sender: Browser.runtime.MessageSender): Promise<Result<unknown>> {
  const handler = handlers[message.type] as Handler<RequestType> | undefined;
  if (!handler) return { ok: false, error: "unknown", message: `unknown message ${String(message.type)}` };
  // The capture UI on other sites lives in pages we don't control: it may save a reference, nothing else.
  const kind = senderKind(sender);
  if ((kind === "foreign" && !FOREIGN_ALLOWED.has(message.type)) || (kind !== "extension" && EXTENSION_ONLY.has(message.type))) {
    return { ok: false, error: "not_allowed", message: `${message.type} is not allowed from this page` };
  }
  const withContact = (result: Result<unknown>): Result<unknown> => (contact === undefined ? result : { ...result, daemon: contact });
  try {
    return withContact({ ok: true, data: await handler(message as never, sender) });
  } catch (error) {
    if (error instanceof PekError) return withContact({ ok: false, error: error.code, message: error.message });
    return withContact({ ok: false, error: "unknown", message: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * Tabs that were open before install/update have no (or an orphaned) content script, and an
 * ⌥-click there downloads the link (plan §7.1). Inject into them right away.
 */
async function injectIntoOpenTabs(): Promise<void> {
  const manifest = browser.runtime.getManifest();
  const scripts = manifest.content_scripts ?? [];
  const tabs = await browser.tabs.query({ url: DEV_MATCHES });
  for (const tab of tabs) {
    if (tab.id === undefined || tab.discarded) continue;
    for (const script of scripts) {
      if (!script.js?.length) continue;
      const world = (script as { world?: "MAIN" | "ISOLATED" }).world ?? "ISOLATED";
      try {
        // The manifest's own content script paths; WXT types `files` as its known public paths.
        await browser.scripting.executeScript({ target: { tabId: tab.id }, files: script.js as never[], world });
      } catch (error) {
        console.warn(`[pek] could not inject into tab ${tab.id}`, error);
      }
    }
  }
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: Message, sender, sendResponse) => {
    void handle(message, sender).then(sendResponse);
    return true; // async response
  });
  browser.runtime.onInstalled.addListener((details) => {
    void injectIntoOpenTabs();
    void syncListener();
    void titleIcon();
    // A new install: the settings first (the token): the toolbar icon only turns on Pek-modus.
    if (details.reason === "install") void browser.runtime.openOptionsPage();
  });
  browser.runtime.onStartup.addListener(() => {
    void syncListener();
    void titleIcon();
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && REF_SETTINGS_KEY in changes) void syncListener();
  });
  browser.permissions.onAdded.addListener(() => void syncListener());
  browser.permissions.onRemoved.addListener(() => void syncListener());
  browser.commands.onCommand.addListener((command, tab) => {
    if (command === "wake-capture") void invoke(tab);
  });
  // Stale drafts (a closed tab, a page that moved on) are dropped by newestDraft, which asks the tab itself.
  // Chrome takes back what the wake key gave (activeTab) when the tab goes to another origin, also if it comes back
  // later (#40). A page Pek may no longer see has no url here: that is another origin too.
  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.status !== "loading" && change.url === undefined) return;
    const key = invokedKey(tabId);
    void browser.storage.session.get(key).then((stored) => {
      if (stored[key] && !invokedHere(stored[key], tab.url ?? "")) void browser.storage.session.remove(key);
    });
  });
  browser.tabs.onRemoved.addListener((tabId) => {
    for (const box of MOTION_BOXES) filmstrips.delete(stripKey(tabId, box));
    if (staged?.tabId === tabId) staged = null;
    void browser.storage.session.remove([...MOTION_BOXES.map((box) => stripKey(tabId, box)), recentKey(tabId), openKey(tabId), freshKey(tabId), invokedKey(tabId), capturedKey(tabId)]);
  });
  // The toolbar icon turns on Pek-modus in this tab, as the wake key (#30; being a click on the extension, it grants
  // activeTab), the same way (#40).
  browser.action.onClicked.addListener((tab) => void invoke(tab));
});
