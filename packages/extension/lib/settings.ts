export const DEFAULT_PORT = 4747;

export interface Settings {
  token: string;
  port: number;
}

export const SETTINGS_KEY = "pek:settings";

export function normalizeSettings(raw: unknown): Settings {
  const value = (raw ?? {}) as Partial<Record<keyof Settings, unknown>>;
  const port = Number(value.port);
  return {
    token: typeof value.token === "string" ? value.token.trim() : "",
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT,
  };
}

/** Pages the overlay runs on: local dev servers only. Chrome match patterns ignore the port. */
export const DEV_MATCHES = ["http://localhost/*", "http://127.0.0.1/*", "http://*.localhost/*", "https://localhost/*"];

/** Needed only for screenshots (captureVisibleTab), granted once from the options page. */
export const SCREENSHOT_ORIGINS = ["<all_urls>"];
