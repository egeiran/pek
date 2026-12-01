// The hero demo as in Pek: the sight follows the pointer only while ⌥ is held, and the ⌥ over the demo goes down
// with yours. All this does is set data-alt on <html> ("up" or "down"); site.css does the rest. Without it (no
// script, or a phone) the demo works as before: the sight follows the pointer on its own, or a tap shows it.
const root = document.documentElement;

if (matchMedia("(hover: hover)").matches) {
  const set = (down) => {
    const value = down ? "down" : "up";
    if (root.dataset.alt !== value) root.dataset.alt = value;
  };
  set(false);
  // Every key and pointer event says whether ⌥ is down, so a release we missed (⌘-Tab away) is caught up.
  for (const type of ["keydown", "keyup"]) addEventListener(type, (event) => set(event.altKey));
  for (const type of ["pointerover", "pointermove", "pointerdown"]) addEventListener(type, (event) => set(event.altKey), { passive: true });
  addEventListener("blur", () => set(false));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) set(false);
  });
}
