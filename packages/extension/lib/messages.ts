// Messages between content script / options page and the background script.
// All daemon traffic goes through background (CLAUDE.md): content scripts never fetch it.
import type { Pin, PinCreate, PinStatus, SendRequest, SessionInfo, TextEditRequest, TextEditResult } from "@pek/shared";
import type { Rect } from "./crop";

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
  | "unknown";

export interface Delivery {
  kind: "session" | "terminal";
  sessionId: string;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: PekErrorCode; message: string };

/** What the content script sends to create a pin. The screenshot is taken by background. */
export type PinDraft = Omit<PinCreate, "screenshotPngBase64">;

export interface RequestMap {
  health: { request: Record<string, never>; response: { version: string } };
  resolve: { request: { origin: string }; response: { repo: string | null } };
  listPins: { request: { repo: string }; response: Pin[] };
  createPin: {
    /** `maxWidth`: scale the shot down to at most this many device pixels wide (whole-page pins). */
    request: { draft: PinDraft; crop: { rect: Rect; viewport: { width: number; height: number }; maxWidth?: number } | null };
    response: Pin;
  };
  listSessions: { request: { repo: string }; response: SessionInfo[] };
  sendPin: { request: { id: string; send: SendRequest }; response: { pin: Pin; delivery: Delivery } };
  /** The user's answer to the agent's question on a pin (plan §7.10). */
  replyToPin: { request: { id: string; text: string }; response: Pin };
  /** «Fjern» and its «Angre» (plan §7.5). */
  setPinStatus: { request: { id: string; status: PinStatus }; response: Pin };
  editText: { request: { edit: TextEditRequest }; response: TextEditResult };
  undoTextEdit: { request: { id: string }; response: { file: string; line: number } };
  openOptions: { request: Record<string, never>; response: null };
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
  unknown: "Noe gikk galt.",
};
