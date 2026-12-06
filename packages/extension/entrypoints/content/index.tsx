// Isolated-world content script: mounts the overlay in a Shadow DOM host on local dev pages.
import { createRoot, type Root } from "react-dom/client";
import { isEscMessage, pressEsc } from "@/lib/esc";
import { isModeMessage, pinMode, requestModeToggle } from "@/lib/mode";
import { isArmMessage, isBoxOpenMessage, isInvokedMessage, refMode, requestArm, requestInvoked } from "@/lib/ref-mode";
import { DEV_MATCHES } from "@/lib/settings";
import { Overlay } from "./Overlay";
import { RefCapture } from "./RefCapture";
import "./style.css";

const HOST_NAME = "pek-overlay";
/** «Gjør som dette» (⌥⇧) gets its own host: its keys and clicks never reach the overlay's handlers. */
const REFS_HOST_NAME = "pek-refs";

export default defineContentScript({
  matches: DEV_MATCHES,
  cssInjectionMode: "ui",
  async main(ctx) {
    // An orphaned overlay from before an extension update: its script is dead, remove it.
    for (const stale of document.querySelectorAll(`${HOST_NAME}, ${REFS_HOST_NAME}`)) stale.remove();
    // The wake key (⌥⇧P) on a dev page: Pek-modus for pins (plan §7.12). Registered before anything async,
    // so a toggle that comes right after an injection is kept until the overlay has mounted.
    const onMessage = (message: unknown, _sender: unknown, sendResponse: (answer: unknown) => void) => {
      if (isModeMessage(message)) requestModeToggle();
      if (isArmMessage(message)) requestArm();
      if (isInvokedMessage(message)) requestInvoked();
      // Esc in the library panel (#40): the same as Esc here.
      if (isEscMessage(message)) pressEsc();
      // Asked before the wake key or the icon toggles anything (#40): with a box open, they only let Pek record.
      if (isBoxOpenMessage(message)) sendResponse(pinMode.box || refMode.drafting);
    };
    browser.runtime.onMessage.addListener(onMessage);
    ctx.onInvalidated(() => browser.runtime.onMessage.removeListener(onMessage));

    const ui = await createShadowRootUi<Root>(ctx, {
      name: HOST_NAME,
      position: "inline",
      anchor: "body",
      append: "last",
      // Closed (#30): the pin list shows every pin's comment in the repo, so a page script must not read the overlay.
      // Open only for e2e, as the capture UI's host below.
      mode: import.meta.env.MODE === "e2e" ? "open" : "closed",
      // Stop events from bubbling out of the overlay into the page's own handlers.
      isolateEvents: ["keydown", "keyup", "keypress", "input", "click", "pointerdown", "pointerup", "mousedown", "mouseup", "focusin", "focusout"],
      onMount(container, shadow, host) {
        const root = createRoot(container);
        root.render(<Overlay host={host} shadow={shadow} />);
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    ui.mount();
    const refs = await createShadowRootUi<Root>(ctx, {
      name: REFS_HOST_NAME,
      position: "inline",
      anchor: "body",
      append: "last",
      // Closed (B1): the library's address and the capture note stay out of the page's DOM (window.find() can still
      // search visible text, plan §12). Open only for e2e.
      mode: import.meta.env.MODE === "e2e" ? "open" : "closed",
      isolateEvents: ["keydown", "keyup", "keypress", "input", "click", "pointerdown", "pointerup", "mousedown", "mouseup", "focusin", "focusout"],
      onMount(container, _shadow, host) {
        const root = createRoot(container);
        root.render(<RefCapture host={host} where="dev" />);
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    refs.mount();
    ctx.onInvalidated(() => {
      ui.remove();
      refs.remove();
    });
  },
});
