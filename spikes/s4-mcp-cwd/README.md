# S4 – Startes stdio-MCP-servere med prosjektets cwd?

**Spørsmål:** Startes stdio-MCP-servere med prosjektets cwd i Terminal, VS Code og desktop?

**Resultat: 🟢 grønn (27.11).** Registrert med `--scope user` og testet fra repoet `app` i alle tre flatene:

| Flate | Startet av (`starts.log`) | `process.cwd()` | `CLAUDE_PROJECT_DIR` | roots | `PWD` |
|---|---|---|---|---|---|
| Terminal | `claude` → zsh → Terminal.app (Claude Code 2.1.332) | app ✅ | app ✅ | app ✅ | app |
| VS Code | `anthropic.claude-code-2.1.332/…/native-binary/claude` | app ✅ | app ✅ | app ✅ | **`/`** |
| Desktop (lokal økt) | `Claude.app` → `claude-code/2.1.330` | app ✅ | app ✅ | (utenfor skjermbildet) | **mangler** |

Konklusjon for M1: `pek mcp` kan bruke `process.cwd()` → git-root, slik planen sier. `CLAUDE_PROJECT_DIR` og roots er like og kan brukes som kontroll. **`PWD` kan ikke brukes**: den arves fra GUI-appen (`/` i VS Code, mangler i desktop). `cwd`-argumentet som fallback trengs ikke.

Protokolltesten uten Claude: `node smoke.mjs` starter serveren fra tre mapper og sjekker at `whereami` svarer riktig.

## Filer

- `whereami.mjs` – stdio-MCP-server (`@modelcontextprotocol/sdk` 1.32.2) med verktøyet `whereami`. Første linje i svaret er `cwd: <process.cwd()>`, deretter git-root, `PWD`/`CLAUDE_PROJECT_DIR`, klientinfo, MCP-roots (hvis klienten tilbyr dem) og hvilke prosesser som startet serveren.
- Hver oppstart skrives også til `starts.log` i denne mappen, så du ser cwd og hvilken flate som startet serveren uten å kalle verktøyet.
- `smoke.mjs` – protokolltest uten Claude.

## Registrering

Bruk absolutte stier både til `node` og til scriptet. Det finnes tre `node` på maskinen, og GUI-apper (desktop, VS Code startet fra Dock) får ofte ikke PATH fra shellet (nvm). Med `node` alene kan oppstarten feile, og det ville sett ut som et rødt resultat.

```bash
cd ~/dev/Prosjekter/pek/spikes/s4-mcp-cwd && pnpm install
claude mcp add --scope user whereami -- \
  <node> \
  <pek>/spikes/s4-mcp-cwd/whereami.mjs
claude mcp list            # whereami skal stå som tilkoblet
```

`--scope user` legger den i `~/.claude.json`. Ifølge dokumentasjonen bruker både VS Code-extensionen og desktop-appens lokale Code-økter samme MCP-konfig som CLI-en ([vs-code](https://code.claude.com/docs/en/vs-code.md), [desktop](https://code.claude.com/docs/en/desktop.md)). Det er ikke sjekket her.

## Test (i hver flate)

Bruk et **annet** prosjekt enn pek, f.eks. `~/dev/Prosjekter/<annet-repo>`, så du ser at cwd følger prosjektet.

1. **Terminal:** `cd ~/dev/Prosjekter/<annet-repo> && claude`
2. **VS Code:** åpne mappen `<annet-repo>` og start en ny Claude Code-økt i panelet.
3. **Desktop:** ny **lokal** økt (ikke sky-environment) med mappen `<annet-repo>`.

I hver flate: sjekk at whereami er koblet til (`/mcp` i Terminal og VS Code; i desktop viser dokumentasjonen til Connectors-panelet). Be så: «Kall MCP-verktøyet whereami og vis svaret ordrett.»
Se også `starts.log`, der `ancestors` viser om det var `claude`, VS Code eller Claude.app som startet serveren.

Slik leser du resultatet per flate:

| Du ser | Betyr |
|---|---|
| `cwd:` er `<annet-repo>` (eller en mappe inni det) | 🟢 |
| `cwd:` er noe annet (`/`, `~`, pek, appens egen mappe …) | 🔴 → fallback nedenfor. Se om `roots` eller `CLAUDE_PROJECT_DIR` i svaret likevel peker riktig. |
| Ingen ny linje i `starts.log`, eller whereami mangler / feiler i `/mcp` | Serveren ble aldri startet. Det er et registrerings- eller PATH-problem, **ikke** rødt. Sjekk stiene og `claude mcp list`. |

`roots`-grenen i `whereami` er ikke kjørt ennå, fordi testklienten ikke tilbyr roots. Den ligger i try/catch og kan ikke velte verktøyet.

Fjern den etterpå: `claude mcp remove --scope user whereami`

## Fallback hvis en flate gir feil cwd

I prioritert rekkefølge:

1. **`CLAUDE_PROJECT_DIR`:** ifølge [MCP-dokumentasjonen](https://code.claude.com/docs/en/mcp.md) setter Claude Code denne til prosjektroten i miljøet til MCP-serveren. `whereami` viser den under `env`. Hvis den er riktig i alle tre flatene, er den bedre enn `process.cwd()`, som dokumentasjonen ikke sier noe om.
2. **MCP roots:** dokumentasjonen sier også at Claude Code svarer på `roots/list` med oppstartsmappen (+ `--add-dir`). `whereami` viser dem under `roots`.
3. **`cwd`-argument** (planens fallback): verktøyene tar et valgfritt `cwd`, og CLAUDE.md i prosjektet ber agenten sende det.
4. **Prosjekt-scope:** `claude mcp add --scope project` med absolutt sti til repoet i argumentene (`pek mcp --repo /abs/path`). Det krever ett oppsett per repo.
