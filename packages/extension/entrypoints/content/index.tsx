// Isolated-world content script: mounts the overlay in a Shadow DOM host on local dev pages.
import { createRoot, type Root } from "react-dom/client";
import { DEV_MATCHES } from "@/lib/settings";
import { Overlay } from "./Overlay";
import "./style.css";

const HOST_NAME = "pek-overlay";

export default defineContentScript({
  matches: DEV_MATCHES,
  cssInjectionMode: "ui",
  async main(ctx) {
    // An orphaned overlay from before an extension update: its script is dead, remove it.
    for (const stale of document.querySelectorAll(HOST_NAME)) stale.remove();

    const ui = await createShadowRootUi<Root>(ctx, {
      name: HOST_NAME,
      position: "inline",
      anchor: "body",
      append: "last",
      // Stop events from bubbling out of the overlay into the page's own handlers.
      isolateEvents: ["keydown", "keyup", "keypress", "input", "click", "pointerdown", "pointerup", "mousedown", "mouseup", "focusin", "focusout"],
      onMount(container, _shadow, host) {
        const root = createRoot(container);
        root.render(<Overlay host={host} />);
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    ui.mount();
    ctx.onInvalidated(() => ui.remove());
  },
});
