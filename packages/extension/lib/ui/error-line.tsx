import { ERROR_TEXT, type PekErrorCode } from "../messages";
import { send } from "../send";
import { Rich } from "./rich";

/** Errors the user fixes in the settings: the line has a way there. */
const SETTINGS_ERRORS: ReadonlySet<PekErrorCode> = new Set<PekErrorCode>(["no_token", "bad_token"]);

/** The daemon's own words are shown only where they say what to fix: the field it refused, why Terminal would not open. */
const DETAIL_ERRORS: ReadonlySet<PekErrorCode> = new Set<PekErrorCode>(["invalid", "launch_failed"]);

/**
 * One error line for every box (#40): the same words (`ERROR_TEXT`, with `code` shown as code), «Åpne innstillinger»
 * when the fix is there (not on other sites, which may not open it), and the daemon's own words only where they help.
 * Never the page's: only a real click opens the settings.
 */
export function ErrorLine({ error, detail, origin, settings = true }: { error: PekErrorCode; detail?: string; origin?: string; settings?: boolean }) {
  return (
    <div className="pek-popover__error" role="alert" data-testid="error-line" data-error={error}>
      <Rich text={ERROR_TEXT[error]} />
      {error === "no_repo" && origin && <> ({origin})</>}
      {settings && SETTINGS_ERRORS.has(error) && (
        <button
          type="button"
          className="pek-link"
          tabIndex={-1}
          onClick={(event) => {
            if (event.isTrusted && event.detail > 0) void send("openOptions", {});
          }}
        >
          Åpne innstillinger
        </button>
      )}
      {DETAIL_ERRORS.has(error) && detail && <div className="pek-popover__detail">{detail}</div>}
    </div>
  );
}
