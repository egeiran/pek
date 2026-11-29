import { useEffect, useState } from "react";
import { ERROR_TEXT } from "@/lib/messages";
import { send } from "@/lib/send";
import { DEFAULT_LOOK, LOOK_KEY, normalizeLook, type Theme } from "@/lib/look";
import { DEFAULT_PORT, normalizeSettings, SCREENSHOT_ORIGINS, SETTINGS_KEY, type Settings } from "@/lib/settings";

type Connection = { state: "idle" } | { state: "checking" } | { state: "ok"; version: string } | { state: "error"; message: string };

export function Options() {
  const [settings, setSettings] = useState<Settings>({ token: "", port: DEFAULT_PORT });
  const [loaded, setLoaded] = useState(false);
  const [connection, setConnection] = useState<Connection>({ state: "idle" });
  const [screenshots, setScreenshots] = useState<boolean | null>(null);
  const [theme, setTheme] = useState<Theme>(DEFAULT_LOOK.theme);
  // «Referanser» (plan §7.11) is the library page in settings mode, in an iframe: the overlay's look (#26), not this page's.
  const [tab, setTab] = useState<"general" | "references">(location.hash === "#referanser" ? "references" : "general");
  const [libraryKey, setLibraryKey] = useState<string | null>(null);
  useEffect(() => {
    if (tab !== "references") return;
    // The library page shows nothing without a one-time key (B1).
    void send("issuePanelKey", {}).then((result) => setLibraryKey(result.ok ? result.data.key : ""));
  }, [tab]);

  async function check() {
    setConnection({ state: "checking" });
    const result = await send("health", {});
    setConnection(result.ok ? { state: "ok", version: result.data.version } : { state: "error", message: ERROR_TEXT[result.error] });
  }

  useEffect(() => {
    void browser.storage.local.get(SETTINGS_KEY).then((stored) => {
      const value = normalizeSettings(stored[SETTINGS_KEY]);
      setSettings(value);
      setLoaded(true);
      if (value.token) void check();
    });
    void browser.permissions.contains({ origins: SCREENSHOT_ORIGINS }).then(setScreenshots);
    void browser.storage.local.get(LOOK_KEY).then((stored) => setTheme(normalizeLook(stored[LOOK_KEY]).theme));
  }, []);

  function chooseTab(next: "general" | "references") {
    setTab(next);
    history.replaceState(null, "", next === "references" ? "#referanser" : "#");
  }

  async function chooseTheme(next: Theme) {
    setTheme(next);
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

  return (
    <main className={tab === "references" ? "wide" : undefined}>
      <h1>Pek</h1>
      <p className="lead">Pek på et element på localhost, skriv hva du vil, og la kodeagenten fikse det.</p>
      <nav className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "general"} onClick={() => chooseTab("general")}>
          Generelt
        </button>
        <button type="button" role="tab" aria-selected={tab === "references"} onClick={() => chooseTab("references")} data-testid="tab-references">
          Referanser
        </button>
      </nav>
      {tab === "references" ? (
        libraryKey !== null && <iframe className="references" src={`/bank.html?mode=settings&key=${libraryKey}`} title="Pek – referanser" />
      ) : (
      <>

      <section>
        <h2>1. Koble til daemonen</h2>
        <p>
          Kjør <code>pek start</code> i en terminal, og lim inn tokenet fra <code>pek token</code> her.
        </p>
        <form onSubmit={save}>
          <label>
            Token
            <input
              name="token"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={settings.token}
              disabled={!loaded}
              onChange={(event) => setSettings({ ...settings, token: event.target.value })}
            />
          </label>
          <label className="narrow">
            Port
            <input
              name="port"
              type="number"
              min={1}
              max={65535}
              value={settings.port}
              disabled={!loaded}
              onChange={(event) => setSettings({ ...settings, port: Number(event.target.value) })}
            />
          </label>
          <button type="submit" disabled={!loaded}>
            Lagre og test
          </button>
        </form>
        <p className={`status status--${connection.state}`} data-testid="connection">
          {connection.state === "idle" && "Ikke testet ennå."}
          {connection.state === "checking" && "Tester …"}
          {connection.state === "ok" && `Tilkoblet pek ${connection.version} ✓`}
          {connection.state === "error" && connection.message}
        </p>
      </section>

      <section>
        <h2>2. Skjermbilder (valgfritt)</h2>
        <p>
          For å legge ved et utsnitt av elementet trenger Chrome tilgang til «alle nettsteder» (<code>captureVisibleTab</code> krever det).
          Pek tar bare bilde når du lagrer en pin, og bildet går bare til daemonen på din maskin. Uten dette lagres pins uten bilde.
        </p>
        <button type="button" onClick={() => void toggleScreenshots()} disabled={screenshots === null}>
          {screenshots ? "Slå av skjermbilder" : "Tillat skjermbilder"}
        </button>
        <p className="status" data-testid="screenshots">
          {screenshots === null ? "…" : screenshots ? "Skjermbilder er på ✓" : "Skjermbilder er av."}
        </p>
      </section>

      <section>
        <h2>3. Utseende</h2>
        <p>Gjelder med en gang i alle faner.</p>
        <label className="choice">
          <input type="radio" name="theme" checked={theme === "auto"} onChange={() => void chooseTheme("auto")} />
          Følger siden: lyst glass på lyse sider, mørkt på mørke, blå–lilla aksent
        </label>
        <label className="choice">
          <input type="radio" name="theme" checked={theme === "dark"} onChange={() => void chooseTheme("dark")} />
          Alltid mørkt glass med cyan
        </label>
      </section>

      <section>
        <h2>4. Bruk</h2>
        <ul>
          <li>
            Hold <kbd>⌥</kbd> og hold musen over et element på <code>localhost</code>.
          </li>
          <li>
            <kbd>⌥</kbd> + klikk, skriv hva du vil, <kbd>Enter</kbd> for å lagre i køen (<kbd>⌘</kbd> + <kbd>Enter</kbd> = send til en Claude-økt, <kbd>Esc</kbd> = avbryt).
          </li>
          <li>
            <kbd>⌥</kbd> + dra for et område. Hold <kbd>⌥</kbd> og bruk skinnen til høyre for en pin for hele siden.
          </li>
          <li>
            <kbd>⌥</kbd> + dobbeltklikk på en tekst for å endre den.
          </li>
          <li>Spør agenten på en pin, svarer du rett på siden.</li>
          <li>
            <kbd>⇧⌥</kbd> + klikk lagrer et element som referanse (også på <code>localhost</code>). Har du en pin under arbeid, kan du legge det ved den.
          </li>
          <li>Skriv «fiks pinsene mine» i Claude Code.</li>
        </ul>
      </section>
      </>
      )}
    </main>
  );
}
