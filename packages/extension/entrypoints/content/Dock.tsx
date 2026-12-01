// The rail and what opens beside it (plan §7.8, #30): one fixed dock on the middle of an edge, so a list or panel
// is always next to the rail, towards the middle of the page, whichever edge it is on. Shared by the overlay
// (localhost, pins) and the capture UI (other sites, references).
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { Surface } from "@/lib/look";
import { DRAG_SLOP, nearestEdge, type Edge } from "@/lib/rail";
import { GripIcon } from "@/lib/ui/icons";

/**
 * Press and drag the rail: it follows the pointer, and goes to the nearest edge when let go. Only a real press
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
  children,
}: {
  edge: Edge;
  onMove: (edge: Edge) => void;
  surface: Surface;
  label: string;
  panel?: ReactNode;
  onHover?: (inside: boolean) => void;
  children: ReactNode;
}) {
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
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
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
    }
    setGhost({ x: event.clientX, y: event.clientY });
  };
  const end = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = press.current;
    const wasDragging = dragging.current;
    reset();
    if (!start || !wasDragging) return;
    swallowClick.current = true;
    if (event.type === "pointerup" && event.nativeEvent.isTrusted) onMove(nearestEdge({ x: event.clientX, y: event.clientY }, { width: innerWidth, height: innerHeight }));
  };

  return (
    <div className="pek-dock" data-edge={edge} data-dragging={ghost ? true : undefined} style={ghost ? { left: ghost.x, top: ghost.y } : undefined}>
      <div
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
      </div>
      {!ghost && panel}
    </div>
  );
}
