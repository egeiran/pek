// «Ta opp bevegelse» (plan §7.11, #40): the same row in the reference box and the pin box, so the button, its grey
// «needs the key» state and the line under it read alike in both. The recording itself is lib/motion.ts.
import { busy, type Motion } from "@/lib/motion";
import { realPointerClick } from "@/lib/real-click";
import { wakeHint } from "@/lib/shortcut";
import { ErrorLine } from "./error-line";
import { CloseIcon, Kbd } from "./icons";

export function MotionRow({
  motion,
  canRecord,
  shortcut,
  saving,
  onRecord,
  onClear,
}: {
  motion: Motion;
  /** Whether Chrome lets Pek record the tab now; null while it is asked. */
  canRecord: boolean | null;
  /** The wake key as Chrome has it ("" when none is set). */
  shortcut: string;
  saving: boolean;
  onRecord: () => void;
  onClear: () => void;
}) {
  return (
    <>
      <div className="pek-ref-motion">
        {motion.state === "done" ? (
          <span className="pek-ref-motion__done" data-testid="motion-done">
            Bevegelse tatt opp · {motion.frames} bilder
            <button type="button" className="pek-ref-motion__x" tabIndex={-1} aria-label="Fjern bevegelsen" onClick={(event) => realPointerClick(event) && onClear()}>
              <CloseIcon />
            </button>
          </span>
        ) : (
          <button
            type="button"
            className="pek-ref-motion__record"
            data-testid="record-motion"
            data-needs-key={canRecord === false || undefined}
            tabIndex={-1}
            // Chrome records a tab only after the wake key or the icon there (#40): until then the button says so
            // and stays off, instead of counting down to an error.
            disabled={saving || busy(motion) || !canRecord}
            title={canRecord ? "Ta opp ~2 sekunder av elementet (hover, animasjoner)" : `Opptak krever ${wakeHint(shortcut)} i fanen, mens boksen er åpen`}
            onClick={(event) => realPointerClick(event) && onRecord()}
          >
            <span className="pek-ref-motion__dot" aria-hidden="true" />
            {motion.state === "countdown" ? `Beveg musa over elementet … ${motion.left}` : motion.state === "recording" ? "Tar opp …" : "Ta opp bevegelse"}
          </button>
        )}
        {canRecord === false && motion.state !== "done" && (
          <span className="pek-ref-motion__needs" data-testid="record-needs">
            Opptak krever {shortcut ? <Kbd>{shortcut}</Kbd> : "Pek-ikonet"} i fanen
          </span>
        )}
      </div>
      {motion.state === "error" && <ErrorLine error={motion.error} />}
    </>
  );
}
