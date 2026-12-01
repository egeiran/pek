// Messages between content script / options page and the background script.
// All daemon traffic goes through background (CLAUDE.md): content scripts never fetch it.
import type { BankReference, Pick, Pin, PinCreate, PinStatus, SendRequest, SessionInfo, TextEditRequest, TextEditResult, Typography } from "@pek/shared";
import type { Rect } from "./crop";
import type { ReferenceCapture } from "./design-capture";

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
  | "not_allowed"
  | "not_invoked"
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
}

/** An agent's suggestion (plan §7.11): only an address and why. */
export interface SuggestionItem {
  id: string;
  url: string;
  host: string;
  why: string;
  expiresAt: number | null;
}

/** Where a capture can be attached: a pin draft open in a localhost tab (only its origin is told). */
export interface DraftTarget {
  origin: string;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: PekErrorCode; message: string };

/** What the content script sends to create a pin. The screenshot is taken by background. */
export type PinDraft = Omit<PinCreate, "screenshotPngBase64">;

export interface RequestMap {
  health: { request: Record<string, never>; response: { version: string } };
  resolve: { request: { origin: string }; response: { repo: string | null } };
  listPins: { request: { repo: string }; response: Pin[] };
  createPin: {
    /**
     * `maxWidth`: scale the shot down to at most this many device pixels wide (whole-page pins).
     * `marks`: the boxes of selected text (viewport px), painted into the picture as the highlighter (plan §7.12).
     */
    request: { draft: PinDraft; crop: { rect: Rect; viewport: { width: number; height: number }; maxWidth?: number; marks?: Rect[] } | null };
    response: Pin;
  };
  listSessions: { request: { repo: string }; response: SessionInfo[] };
  sendPin: { request: { id: string; send: SendRequest }; response: { pin: Pin; delivery: Delivery } };
  /** The user's answer to the agent's question on a pin (plan §7.10). */
  replyToPin: { request: { id: string; text: string }; response: Pin };
  /** Change the user's own comment on an active pin (1.12, protocol 7). */
  editPinComment: { request: { id: string; comment: string }; response: Pin };
  /** «Fjern» and its «Angre» (plan §7.5). */
  setPinStatus: { request: { id: string; status: PinStatus }; response: Pin };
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
    /** `filmstrip`: include the motion this tab just recorded (recordFilmstrip). */
    request: { capture: ReferenceCapture; note: string; tags: string[]; crop: { rect: Rect; viewport: { width: number; height: number }; marks?: Rect[] }; attach: boolean; filmstrip?: boolean };
    /** `filmstripLost`: motion was asked for but is gone (the service worker slept and the session store was full). */
    response: { ref: BankReference; attachedTo: string | null; filmstripLost?: boolean };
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
  recordFilmstrip: { request: { rect: Rect; viewport: { width: number; height: number } }; response: { frames: number } };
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
  updateReference: { request: { id: string; keep: boolean }; response: null };
  /** The pin draft the library attaches to: in the panel's own tab, else the newest anywhere. */
  libraryDraft: { request: Record<string, never>; response: (DraftTarget & { attached: string[] }) | null };
  toggleOnDraft: { request: { id: string }; response: { attached: string[] } };
  librarySuggestions: { request: Record<string, never>; response: SuggestionItem[] };
  /** «Velg referanser»: open picks (the overlay asks for its repo's; the library for all). */
  openPicks: { request: { repo?: string }; response: Pick[] };
  pickCandidates: { request: { id: string }; response: { pick: Pick; items: LibraryItem[] } };
  answerPick: { request: { id: string; picked: string[] }; response: Pick };
  getTaste: { request: Record<string, never>; response: { markdown: string; updatedAt: string | null } };
  setTaste: { request: { markdown: string }; response: { markdown: string; updatedAt: string | null } };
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
  not_active: "Bare åpne pins kan sendes til en økt.",
  bank_full: "Banken er full: alt i den er merket «behold». Fjern noen i innstillingene.",
  not_invoked: "Chrome tillater opptak bare etter ⌥⇧P (eller et klikk på Pek-ikonet) i denne fanen. Trykk ⌥⇧P og prøv igjen.",
  not_allowed: "Pek tillater ikke det fra denne siden.",
  unknown: "Noe gikk galt.",
};
