import { Children, useEffect, useState, type ReactNode } from "react";
import { ERROR_TEXT } from "@/lib/messages";
import { send } from "@/lib/send";
import { LOOK_KEY, type Theme } from "@/lib/look";
import { DEFAULT_REF_SETTINGS, normalizeRefSettings, REF_SETTINGS_KEY, type RefSettings } from "@/lib/ref-settings";
import { DEFAULT_PORT, normalizeSettings, SCREENSHOT_ORIGINS, SETTINGS_KEY, type Settings } from "@/lib/settings";
import { CameraIcon, CheckIcon, Kbd, LookIcon, PlugIcon, PointerIcon } from "@/lib/ui/icons";
import { Rich } from "@/lib/ui/rich";
import { useLook, usePageSurface } from "@/lib/ui/use-look";

type Connection = { state: "idle" } | { state: "checking" } | { state: "ok"; version: string } | { state: "error"; message: string };

const VERSION = browser.runtime.getManifest().version;

/**
 * Pek's settings (plan §7.8, #26): status first (daemon, screenshots, look), the setup steps only while something
 * is missing, and the keys as keycaps. In the overlay's tokens and components, following the chosen look:
 * «Alltid mørkt» is ink, «Følger siden» follows the system. One width for both tabs, so the header never moves.
 */
export function Options() {
  const [settings, setSettings] = useState<Settings>({ token: "", port: DEFAULT_PORT });
  const [loaded, setLoaded] = useState(false);
  const [connection, setConnection] = useState<Connection>({ state: "idle" });
  const [editing, setEditing] = useState(false);
  const [screenshots, setScreenshots] = useState<boolean | null>(null);
  const [shortcut, setShortcut] = useState<string | null>(null);
  // «Fang» (#32): Pek-modus and the listener on all sites, beside the screenshots that need the same permission.
  const [refSettings, setRefSettings] = useState<RefSettings>(DEFAULT_REF_SETTINGS);
  const [neverHere, setNeverHere] = useState("");
  const stored = useLook();
  // The choice shows at once; storage confirms it a moment later (and a change from elsewhere wins then).
  const [picked, setPicked] = useState<Theme | null>(null);
  useEffect(() => setPicked(null), [stored]);
  const theme = picked ?? stored;
  const surface = usePageSurface(theme);
  // «Referanser» (plan §7.11) is the library page in settings mode, in an iframe.
  const [tab, setTab] = useState<"general" | "references">(location.hash === "#referanser" ? "references" : "general");
  const [libraryKey, setLibraryKey] = useState<string | null>(null);
  useEffect(() => {
    if (tab !== "references") return;
    // The library page shows nothing without a one-time key (B1).
    void send("issuePanelKey", {}).then((result) => setLibraryKey(result.ok ? result.data.key : ""));
  }, [tab]);

  useEffect(() => {
    document.documentElement.style.colorScheme = surface;
    document.documentElement.dataset.surface = surface;
  }, [surface]);

  async function check() {
    setConnection({ state: "checking" });
    const result = await send("health", {});
    setConnection(result.ok ? { state: "ok", version: result.data.version } : { state: "error", message: ERROR_TEXT[result.error] });
    if (result.ok) setEditing(false);
  }

  useEffect(() => {
    void browser.storage.local.get(SETTINGS_KEY).then((stored) => {
      const value = normalizeSettings(stored[SETTINGS_KEY]);
      setSettings(value);
      setLoaded(true);
      if (value.token) void check();
    });
    void browser.permissions.contains({ origins: SCREENSHOT_ORIGINS }).then(setScreenshots);
    void browser.commands.getAll().then((commands) => setShortcut(commands.find((c) => c.name === "wake-capture")?.shortcut || ""));
    void browser.storage.local.get(REF_SETTINGS_KEY).then((stored) => {
      const value = normalizeRefSettings(stored[REF_SETTINGS_KEY]);
      setRefSettings(value);
      setNeverHere(value.neverHere.join("\n"));
    });
  }, []);

  async function saveRefSettings(next: RefSettings) {
    const value = normalizeRefSettings(next);
    setRefSettings(value);
    setNeverHere(value.neverHere.join("\n"));
    await browser.storage.local.set({ [REF_SETTINGS_KEY]: value });
  }

  async function toggleAllSites() {
    if (refSettings.allSites) return saveRefSettings({ ...refSettings, allSites: false });
    // The listener needs «alle nettsteder», the same permission as screenshots: asked inside the click.
    const ok = screenshots || (await browser.permissions.request({ origins: SCREENSHOT_ORIGINS }));
    setScreenshots(ok);
    if (ok) await saveRefSettings({ ...refSettings, allSites: true });
  }

  function chooseTab(next: "general" | "references") {
    setTab(next);
    history.replaceState(null, "", next === "references" ? "#referanser" : "#");
  }

  async function chooseTheme(next: Theme) {
    setPicked(next);
    await browser.storage.local.set({ [LOOK_KEY]: { theme: next } });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const value = normalizeSettings(settings);
    setSettings(value);
    await browser.storage.local.set({ [SETTINGS_KEY]: value });
    await check();
  }

  async function toggleScreenshots() {
    // Must run inside the click handler: Chrome only shows the prompt for a user gesture.
    const granted = screenshots
      ? !(await browser.permissions.remove({ origins: SCREENSHOT_ORIGINS }))
      : await browser.permissions.request({ origins: SCREENSHOT_ORIGINS });
    setScreenshots(granted);
  }

  const connected = connection.state === "ok";
  const showSetup = loaded && (!connected || editing) && connection.state !== "checking";
  const daemonChip =
    connection.state === "ok" ? (
      <>
        Tilkoblet · pek {connection.version}
      </>
    ) : connection.state === "checking" ? (
      "Tester …"
    ) : connection.state === "error" ? (
      "Ikke koblet til"
    ) : (
      "Ikke satt opp"
    );

  return (
    <div className="pek-layer pek-fonts pek-page" data-theme={theme} data-surface={surface}>
      <main className="pek-page__main">
        <header className="pek-page__head">
          <img className="pek-page__logo" src="/icon/48.png" alt="" width={30} height={30} />
          <h1>Pek</h1>
          <span className="pek-page__version" data-testid="version" title="Versjonen av extensionen">
            {VERSION}
          </span>
          <nav className="pek-tabs" role="tablist" aria-label="Innstillinger">
            <button type="button" role="tab" aria-selected={tab === "general"} onClick={() => chooseTab("general")}>
              Generelt
            </button>
            <button type="button" role="tab" aria-selected={tab === "references"} onClick={() => chooseTab("references")} data-testid="tab-references">
              Referanser
            </button>
          </nav>
        </header>

        {tab === "references" ? (
          libraryKey !== null && <iframe className="references" src={`/bank.html?mode=settings&key=${libraryKey}`} title="Pek – referanser" />
        ) : (
          <div className="pek-general">
            <section className="pek-card-box" aria-label="Status">
              <Row
                icon={<PlugIcon />}
                title="Daemon"
                status={
                  <span className="pek-state" data-status={connected ? "ok" : connection.state === "error" ? "error" : "off"} data-testid="connection">
                    {daemonChip}
                  </span>
                }
                action={
                  connected && !editing ? (
                    <button type="button" className="pek-button pek-button--ghost pek-button--sm" onClick={() => setEditing(true)}>
                      Endre
                    </button>
                  ) : null
                }
              >
                {connected && connection.version !== VERSION && (
                  <p className="pek-row__note pek-row__note--warn" data-testid="version-mismatch">
                    Daemonen er {connection.version}, extensionen {VERSION}. Start daemonen på nytt etter en oppdatering (<code>pek start</code>).
                  </p>
                )}
                {connection.state === "error" && (
                  <p className="pek-row__note pek-row__note--error">
                    <Rich text={connection.message} />
                  </p>
                )}
                {showSetup && (
                  <form className="pek-setup" onSubmit={save}>
                    <ol className="pek-setup__steps">
                      <li>
                        Start daemonen i en terminal: <code>pek start</code>
                      </li>
                      <li>
                        Lim inn tokenet fra <code>pek token</code>:
                      </li>
                    </ol>
                    <div className="pek-setup__fields">
                      <label className="pek-setup__token">
                        <span>Token</span>
                        <input
                          className="pek-field"
                          name="token"
                          type="password"
                          autoComplete="off"
                          spellCheck={false}
                          value={settings.token}
                          disabled={!loaded}
                          onChange={(event) => setSettings({ ...settings, token: event.target.value })}
                        />
                      </label>
                      <label className="pek-setup__port">
                        <span>Port</span>
                        <input
                          className="pek-field"
                          name="port"
                          type="number"
                          min={1}
                          max={65535}
                          value={settings.port}
                          disabled={!loaded}
                          onChange={(event) => setSettings({ ...settings, port: Number(event.target.value) })}
                        />
                      </label>
                      <button type="submit" className="pek-button pek-button--primary" disabled={!loaded}>
                        Lagre og test
                      </button>
                    </div>
                  </form>
                )}
              </Row>

              <Row
                icon={<CameraIcon />}
                title="Skjermbilder"
                status={
                  <span className="pek-state" data-status={screenshots ? "ok" : "off"} data-testid="screenshots" data-state={screenshots === null ? "unknown" : screenshots ? "on" : "off"}>
                    {screenshots === null ? "…" : screenshots ? "På" : "Av"}
                  </span>
                }
                action={
                  <button type="button" className={`pek-button pek-button--sm ${screenshots ? "pek-button--ghost" : "pek-button--primary"}`} onClick={() => void toggleScreenshots()} disabled={screenshots === null}>
                    {screenshots ? "Slå av" : "Tillat"}
                  </button>
                }
              >
                <p className="pek-row__hint">Et utsnitt av elementet følger pinen. Bildet går bare til daemonen på maskinen din.</p>
              </Row>

              <Row
                icon={<PointerIcon />}
                title="Pek-modus og fanging"
                status={
                  <span className="pek-state" data-status={refSettings.allSites ? "ok" : "off"} data-testid="all-sites-state">
                    {refSettings.allSites ? "⌥⇧-klikk overalt" : "Med hurtigtasten"}
                  </span>
                }
              >
                <p className="pek-row__hint">
                  <Kbd>{shortcut || "⌥⇧P"}</Kbd> eller Pek-ikonet slår på Pek-modus i fanen: klikk, dra over tekst eller dra et område, uten å holde noe. På
                  localhost blir det pins, ellers referanser. <Kbd>esc</Kbd> avslutter.
                  {shortcut === "" && " Hurtigtasten er ikke satt: velg den på chrome://extensions/shortcuts."}
                </p>
                <label className="pek-check">
                  <input
                    type="checkbox"
                    checked={refSettings.allSites}
                    onChange={(event) => {
                      if (event.nativeEvent.isTrusted) void toggleAllSites();
                    }}
                    data-testid="all-sites"
                  />
                  <span>
                    <strong>Fang på alle sider:</strong> <Kbd>⌥⇧</Kbd>-klikk fanger en referanse uten modusen. En liten lytter på alle sider, som ikke gjør
                    noe før du holder <Kbd>⌥⇧</Kbd>. Krever samme tillatelse som skjermbilder. Aldri i inkognito.
                  </span>
                </label>
                {refSettings.allSites && (
                  <label className="pek-field-label">
                    Aldri på disse sidene (én per linje)
                    <textarea
                      className="pek-field"
                      rows={3}
                      spellCheck={false}
                      value={neverHere}
                      placeholder="https://mail.google.com"
                      onChange={(event) => setNeverHere(event.target.value)}
                      onBlur={() => void saveRefSettings({ ...refSettings, neverHere: neverHere.split(/\s+/).filter(Boolean) })}
                      data-testid="never-here"
                    />
                  </label>
                )}
              </Row>

              <Row icon={<LookIcon />} title="Utseende">
                <div className="pek-looks" role="radiogroup" aria-label="Utseende">
                  <LookTile
                    theme="auto"
                    chosen={theme === "auto"}
                    name="Følger siden"
                    hint="Papir på lyse sider, blekk på mørke"
                    label="Følger siden: papir på lyse sider, blekk på mørke"
                    onChoose={() => void chooseTheme("auto")}
                  />
                  <LookTile theme="dark" chosen={theme === "dark"} name="Alltid mørkt" hint="Blekk på alle sider" label="Alltid mørkt: blekk på alle sider" onChoose={() => void chooseTheme("dark")} />
                </div>
              </Row>
            </section>

            <section className="pek-card-box pek-keys-box" aria-label="Taster">
              <h2>På localhost</h2>
              <dl className="pek-keymap">
                <Key keys={["⌥"]} what="Hold: vis hva du peker på" />
                <Key keys={["⌥", "klikk"]} what="Ny pin" />
                <Key keys={["⌥", "dra"]} what="Pin for et område" />
                <Key keys={["⌥", "dobbeltklikk"]} what="Endre en tekst" />
                <Key keys={["marker", "⌥", "klikk"]} what="Pin på den markerte teksten" />
                <Key keys={["⏎"]} what="Lagre i køen" />
                <Key keys={["⌘⏎"]} what="Send til en Claude-økt" />
              </dl>
              <h2>På alle sider</h2>
              <dl className="pek-keymap">
                <Key keys={[shortcut || "⌥⇧P"]} what="Pek-modus: klikk og marker uten tast" />
                <Key keys={["⌥⇧", "klikk"]} what="Referanse (på localhost alltid)" />
              </dl>
              <p className="pek-row__hint">
                Så skriver du «fiks pinsene mine» i Claude Code.
                {shortcut === "" && " Hurtigtasten for Pek-modus er ikke satt: velg den på chrome://extensions/shortcuts."}
              </p>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

function Row({ icon, title, status, action, children }: { icon: ReactNode; title: string; status?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  // Conditional parts come as `false`: no body (and no gap under the head) when none of them shows. toArray drops
  // them and keys the rest.
  const body = Children.toArray(children);
  return (
    <div className="pek-row">
      <div className="pek-row__head">
        <span className="pek-row__icon">{icon}</span>
        <h2 className="pek-row__title">{title}</h2>
        {status}
        {action && <span className="pek-row__action">{action}</span>}
      </div>
      {body.length > 0 && <div className="pek-row__body">{body}</div>}
    </div>
  );
}

/** One look as a small picture of a popover in it, with a real radio (Playwright and screen readers use it). */
function LookTile({ theme, chosen, name, hint, label, onChoose }: { theme: Theme; chosen: boolean; name: string; hint: string; label: string; onChoose: () => void }) {
  return (
    <label className="pek-look" data-chosen={chosen}>
      <span className="pek-look__scene" data-look={theme} aria-hidden="true">
        {(["light", "dark"] as const).map((ground) => (
          <span key={ground} className="pek-look__ground" data-ground={ground}>
            <span className="pek-layer pek-look__mini" data-theme={theme} data-surface={theme === "auto" ? ground : "dark"}>
              <span className="pek-look__line" />
              <span className="pek-look__field">gjør knappen rolig</span>
              <span className="pek-look__keys">
                <Kbd>⏎</Kbd>
                <Kbd>⌘⏎</Kbd>
              </span>
            </span>
          </span>
        ))}
      </span>
      <span className="pek-look__text">
        <input type="radio" name="theme" checked={chosen} onChange={onChoose} aria-label={label} />
        <span>
          <strong>{name}</strong>
          <small>{hint}</small>
        </span>
        {chosen && <CheckIcon />}
      </span>
    </label>
  );
}

function Key({ keys, what }: { keys: string[]; what: string }) {
  return (
    <div className="pek-keymap__row">
      <dt>
        {keys.map((key, i) =>
          /^[a-zæøå]/.test(key) ? (
            <span key={i} className="pek-keymap__word">
              {key}
            </span>
          ) : (
            <Kbd key={i}>{key}</Kbd>
          ),
        )}
      </dt>
      <dd>{what}</dd>
    </div>
  );
}
