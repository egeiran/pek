# S1 – Komponentkjede fra main world (Next 15 / React 19)

**Spørsmål:** Kan et main-world-script lese komponentkjeden på `localhost:3000` (Next 15/React 19) og på en produksjonsside?

**Resultat: 🟢 grønn** – riktig kjede for 3 av 3 elementer lokalt. Kjøring: `s1-run.log`.

| Element | Forventet | `componentChain` fra extensionen |
|---|---|---|
| `[data-testid="nav-Priser"]` (memo(forwardRef) i klientkomp. under Server Component) | RootLayout > Header > NavMenu > NavButton | RootLayout > Header > NavMenu > NavButton ✅ |
| `[data-testid="buy-Pro"]` (klientkomp. i liste) | RootLayout > HomePage > ProductList > ProductCard | samme ✅ |
| `footer p.copyright` (ren Server Component) | RootLayout > HomePage > Footer | samme ✅ |

Kjørt med Next 15.5.29, React 19.3.1 (dev) i Chrome for Testing 159 med extensionen lastet som ekte MV3-extension (`world: "MAIN"` content script + isolert content script + background).

## Next 16 på et ekte prosjekt (Next 16.4.6) – 🟢

`node probe-url.mjs http://localhost:3000/ h1 "main h3" "header a" "footer a"`. Kjedene er sjekket mot kildekoden:

| Element | `componentChain` | Kilde |
|---|---|---|
| `h1` «Kollektivet, samlet på ett sted» | RootLayout > PwaProvider > LandingPage | `src/app/(marketing)/page.tsx` (`LandingPage`) ✅ |
| `h3` «Handleliste» | RootLayout > PwaProvider > LandingPage | samme fil, inline JSX ✅ |
| lenke i headeren | RootLayout > PwaProvider > LandingPage > MarketingHeader | `src/components/marketing/Chrome.tsx` ✅ |
| lenke i footeren | RootLayout > PwaProvider > LandingPage > MarketingFooter | samme fil ✅ |

Next 16 har nye interne navn som måtte inn i blokklisten: `ScrollHandler` og `InnerScrollHandler` (erstatter `ScrollAndFocusHandler`) og `LinkComponent` (`next/link`). Uten dem lekket de inn i kjeden. Det bekrefter at blokklisten må testes per Next-versjon.

Også verifisert i din egen Chrome (via Claude in Chrome, i en ny fane): et ekte ⌥-klikk gir `[pek-s1]`-linjen fra `content.js`. En fane som var åpen før extensionen ble lastet, ga ingenting, og ⌥-klikk på lenker lastet dem ned – se under.

## Funn som påvirker M1

1. **Server Components finnes ikke i `fiber.return`-kjeden.** Klient-fibrene gir bare `NavMenu > NavButton` og ingenting for `Footer`. Server Components (`RootLayout`, `Header`, `HomePage`, `Footer`) finnes bare i `fiber._debugInfo` (React 19, **kun dev**). Lesingen må derfor ta med `_debugInfo` – se `extension/main-world.js`. §7.3 i planen beskriver bare `fiber.return`, og eksempelet der (`Layout > Header > …`) ville gitt en kjede uten Layout/Header i App Router.
2. **Next-interne komponenter dominerer.** Rå-kjeden har 16–30 interne navn (`AppRouter`, `InnerLayoutRouter`, `SegmentViewNode`, `RedirectBoundary` …). Et filter er nødvendig. Spiken bruker en eksakt blokkliste for Next 15.5 (`extension/content.js`). Den må vedlikeholdes per Next-versjon og er ikke testet mot Next 16. Den bør enhetstestes i M1.
3. `memo(forwardRef(X))` gir `X` to ganger, så like naboer slås sammen.
4. Kjeden må leses **ved klikk**, ikke ved innlasting: før hydrering finnes ingen `__reactFiber$`-nøkkel.
5. **Prod (en produksjonsside):** fibrene finnes, men navnene er minifisert (`c > p > d > S > m > y`), som forventet. Forslag: send tom kjede når navnene ser minifisert ut, i stedet for å sende støy til agenten.
6. **Kommunikasjon mellom verdenene:** det isolerte scriptet sender en `CustomEvent` på selve elementet (felles DOM gir element-identitet uten å endre DOM-en). Main world svarer med `window.postMessage`. En tilfeldig kanal-id hindrer kollisjoner, men gir ingen sikkerhet: siden ser alt som skjer i main world.

## ⌥-klikk på lenker

`node check-alt-click-download.mjs`: uten extensionen laster ⌥-klikk på en lenke den ned. Med extensionen aktiv blokkeres nedlastingen, og kjeden logges. En fane som var åpen før extensionen ble lastet, har ikke content scriptet og laster derfor ned – last siden på nytt (⌘R) først.

## Kjør selv

```bash
pnpm install && pnpm --dir app install
pnpm --dir app dev          # terminal 1, fixture på :3000
node run.mjs                # terminal 2 (S1_PROD_URL=<adresse> prøver også en produksjonsside)
```

`run.mjs` bruker Chrome for Testing fra Playwright-cachen (`CHROME_PATH` overstyrer stien). Vanlig Chrome skal visstnok ignorere `--load-extension` fra versjon 137 – ikke sjekket her. Manuelt i din egen Chrome: last `extension/` som utpakket extension, ⌥-klikk et element og se `[pek-s1]` i konsollen.
