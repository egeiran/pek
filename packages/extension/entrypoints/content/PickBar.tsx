// The slim bar while you add more to a pin or reference (#35, plan §7.13): the box gives way to it, so nothing on the
// page is covered. Shared by the overlay (pins) and the capture UI (references); a real pointer only, as everywhere.
import { useEffect, type ReactNode } from "react";
import { Kbd } from "@/lib/ui/icons";
import type { Edge } from "@/lib/rail";

function realPointerClick(event: { isTrusted: boolean; detail: number }): boolean {
  return event.isTrusted && event.detail > 0;
}

/** «＋ 5 like til»: hovering it shows which, a click takes them. */
export function LikeButton({ count, onShow, onAdd }: { count: number; onShow: (shown: boolean) => void; onAdd: () => void }) {
  // Gone while the pointer is on it (Esc, Enter): no pointerleave comes.
  useEffect(() => () => onShow(false), [onShow]);
  return (
    <button
      type="button"
      className="pek-button pek-button--sm pek-more__like"
      data-testid="add-alike"
      title="Legg til dem som er like på siden (hold pekeren her for å se hvilke)"
      tabIndex={-1}
      onPointerEnter={() => onShow(true)}
      onPointerLeave={() => onShow(false)}
      onClick={(event) => {
        if (!realPointerClick(event)) return;
        onShow(false);
        onAdd();
      }}
    >
      ＋ {count} {count === 1 ? "lik" : "like"} til
    </button>
  );
}

export function PickBar({
  kind,
  edge,
  surface,
  title,
  count,
  max,
  like,
  done,
  doneLabel,
  onDone,
  onCancel,
  busy,
  error,
}: {
  kind: "pin" | "ref";
  /** The rail's edge: on the bottom edge, the bar sits above it. */
  edge: Edge;
  surface: string;
  title: string;
  count: number;
  max: number;
  like: ReactNode;
  /** «Ferdig» back to the box, or «Lagre» for a saved pin. */
  done: string;
  doneLabel: string;
  onDone: () => void;
  onCancel?: () => void;
  busy?: boolean;
  error?: ReactNode;
}) {
  return (
    <div className="pek-pick" data-kind={kind} data-edge={edge} data-surface={surface} data-testid="pick-bar" role="toolbar" aria-label={title}>
      <span className="pek-pick__n" data-full={count >= max || undefined}>{count}</span>
      <span className="pek-pick__text">
        <span className="pek-pick__title">{title}</span>
        <span className="pek-pick__hint">{error ?? (count >= max ? `Maks ${max}: klikk på et for å ta det bort` : "Klikk for å legge til eller ta bort")}</span>
      </span>
      {like}
      {onCancel && (
        <button type="button" className="pek-button pek-button--ghost pek-button--sm" data-testid="pick-cancel" tabIndex={-1} onClick={(event) => realPointerClick(event) && onCancel()}>
          Avbryt
        </button>
      )}
      <button
        type="button"
        className={`pek-button ${kind === "ref" ? "pek-button--ref" : "pek-button--primary"} pek-button--sm`}
        data-testid="pick-done"
        aria-label={doneLabel}
        disabled={busy}
        tabIndex={-1}
        onClick={(event) => realPointerClick(event) && onDone()}
      >
        {busy ? "Lagrer …" : done} {!busy && <Kbd>⏎</Kbd>}
      </button>
    </div>
  );
}

/** The frames round what is picked, with their numbers: a click on a number takes it away (an element can be covered by its children). */
export function PickFrames({
  kind,
  items,
  onRemove,
}: {
  kind: "pin" | "ref";
  /** `key` in picked order; the first is the pin's own. `rect` null: not on the page any more. */
  items: { rect: DOMRect | null; ground: string }[];
  /** Not given: only shown (a saved pin's card). */
  onRemove?: (index: number) => void;
}) {
  return (
    <>
      {items.map(({ rect, ground }, index) => {
        if (!rect) return null;
        const modifier = kind === "ref" ? " pek-outline--ref" : "";
        return (
          <div key={index}>
            <div className={`pek-outline${modifier} pek-outline--active`} data-testid="pick-frame" data-ground={ground} style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} />
            {items.length > 1 && rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth && (
              <button
                type="button"
                className="pek-num"
                data-kind={kind}
                data-testid="pick-num"
                title={onRemove ? "Klikk for å ta bort" : undefined}
                disabled={!onRemove}
                tabIndex={-1}
                style={{ top: Math.max(2, rect.top - 10), left: Math.max(2, rect.left - 10) }}
                onClick={(event) => realPointerClick(event) && onRemove?.(index)}
              >
                {index + 1}
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}
