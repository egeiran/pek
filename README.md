# Pek

Pek på et element i nettleseren, skriv hva du vil ha endret, og la Claude Code fikse det.

Pek er et lokalt verktøy for deg som bygger nettsider med en kodeagent. I stedet for å beskrive «knappen oppe til høyre
på prissiden» i chatten, holder du ⌥ og klikker på den. Pek lagrer en *pin* med komponentnavn, selector, tekst og et
skjermbilde. Agenten får presis kontekst og finner koden selv.

Alt kjører på din maskin. Ingen sky, ingen telemetri, ingen nettverkskall ut av maskinen.

En kort presentasjon med bilder ligger i [`docs/`](docs/index.html) (landingssiden).

## Hva den gjør

- **Pek på et element, et område eller hele siden**, og skriv en kommentar. Pinen får React-komponentkjeden
  (`Header > NavMenu > NavButton`), en stabil selector, synlig tekst og et utsnitt av skjermen.
- **Send pinen til en Claude-økt** som kjører i repoet, eller start en ny i Terminal. Velgeren viser øktene med navn
  og hva du sist skrev der. Jobber økten, kommer pinen fram når den er ferdig med det den holder på med.
- **Følg med på siden:** prikken viser status (åpen, agenten jobber, venter på deg, fikset). Agenten kan stille et
  spørsmål på pinen, og du svarer rett på siden.
- **Endre tekst direkte:** ⌥ + dobbeltklikk på en tekst. Som standard blir endringen en pin med fil og linje; direkte
  skriving i koden kan slås på.
- **«Gjør som dette»:** lagre et element fra en hvilken som helst side (en knapp, et kort, en hel seksjon) som
  *referanse* i biblioteket ditt, og legg det ved en pin. Agenten får bildet, designverdiene og en renset HTML-bit, og lager
  noe tilsvarende med prosjektets egne farger og komponenter. Biblioteket ligger lokalt i `~/.pek/refs` og rydder seg selv.

## Slik henger det sammen

```
Chrome-extension ──HTTP (127.0.0.1, token)──▶ pek-daemonen ──▶ <repo>/.pek/pins/*.json
                                                   ▲
Claude Code ── pek mcp  (verktøy: list_pins, get_pin, …) ──┤
            └─ pek hook (UserPromptSubmit og Stop) ───────┘
```

- **Extensionen** (WXT + React, overlay i Shadow DOM) endrer aldri sidens egen DOM. Hvor den kjører:
  - **Overlayet** (pins, prikker, økter) kjører bare på lokale dev-servere (`localhost`, `127.0.0.1`, `*.localhost`).
  - **Fangingen av referanser** kjører på en annen side bare når du ber om det: **⌥⇧P** (Pek-modus) eller et klikk på Pek-ikonet
    laster den i den ene fanen. Selve fangingen viser ingenting av pinsene, øktene eller biblioteket ditt.
  - **Biblioteket** (knappen på skinnen, eller «alle» i en pin) viser alle referansene dine som et panel over siden du står på, også
    på andres sider. Det er en egen extension-side i en iframe som siden ikke kan lese eller bygge inn selv, men den
    vises på skjermen.
  - **«Fang på alle sider»** (av som standard) legger i tillegg en liten lytter på alle sider unntatt dev-serverne og
    sidene du har lagt i «aldri her». Den vekker ingenting før du *trykker* med ⌥⇧ (taster alene vekker den ikke), og
    da tar den hele trykket selv, så siden ikke får det. Før det noterer den bare hvor ditt siste vanlige drag startet
    og sluttet (punkter på skjermen, ingen tekst), så et ⌥⇧-klikk i ord du nettopp markerte blir de ordene.
  - **Aldri i inkognito:** Pek slipper ikke inn der i det hele tatt (ingen overlay, skinne, boks eller lytter).
- **Daemonen** (`pek start`) lytter bare på `127.0.0.1:4747`, krever et token på hvert kall, finner repoet bak
  dev-serveren ut fra porten, og lagrer pins som filer i repoets `.pek/` (lagt i `.git/info/exclude`).
- **Claude Code** får pins på to måter: MCP-verktøyene (`pek mcp`), og hooken (`pek hook`), som legger nye pins inn i
  økten ved neste melding, eller når en tur er ferdig.

Spesifikasjonen ligger i [`plan.md`](plan.md).

## Status

Versjon 0.3.0, under utvikling (M3 i [`plan.md`](plan.md) §10; `pek --version` sier hvilken du har). Testet på macOS med Chrome, Claude Code 2.1 og React 19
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
   `packages/extension/.output/chrome-mv3`. Innstillingene åpnes av seg selv første gang (senere: høyreklikk
   Pek-ikonet → Alternativer, eller tannhjulet i biblioteket). Lim inn tokenet fra `pek token` og trykk
   **Lagre og test**. Siden viser status øverst: daemonen, skjermbilder og utseende. Klikk **Tillat** ved
   Skjermbilder hvis du vil ha utsnitt på pinene.
4. **Koble til Claude Code:**
   ```bash
   pek install --dry-run   # se hva som vil endres
   pek install             # registrerer MCP-serveren, hooken (med backup av settings.json) og to skills
   ```
   Start Claude-økter på nytt etterpå. Kjører daemonen med `PEK_PORT` eller `PEK_HOME`, kjør `pek install` med de samme
   i skallet: de følger med til MCP-serveren og hooken, så Claude når den samme daemonen.
5. **Sjekk at alt henger sammen:**
   ```bash
   pek doctor http://localhost:3000   # adressen til dev-serveren din
   ```
   Rapporten bruker de samme merkene som `pek install`: ✓ i orden, → endret, ! verdt en titt, ✗ må fikses,
   • til orientering.

Full manuell test med sjekklister: [`TESTING.md`](TESTING.md).

## Bruk

| Gjør dette | Så skjer dette |
|---|---|
| Hold **⌥** og beveg musa | Elementet under musa markeres, med komponentnavnet |
| **⌥ + klikk** | Ny pin på elementet |
| **⌥ + dra** | Ny pin for et område (f.eks. avstanden mellom to kort) |
| Klikk side-ikonet på skinnen | Ny pin for hele siden |
| **⌥ + dobbeltklikk** på en tekst | Endre teksten. Enter lagrer (boksen sier om det skrives i koden eller blir en pin), ⇧ + Enter gir ny linje |
| **⇧ + klikk** mens boksen er åpen, eller **«＋ Flere»** i den | Legg til flere elementer i samme pin (inntil 10), eller flere bilder i samme referanse (inntil 6). Et klikk til tar det bort igjen. **«＋ 5 like til»** tar resten av de like |
| Marker tekst med musa, så **⌥ + klikk** i markeringen | Ny pin på akkurat de ordene, med en lime merkepenn |
| **⌥⇧P** | Pek-modus i fanen: pek uten å holde ⌥. Klikk et element, dra over tekst for ordene, eller dra fra tomrom for et område. På localhost blir det pins, på andre sider referanser. Siden får ingen klikk (scroll virker). **Esc** eller ⌥⇧P igjen avslutter |
| **Enter** | Lagre pinen i repoets kø |
| **⌘ + Enter** | Lagre og send til en Claude-økt (↑↓ velg, Tab bytter tillatelser for en ny økt, Esc lar den ligge i køen). Også i kommentarfeltet på et kort (lagrer først) og på et åpent kort |
| **Esc** | Lukker det øverste av Peks lag, uansett hvor fokus er: boksen, så kortet, listen eller biblioteket, så Pek-modus. En boks med tekst, flere elementer eller vedlegg kommer tilbake med «Angre» i toasten. Er ingenting av Pek åpent, er Esc sidens |
| **⌥⇧ + klikk** (eller **⌥⇧ + dra**) | Lagre elementet (eller området) som referanse i biblioteket. På localhost alltid; på andre sider etter ⌥⇧P, eller med «Fang på alle sider» |
| Klikk et bilde under «som denne» i pin-popoveren | Legg en referanse fra biblioteket ved utkastet (raden scroller sidelengs; «alle» åpner biblioteket) |
| Klikk **Pek-ikonet** i verktøylinjen | Pek-modus i fanen, som ⌥⇧P |
| **Skinnen** (midt på høyre kant; ta i grepet og dra den til en annen kant) | Pek-modus av/på, **pin-listen**, ny pin for hele siden og biblioteket. På andre sider i Pek-modus: biblioteket, hele siden som referanse og «Fanget her» |

- **Når Pek ikke får kontakt** med daemonen (nede, uten token, feil token, for gammel), har skinnen et rødt
  ikon (når du holder ⌥, eller når siden har prikker). Klikk det for hva som er galt og «Prøv igjen» eller «Åpne
  innstillinger».
- **Prikkene** viser status: mørk med lys ring (åpen), lime med dobbel ring (plukket opp: en Claude-økt har fått
  pinen), en lime bue som snurrer (agenten jobber), oransje med en ring som puster (venter på svar fra deg), og lys
  (fikset). Fiksede pins skjules; haken på skinnen viser dem. Pins som ikke finner elementet sitt etter en endring, står i
  pin-listen, merket «uten element».
- **Markert tekst:** en tekstpin har en svak lime merkepenn på ordene og prikken ved slutten. Etter en reload finner Pek
  ordene igjen (med litt tekst før og etter, så riktig forekomst velges); er de borte, står pinen i pin-listen som «uten element».
  Agenten får ordene, teksten rundt og komponenten de står i. En **tekstreferanse** (dra over tekst i Pek-modus på en
  annen side) lagrer også typografien: font, størrelse, vekt, linjehøyde, sperring og farge, til «typografi som dette».
- **Pin-listen** på skinnen er oversikten: alle pins i repoet, denne siden først og så de andre sidene, med filter for
  aktive, de som venter på deg og fiksede. Et klikk tar deg til pinen og åpner kortet, eller går til siden den er på.
  Det gjør også ✓ på skinnen og «Vis» og «Svar» i toastene: siden glir dit, og siktet lukker seg om elementet. Er det
  alt på skjermen, står siden stille.
- **Pins utenfor skjermen** vises som en pille midt øverst eller nederst i vinduet, for eksempel «↓ 3». Et klikk går til
  den nærmeste i den retningen, et nytt klikk til den neste.
  Pins uten element og for hele siden foldes ut i listen, med tråden og knappene.
- **Pek-modus** vises med at knappen på skinnen lyser og en tynn ramme rundt vinduet: lime for pins, blå for referanser.
- **Endre en pin:** blyanten på kortet gjør kommentaren til et felt (Enter lagrer, Esc avbryter), så lenge pinen ikke er
  ferdig. Er den allerede levert til en økt, får økten den nye teksten med neste melding der.
- **Flere elementer i én pin:** pek på det første, og ⇧-klikk på de andre (eller «＋ Flere», så holder vanlige klikk).
  Holder du ⇧, blir boksen gjennomsiktig, så du ser hva som er under. Er det samme ting flere steder, som knappen i hvert kort, står «＋ 2 like til» i boksen;
  hold pekeren over for å se hvilke. Hvert element får et tall, og et klikk på tallet tar det bort. Prikken står på det
  første, og kortet viser alle. «＋» på kortet legger til i en pin du har lagret. Agenten får alle elementene og ett
  bilde med de samme tallene.
- **Flere bilder i én referanse:** det samme på andres sider. Det blir ett kort i biblioteket, med ett notat, og
  agenten får alle bildene. Pek ruller til dem som ikke syns, når du lagrer, og tilbake igjen.
- **Mange om gangen:** pinsene du lager i fanen (i Pek-modus eller med ⌥), venter på skinnen som en lime knapp med tallet på dem. Den sender
  alle til én økt, også til én ny Terminal-økt. I pin-listen har hver pin en boks (⇧-klikk velger alle imellom), og
  øverst står «Velg alle»; de valgte kan sendes, fjernes (med én «Angre») eller få en referanse fra biblioteket.
- **Kortet** på en prikk viser kommentaren, agentens notat og tråden, og har knapper for å sende pinen til en økt og
  fjerne den. For en sendt pin står det hvor den er og hva økten gjør nå («levert til «Pek #3» · jobber»). Har agenten spurt, klikker du i svarfeltet (eller «Svar» i toasten), skriver og trykker Enter.
- **Angre og hente tilbake:**
  - Rett etter at du har lagret en pin, har toasten «Angre». Den tar pinen bort igjen og gir deg boksen med teksten
    tilbake, så lenge ingen økt har fått den (to minutter).
  - «Fjern» har «Angre» i toasten.
  - Nederst i pin-listen står «Fjernet de siste 14 dagene»: det du fjernet, og det agenten avviste, med notatet.
    «Hent tilbake» gjør en avvist pin åpen igjen (økten den var sendt til, får den hvis den fortsatt kjører, ellers
    går den i køen). En pin du fjernet etter at den var fikset, kommer tilbake som fikset.
  - En fikset pin har «Ikke fikset» på kortet: skriv gjerne hva som er galt, og trykk Enter. Pinen er åpen igjen, og
    det du skrev står i tråden.
  - En pin en agent har begynt på, har «Sett tilbake i køen», for når økten ikke jobber med den lenger.
  - Avviser agenten en pin, sier en toast det, med notatet.
- **Toastene** kommer én om gangen. Mens en toast med en knapp står («Angre», «Svar», «Vis»), venter det pollingen har
  å si, og toasten viser «+1»; en «Angre» tas aldri bort før tiden er ute. Svaret på noe du selv gjorde, kommer med en
  gang, og en «Angre» det skyver til side, kommer tilbake rett etter med resten av sine 10 sekunder. Er en annen boks åpen med tekst i, ber «Angre» deg
  lagre eller avbryte den først, og tilbyr seg igjen.
- **Biblioteket** er et flytende panel over siden (siden beholder bredden): dra det i toppen, slipp det nær en kant så
  fester det seg dit, fold det til en pille. Søk i notater, beskrivelser, tagger og sider, filtrer på tagg, merk
  «behold», endre notatet og taggene (blyanten), slett, og se hva som utløper snart. «Avvis» på et forslag har «Angre». Har du et utkast åpent, legger et klikk på et bilde det ved utkastet.
  Boksen på et kort velger det (⇧-klikk velger alle imellom). De valgte kan få en `#tagg` på eller av, «behold», slettes
  med én bekreftelse, eller legges ved utkastet. Uten utkast lager «Ny pin med disse» en pin for hele siden med dem på,
  som du sender til en økt.
  Panelet er en egen extension-side i en iframe, så siden det flyter over, kan ikke lese det.
- **Bevegelse:** popoveren har «Ta opp bevegelse», både for en referanse og for en ny pin. Etter en kort nedtelling fører
  du musa over elementet, og Pek tar 8 bilder på ca. 2 sekunder (hover, animasjoner) til en filmstripe. Claude leser
  bilder, ikke video. På en pin med flere elementer er bevegelsen av det første. Chrome tillater
  opptak bare etter at du har påkalt Pek i fanen (hurtigtasten for Pek-modus, ⌥⇧P som standard, eller Pek-ikonet). Har
  du ikke det, er knappen grå og sier «Opptak krever ⌥⇧P i fanen»: trykk tasten mens boksen står åpen, så blir den klar.
  Med en boks åpen slår tasten og ikonet ikke Pek-modus av eller på, og notatet blir stående.
- **Tekst som referanse:** marker tekst som vanlig, og ⌥⇧-klikk i markeringen: referansen er de ordene (som for en pin).
  ⌥⇧-dra er alltid et område, også det første draget etter «Fang på alle sider».
- **Én boks om gangen:** et klikk mens en boks står åpen (pin eller referanse) går aldri til siden i Pek-modus. Er boksen
  tom, flytter den seg dit du klikket; har den tekst, flere elementer eller vedlegg, blir den stående og sier hva du kan
  gjøre.
- **Agenten kan be deg velge:** med `pick_references` viser den noen referanser fra biblioteket. På localhost kommer en toast
  («Velg»), som åpner biblioteket på valget. Det du ikke velger, teller som «ikke dette» neste gang.
- **Smaksprofil og forslag:** agenten holder et kort sammendrag av hva du liker (`~/.pek/taste.md`), og kan foreslå en
  side for biblioteket. Forslaget står først i biblioteket som en liten plakat med fargene, tittelen og fonten agenten så
  (Pek henter ingen bilder), merket «fra agenten»; «hvorfor» står i tooltip. Du fanger selv, eller avviser. Smaksprofilen
  retter du under **Referanser** i innstillingene.
- **Referanser:** i popoveren skriver du gjerne hva du liker (`liker luften her #pris`; `#ord` blir tagger). Har du et
  utkast åpent på localhost, får du valget «Legg ved utkastet». Biblioteket rydder seg selv: en referanse du ikke har
  brukt på 60 dager, forsvinner (bruk = lagt ved en pin, lest av agenten, valgt eller endret av deg; å åpne den er ikke bruk). Den har også et tak på 500 referanser og
  1 GB, der de eldste ubrukte går først.
- **I Claude Code:** pins du har sendt til økten, kommer med neste melding du skriver. Jobber økten, kommer de når den er
  ferdig, og agenten spør om den skal ta dem. Pins i køen nevnes med én linje; si «fiks pinsene mine», så henter agenten
  dem. Svarer du på et spørsmål på en pin i køen, kommer svaret med neste melding i alle øktene i repoet, én gang. En pin
  som ble stående «jobber» etter at økten sluttet, tar agenten opp igjen, merket «påbegynt av en økt som ikke kjører
  lenger» (en økt regnes som i gang til den har vært stille i 2 timer, eller `claude agents` sier den er borte).

## Konfigurasjon

- **Extensionen** (tannhjulet nederst i biblioteket, eller høyreklikk Pek-ikonet → Alternativer):
  - «Generelt»: status for daemonen (med token og port bak «Endre», eller oppsettet når noe mangler), skjermbilder,
    Pek-modus og fanging («Fang på alle sider» med listen «aldri her»), utseende («Følger siden»: papir på lyse sider
    og blekk på mørke, eller «Alltid mørkt», vist som to små bilder) og tastene. Siden selv er mørk med «Alltid mørkt»
    og følger systemets lys/mørk-modus med «Følger siden».
  - «Referanser»: smaksprofilen og hele biblioteket.
  - Hurtigtasten ⌥⇧P endrer du på `chrome://extensions/shortcuts`.
- **`~/.pek/config.json`** (valgfri):
  ```json
  {
    "origins": { "http://localhost:3000": "/Users/deg/dev/app" },
    "textEdits": { "write": true }
  }
  ```
  `origins` kobler en adresse til et bestemt repo, i stedet for at daemonen finner det ut fra porten (nyttig hvis
  dev-serveren kjører fra en annen mappe enn repoet). Overlayet kjører foreløpig bare på localhost-adresser.
  `textEdits.write` slår på direkte skriving i koden for ⌥ + dobbeltklikk (av som standard; se plan §7.7 for
  begrensningene).
- **Miljøvariabler:** `PEK_HOME` (standard `~/.pek`), `PEK_PORT` (standard 4747), `CLAUDE_CONFIG_DIR` (Claude Codes
  egen). `pek install` tar `PEK_PORT` og `PEK_HOME` fra skallet med til MCP-serveren (`claude mcp add -e`) og hooken
  (`PEK_PORT=… node … hook`), når de ikke er standard. Kjører du den igjen uten dem, blir det standard igjen.
  `pek doctor` sier fra når det som er registrert, ikke stemmer med skallet du kjører den i.

## Personvern og sikkerhet

- Daemonen lytter bare på `127.0.0.1`, og hvert kall krever tokenet i `~/.pek/token`. Ingenting går ut av maskinen.
- **Pins** og skjermbildene deres lagres i repoets `.pek/`, som legges i `.git/info/exclude`. Skjermbilder på pins tas
  bare når du lagrer en pin, og bare hvis du har slått det på.
- **Referanser** lagres i `~/.pek/refs` (bilde, miniatyr, adresse uten spørrestreng og fragment, stiler, renset HTML,
  notatet ditt). En referanse er en bevisst fangst, så den tar alltid et utsnitt av elementet (med ⌥⇧P holder Chromes
  `activeTab` for det). «Ta opp bevegelse» tar opp fanen i ca. 2 sekunder etter at du har trykket på knappen, og bare
  etter hurtigtasten eller Pek-ikonet i fanen, på samme origin (en annen port teller som en annen). Når du legger en referanse ved en pin, kopieres den inn i repoets `.pek/`.
- HTML-en fra andres sider renses før den lagres: ingen script, stiler, iframes, kommentarer eller `on*`; ingen
  `value`-attributter, skjulte felt, passordfelt, tekst i `textarea` eller verdier i `data-*`; ingen spørrestreng eller
  fragment på adresser. Et område tar bare med det som ligger inni området.
- Bare ekte tastetrykk og klikk lager, sender eller svarer på pins og referanser: et script på siden kan ikke gjøre det for
  deg. Overlayet, fangingen og biblioteket ligger i **lukkede** shadow roots, så et script på siden kan ikke lese dem
  gjennom DOM-en. Chromes `window.find()` søker likevel i synlig tekst der; pin-listens tekst er derfor tegnet slik at
  `find` ikke ser den, men et åpent kort eller tekstfelt kan finnes mens det står åpent. Et script kan også sette inn tekst
  med `execCommand` i et felt du står i (se `plan.md` §12).
- Fra en side som ikke er en dev-side godtar background bare: lagre en referanse, angre en fanget referanse fanen selv
  lagret de siste to minuttene, spørre om det finnes et åpent utkast (bare adressen til dev-siden), laste fangingen
  (bare med «Fang på alle sider» på og siden ikke i «aldri her»), ta opp bevegelse og spørre om opptak er tillatt i
  fanen, lese hurtigtasten for Pek-modus, holde «Fanget her» for fanen (bare det fanen selv lagret på den siden), og be
  om en engangsnøkkel til biblioteket. Pins, økter og biblioteket leses aldri derfra. Biblioteket viser ingenting uten en slik nøkkel.
- Tekst fra siden (komponentnavn, selectorer) er data for agenten, ikke instrukser. Innhold fra andres sider (tekst,
  tittel, HTML, stiler, og notatet ditt når det ble skrevet på en annen side, der siden kan ha endret det) vises agenten
  bare inne i en merket `<untrusted>`-blokk, og MCP-serveren sier fra om det først i instruksjonene sine. Lengdene er
  begrenset i `packages/shared/src/limits.ts`.

## For agenten: MCP-verktøyene

| Verktøy | Hva det gjør |
|---|---|
| `list_pins` | Pins i repoet, én linje per pin (standard: åpne, de som venter på svar, og de som er påbegynt av en økt som ikke kjører lenger) |
| `get_pin` | Hele pinen som JSON, med tråden |
| `get_screenshot` | Utsnittet som bilde (`filmstrip: true` for bevegelsen du tok opp på pinen, som agenten ser på før den sier noe om utseendet; med `reference: n` bildet av pinens n-te referanse) |
| `set_status` | `in_progress`, `fixed` med en kort note, `wontfix` … (prikken på siden følger med; `wontfix` og `verified` står under «Fjernet» i pin-listen, med noten) |
| `ask` | Still brukeren et spørsmål på pinen (svaret kommer med `get_replies` eller med neste melding) |
| `get_replies` | Brukerens svar (kan vente opptil 45 s) |
| `list_references` | Referansene i biblioteket, én linje hver (søk med ord, de som er brukt i repoet først) |
| `get_reference` | Én referanse: bildet, notatet ditt og sidens data (stiler, designverdier, renset HTML) i en `<untrusted>`-blokk |
| `describe_reference` | Agenten skriver en kort beskrivelse og tagger, så biblioteket kan søkes i senere |
| `pick_references` | La brukeren velge blant opptil 12 referanser fra biblioteket og vent på valget. Du får beskjed på en localhost-fane med repoets dev-server (med `pin_id` legges de valgte ved pinen) |
| `taste` | Les smaksprofilen, eller skriv den på nytt (maks 3000 tegn) |
| `suggest_reference` | Foreslå en side for biblioteket: adressen, hvorfor, og en plakat (tittel, farger, font) |

`pek install` legger også inn to Claude Code-skills: **`pek-reference`** (Claude bruker den selv når en pin har
referanser) og **`/pek-inspire <hva>`** (du starter den: agenten leter i biblioteket, lar deg velge, og bygger). En skill med
samme navn som ikke er Pek sin, røres ikke.

## Utvikling

```
packages/shared      pin.ts (zod): dataformatet, eneste sannhetskilde
packages/daemon      pek start | mcp | hook | install | doctor …
packages/extension   WXT + React, overlay i Shadow DOM
packages/e2e         hele løkken i ekte Chrome (Playwright), og med en ekte agent
examples/playground  Next.js-app å teste mot
docs/                landingssiden: statisk HTML og CSS, ingen bygg (kopier av tokens.css, components.css og fontene)
spikes/              forsøk fra M0
```

Landingssiden kan legges ut med GitHub Pages: Settings → Pages → «Deploy from a branch», `main`, mappen `/docs`.
Den laster ingenting fra andre steder (CSP i siden). Det eneste skriptet, `docs/demo.js`, sier fra om ⌥ er nede i
demoen; uten det virker demoen som før. Fotoet i `docs/img/hand.jpg` er av Random
Institute på Unsplash (Unsplash-lisensen). Fontene (Syne, Schibsted Grotesk, JetBrains Mono) er under SIL Open Font
License; lisenstekstene ligger ved siden av dem.

```bash
pnpm -r build
pnpm -r test                     # enhetstester (vitest)
pnpm e2e                         # hele løkken i Chrome for Testing, isolert (egen daemon, egne porter)
pnpm --filter e2e agent          # med en ekte Claude-agent (koster tokens; krever at playground kjører)
pnpm --filter playground dev     # testappen
pnpm --filter e2e shots <mappe>  # faste skjermbilder og målinger, for før/etter (se TESTING.md)
pnpm --filter e2e icons          # tegner ikonene i packages/extension/public/icon fra assets/*.svg
```

- [`plan.md`](plan.md): spesifikasjonen, beslutningene og åpne spørsmål.
- [`TESTING.md`](TESTING.md): manuell test og feilsøking.
- [`CLAUDE.md`](CLAUDE.md): arbeidsreglene i repoet (også for kodeagenter).
- [Issues](https://github.com/egeiran/pek/issues): det som gjenstår.

## Lisens

Ikke valgt ennå ([#6](https://github.com/egeiran/pek/issues/6)).
