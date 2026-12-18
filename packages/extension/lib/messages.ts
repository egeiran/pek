// Messages between content script / options page and the background script.
// All daemon traffic goes through background (CLAUDE.md): content scripts never fetch it.
import type { BankReference, Pick, Pin, PinCreate, PinElement, PinStatus, SendRequest, SessionInfo, TextEditRequest, TextEditResult, Typography } from "@pek/shared";
import { LIMITS } from "@pek/shared/limits";
import type { Frame, Rect } from "./crop";
import type { ReferenceCapture, ReferenceItemCapture } from "./design-capture";

/** Why a pin was saved without the picture it asked for (#40). */
/** The box a motion is recorded for (#40 F): background keeps one per tab and box. */
export type MotionBox = "pin" | "ref";
export type ShotMissing = "off" | "failed";

/** The few words the save toast adds when the picture is missing; null when there is nothing to say. */
export function shotMissingText(missing: ShotMissing | undefined, saidOff: boolean): string | null {
  if (missing === "failed") return "uten bilde: Chrome tok det ikke";
  if (missing === "off" && !saidOff) return "uten bilde: skjermbilder er av i innstillingene";
  return null;
}

export type PekErrorCode =
  | "no_token"
  | "bad_token"
  | "daemon_down"
  | "old_daemon"
  | "no_repo"
  | "invalid"
  | "no_claude"
  | "not_active"
  | "launch_failed"
  | "bank_full"
  | "too_many_references"
  | "not_allowed"
  | "not_invoked"
  | "too_late"
  | "thread_full"
  | "unknown";

export interface Delivery {
  kind: "session" | "terminal";
  sessionId: string;
}

/** A reference as the pin popover shows it: small, with its thumbnail as a data URL. */
export interface ReferenceChip {
  id: string;
  host: string;
  note?: string;
  thumb: string | null;
  /** How many pictures it holds (#35); left out for one. */
  pictures?: number;
}

/** A reference as the library shows it (plan §7.11). */
export interface LibraryItem {
  id: string;
  kind: "element" | "area" | "text";
  host: string;
  url: string;
  /** A text reference's typography (plan §7.12), for the line on its card. */
  typography?: Typography;
  note?: string;
  description?: string;
  tags: string[];
  keep: boolean;
  /** ms, or null when kept. */
  expiresAt: number | null;
  capturedAt: string;
  thumb: string | null;
  /** How many pictures it holds (#35): the thumbnail is then a mosaic of the first three. */
  pictures: number;
}

/** An agent's suggestion (plan §7.11): only an address and why. */
export interface SuggestionItem {
  id: string;
  url: string;
  host: string;
  why: string;
  expiresAt: number | null;
  /** The agent's poster (#32): text shown as text, colours that are #rrggbb (checked again by background). */
  title?: string;
  palette?: string[];
  font?: string;
}

/**
 * What a click on a picture in the library attaches to (#31): a pin draft (in the panel's own tab, else the newest
 * anywhere), or the pins picked in the list in the panel's own tab. Pins only get references; none is taken off.
 */
export type LibraryTarget =
  | { kind: "draft"; origin: string; attached: string[] }
  | { kind: "pins"; numbers: number[]; attached: string[] };

/** Where a capture can be attached: a pin draft open in a localhost tab (only its origin is told). */
export interface DraftTarget {
  origin: string;
}

/**
 * `daemon` (#40): how the last call from background to the daemon went, whatever this request was: null when it
 * answered, else why not. Missing until background has talked to it. Every surface shows it from there.
 */
export type Result<T> = ({ ok: true; data: T } | { ok: false; error: PekErrorCode; message: string }) & { daemon?: DaemonContact };

/** The daemon could not be reached, or would not answer us (#40). */
export type DaemonContact = "daemon_down" | "no_token" | "bad_token" | null;

/** What the content script sends to create a pin. The screenshot is taken by background. */
export type PinDraft = Omit<PinCreate, "screenshotPngBase64">;

/** What to cut out of the screenshot for a pin, in viewport CSS px. */
export interface PinCrop {
  rect: Rect;
  viewport: { width: number; height: number };
  maxWidth?: number;
  marks?: Rect[];
  frames?: Frame[];
}

export interface RequestMap {
  /** `textEdits.write` (protocol 10): whether a text edit is written into the code; missing (older daemon) = off. */
  health: { request: Record<string, never>; response: { version: string; protocol?: number; textEdits?: { write: boolean } } };
  resolve: { request: { origin: string }; response: { repo: string | null } };
  listPins: { request: { repo: string }; response: Pin[] };
  createPin: {
    /**
     * `maxWidth`: scale the shot down to at most this many device pixels wide (whole-page pins).
     * `marks`: the boxes of selected text (viewport px), painted into the picture as the highlighter (plan §7.12).
     * `frames`: numbered frames round several elements (#35), painted the same way.
     */
    /** `filmstrip` (#40 F): include the motion this tab just recorded for the pin box (recordFilmstrip, box «pin»). */
    request: { draft: PinDraft; crop: PinCrop | null; filmstrip?: boolean };
    /**
     * `shotMissing` (#40): a picture was wanted but not taken: «off» (no permission), «failed» (Chrome said no).
     * `filmstripLost`: a motion was wanted but is not on the pin (over two minutes old, or too big for the daemon).
     */
    response: Pin & { shotMissing?: ShotMissing; filmstripLost?: true };
  };
  /** «Legg til flere» on a saved pin (#35, protocol 9): its other elements, the whole list, and a new picture. */
  updatePinElements: { request: { id: string; moreElements: PinElement[]; crop: PinCrop | null }; response: Pin };
  listSessions: { request: { repo: string }; response: SessionInfo[] };
  sendPin: { request: { id: string; send: SendRequest }; response: { pin: Pin; delivery: Delivery } };
  /** Several pins to one session (#31, protocol 8): «Send N til økt», and the ones picked in the list. */
  sendPins: { request: { ids: string[]; send: SendRequest }; response: { pins: Pin[]; delivery: Delivery } };
  /**
   * The pins made in Pek-modus in this tab (#31): «N nye» on the rail are the ones still sent nowhere. Kept by
   * background per tab, so they are still there after the page reloads or moves on.
   */
  freshPins: { request: { op: "get" } | { op: "add"; id: string }; response: string[] };
  /** The user's answer to the agent's question on a pin (plan §7.10). */
  replyToPin: { request: { id: string; text: string }; response: Pin };
  /** Change the user's own comment on an active pin (1.12, protocol 7). */
  editPinComment: { request: { id: string; comment: string }; response: Pin };
  /** «Fjern» and its «Angre» (plan §7.5). */
  setPinStatus: { request: { id: string; status: PinStatus }; response: Pin };
  /**
   * «Hent tilbake», «Ikke fikset», «Sett tilbake i køen» (#40, protocol 10): open again and not delivered. `session`:
   * the session it was sent to gets it again if it still runs; `queue`: the queue, sent nowhere.
   */
  reopenPin: { request: { id: string; to: "session" | "queue" }; response: Pin };
  /** «Angre» right after saving a pin (#40, protocol 10): gone, if no session has had it and it is at most 2 min old. */
  undoPin: { request: { id: string }; response: null };
  editText: { request: { edit: TextEditRequest }; response: TextEditResult };
  undoTextEdit: { request: { id: string }; response: { file: string; line: number } };
  openOptions: { request: Record<string, never>; response: null };
  /** The pin list (#30): open this pin once the page it is on has loaded in this tab (a dev page only). */
  openAfterLoad: { request: { id: string }; response: null };
  /** On load: the pin the list asked to open here, once, if it was asked for in the last 30 s. */
  takeOpenAfterLoad: { request: Record<string, never>; response: string | null };

  // ---- «Gjør som dette» (plan §7.11) ----
  /** Save a capture in the bank; background takes the screenshot. `attach`: also put it on the open draft. */
  saveReference: {
    /**
     * `filmstrip`: include the motion this tab just recorded (recordFilmstrip).
     * `items`: more elements in the same reference (#35); the pictures are then the ones staged for `save`, not `crop`.
     */
    request: {
      capture: ReferenceCapture;
      note: string;
      tags: string[];
      crop: { rect: Rect; viewport: { width: number; height: number }; marks?: Rect[] };
      attach: boolean;
      filmstrip?: boolean;
      items?: ReferenceItemCapture[];
      save?: string;
    };
    /** `filmstripLost`: motion was asked for but is gone (the service worker slept and the session store was full). */
    /** `attachFull`: a draft was there, but it has all the references it can take (#40). */
    response: { ref: BankReference; attachedTo: string | null; attachFull?: boolean; filmstripLost?: boolean };
  };
  /**
   * The pictures for a reference with several (#35), kept by background until the save right after. Several rounds
   * when they do not fit in one window; `save` is that save's own id, and pictures from any other are forgotten. Never
   * given back to the page.
   */
  stageShots: {
    request: { save: string; shots: { index: number; rect: Rect }[]; viewport: { width: number; height: number } };
    response: { taken: number[] };
  };
  /** Undo a capture this tab just made. */
  deleteReference: { request: { id: string }; response: null };
  /** The newest references, for the pin popover (localhost only). */
  recentReferences: { request: { limit: number }; response: ReferenceChip[] };
  referenceChip: { request: { id: string }; response: ReferenceChip };
  /** A pin draft opened (or closed) in this tab: captures elsewhere may attach to it. */
  setDraftTarget: { request: { open: boolean }; response: null };
  draftTarget: { request: Record<string, never>; response: DraftTarget | null };
  /** Motion (plan §7.11): a few frames of the element over ~2 s, kept by background for the next save. */
  /** `box`: whose motion it is (#40 F). The pin box and a reference box can be open at once, and each keeps its own. */
  recordFilmstrip: { request: { rect: Rect; viewport: { width: number; height: number }; box?: MotionBox }; response: { frames: number } };
  /**
   * Whether Chrome lets Pek record this tab now (#40): the wake key or the icon was used here, on this origin. `verify`
   * (a click on «Ta opp bevegelse», before the countdown): ask Chrome itself too.
   */
  canRecord: { request: { verify?: boolean }; response: { ok: boolean } };
  /** The wake key as Chrome has it now ("⌥⇧P"), "" when none is set (#40). */
  wakeShortcut: { request: Record<string, never>; response: { shortcut: string } };
  /**
   * «Fanget her» (#30, #40): what this tab saved on this page, kept by background so a reload does not lose it while
   * «Angre» is still allowed. Only what the content script had itself; never anything from the bank.
   */
  capturedHere: {
    request: { op: "get" } | { op: "add"; item: CapturedItem } | { op: "remove"; id: string };
    response: CapturedItem[];
  };
  /**
   * The library is only shown with a one-time key from background, so a page that learns its address
   * cannot embed it (B1). The panel and the settings ask for one; the library claims it once.
   */
  issuePanelKey: { request: Record<string, never>; response: { key: string } };
  claimPanelKey: { request: { key: string }; response: { ok: boolean } };
  /** From the idle listener on other sites: ⌥⇧ was pressed, load the capture UI in this tab. */
  wakeCapture: { request: Record<string, never>; response: null };

  // ---- the library (extension page in the floating panel; refused from content scripts) ----
  libraryReferences: { request: { q?: string; tag?: string; limit: number }; response: { items: LibraryItem[]; total: number; tags: string[] } };
  /** «Behold», and the note and #tags changed in the library (#40). */
  updateReference: { request: { id: string; keep?: boolean; note?: string; tags?: string[] }; response: null };
  /** Esc in the library panel: the tab closes the top of Pek's layers, as if Esc were pressed there (#40). */
  escInLibrary: { request: Record<string, never>; response: null };
  /**
   * What the library attaches to, and whether its own tab is a dev page (then «Ny pin med disse» can start a pin
   * there, #31).
   */
  libraryDraft: { request: Record<string, never>; response: { target: LibraryTarget | null; devTab: boolean } };
  /** A click on a picture: on or off the draft; onto all the picked pins (never off). `skipped`: pins that were full. */
  toggleOnDraft: { request: { id: string }; response: { attached: string[]; skipped: number } };
  /** The library's picked cards onto the target (#31): only added, never taken off. */
  attachMany: { request: { ids: string[] }; response: { attached: string[]; skipped: number } };
  /** «Ny pin med disse» (#31): a pin for the whole page in the panel's own dev tab, with these references on it. */
  newPinWith: { request: { ids: string[] }; response: null };
  /** The library's picked cards (#31): keep, a tag on or off, or delete. `skipped`: cards that had 8 tags already. */
  bulkReferences: {
    request: { ids: string[]; keep?: boolean; addTag?: string; removeTag?: string; remove?: true };
    /** `failed`: cards that could not be changed (gone already); the rest are done anyway. */
    response: { done: number; skipped: number; failed: number };
  };
  librarySuggestions: { request: Record<string, never>; response: SuggestionItem[] };
  /** «Velg referanser»: open picks (the overlay asks for its repo's; the library for all). */
  openPicks: { request: { repo?: string }; response: Pick[] };
  pickCandidates: { request: { id: string }; response: { pick: Pick; items: LibraryItem[] } };
  answerPick: { request: { id: string; picked: string[] }; response: Pick };
  getTaste: { request: Record<string, never>; response: { markdown: string; updatedAt: string | null } };
  setTaste: { request: { markdown: string }; response: { markdown: string; updatedAt: string | null } };
}

/** One line in «Fanget her»: what the capture UI itself knew when it saved it. */
export interface CapturedItem {
  id: string;
  label: string;
  note: string;
  tags: string[];
  at: number;
}

export type RequestType = keyof RequestMap;
export type Message = { [K in RequestType]: { type: K } & RequestMap[K]["request"] }[RequestType];

export const ERROR_TEXT: Record<PekErrorCode, string> = {
  no_token: "Pek mangler token. Åpne innstillingene og lim inn tokenet fra `pek token`.",
  bad_token: "Tokenet stemmer ikke med daemonen. Lim inn tokenet fra `pek token` på nytt.",
  daemon_down: "Pek-daemonen svarer ikke. Start den med `pek start`.",
  no_repo: "Fant ingen dev-server i et git-repo for denne siden.",
  old_daemon: "Daemonen er eldre enn extensionen. Stopp den og kjør `pek start` på nytt.",
  invalid: "Daemonen avviste pinen.",
  no_claude: "Fant ikke `claude` da daemonen startet. Kjør `pek start` fra et skall der `claude` virker.",
  launch_failed: "Klarte ikke å åpne Terminal.",
  not_active: "Pinen er ikke aktiv lenger: den er fikset eller fjernet.",
  bank_full: "Biblioteket er fullt: alt i det er merket «behold». Slett noen i biblioteket.",
  too_many_references: `Pinen har allerede ${LIMITS.references} referanser.`,
  too_late: "For sent å angre: pinen er alt sendt til en økt, eller over to minutter gammel. Fjern den i stedet.",
  not_invoked: "Chrome tillater ikke opptak i denne fanen nå. Bruk hurtigtasten for Pek-modus (eller Pek-ikonet) mens boksen er åpen, og prøv igjen.",
  not_allowed: "Pek tillater ikke det fra denne siden.",
  thread_full: `Tråden er full (${LIMITS.thread} meldinger). Skriv det i en ny pin i stedet.`,
  unknown: "Noe gikk galt.",
};
