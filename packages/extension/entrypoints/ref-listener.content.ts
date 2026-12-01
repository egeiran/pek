// «Fang på alle sider» (plan §7.11, off by default): registered by background on every page except
// dev pages and «aldri her», at document_start. It does nothing until a real ⇧⌥-press with the
// mouse (not keys: ⇧⌥ is typing on many keyboards, ⇧⌥←/→ selects words). Then it swallows that
// whole gesture, so the page never sees it, notes where it was, and asks background to load the
// capture UI, which opens on that element. Once the UI is there, the listener stands aside; if
// background says no (the setting was switched off since), it stops for good. It reads nothing.
const GESTURE = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "auxclick", "dblclick", "contextmenu"] as const;
const LOADED = "__pekRefCapture";
const PENDING = "__pekPendingCapture";

export default defineContentScript({
  registration: "runtime",
  runAt: "document_start",
  main(ctx) {
    // Shared with the capture UI: both run in this extension's isolated world in this frame.
    const scope = globalThis as unknown as Record<string, unknown>;
    let disabled = false;
    let waking = false;
    let swallowing = false;
    let release: ReturnType<typeof setTimeout> | undefined;
    const both = (event: MouseEvent) => event.isTrusted && event.shiftKey && event.altKey;

    const onGesture = (event: MouseEvent) => {
      if (disabled || !event.isTrusted) return;
      if (event.type === "pointerdown" && both(event) && event.button === 0 && !scope[LOADED] && !waking) {
        waking = true;
        swallowing = true;
        scope[PENDING] = { x: event.clientX, y: event.clientY, at: Date.now() };
        clearTimeout(release);
        release = setTimeout(() => (swallowing = false), 2000);
        void browser.runtime.sendMessage({ type: "wakeCapture" }).then(
          (result: { ok?: boolean } | undefined) => {
            waking = false;
            if (!result?.ok) {
              disabled = true; // switched off, or «aldri her» now
              swallowing = false;
              delete scope[PENDING];
            }
          },
          () => {
            waking = false;
          },
        );
      }
      if (swallowing) {
        // The whole first gesture is ours: press, release and click (the page's handlers never run).
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type === "click" || event.type === "auxclick" || event.type === "contextmenu") swallowing = false;
        return;
      }
      // While the UI loads, a ⇧⌥-click does nothing on the page either (⌥-click downloads a link in Chrome).
      if (!scope[LOADED] && both(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    for (const type of GESTURE) ctx.addEventListener(window, type, onGesture as (event: Event) => void, { capture: true });
  },
});
