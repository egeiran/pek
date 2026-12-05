import { defineConfig } from "wxt";
import { DEV_MATCHES, SCREENSHOT_ORIGINS } from "./lib/settings";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: ({ mode }) => ({
    name: "Pek",
    description: "Pek på et element på localhost, skriv hva du vil, og la kodeagenten fikse det. Lagre referanser fra andre sider.",
    // activeTab: the wake key (⌥⇧P, Pek-modus) lets Pek capture a reference on the current tab only (plan §7.11, §7.12).
    // tabCapture + offscreen: a reference's filmstrip (motion), recorded only after the wake key or the toolbar icon.
    permissions: ["storage", "scripting", "activeTab", "tabCapture", "offscreen"],
    // Local dev pages (overlay) and the daemon on 127.0.0.1 (S5: lets background skip CORS).
    // `--mode e2e` (packages/e2e) pre-grants screenshots: automation cannot click Chrome's prompt.
    host_permissions: mode === "e2e" ? [...DEV_MATCHES, ...SCREENSHOT_ORIGINS] : DEV_MATCHES,
    optional_host_permissions: SCREENSHOT_ORIGINS,
    // The icons (public/icon/<size>.png) go into `icons` by themselves; the toolbar gets the small mark too.
    // The title names the wake key Chrome has now, set by background (#40); this is only until it has.
    action: { default_title: "Pek-modus", default_icon: { 16: "icon/16.png", 32: "icon/32.png" } },
    // Never in incognito (#40): no overlay, no capture UI, no listener, nothing half on.
    incognito: "not_allowed",
    // The library page in the floating panel (plan §7.11). A dynamic URL (new per session), so a page
    // cannot embed it on its own; only our content scripts know it, through runtime.getURL.
    web_accessible_resources: [{ resources: ["bank.html"], matches: ["<all_urls>"], use_dynamic_url: true }],
    commands: {
      "wake-capture": {
        suggested_key: { default: "Alt+Shift+P" },
        description: "Pek-modus: pek og fang uten å holde en tast",
      },
    },
  }),
  // WXT's dev server defaults to localhost:3000, the port the playground (and most dev apps) use.
  // It can even bind [::1]:3000 next to an app on *:3000 and hijack `localhost:3000` in Chrome.
  dev: { server: { port: 3737 } },
});
