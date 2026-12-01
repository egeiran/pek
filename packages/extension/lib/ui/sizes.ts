// Sizes the overlay's code needs to place things, mirrored from the CSS (lib/ui/tokens.css and the panels'
// widths). One place, so a change in the CSS has one counterpart here; test/tokens.test.ts checks they agree.

export const SIZES = {
  dot: 22,
  popoverWidth: 320,
  cardWidth: 280,
  listWidth: 300,
  panelWidth: 360,
} as const;

/** How long a toast stays: a plain message, and one with a button you may want to press (same everywhere, #26). */
export const TOAST_MS = { plain: 2500, action: 10_000 } as const;
