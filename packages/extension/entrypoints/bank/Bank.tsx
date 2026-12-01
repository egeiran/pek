// The library (plan §7.11): everything in the bank, searchable. An extension page, so the page it
// floats over cannot read it; it talks to the daemon only through background, like the rest of Pek.
// Three ways in:
//   - the floating panel (bank.html): the library; a click on a picture attaches it to the pin draft
//     open on localhost (this tab's, else the newest), and again takes it off;
//   - bank.html?pick=<id>: the agent asks you to pick among a few (pick_references);
//   - bank.html?mode=settings: the References tab in the settings, with where to capture and the
//     taste profile above a wider library.
import type { Pick } from "@pek/shared";
import { BANK } from "@pek/shared/limits";
import { useCallback, useEffect, useRef, useState } from "react";
import { ERROR_TEXT, type DraftTarget, type LibraryItem, type PekErrorCode, type SuggestionItem } from "@/lib/messages";
import { expiryLabel } from "@/lib/panel";
import { DEFAULT_REF_SETTINGS, normalizeRefSettings, REF_SETTINGS_KEY, type RefSettings } from "@/lib/ref-settings";
import { send } from "@/lib/send";
import { SCREENSHOT_ORIGINS } from "@/lib/settings";
import { typographyLine } from "@/lib/typography";
import { CheckIcon, ChevronIcon, ExternalIcon, GearIcon, PinIcon, PlusIcon, SearchIcon, TrashIcon } from "@/lib/ui/icons";
import { Rich } from "@/lib/ui/rich";
import { useLook, usePageSurface } from "@/lib/ui/use-look";

const PAGE = 24;
const params = new URLSearchParams(location.search);
const SETTINGS = params.get("mode") === "settings";

type Draft = (DraftTarget & { attached: string[] }) | null;

/** Only real clicks: the library is ours, but keep the same rule as every other Pek control. */
function real(event: { isTrusted: boolean; detail: number }): boolean {
  return event.isTrusted && event.detail > 0;
}

function Thumb({ item, mark }: { item: LibraryItem; mark: "check" | "plus" | null }) {
  return (
    <>
      {item.thumb ? <img src={item.thumb} alt="" /> : <span className="pek-lib-card__none">{item.host}</span>}
      {mark && <span className="pek-lib-card__mark" aria-hidden="true">{mark === "check" ? <CheckIcon /> : <PlusIcon />}</span>}
    </>
  );
}

/** «Velg referanser»: the agent's question, its candidates, and your answer. */
function PickView({ id, onDone }: { id: string; onDone: (sent: boolean) => void }) {
  const [data, setData] = useState<{ pick: Pick; items: LibraryItem[] } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<PekErrorCode | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    void send("pickCandidates", { id }).then((result) => {
      if (result.ok) setData(result.data);
      else setError(result.error);
    });
  }, [id]);

  const answer = async (picked: string[]) => {
    setSending(true);
    const result = await send("answerPick", { id, picked });
    setSending(false);
    if (result.ok) onDone(true);
    else setError(result.error);
  };

  const back = (
    <button type="button" className="pek-lib__more" onClick={(event) => real(event) && onDone(false)}>
      Til biblioteket
    </button>
  );
  if (error) {
    return (
      <div className="pek-lib__pick">
        <p className="pek-lib__error">{error === "unknown" ? "Valget finnes ikke lenger (det er sendt, eller over en time gammelt)." : <Rich text={ERROR_TEXT[error]} />}</p>
        {back}
      </div>
    );
  }
  if (!data) return <p className="pek-lib__empty">Henter valget …</p>;
  if (data.pick.status !== "open") {
    return (
      <div className="pek-lib__pick">
        <p className="pek-lib__empty">Dette valget er allerede sendt.</p>
        {back}
      </div>
    );
  }
  return (
    <div className="pek-lib__pick" data-testid="library-pick">
      <p className="pek-lib__ask">
        <span className="pek-lib__ask-label">Agenten spør</span>
        {data.pick.question}
      </p>
      <ul className="pek-lib__grid">
        {data.items.map((item) => {
          const chosen = selected.includes(item.id);
          return (
            <li key={item.id} className="pek-lib-card" data-attached={chosen} data-testid="pick-card">
              <button
                type="button"
                className="pek-lib-card__thumb"
                aria-pressed={chosen}
                onClick={(event) => real(event) && setSelected((list) => (chosen ? list.filter((x) => x !== item.id) : [...list, item.id]))}
              >
                <Thumb item={item} mark={chosen ? "check" : "plus"} />
              </button>
              <div className="pek-lib-card__meta">
                <span className="pek-lib-card__host">{item.host}</span>
              </div>
              {item.note && <p className="pek-lib-card__note">{item.note}</p>}
              {item.description && <p className="pek-lib-card__desc">{item.description}</p>}
            </li>
          );
        })}
      </ul>
      <div className="pek-lib__pick-actions">
        <button type="button" className="pek-button pek-button--ref" disabled={sending || selected.length === 0} data-testid="pick-send" onClick={(event) => real(event) && void answer(selected)}>
          Send valget{selected.length ? ` (${selected.length})` : ""}
        </button>
        <button type="button" className="pek-button" disabled={sending} onClick={(event) => real(event) && void answer([])}>
          Ingen av disse
        </button>
      </div>
    </div>
  );
}

/** The References tab in the settings: where Pek may capture, and the taste profile. */
function SettingsView() {
  const [settings, setSettings] = useState<RefSettings>(DEFAULT_REF_SETTINGS);
  const [neverHere, setNeverHere] = useState("");
  const [granted, setGranted] = useState<boolean | null>(null);
  const [shortcut, setShortcut] = useState<string | null>(null);
  const [taste, setTaste] = useState<{ markdown: string; updatedAt: string | null } | null>(null);
  const [draftTaste, setDraftTaste] = useState("");
  const [tasteSaved, setTasteSaved] = useState(false);

  useEffect(() => {
    void browser.storage.local.get(REF_SETTINGS_KEY).then((stored) => {
      const value = normalizeRefSettings(stored[REF_SETTINGS_KEY]);
      setSettings(value);
      setNeverHere(value.neverHere.join("\n"));
    });
    void browser.permissions.contains({ origins: SCREENSHOT_ORIGINS }).then(setGranted);
    void browser.commands.getAll().then((commands) => setShortcut(commands.find((c) => c.name === "wake-capture")?.shortcut || ""));
    void send("getTaste", {}).then((result) => {
      if (!result.ok) return;
      setTaste(result.data);
      setDraftTaste(result.data.markdown);
    });
  }, []);

  const save = async (next: RefSettings) => {
    const value = normalizeRefSettings(next);
    setSettings(value);
    setNeverHere(value.neverHere.join("\n"));
    await browser.storage.local.set({ [REF_SETTINGS_KEY]: value });
  };

  const toggleAllSites = async () => {
    if (settings.allSites) return save({ ...settings, allSites: false });
    // The listener needs «alle nettsteder», the same permission as screenshots; asked inside the click.
    const ok = granted || (await browser.permissions.request({ origins: SCREENSHOT_ORIGINS }));
    setGranted(ok);
    if (ok) await save({ ...settings, allSites: true });
  };

  const saveTaste = async () => {
    const result = await send("setTaste", { markdown: draftTaste });
    if (!result.ok) return;
    setTaste(result.data);
    setTasteSaved(true);
    setTimeout(() => setTasteSaved(false), 2000);
  };

  return (
    <div className="pek-lib__settings">
      <section className="pek-lib__section">
        <h2>Fang</h2>
        <p>
          Trykk <kbd className="pek-kbd">{shortcut || "⌥⇧P"}</kbd> for Pek-modus på en side, og klikk et element, dra over tekst eller dra et område.
          Pek kjører da bare i den fanen, til <kbd className="pek-kbd">esc</kbd>.
          {shortcut === "" && " Hurtigtasten er ikke satt: velg den på chrome://extensions/shortcuts."} På localhost virker <kbd className="pek-kbd">⇧⌥</kbd> + klikk
          alltid.
        </p>
        <label className="pek-lib__check">
          <input
            type="checkbox"
            checked={settings.allSites}
            onChange={(event) => {
              if (event.nativeEvent.isTrusted) void toggleAllSites();
            }}
            data-testid="all-sites"
          />
          <span>
            <strong>Fang på alle sider:</strong> <kbd className="pek-kbd">⇧⌥</kbd> + klikk uten hurtigtasten. En liten lytter på alle sider, som ikke gjør noe før
            du holder ⇧⌥. Aldri i inkognito.
          </span>
        </label>
        {settings.allSites && (
          <label className="pek-lib__field">
            Aldri på disse sidene (én per linje)
            <textarea
              rows={3}
              spellCheck={false}
              value={neverHere}
              placeholder="https://mail.google.com"
              onChange={(event) => setNeverHere(event.target.value)}
              onBlur={() => void save({ ...settings, neverHere: neverHere.split(/\s+/).filter(Boolean) })}
            />
          </label>
        )}
      </section>
      <section className="pek-lib__section">
        <h2>Smaksprofil</h2>
        <p>
          Agenten holder et kort sammendrag av hva du liker (<code>~/.pek/taste.md</code>), fra notatene dine og hva du velger og velger bort. Du kan rette i
          det selv.
        </p>
        <textarea
          className="pek-lib__taste"
          rows={6}
          maxLength={BANK.taste}
          value={draftTaste}
          placeholder="Ingen smaksprofil ennå. Den kommer når en agent har brukt banken."
          onChange={(event) => setDraftTaste(event.target.value)}
          data-testid="taste"
        />
        <div className="pek-lib__taste-foot">
          <span>
            {draftTaste.length}/{BANK.taste}
            {taste?.updatedAt ? ` · sist endret ${new Date(taste.updatedAt).toLocaleString("nb-NO")}` : ""}
          </span>
          <button type="button" className="pek-button pek-button--ref pek-button--sm" disabled={taste !== null && draftTaste === taste.markdown} onClick={(event) => real(event) && void saveTaste()}>
            {tasteSaved ? (
              <>
                <CheckIcon /> Lagret
              </>
            ) : (
              "Lagre"
            )}
          </button>
        </div>
      </section>
      <h2 className="pek-lib__heading">Biblioteket</h2>
    </div>
  );
}

/** The library with its one-time key, or nothing (B1): embedded by anything but Pek, it shows no data and takes no clicks. */
export function Bank() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    void send("claimPanelKey", { key: params.get("key") ?? "" }).then((result) => setAllowed(result.ok && result.data.ok));
  }, []);
  if (allowed === null) return null;
  if (!allowed) return <p className="pek-lib__locked">Åpne biblioteket fra Pek: ikonet i verktøylinjen, eller «alle» i en pin.</p>;
  return <Library />;
}

function Library() {
  // The look follows the settings live (#26). In the panel, the surface is the page's under it (?surface=, read
  // once by the overlay); in the settings, it follows the system, like the settings page around it.
  const theme = useLook();
  const pageSurface = usePageSurface(theme);
  const [pickId, setPickId] = useState<string | null>(params.get("pick"));
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<PekErrorCode | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const loading = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++loading.current;
    const [list, target, open, suggested] = await Promise.all([
      send("libraryReferences", { q: query, ...(tag ? { tag } : {}), limit }),
      send("libraryDraft", {}),
      send("openPicks", {}),
      send("librarySuggestions", {}),
    ]);
    if (ticket !== loading.current) return; // a newer search is on its way
    setNow(Date.now());
    if (!list.ok) {
      setError(list.error);
      setItems([]);
      return;
    }
    setError(null);
    setItems(list.data.items);
    setTotal(list.data.total);
    setTags(list.data.tags);
    setDraft(target.ok ? target.data : null);
    setPicks(open.ok ? open.data : []);
    setSuggestions(suggested.ok ? suggested.data : []);
  }, [query, tag, limit]);

  // Search as you type, a moment after the last key.
  useEffect(() => {
    const timer = setTimeout(() => void load(), query ? 160 : 0);
    return () => clearTimeout(timer);
  }, [load, query]);

  // Captures happen in other tabs: look again when the pointer or focus comes back to the library.
  useEffect(() => {
    let last = 0;
    const again = () => {
      if (Date.now() - last < 1500) return;
      last = Date.now();
      void load();
    };
    document.documentElement.addEventListener("pointerenter", again);
    window.addEventListener("focus", again);
    return () => {
      document.documentElement.removeEventListener("pointerenter", again);
      window.removeEventListener("focus", again);
    };
  }, [load]);

  const toggleAttach = async (item: LibraryItem) => {
    const result = await send("toggleOnDraft", { id: item.id });
    if (result.ok) setDraft((current) => (current ? { ...current, attached: result.data.attached } : current));
    else void load();
  };

  const toggleKeep = async (item: LibraryItem) => {
    setItems((list) => list?.map((it) => (it.id === item.id ? { ...it, keep: !item.keep } : it)) ?? null);
    await send("updateReference", { id: item.id, keep: !item.keep });
    void load();
  };

  const remove = async (id: string) => {
    if (confirmDelete !== id) {
      setConfirmDelete(id);
      setTimeout(() => setConfirmDelete((current) => (current === id ? null : current)), 3000);
      return;
    }
    setConfirmDelete(null);
    setItems((list) => list?.filter((it) => it.id !== id) ?? null);
    await send("deleteReference", { id });
    void load();
  };

  const attached = new Set(draft?.attached ?? []);
  const surface = SETTINGS ? pageSurface : theme === "auto" && params.get("surface") === "light" ? "light" : "dark";
  // Same colour scheme as the page around the iframe, or Chrome paints the iframe opaque (settings mode).
  document.documentElement.style.colorScheme = surface;

  if (pickId) {
    return (
      <div className="pek-layer pek-fonts pek-lib" data-theme={theme} data-surface={surface}>
        <PickView
          id={pickId}
          onDone={(sent) => {
            setPickId(null);
            if (sent) setNotice("Valget er sendt til agenten.");
            void load();
          }}
        />
      </div>
    );
  }

  return (
    <div className="pek-layer pek-fonts pek-lib" data-theme={theme} data-surface={surface} data-mode={SETTINGS ? "settings" : "panel"}>
      {SETTINGS && <SettingsView />}

      {picks.map((pick) => (
        <button key={pick.id} type="button" className="pek-lib__banner" data-testid="pick-banner" onClick={(event) => real(event) && setPickId(pick.id)}>
          <span className="pek-lib__ask-label">Agenten venter på et valg</span>
          {pick.question}
        </button>
      ))}
      {notice && (
        <p className="pek-lib__notice" role="status">
          {notice}
        </p>
      )}

      <label className="pek-lib__search">
        <SearchIcon />
        <input
          type="search"
          placeholder="Søk i notater, beskrivelser, tagger og sider"
          value={query}
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(PAGE);
          }}
        />
      </label>

      {tags.length > 0 && (
        <div className="pek-lib__tags" role="toolbar" aria-label="Tagger">
          {tags.map((t) => (
            <button
              key={t}
              type="button"
              className="pek-lib__tag"
              aria-pressed={tag === t}
              onClick={(event) => {
                if (!real(event)) return;
                setTag(tag === t ? null : t);
                setLimit(PAGE);
              }}
            >
              #{t}
            </button>
          ))}
        </div>
      )}

      {suggestions.length > 0 && (
        <div className="pek-lib__suggestions">
          <button
            type="button"
            className="pek-lib__suggestions-toggle"
            aria-expanded={showSuggestions}
            data-testid="suggestions-toggle"
            onClick={(event) => real(event) && setShowSuggestions((open) => !open)}
          >
            <ChevronIcon />
            Forslag fra agenten ({suggestions.length})
          </button>
          {showSuggestions && (
            <ul className="pek-lib__suggestion-list">
              {suggestions.map((suggestion) => (
                <li key={suggestion.id} className="pek-lib__suggestion" data-testid="suggestion">
                  <span className="pek-lib-card__host">{suggestion.host}</span>
                  <p>{suggestion.why}</p>
                  <div className="pek-lib-card__actions">
                    <a className="pek-button pek-button--sm" href={suggestion.url} target="_blank" rel="noreferrer noopener" title="Åpne siden, og fang det du liker i Pek-modus (⌥⇧P)">
                      <ExternalIcon /> Åpne
                    </a>
                    <button
                      type="button"
                      className="pek-button pek-button--sm pek-button--danger"
                      title="Avvis forslaget"
                      onClick={(event) => {
                        if (!real(event)) return;
                        setSuggestions((list) => list.filter((it) => it.id !== suggestion.id));
                        void send("deleteReference", { id: suggestion.id }).then(() => load());
                      }}
                    >
                      Avvis
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!SETTINGS && (
        <p className="pek-lib__draft" data-testid="library-draft" data-open={draft !== null}>
          {draft ? `Klikk et bilde for å legge det ved utkastet på ${draft.origin.replace(/^https?:\/\//, "")}` : "⌥-klikk noe på localhost for å få et utkast å legge ved"}
        </p>
      )}

      {error && (
        <p className="pek-lib__error">
          <Rich text={ERROR_TEXT[error]} />
        </p>
      )}

      {items !== null && items.length === 0 && !error && (
        <p className="pek-lib__empty">{query || tag ? "Ingen referanser passer." : "Banken er tom. Trykk ⌥⇧P på en side du liker, og klikk et element eller dra over tekst."}</p>
      )}

      <ul className="pek-lib__grid">
        {(items ?? []).map((item) => {
          const expiry = expiryLabel(item.expiresAt, now);
          const isAttached = attached.has(item.id);
          return (
            <li key={item.id} className="pek-lib-card" data-attached={isAttached} data-testid="library-card">
              <button
                type="button"
                className="pek-lib-card__thumb"
                disabled={!draft}
                aria-pressed={isAttached}
                title={draft ? (isAttached ? "Ta bort fra utkastet" : "Legg ved utkastet") : "Ingen pin under arbeid"}
                onClick={(event) => real(event) && void toggleAttach(item)}
              >
                <Thumb item={item} mark={draft ? (isAttached ? "check" : "plus") : null} />
              </button>
              <div className="pek-lib-card__meta">
                <span className="pek-lib-card__host">{item.host}</span>
                {item.kind === "text" && <span className="pek-lib-card__kind">tekst</span>}
                <span className="pek-lib-card__expiry" data-soon={expiry.soon}>
                  {expiry.text}
                </span>
              </div>
              {item.typography && <p className="pek-lib-card__type" title="Typografien teksten står i">{typographyLine(item.typography)}</p>}
              {item.note && <p className="pek-lib-card__note">{item.note}</p>}
              {item.description && <p className="pek-lib-card__desc">{item.description}</p>}
              {item.tags.length > 0 && <p className="pek-lib-card__tags">{item.tags.map((t) => `#${t}`).join(" ")}</p>}
              <div className="pek-lib-card__actions">
                <button
                  type="button"
                  className="pek-button pek-button--sm pek-button--icon pek-lib__keep"
                  aria-pressed={item.keep}
                  data-testid="library-keep"
                  title={item.keep ? "Beholdes (klikk for å la den utløpe igjen)" : "Behold: utløper aldri"}
                  onClick={(event) => real(event) && void toggleKeep(item)}
                >
                  <PinIcon />
                </button>
                <a className="pek-button pek-button--sm pek-button--icon" href={item.url} target="_blank" rel="noreferrer noopener" title="Åpne siden den er fra" aria-label="Åpne siden den er fra">
                  <ExternalIcon />
                </a>
                <button
                  type="button"
                  className={`pek-button pek-button--sm pek-button--danger${confirmDelete === item.id ? "" : " pek-button--icon"}`}
                  data-confirm={confirmDelete === item.id}
                  title={confirmDelete === item.id ? "Klikk igjen for å slette" : "Slett"}
                  onClick={(event) => real(event) && void remove(item.id)}
                >
                  {confirmDelete === item.id ? "Slett?" : <TrashIcon />}
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {items !== null && items.length < total && (
        <button type="button" className="pek-lib__more" onClick={(event) => real(event) && setLimit((n) => n + PAGE)}>
          Vis flere ({total - items.length})
        </button>
      )}

      <footer className="pek-lib__foot">
        <span>
          {total} {total === 1 ? "referanse" : "referanser"} · ryddes etter {BANK.expiryDays} dager uten bruk
        </span>
        {!SETTINGS && (
          <button type="button" className="pek-button pek-button--ghost pek-button--sm pek-button--icon" title="Innstillinger" aria-label="Innstillinger" onClick={(event) => real(event) && void browser.runtime.openOptionsPage()}>
            <GearIcon />
          </button>
        )}
      </footer>
    </div>
  );
}
