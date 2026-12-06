// The library (plan §7.11): everything in the bank, searchable. An extension page, so the page it
// floats over cannot read it; it talks to the daemon only through background, like the rest of Pek.
// Three ways in:
//   - the floating panel (bank.html): the library; a click on a picture attaches it to the pin draft
//     open on localhost (this tab's, else the newest), and again takes it off;
//   - bank.html?pick=<id>: the agent asks you to pick among a few (pick_references);
//   - bank.html?mode=settings: the References tab in the settings, with where to capture and the
//     taste profile above a wider library.
import type { Pick } from "@pek/shared";
import { BANK, LIMITS } from "@pek/shared/limits";
import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeTag, parseTags } from "@/lib/design-capture";
import { ERROR_TEXT, type LibraryItem, type LibraryTarget, type PekErrorCode, type SuggestionItem } from "@/lib/messages";
import { expiryLabel } from "@/lib/panel";
import { CONTACT_PROBLEMS, libraryErrorAfter } from "@/lib/status";
import { pinsLabel } from "@/lib/picker";
import { shownOnly, span, toggle, toggleAll } from "@/lib/selection";
import { onDaemonContact, send } from "@/lib/send";
import { typographyLine } from "@/lib/typography";
import { CheckIcon, CloseIcon, ExternalIcon, GearIcon, PenIcon, PinIcon, PlusIcon, SearchIcon, SparkIcon, TrashIcon } from "@/lib/ui/icons";
import { Rich } from "@/lib/ui/rich";
import { useLook, usePageSurface } from "@/lib/ui/use-look";
import { useWakeShortcut } from "@/lib/ui/use-shortcut";

const PAGE = 24;
const params = new URLSearchParams(location.search);
const SETTINGS = params.get("mode") === "settings";


/** Only real clicks: the library is ours, but keep the same rule as every other Pek control. */
function real(event: { isTrusted: boolean; detail: number }): boolean {
  return event.isTrusted && event.detail > 0;
}

function Thumb({ item, mark }: { item: LibraryItem; mark: "check" | "plus" | null }) {
  return (
    <>
      {item.thumb ? <img src={item.thumb} alt="" /> : <span className="pek-lib-card__none">{item.host}</span>}
      {item.pictures > 1 && <span className="pek-lib-card__pictures" data-testid="library-pictures">{item.pictures} bilder</span>}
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

/** The «Referanser» tab (plan §7.11): the taste profile. «Fang» is on the General tab since #32. */
function SettingsView() {
  const [taste, setTaste] = useState<{ markdown: string; updatedAt: string | null } | null>(null);
  const [draftTaste, setDraftTaste] = useState("");
  const [tasteSaved, setTasteSaved] = useState(false);

  useEffect(() => {
    void send("getTaste", {}).then((result) => {
      if (!result.ok) return;
      setTaste(result.data);
      setDraftTaste(result.data.markdown);
    });
  }, []);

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
          placeholder="Ingen smaksprofil ennå. Den kommer når en agent har brukt biblioteket."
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
  if (!allowed) return <p className="pek-lib__locked">Åpne biblioteket fra Pek: bibliotekknappen på skinnen i Pek-modus, «alle» i en pin, eller fanen «Referanser» i innstillingene.</p>;
  return <Library />;
}

function Library() {
  // The look follows the settings live (#26). In the panel, the surface is the page's under it (?surface=, read
  // once by the overlay); in the settings, it follows the system, like the settings page around it.
  const theme = useLook();
  const shortcut = useWakeShortcut();
  const pageSurface = usePageSurface(theme);
  const [pickId, setPickId] = useState<string | null>(params.get("pick"));
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [target, setTarget] = useState<LibraryTarget | null>(null);
  const [devTab, setDevTab] = useState(false);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [notice, setNotice] = useState<{ text: string; action?: { label: string; run: () => void }; tone?: "error" } | null>(null);
  /** The card whose note and #tags are being changed (#40), and what is in the field. */
  const [editingNote, setEditingNote] = useState<{ id: string; text: string } | null>(null);
  /** «Avvis» on a suggestion waits a moment before it is deleted, so «Angre» can bring it back (#40). */
  const dismissals = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [error, setError] = useState<PekErrorCode | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  /** Cards picked for doing something to several at once (#31). Only those still shown count. */
  const [picked, setPicked] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const [newTag, setNewTag] = useState("");
  const loading = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++loading.current;
    const [list, attach, open, suggested] = await Promise.all([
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
    // In the settings the library attaches to nothing (#40): a draft in another tab would change out of sight.
    setTarget(!SETTINGS && attach.ok ? attach.data.target : null);
    setDevTab(!SETTINGS && attach.ok && attach.data.devTab);
    setPicks(open.ok ? open.data : []);
    // One dismissed a moment ago is still on disk until its «Angre» is gone: not back in the list meanwhile.
    setSuggestions(suggested.ok ? suggested.data.filter((suggestion) => !dismissals.current.has(suggestion.id)) : []);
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

  const say = (text: string, action?: { label: string; run: () => void }, tone?: "error") => {
    const next = { text, action, tone };
    setNotice(next);
    setTimeout(() => setNotice((current) => (current === next ? null : current)), action ? 8000 : 4000);
  };

  // Esc in the panel (#40): the tab closes the top of Pek's layers (the library, unless a box is above it), as Esc
  // there would. The panel is a frame of its own, so the page's key listener never hears it. Not in the settings.
  useEffect(() => {
    if (SETTINGS) return;
    const onKey = (event: KeyboardEvent) => {
      // A field that took the key for itself (the note being changed) has called preventDefault.
      if (event.key !== "Escape" || !event.isTrusted || event.isComposing || event.defaultPrevented || event.repeat) return;
      event.preventDefault();
      void send("escInLibrary", {});
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** What went wrong, in the library's own line (#40): in red, with `code` as code. */
  const fail = (error: PekErrorCode) => say(ERROR_TEXT[error], undefined, "error");

  // Any call that finds the daemon gone says so here too (#40); one that reaches it again takes the warning away.
  // Back in contact: the list is fetched again, or «Biblioteket er tomt» would show what the failed load left.
  const errorRef = useRef(error);
  errorRef.current = error;
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(
    () =>
      onDaemonContact((contact) => {
        const before = errorRef.current;
        const next = libraryErrorAfter(before, contact);
        errorRef.current = next;
        setError(next);
        if (before && CONTACT_PROBLEMS.includes(before) && next === null) void loadRef.current();
      }),
    [],
  );

  /** The note and #tags in one field, as when it was captured: «liker luften #pris». */
  const startNote = (item: LibraryItem) => setEditingNote({ id: item.id, text: [item.note ?? "", ...item.tags.map((t) => `#${t}`)].filter(Boolean).join(" ") });
  const saveNote = async (id: string, text: string) => {
    const { note, tags } = parseTags(text);
    setEditingNote(null);
    setItems((list) => list?.map((it) => (it.id === id ? { ...it, note: note || undefined, tags } : it)) ?? null);
    const result = await send("updateReference", { id, note, tags });
    if (!result.ok) {
      // Not saved: the field again, with what was written.
      fail(result.error);
      setEditingNote({ id, text });
    }
    void load();
  };

  /** «Avvis»: the suggestion goes now, and is deleted when «Angre» is no longer offered (or the library closes). */
  const dismiss = (suggestion: SuggestionItem) => {
    setSuggestions((list) => list.filter((it) => it.id !== suggestion.id));
    const gone = () => {
      dismissals.current.delete(suggestion.id);
      void send("deleteReference", { id: suggestion.id }).then(() => load());
    };
    dismissals.current.set(suggestion.id, setTimeout(gone, 8000));
    say("Forslaget er avvist", {
      label: "Angre",
      run: () => {
        clearTimeout(dismissals.current.get(suggestion.id));
        dismissals.current.delete(suggestion.id);
        setNotice(null);
        void load();
      },
    });
  };
  useEffect(() => {
    // Closing the library (or the page) carries out what was dismissed.
    const flush = () => {
      for (const [id, timer] of dismissals.current) {
        clearTimeout(timer);
        void send("deleteReference", { id });
      }
      dismissals.current.clear();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  const toggleAttach = async (item: LibraryItem) => {
    // Picked pins only get references: one they all have already stays (#31).
    if (target?.kind === "pins" && target.attached.includes(item.id)) return;
    const result = await send("toggleOnDraft", { id: item.id });
    if (!result.ok) {
      fail(result.error);
      return void load();
    }
    setTarget((current) => (current ? { ...current, attached: result.data.attached } : current));
    if (result.data.skipped) say(`${result.data.skipped} av pinsene har allerede ${LIMITS.references} referanser, og fikk den ikke.`);
  };

  const toggleKeep = async (item: LibraryItem) => {
    setItems((list) => list?.map((it) => (it.id === item.id ? { ...it, keep: !item.keep } : it)) ?? null);
    const result = await send("updateReference", { id: item.id, keep: !item.keep });
    if (!result.ok) fail(result.error); // said, and the list shows it as it is again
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
    const result = await send("deleteReference", { id });
    if (!result.ok) fail(result.error);
    void load();
  };

  // ---- several at once (#31) ----

  const shown = (items ?? []).map((item) => item.id);
  const chosen = shownOnly(picked, shown);
  const chosenItems = (items ?? []).filter((item) => chosen.includes(item.id));

  const pick = (id: string, shiftKey: boolean) => {
    // The anchor is read now: the updater runs at render, after it has moved to this card.
    const from = shiftKey ? anchor.current : null;
    setPicked((list) => (from !== null ? span(shown, shownOnly(list, shown), from, id) : toggle(shownOnly(list, shown), id)));
    anchor.current = id;
  };

  const bulk = async (change: { keep?: boolean; addTag?: string; removeTag?: string; remove?: true }, done: (n: number) => string) => {
    const ids = chosen;
    if (!ids.length) return;
    const result = await send("bulkReferences", { ids, ...change });
    // Whatever happened, show the bank as it is now.
    void load();
    if (!result.ok) return fail(result.error);
    say(
      done(result.data.done) +
        (result.data.skipped ? ` ${result.data.skipped} hadde allerede ${LIMITS.refTags} tagger.` : "") +
        (result.data.failed ? ` ${result.data.failed} fantes ikke lenger.` : ""),
    );
    if (change.remove) setPicked([]);
  };

  const addTag = async () => {
    const t = normalizeTag(newTag);
    if (!t) return say("En tagg er ett ord: bokstaver, tall, - og _.");
    setNewTag("");
    await bulk({ addTag: t }, (n) => `#${t} lagt til på ${n}.`);
  };

  const attachChosen = async () => {
    if (target) {
      const result = await send("attachMany", { ids: chosen });
      if (!result.ok) return fail(result.error);
      setTarget((current) => (current ? { ...current, attached: result.data.attached } : current));
      const where = target.kind === "pins" ? pinsLabel(target.numbers) : "utkastet";
      say(result.data.skipped ? `Lagt ved ${where}, men ${result.data.skipped} fikk ikke plass (maks ${LIMITS.references} per pin).` : `Lagt ved ${where}.`);
      return;
    }
    // No draft and no picked pins: a pin for the whole page, with these on it, to send to a session (#31).
    const result = await send("newPinWith", { ids: chosen });
    if (!result.ok) return say(result.error === "not_allowed" ? "Åpne biblioteket fra skinnen på localhost-siden din, så kan de bli en pin." : ERROR_TEXT[result.error]);
    setPicked([]);
    say("Ny pin for hele siden, med referansene på. Skriv hva du vil, og send den til en økt.");
  };

  const attached = new Set(target?.attached ?? []);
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
            if (sent) setNotice({ text: "Valget er sendt til agenten." });
            void load();
          }}
        />
      </div>
    );
  }

  const targetLine = !target
    ? devTab
      ? "⌥-klikk noe på siden for et utkast å legge ved, eller velg kort og lag en ny pin med dem"
      : "⌥-klikk noe på localhost for å få et utkast å legge ved"
    : target.kind === "pins"
      ? `Klikk et bilde for å legge det ved ${pinsLabel(target.numbers)}`
      : `Klikk et bilde for å legge det ved utkastet på ${target.origin.replace(/^https?:\/\//, "")}`;
  const keepAll = chosenItems.length > 0 && chosenItems.every((item) => item.keep);
  const chosenTags = [...new Set(chosenItems.flatMap((item) => item.tags))].slice(0, 8);
  const posters = !query && !tag ? suggestions : [];

  return (
    <div className="pek-layer pek-fonts pek-lib" data-theme={theme} data-surface={surface} data-mode={SETTINGS ? "settings" : "panel"}>
      {SETTINGS && <SettingsView />}

      {picks.map((open) => (
        <button key={open.id} type="button" className="pek-lib__banner" data-testid="pick-banner" onClick={(event) => real(event) && setPickId(open.id)}>
          <span className="pek-lib__ask-label">Agenten venter på et valg</span>
          {open.question}
        </button>
      ))}
      {notice && (
        <p className="pek-lib__notice" role="status" data-testid="library-notice" data-tone={notice.tone}>
          <Rich text={notice.text} />
          {notice.action && (
            <button
              type="button"
              className="pek-button pek-button--sm pek-button--soft"
              data-testid="library-notice-action"
              onClick={(event) => {
                if (!real(event)) return;
                const run = notice.action?.run;
                setNotice(null);
                run?.();
              }}
            >
              {notice.action.label}
            </button>
          )}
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

      {!SETTINGS && (
        <p className="pek-lib__draft" data-testid="library-draft" data-open={target !== null} data-target={target?.kind}>
          {targetLine}
        </p>
      )}

      {error && (
        <p className="pek-lib__error" role="alert" data-testid="library-error" data-error={error}>
          <Rich text={ERROR_TEXT[error]} />
          {CONTACT_PROBLEMS.includes(error) && (
            <button type="button" className="pek-button pek-button--sm pek-button--soft" data-testid="library-retry" onClick={(event) => real(event) && void load()}>
              Prøv igjen
            </button>
          )}
        </p>
      )}

      {items !== null && items.length === 0 && posters.length === 0 && !error && (
        <p className="pek-lib__empty">{query || tag ? "Ingen referanser passer." : `Biblioteket er tomt. Trykk ${shortcut || "på Pek-ikonet"} på en side du liker, og klikk et element eller dra over tekst.`}</p>
      )}

      <ul className="pek-lib__grid">
        {/* The agent's suggestions first: they wait for a yes or no, and go by themselves after 14 days (#32). */}
        {posters.map((suggestion) => (
          <Poster
            key={suggestion.id}
            suggestion={suggestion}
            onDismiss={() => dismiss(suggestion)}
          />
        ))}
        {(items ?? []).map((item) => {
          const expiry = expiryLabel(item.expiresAt, now);
          const isAttached = attached.has(item.id);
          const isPicked = chosen.includes(item.id);
          const onPins = target?.kind === "pins";
          return (
            <li key={item.id} className="pek-lib-card" data-id={item.id} data-attached={isAttached} data-picked={isPicked || undefined} data-testid="library-card">
              <button
                type="button"
                role="checkbox"
                className="pek-lib-card__check"
                aria-checked={isPicked}
                aria-label="Velg"
                title="Velg (⇧-klikk for alle imellom)"
                data-testid="library-check"
                onClick={(event) => real(event) && pick(item.id, event.shiftKey)}
              >
                <CheckIcon />
              </button>
              <button
                type="button"
                className="pek-lib-card__thumb"
                disabled={!target}
                aria-pressed={isAttached}
                title={
                  !target
                    ? "Ingen åpent utkast eller valgte pins å legge ved"
                    : onPins
                      ? isAttached
                        ? "Ligger på alle de valgte pinsene"
                        : `Legg ved ${pinsLabel(target.numbers)}`
                      : isAttached
                        ? "Ta bort fra utkastet"
                        : "Legg ved utkastet"
                }
                onClick={(event) => real(event) && void toggleAttach(item)}
              >
                <Thumb item={item} mark={target ? (isAttached ? "check" : "plus") : null} />
              </button>
              <div className="pek-lib-card__meta">
                <span className="pek-lib-card__host">{item.host}</span>
                {item.kind === "text" && <span className="pek-lib-card__kind">tekst</span>}
                <span className="pek-lib-card__expiry" data-soon={expiry.soon}>
                  {expiry.text}
                </span>
              </div>
              {item.typography && <p className="pek-lib-card__type" title="Typografien teksten står i">{typographyLine(item.typography)}</p>}
              {editingNote?.id === item.id ? (
                <label className="pek-lib-card__edit" data-testid="library-note-editor">
                  <textarea
                    className="pek-lib-card__field"
                    rows={3}
                    autoFocus
                    // The note, and room for the #tags after it (lib/design-capture.ts parseTags caps both).
                    maxLength={LIMITS.refNote + LIMITS.refTags * (LIMITS.refTag + 2)}
                    value={editingNote.text}
                    placeholder="Hva du liker her #tagg"
                    onChange={(event) => {
                      if (!event.nativeEvent.isTrusted) return;
                      const text = event.target.value;
                      setEditingNote((current) => (current?.id === item.id ? { ...current, text } : current));
                    }}
                    onKeyDown={(event) => {
                      if (!event.nativeEvent.isTrusted || event.nativeEvent.isComposing) return;
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        void saveNote(item.id, editingNote.text);
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        setEditingNote(null);
                      }
                    }}
                  />
                  <span className="pek-lib-card__keys">⏎ lagre · esc avbryt · #ord blir tagger</span>
                </label>
              ) : (
                <>
                  {item.note && <p className="pek-lib-card__note">{item.note}</p>}
                  {item.description && <p className="pek-lib-card__desc">{item.description}</p>}
                  {item.tags.length > 0 && <p className="pek-lib-card__tags" data-testid="library-tags">{item.tags.map((t) => `#${t}`).join(" ")}</p>}
                </>
              )}
              <div className="pek-lib-card__actions">
                <button
                  type="button"
                  className="pek-button pek-button--sm pek-button--icon"
                  data-testid="library-edit-note"
                  title="Endre notatet og taggene"
                  aria-label="Endre notatet og taggene"
                  onClick={(event) => real(event) && startNote(item)}
                >
                  <PenIcon />
                </button>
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

      {/* The bar for the picked cards and the footer stick to the bottom together. */}
      <div className="pek-lib__bottom">
      {chosen.length > 0 && (
        <div className="pek-lib__bulk" role="toolbar" aria-label="De valgte referansene" data-testid="library-bulk">
          <div className="pek-lib__bulk-row">
            <span className="pek-lib__bulk-n">{chosen.length} valgt</span>
            <button type="button" className="pek-button pek-button--ghost pek-button--sm" data-testid="library-pick-all" onClick={(event) => real(event) && setPicked((list) => toggleAll(shownOnly(list, shown), shown))}>
              {chosen.length === shown.length ? "Ingen" : "Alle"}
            </button>
            <span style={{ marginLeft: "auto" }} />
            <button
              type="button"
              className="pek-button pek-button--sm pek-button--icon pek-lib__keep"
              aria-pressed={keepAll}
              data-testid="library-bulk-keep"
              title={keepAll ? "La dem utløpe igjen" : "Behold alle: utløper aldri"}
              onClick={(event) => real(event) && void bulk({ keep: !keepAll }, (n) => (keepAll ? `${n} kan utløpe igjen.` : `${n} beholdes.`))}
            >
              <PinIcon />
            </button>
            <button
              type="button"
              className={`pek-button pek-button--sm pek-button--danger${confirmDelete === BULK ? "" : " pek-button--icon"}`}
              data-testid="library-bulk-delete"
              data-confirm={confirmDelete === BULK}
              title={confirmDelete === BULK ? "Klikk igjen for å slette alle de valgte" : "Slett de valgte"}
              onClick={(event) => {
                if (!real(event)) return;
                if (confirmDelete !== BULK) {
                  setConfirmDelete(BULK);
                  setTimeout(() => setConfirmDelete((current) => (current === BULK ? null : current)), 3000);
                  return;
                }
                setConfirmDelete(null);
                void bulk({ remove: true }, (n) => `${n} slettet.`);
              }}
            >
              {confirmDelete === BULK ? `Slett ${chosen.length}?` : <TrashIcon />}
            </button>
            {!SETTINGS && (
              <button
                type="button"
                className="pek-button pek-button--ref pek-button--sm"
                data-testid="library-bulk-attach"
                disabled={(!target && !devTab) || chosen.length > LIMITS.references}
                title={
                  chosen.length > LIMITS.references
                    ? `En pin tar maks ${LIMITS.references} referanser: velg færre`
                    : target
                    ? target.kind === "pins"
                      ? `Legg dem ved ${pinsLabel(target.numbers)}`
                      : "Legg dem ved utkastet (maks 10)"
                    : devTab
                      ? "En ny pin for hele siden, med disse på: skriv hva du vil, og send den til en økt"
                      : "Åpne biblioteket fra skinnen på localhost-siden din, så kan de bli en pin"
                }
                onClick={(event) => real(event) && void attachChosen()}
              >
                {target ? "Legg ved" : "Ny pin med disse"}
              </button>
            )}
          </div>
          <div className="pek-lib__bulk-row">
            <form
              className="pek-lib__bulk-tag"
              onSubmit={(event) => {
                event.preventDefault();
                void addTag();
              }}
            >
              <input
                type="text"
                value={newTag}
                maxLength={31}
                placeholder="#tagg på alle"
                spellCheck={false}
                aria-label="Tagg på alle de valgte"
                data-testid="library-bulk-tag"
                onChange={(event) => setNewTag(event.target.value)}
              />
              <button type="submit" className="pek-button pek-button--sm pek-button--icon" aria-label="Legg til taggen" title="Legg til taggen på alle" disabled={!newTag.trim()}>
                <PlusIcon />
              </button>
            </form>
            {chosenTags.map((t) => (
              <button
                key={t}
                type="button"
                className="pek-lib__tag pek-lib__tag--off"
                data-testid="library-bulk-untag"
                title={`Ta bort #${t} fra alle de valgte`}
                onClick={(event) => real(event) && void bulk({ removeTag: t }, (n) => `#${t} tatt bort fra ${n}.`)}
              >
                #{t} <CloseIcon />
              </button>
            ))}
          </div>
        </div>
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
    </div>
  );
}

/** The confirm state of «Slett» for the picked cards, beside the one of each card (an id). */
const BULK = "\u0000bulk";

/**
 * An agent's suggestion as a small poster (#32): its colours as stripes where a picture would be, its title large,
 * the host small and the font below. Marked as the agent's (the spark, a dashed blue edge); «why» is in the tooltip.
 * Without colours, the host stands large on the reference colour, so the card is never empty. Everything from the
 * agent is text; the colours are #rrggbb (checked by the daemon and again by background).
 */
function Poster({ suggestion, onDismiss }: { suggestion: SuggestionItem; onDismiss: () => void }) {
  const palette = (suggestion.palette ?? []).filter((color) => /^#[0-9a-f]{6}$/i.test(color));
  const shortcut = useWakeShortcut();
  return (
    <li className="pek-lib-card pek-lib-card--poster" data-id={suggestion.id} data-testid="suggestion" title={`Fra agenten: ${suggestion.why}`}>
      <div className="pek-lib-poster" aria-hidden="true">
        {palette.length ? (
          <span className="pek-lib-poster__stripes" data-testid="poster-stripes">
            {palette.map((color, index) => (
              <span key={index} style={{ background: color }} />
            ))}
          </span>
        ) : (
          <span className="pek-lib-poster__host">{suggestion.host}</span>
        )}
        <span className="pek-lib-poster__badge">
          <SparkIcon /> fra agenten
        </span>
      </div>
      <p className="pek-lib-poster__title">{suggestion.title ?? suggestion.host}</p>
      <div className="pek-lib-card__meta">
        <span className="pek-lib-card__host">{suggestion.host}</span>
        {suggestion.font && <span className="pek-lib-poster__font">{suggestion.font}</span>}
      </div>
      <p className="pek-lib-poster__why">{suggestion.why}</p>
      <div className="pek-lib-card__actions">
        <a className="pek-button pek-button--sm" href={suggestion.url} target="_blank" rel="noreferrer noopener" title={`Åpne siden, og fang det du liker i Pek-modus${shortcut ? ` (${shortcut})` : ""}`}>
          <ExternalIcon /> Åpne
        </a>
        <button type="button" className="pek-button pek-button--sm pek-button--danger" title="Avvis forslaget" data-testid="suggestion-dismiss" onClick={(event) => real(event) && onDismiss()}>
          Avvis
        </button>
      </div>
    </li>
  );
}
