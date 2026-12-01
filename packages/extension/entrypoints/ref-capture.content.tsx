// «Gjør som dette» on any other site (plan §7.11). Never in the manifest: background injects it
// into one tab, after the wake key (⌥⇧P, activeTab) or when the idle listener sees ⌥⇧. It shows
// only the capture UI; nothing of your pins, sessions or bank. The shadow root is closed, so the page's scripts
// cannot reach the note field through the DOM (window.find() can still search its visible text, and execCommand
// can type in it while you are in it: the note from another site is data, plan §12). Only the e2e build keeps it
// open, for Playwright.
import { createRoot, type Root } from "react-dom/client";
import { isArmMessage, requestArm } from "@/lib/ref-mode";
import { RefCapture } from "./content/RefCapture";
import css from "./content/style.css?inline";

const HOST_NAME = "pek-refs";
const LOADED = "__pekRefCapture";

export default defineContentScript({
  registration: "runtime",
  cssInjectionMode: "manual",
  async main(ctx) {
    // Injected again by a second wake: the one already here takes the arm message.
    const scope = globalThis as unknown as Record<string, boolean | undefined>;
    if (scope[LOADED]) return;
    scope[LOADED] = true;
    // Before any await: background sends «arm» right after injecting, before the UI exists.
    const onMessage = (message: unknown) => {
      if (isArmMessage(message)) requestArm();
    };
    browser.runtime.onMessage.addListener(onMessage);
    const ui = await createShadowRootUi<Root>(ctx, {
      name: HOST_NAME,
      position: "inline",
      anchor: "body",
      append: "last",
      mode: import.meta.env.MODE === "e2e" ? "open" : "closed",
      css,
      isolateEvents: ["keydown", "keyup", "keypress", "input", "click", "pointerdown", "pointerup", "mousedown", "mouseup", "focusin", "focusout"],
      onMount(container, _shadow, host) {
        const root = createRoot(container);
        root.render(<RefCapture host={host} where="foreign" />);
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    ui.mount();
    ctx.onInvalidated(() => {
      browser.runtime.onMessage.removeListener(onMessage);
      ui.remove();
      scope[LOADED] = false;
    });
  },
});
