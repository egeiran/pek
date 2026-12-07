// The library (plan §7.11): a floating panel over the page, never beside it (the page keeps its
// width). Its bar lives here, in our shadow root, so it can be dragged; the library itself is an
// extension page in an iframe, which the page's scripts cannot read (S10b: it loads under a strict
// CSP too). Opened from «alle» in the pin popover, or the toolbar icon on any page.
import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Surface, Theme } from "@/lib/look";
import { clampPlace, defaultPlace, normalizePlace, PANEL_KEY, panelSize, snapPlace, type PanelPlace } from "@/lib/panel";
import { besideRail, normalizeEdge, RAIL_KEY } from "@/lib/rail";
import { escLayer } from "@/lib/esc";
import { onHide, onPanel, panelClosed } from "@/lib/ref-mode";
import { send } from "@/lib/send";
import { CloseIcon, GripIcon, LibraryIcon, MinimizeIcon } from "@/lib/ui/icons";

/** A press that moves less than this is a click (the pill opens), not a drag. */
const CLICK_SLOP = 4;

function viewport() {
  return { width: innerWidth, height: innerHeight };
}

/**
 * Its own root (`pek-layer pek-bank`), interactive, beside the click-through layer. The iframe is
 * never clipped to the rounded corners: headless Chrome routes no clicks into an out-of-process
 * iframe inside a rounded clip (`overflow: hidden` + `border-radius`; spikes/s10-references/click.mjs).
 */
export function BankPanel({ groundAt, capturing, theme }: { groundAt: (x: number, y: number) => Surface; capturing: boolean; theme: Theme }) {
  const [open, setOpen] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;
  const [hidden, setHidden] = useState(false);
  const [place, setPlace] = useState<PanelPlace | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  // The page under the panel, light or dark whatever the look, read when it opens. The frame and the library inside
  // it use it only in «Følger siden», so switching to that look while the panel is open shows the right one (#26).
  const [surface, setSurface] = useState<Surface>("dark");
  const [dragging, setDragging] = useState(false);
  const [, setResized] = useState(0);
  const drag = useRef<{ dx: number; dy: number; x0: number; y0: number; moved: boolean; pointer: number } | null>(null);
  const placeRef = useRef<PanelPlace | null>(null);
  placeRef.current = place;

  const save = useCallback((next: PanelPlace) => {
    void browser.storage.local.set({ [PANEL_KEY]: next });
  }, []);

  // Open with the place it had last time, or beside the rail when the rail opens it (#30: never on top of it); the
  // page under it (light or dark) is read once, there.
  const show = useCallback(async (pick?: string, beside = false) => {
    const stored = await browser.storage.local.get([PANEL_KEY, RAIL_KEY]);
    const next = beside
      ? clampPlace(besideRail(normalizeEdge(stored[RAIL_KEY]), viewport(), panelSize(viewport())), viewport())
      : normalizePlace(stored[PANEL_KEY], viewport());
    const size = panelSize(viewport(), next.collapsed);
    const surface = groundAt(next.x + size.width / 2, next.y + Math.min(size.height / 2, 120));
    // A one-time key: the library shows nothing without one, so another page cannot embed it (B1).
    const issued = await send("issuePanelKey", {});
    const key = issued.ok ? issued.data.key : "";
    setSrc(`${browser.runtime.getURL("/bank.html")}?surface=${surface}&key=${key}${pick ? `&pick=${encodeURIComponent(pick)}` : ""}`);
    setSurface(surface);
    // A pick opens the panel unfolded: it is waiting for you.
    setPlace(pick ? clampPlace({ ...next, collapsed: false }, viewport()) : next);
    setOpen(true);
  }, [groundAt]);

  useEffect(
    () =>
      onPanel((request) => {
        if (typeof request === "object") {
          // The rail's library button opens it beside the rail, and closes it again.
          if ("beside" in request) {
            if (openRef.current && !request.open) setOpen(false);
            else void show(undefined, true);
          } else void show(request.pick);
          return;
        }
        const wantOpen = request === "toggle" ? !openRef.current : request;
        if (wantOpen) void show();
        else setOpen(false);
      }),
    [show],
  );

  useEffect(() => onHide(setHidden), []);

  // Esc closes it when it is the top of Pek's layers (#40, lib/esc.ts).
  useLayoutEffect(() => {
    escLayer("library", open ? () => setOpen(false) : null);
    return () => escLayer("library", null);
  }, [open]);

  // Closed: the overlay lets go of what the library attached to (the pins picked in the list, #31).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) panelClosed();
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    const onResize = () => setResized((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    // Only a real press on the bar itself (its buttons do their own thing).
    if (!event.isTrusted || event.button !== 0 || !placeRef.current) return;
    if ((event.target as Element).closest("button:not([data-drag])")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { dx: event.clientX - placeRef.current.x, dy: event.clientY - placeRef.current.y, x0: event.clientX, y0: event.clientY, moved: false, pointer: event.pointerId };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || !event.isTrusted || event.pointerId !== current.pointer || !placeRef.current) return;
    if (!current.moved && Math.hypot(event.clientX - current.x0, event.clientY - current.y0) < CLICK_SLOP) return;
    if (!current.moved) {
      current.moved = true;
      setDragging(true);
    }
    setPlace(clampPlace({ ...placeRef.current, x: event.clientX - current.dx, y: event.clientY - current.dy }, viewport()));
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointer) return;
    drag.current = null;
    setDragging(false);
    const now = placeRef.current;
    if (!now) return;
    if (!current.moved) {
      // A click on the pill opens it again.
      if (now.collapsed && event.isTrusted) {
        const next = clampPlace({ ...now, collapsed: false }, viewport());
        setPlace(next);
        save(next);
      }
      return;
    }
    const next = snapPlace(now, viewport());
    setPlace(next);
    save(next);
  };

  const collapse = () => {
    if (!place) return;
    const next = clampPlace({ ...place, collapsed: true }, viewport());
    setPlace(next);
    save(next);
  };

  if (!open || !place || !src) return null;
  const current = clampPlace(place, viewport());
  // Hidden, not unmounted, while a screenshot is taken: the library keeps its search and scroll.
  const away = hidden || capturing ? ({ visibility: "hidden" } as const) : {};
  const size = panelSize(viewport(), current.collapsed);
  const handlers = { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp };

  // One tree for the panel and the pill: the library iframe stays mounted (hidden in the pill), since its
  // one-time key is spent when it loads.
  const collapsed = current.collapsed;
  return (
    <div
      className={`pek-layer pek-bank${collapsed ? " pek-bank--pill" : " pek-enter"}`}
      data-theme={theme}
      data-surface={theme === "auto" ? surface : "dark"}
      style={{ left: current.x, top: current.y, ...(collapsed ? {} : { width: size.width, height: size.height }), ...away }}
      data-dragging={dragging}
      data-testid={collapsed ? "bank-pill" : "bank-panel"}
      role="dialog"
      aria-label="Pek – bibliotek"
    >
      {collapsed ? (
        <>
          <button type="button" className="pek-bank__pill" data-drag="" tabIndex={-1} title="Åpne biblioteket (dra for å flytte)" {...handlers}>
            <LibraryIcon />
            Bibliotek
          </button>
          <button type="button" className="pek-bank__icon pek-button pek-button--ghost pek-button--sm pek-button--icon" tabIndex={-1} aria-label="Lukk biblioteket" onClick={(event) => event.isTrusted && setOpen(false)}>
            <CloseIcon />
          </button>
        </>
      ) : (
        <div className="pek-bank__bar" {...handlers}>
          <span className="pek-bank__grip" aria-hidden="true">
            <GripIcon />
          </span>
          <span className="pek-bank__title">Bibliotek</span>
          <button type="button" className="pek-bank__icon pek-button pek-button--ghost pek-button--sm pek-button--icon" tabIndex={-1} aria-label="Fold sammen" title="Fold sammen" onClick={(event) => event.isTrusted && collapse()}>
            <MinimizeIcon />
          </button>
          <button type="button" className="pek-bank__icon pek-button pek-button--ghost pek-button--sm pek-button--icon" tabIndex={-1} aria-label="Lukk biblioteket" title="Lukk" onClick={(event) => event.isTrusted && setOpen(false)}>
            <CloseIcon />
          </button>
        </div>
      )}
      <iframe className="pek-bank__frame" src={src} title="Pek – bibliotek" hidden={collapsed} />
    </div>
  );
}
