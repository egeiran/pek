// The rail and what opens beside it (plan §7.8, #30): one fixed dock on the middle of an edge, so a list or panel
// is always next to the rail, towards the middle of the page, whichever edge it is on. Shared by the overlay
// (localhost, pins) and the capture UI (other sites, references).
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { Surface } from "@/lib/look";
import { DRAG_SLOP, horizontal, nearestPlace, restOf, type Edge, type Point } from "@/lib/rail";
import { GripIcon } from "@/lib/ui/icons";

const PLACES: readonly Edge[] = ["left", "right", "top", "bottom"];

/**
 * Press and drag the rail: it follows the pointer, shows the four places it can be with the nearest one lit, and goes
 * there when let go (or where a throw would carry it). Only a real press
 * (isTrusted, the primary button) moves it.
 * - On the grip or between the buttons, the rail takes the pointer at once (setPointerCapture), so a fast drag that
 *   leaves the rail in its first move still works.
 * - On a button, it takes it only once the pointer has moved: Chrome sends the click to the element that holds the
 *   pointer, so taking it at once would turn every click on a button into a click on the rail.
 */
export function Dock({
  edge,
  onMove,
  surface,
  label,
  panel,
  onHover,
  beside,
  children,
}: {
  edge: Edge;
  onMove: (edge: Edge) => void;
  surface: Surface;
  label: string;
  panel?: ReactNode;
  onHover?: (inside: boolean) => void;
  /** At the rail's end, on the same line (the pill for pins out of sight when the rail is on that edge, #39). */
  beside?: ReactNode;
  children: ReactNode;
}) {
  const [ghost, setGhost] = useState<Point | null>(null);
  /** The last moves of a drag, for a throw, and how long the rail is, for the places it can go to. */
  const moves = useRef<(Point & { t: number })[]>([]);
  const length = useRef(220);
  /** Just landed on an edge: the other buttons come back after the pointer button (style.css, `data-landing`). */
  const [landing, setLanding] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  /**
   * While dragged, the rail is only its first button (Pek-modus, the pointer). Where that button was before the
   * layout changed (taking hold, letting go), so it can glide from there instead of jumping (FLIP, 1.12).
   */
  const flip = useRef<{ kind: "lift" | "land"; from: DOMRect } | null>(null);
  const firstRect = () => rail.current?.firstElementChild?.getBoundingClientRect() ?? null;

  useLayoutEffect(() => {
    const pending = flip.current;
    flip.current = null;
    const el = rail.current;
    const to = el?.firstElementChild?.getBoundingClientRect();
    if (!pending || !el || !to || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const dx = pending.from.left - to.left;
    const dy = pending.from.top - to.top;
    const easing = "cubic-bezier(0.2, 0.8, 0.2, 1)";
    if (pending.kind === "lift") {
      // The pointer button glides from its place on the rail to the pointer, and rises a little.
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "scale(1.08)", offset: 0.7 }, { transform: "none" }], { duration: 220, easing });
      return;
    }
    // Letting go: the button glides to the edge, and the rail unrolls from it.
    const box = el.getBoundingClientRect();
    const right = Math.max(0, box.width - (to.right - box.left) - (to.left - box.left));
    const bottom = Math.max(0, box.height - (to.bottom - box.top) - (to.top - box.top));
    // Easing per step (not for the whole), so the glide ends before the unrolling begins.
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px)`, clipPath: `inset(0 ${right}px ${bottom}px 0 round 999px)`, easing },
        { transform: "none", clipPath: `inset(0 ${right}px ${bottom}px 0 round 999px)`, offset: 0.45, easing },
        { transform: "none", clipPath: "inset(0 0 0 0 round 999px)" },
      ],
      { duration: 460 },
    );
    setLanding(true);
    const timer = setTimeout(() => setLanding(false), 700);
    return () => clearTimeout(timer);
  }, [ghost !== null, edge]);
  const press = useRef<{ x: number; y: number; id: number } | null>(null);
  const dragging = useRef(false);
  /** A drag ended on a button: its click must not run. */
  const swallowClick = useRef(false);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.nativeEvent.isTrusted || event.button !== 0) return;
    press.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
    dragging.current = false;
    swallowClick.current = false;
    if (!(event.target as Element).closest("button")) {
      // Not a text selection from the grip across the page and our panels.
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };
  /** A press that ended where the rail never heard of it (released on the page after a flick, ⌘-Tab): forget it. */
  const reset = () => {
    press.current = null;
    dragging.current = false;
    moves.current = [];
    setGhost(null);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = press.current;
    if (!start || event.pointerId !== start.id || !event.nativeEvent.isTrusted) return;
    if (!(event.buttons & 1)) {
      reset();
      return;
    }
    if (!dragging.current) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < DRAG_SLOP) return;
      dragging.current = true;
      const from = firstRect();
      if (from) flip.current = { kind: "lift", from };
      const box = rail.current?.getBoundingClientRect();
      if (box) length.current = Math.max(box.width, box.height);
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
    }
    moves.current = [...moves.current.slice(-19), { x: event.clientX, y: event.clientY, t: event.timeStamp }];
    setGhost({ x: event.clientX, y: event.clientY });
  };
  const end = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = press.current;
    const wasDragging = dragging.current;
    const from = wasDragging ? firstRect() : null;
    const viewport = { width: innerWidth, height: innerHeight };
    const rest = restOf([...moves.current, { x: event.clientX, y: event.clientY, t: event.timeStamp }], event.timeStamp, viewport);
    if (from) flip.current = { kind: "land", from };
    reset();
    if (!start || !wasDragging) return;
    swallowClick.current = true;
    if (event.type === "pointerup" && event.nativeEvent.isTrusted) onMove(nearestPlace(rest, viewport));
  };

  const target = ghost ? nearestPlace(ghost, { width: innerWidth, height: innerHeight }) : null;
  return (
    <>
    {target &&
      PLACES.map((place) => (
        <div
          key={place}
          className="pek-rail-place"
          data-edge={place}
          data-target={place === target || undefined}
          data-testid="rail-place"
          aria-hidden="true"
          style={horizontal(place) ? { width: length.current } : { height: length.current }}
        />
      ))}
    <div
      className="pek-dock"
      data-edge={edge}
      data-dragging={ghost ? true : undefined}
      data-landing={landing || undefined}
      style={ghost ? { left: ghost.x, top: ghost.y } : undefined}
    >
      <div
        ref={rail}
        className="pek-rail"
        data-surface={surface}
        role="toolbar"
        aria-label={label}
        data-testid="rail"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={() => {
          // Chrome took the pointer back without an up (a tab switch): no move to an edge, and nothing stuck.
          if (dragging.current) reset();
        }}
        onPointerEnter={() => onHover?.(true)}
        onPointerLeave={() => onHover?.(false)}
        onClickCapture={(event) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {children}
        <span className="pek-rail__grip" data-testid="rail-grip" title="Dra for å flytte" aria-hidden="true">
          <GripIcon />
        </span>
        {beside}
      </div>
      {!ghost && panel}
    </div>
    </>
  );
}
