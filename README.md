# Pek

Pek på et element i nettleseren, skriv hva du vil ha endret, og la Claude Code fikse det.

Pek er et lokalt verktøy for deg som bygger nettsider med en kodeagent. I stedet for å beskrive «knappen oppe til høyre
på prissiden» i chatten, holder du ⌥ og klikker på den. Pek lagrer en *pin* med komponentnavn, selector, tekst og et
skjermbilde. Agenten får presis kontekst og finner koden selv.

Alt kjører på din maskin. Ingen sky, ingen telemetri, ingen nettverkskall ut av maskinen.

## Hva den gjør

- **Pek på et element, et område eller hele siden**, og skriv en kommentar. Pinen får React-komponentkjeden
  (`Header > NavMenu > NavButton`), en stabil selector, synlig tekst og et utsnitt av skjermen.
- **Send pinen til en Claude-økt** som kjører i repoet, eller start en ny i Terminal. Velgeren viser øktene med navn
  og hva du sist skrev der. Jobber økten, kommer pinen fram når den er ferdig med det den holder på med.
- **Følg med på siden:** prikken viser status (åpen, agenten jobber, venter på deg, fikset). Agenten kan stille et
  spørsmål på pinen, og du svarer rett på siden.
- **Endre tekst direkte:** ⌥ + dobbeltklikk på en tekst. Som standard blir endringen en pin med fil og linje; direkte
  skriving i koden kan slås på.

## Slik henger det sammen

```
Chrome-extension ──HTTP (127.0.0.1, token)──▶ pek-daemonen ──▶ <repo>/.pek/pins/*.json
                                                   ▲
Claude Code ── pek mcp  (verktøy: list_pins, get_pin, …) ──┤
            └─ pek hook (UserPromptSubmit og Stop) ───────┘
```

- **Extensionen** (WXT + React, overlay i Shadow DOM) kjører bare på lokale dev-servere (`localhost`, `127.0.0.1`,
  `*.localhost`). Den endrer aldri sidens egen DOM.
- **Daemonen** (`pek start`) lytter bare på `127.0.0.1:4747`, krever et token på hvert kall, finner repoet bak
  dev-serveren ut fra porten, og lagrer pins som filer i repoets `.pek/` (lagt i `.git/info/exclude`).
- **Claude Code** får pins på to måter: MCP-verktøyene (`pek mcp`), og hooken (`pek hook`), som legger nye pins inn i
  økten ved neste melding, eller når en tur er ferdig.

Spesifikasjonen ligger i [`plan.md`](plan.md).

## Status

Under utvikling (M2 i [`plan.md`](plan.md) §10). Testet på macOS med Chrome, Claude Code 2.1 og React 19
(Next.js 16). Ikke publisert på npm eller i Chrome Web Store ennå: du bygger fra kildekoden.
Videre arbeid ligger som [issues](https://github.com/egeiran/pek/issues), og kjente begrensninger står i
[`plan.md`](plan.md) §12.

## Kom i gang

**Du trenger:** macOS, Node 22 eller nyere, pnpm, Chrome, Claude Code (`claude` på PATH), og en React-app som kjører i
dev-modus på localhost (f.eks. `next dev` eller Vite).

1. **Bygg:**
   ```bash
   git clone https://github.com/egeiran/pek.git && cd pek
   pnpm install
   pnpm -r build
   alias pek="node $PWD/packages/daemon/dist/cli.js"   # legg gjerne aliaset i ~/.zshrc
   ```
2. **Start daemonen** i en egen terminalfane, og la den stå:
   ```bash
   pek start
   ```
3. **Installer extensionen:** `chrome://extensions` → slå på Utviklermodus → **Last inn upakket** →
   `packages/extension/.output/chrome-mv3`. Klikk Pek-ikonet, lim inn tokenet fra `pek token` og trykk
   **Lagre og test**. Klikk **Tillat skjermbilder** hvis du vil ha utsnitt på pinene.
4. **Koble til Claude Code:**
   ```bash
   pek install --dry-run   # se hva som vil endres
   pek install             # registrerer MCP-serveren og hooken (med backup av settings.json)
   ```
   Start Claude-økter på nytt etterpå.
5. **Sjekk at alt henger sammen:**
   ```bash
   pek doctor http://localhost:3000   # adressen til dev-serveren din
   ```

Full manuell test med sjekklister: [`TESTING.md`](TESTING.md).

## Bruk

| Gjør dette | Så skjer dette |
|---|---|
| Hold **⌥** og beveg musa | Elementet under musa markeres, med komponentnavnet |
| **⌥ + klikk** | Ny pin på elementet |
| **⌥ + dra** | Ny pin for et område (f.eks. avstanden mellom to kort) |
| Hold **⌥**, klikk side-ikonet på skinnen til høyre | Ny pin for hele siden |
| **⌥ + dobbeltklikk** på en tekst | Endre teksten |
| **Enter** | Lagre pinen i repoets kø |
| **⌘ + Enter** | Lagre og send til en Claude-økt (↑↓ velg, Tab bytter tillatelser for en ny økt, Esc lar den ligge i køen) |
| **Esc** | Avbryt |

- **Prikkene** viser status: en ring som pulserer (åpen), en bue som snurrer (agenten jobber), gul (venter på svar fra
  deg). Fiksede pins skjules; haken på skinnen viser dem. Pins som ikke finner elementet sitt etter en endring, ligger
  bak lenke-ikonet på skinnen.
- **Kortet** på en prikk viser kommentaren, agentens notat og tråden, og har knapper for å sende pinen til en økt og
  fjerne den. Har agenten spurt, klikker du i svarfeltet (eller «Svar» i toasten), skriver og trykker Enter.
- **I Claude Code:** pins du har sendt til økten, kommer med neste melding du skriver. Jobber økten, kommer de når den er
  ferdig, og agenten spør om den skal ta dem. Pins i køen nevnes med én linje; si «fiks pinsene mine», så henter agenten
  dem.

## Konfigurasjon

- **Extensionen** (klikk Pek-ikonet): token, port, skjermbilder, og utseende («Følger siden» eller «Alltid mørkt glass
  med cyan»).
- **`~/.pek/config.json`** (valgfri):
  ```json
  {
    "origins": { "http://localhost:3000": "/Users/deg/dev/app" },
    "textEdits": { "write": true }
  }
  ```
  `origins` kobler en adresse til et bestemt repo, i stedet for at daemonen finner det ut fra porten (nyttig hvis
  dev-serveren kjører fra en annen mappe enn repoet). Extensionen kjører foreløpig bare på localhost-adresser.
  `textEdits.write` slår på direkte skriving i koden for ⌥ + dobbeltklikk (av som standard; se plan §7.7 for
  begrensningene).
- **Miljøvariabler:** `PEK_HOME` (standard `~/.pek`), `PEK_PORT` (standard 4747), `CLAUDE_CONFIG_DIR` (Claude Codes
  egen).

## Personvern og sikkerhet

- Daemonen lytter bare på `127.0.0.1`, og hvert kall krever tokenet i `~/.pek/token`.
- Pins og skjermbilder lagres i repoets `.pek/`, som legges i `.git/info/exclude`. Skjermbilder tas bare når du lagrer en
  pin, og bare hvis du har slått det på.
- Bare ekte tastetrykk og klikk lager, sender eller svarer på pins: et script på siden kan ikke gjøre det for deg, og
  tekst det setter inn i feltene, tas ikke med. Det kan derimot *lese* overlayet, fordi det ligger i en åpen shadow
  root, og sette inn tekst med `execCommand` i et felt du står i. Det er et bevisst valg, siden Pek bare kjører på dine
  egne lokale sider (se `plan.md` §12).
- Tekst fra siden (komponentnavn, selectorer) er data for agenten, ikke instrukser. Lengdene er begrenset i
  `packages/shared/src/limits.ts`.

## For agenten: MCP-verktøyene

| Verktøy | Hva det gjør |
|---|---|
| `list_pins` | Pins i repoet, én linje per pin (standard: åpne og de som venter på svar) |
| `get_pin` | Hele pinen som JSON, med tråden |
| `get_screenshot` | Utsnittet som bilde |
| `set_status` | `in_progress`, `fixed` med en kort note, `wontfix` … (prikken på siden følger med) |
| `ask` | Still brukeren et spørsmål på pinen |
| `get_replies` | Brukerens svar (kan vente opptil 45 s) |

## Utvikling

```
packages/shared      pin.ts (zod): dataformatet, eneste sannhetskilde
packages/daemon      pek start | mcp | hook | install | doctor …
packages/extension   WXT + React, overlay i Shadow DOM
packages/e2e         hele løkken i ekte Chrome (Playwright), og med en ekte agent
examples/playground  Next.js-app å teste mot
spikes/              forsøk fra M0
```

```bash
pnpm -r build
pnpm -r test                     # enhetstester (vitest)
pnpm e2e                         # hele løkken i Chrome for Testing, isolert (egen daemon, egne porter)
pnpm --filter e2e agent          # med en ekte Claude-agent (koster tokens; krever at playground kjører)
pnpm --filter playground dev     # testappen
```

- [`plan.md`](plan.md): spesifikasjonen, beslutningene og åpne spørsmål.
- [`TESTING.md`](TESTING.md): manuell test og feilsøking.
- [`CLAUDE.md`](CLAUDE.md): arbeidsreglene i repoet (også for kodeagenter).
- [Issues](https://github.com/egeiran/pek/issues): det som gjenstår.

## Lisens

Ikke valgt ennå ([#6](https://github.com/egeiran/pek/issues/6)).
