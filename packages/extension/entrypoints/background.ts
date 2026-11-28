// Background service worker: the only place that talks to the daemon (S5: host_permissions
// let it skip CORS), and the only place that can take screenshots.
import type { Pin } from "@pek/shared";
import { cropRect, type Rect } from "@/lib/crop";
import type { Message, PekErrorCode, RequestMap, RequestType, Result } from "@/lib/messages";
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

async function daemon<T>(path: string, init: RequestInit = {}): Promise<T> {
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

/** captureVisibleTab → crop with OffscreenCanvas → PNG base64. Null without the optional permission. */
async function screenshot(windowId: number, rect: Rect, viewport: { width: number; height: number }, maxWidth?: number): Promise<string | null> {
  if (!(await browser.permissions.contains({ origins: SCREENSHOT_ORIGINS }))) return null;
  try {
    const dataUrl = await browser.tabs.captureVisibleTab(windowId, { format: "png" });
    const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
    const source = cropRect(rect, viewport, bitmap.width);
    if (!source) return null;
    const scale = maxWidth && source.width > maxWidth ? maxWidth / source.width : 1;
    const width = Math.round(source.width * scale);
    const height = Math.round(source.height * scale);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.imageSmoothingEnabled = scale !== 1; // crisp 1:1 crops, smooth when scaled down
    context.drawImage(bitmap, source.x, source.y, source.width, source.height, 0, 0, width, height);
    const png = await canvas.convertToBlob({ type: "image/png" });
    return toBase64(await png.arrayBuffer());
  } catch (error) {
    console.warn("[pek] screenshot failed, saving the pin without one", error);
    return null;
  }
}

type Handler<K extends RequestType> = (
  request: Extract<Message, { type: K }>,
  sender: Browser.runtime.MessageSender,
) => Promise<RequestMap[K]["response"]>;

const handlers: { [K in RequestType]: Handler<K> } = {
  health: () => daemon("/health"),
  resolve: ({ origin }) => daemon(`/resolve?origin=${encodeURIComponent(origin)}`),
  listPins: ({ repo }) => daemon<Pin[]>(`/pins?repo=${encodeURIComponent(repo)}`),
  createPin: async ({ draft, crop }, sender) => {
    // Area and whole-page pins need protocol 3: an older daemon would drop their new fields without a word.
    if (draft.target.kind === "area") {
      const health = await daemon<{ protocol?: number }>("/health");
      if ((health.protocol ?? 1) < 3) throw new PekError("old_daemon", "the daemon predates area pins");
    }
    const windowId = sender.tab?.windowId;
    const png = crop && windowId !== undefined ? await screenshot(windowId, crop.rect, crop.viewport, crop.maxWidth) : null;
    return daemon<Pin>("/pins", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(png ? { ...draft, screenshotPngBase64: png } : draft),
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
  setPinStatus: ({ id, status }) =>
    daemon<Pin>(`/pins/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    }),
  editText: ({ edit }) =>
    daemon("/text-edits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(edit) }),
  undoTextEdit: ({ id }) => daemon(`/text-edits/${encodeURIComponent(id)}/undo`, { method: "POST" }),
  openOptions: async () => {
    await browser.runtime.openOptionsPage();
    return null;
  },
};

async function handle(message: Message, sender: Browser.runtime.MessageSender): Promise<Result<unknown>> {
  const handler = handlers[message.type] as Handler<RequestType> | undefined;
  if (!handler) return { ok: false, error: "unknown", message: `unknown message ${String(message.type)}` };
  try {
    return { ok: true, data: await handler(message as never, sender) };
  } catch (error) {
    if (error instanceof PekError) return { ok: false, error: error.code, message: error.message };
    return { ok: false, error: "unknown", message: error instanceof Error ? error.message : String(error) };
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
  browser.runtime.onInstalled.addListener(() => void injectIntoOpenTabs());
  browser.action.onClicked.addListener(() => void browser.runtime.openOptionsPage());
});
