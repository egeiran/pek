// ⌥-click on a link means "download it" in Chrome (plan §7.1). The overlay blocks that, but it
// starts at document_idle, so on a page that is still loading the click would download. This
// tiny script runs at document_start and only cancels the default action of real ⌥-clicks; it
// stops nothing else, so the overlay (and the page) still see the click.
import { DEV_MATCHES } from "@/lib/settings";

export default defineContentScript({
  matches: DEV_MATCHES,
  runAt: "document_start",
  main(ctx) {
    // Through ctx: removed again when the extension is updated or removed.
    ctx.addEventListener(
      window,
      "click",
      (event) => {
        if (event.altKey && event.isTrusted) event.preventDefault();
      },
      { capture: true },
    );
  },
});
