# CLAUDE.md – Pek

Pek er et lokalt verktøy for å peke på elementer i nettleseren og gi presis kontekst til kodeagenter.
**Les `plan.md` før du starter på en oppgave.** Den er spesifikasjonen; denne filen er arbeidsreglene.

## Struktur

```
packages/shared      # pin.ts (zod) – eneste sannhetskilde for dataformatet
packages/daemon      # pek start | pek mcp | pek hook – HTTP API, MCP-shim, hook, lagring
packages/extension   # WXT + React Chrome-extension (overlay i Shadow DOM)
examples/playground  # Next.js-app å teste mot
docs/                # statisk landingsside (GitHub Pages fra /docs), ingen bygg, ett lite skript (demo.js)
promo/               # 30 s promovideo: HTML-animasjon rendret til mp4 (promo/README.md), ikke en del av produktet
spikes/              # kast-scripts fra M0, ikke importer herfra
```

## Kommandoer

```bash
pnpm install
pnpm -r build
pnpm -r test                     # vitest
pnpm --filter daemon dev         # starter daemon på 127.0.0.1:4747
pnpm --filter extension dev      # WXT dev (server på :3737); last inn .output/chrome-mv3-dev manuelt
pnpm --filter playground dev     # Next.js på localhost:3000 (neste ledige port hvis opptatt)
pnpm e2e                         # hele løkken i Chrome for Testing (isolert, se TESTING.md)
pnpm --filter e2e agent          # med en ekte Claude-agent (koster tokens; AGENT_SCENARIOS=3,4 for bare noen)
node packages/daemon/dist/cli.js doctor <url>   # pek doctor: sjekker daemon, token, MCP, hooker og pins (bare leser)
```

Kjør aldri `pek install`/`uninstall` mot den ekte `~/.claude` i tester: bruk midlertidig `CLAUDE_CONFIG_DIR`,
`PEK_HOME` og en falsk `claude` (`PEK_CLAUDE_BIN`), slik `packages/daemon/test/install.test.ts` gjør.

## Regler

- TypeScript strict overalt. Ingen `any` uten kommentar som forklarer hvorfor.
- **Dataformat:** endre bare `packages/shared/src/pin.ts` (og `limits.ts` for lengdegrensene, som extensionen importerer uten zod), og oppdater `plan.md` §5–6 i samme endring. Øk `PIN_SCHEMA_VERSION` ved brudd.
- Valider all input på grensene (HTTP-body, MCP-argumenter, hook-stdin) med zod-skjemaene fra `shared`.
- Daemonen lytter **kun** på `127.0.0.1`, og alle HTTP-kall krever `X-Pek-Token`.
- Ingen nettverkskall ut av maskinen. Ingen telemetri. Ingen sky-avhengigheter.
- `pek hook` må aldri feile hardt: hvis daemonen er nede eller noe kaster, avslutt med exit 0 uten output. Mål: < 200 ms.
- Extensionen: all `fetch` mot daemonen går via background-scriptet, ikke fra content script.
- Overlayet bor i Shadow DOM og skal aldri endre sidens egen DOM utenfor sin egen host-node.
- Skriv filer i `.pek/` atomisk (tmp-fil → rename).
- Kode, identifikatorer og commit-meldinger på engelsk. Dokumentasjon (`plan.md`, README) på norsk.

## Arbeidsflyt

- Jobb milepæl for milepæl (`plan.md` §10). Kryss av sjekklisten når noe er ferdig og testet.
- Ny funksjonalitet i daemonen skal ha vitest-test. Extension-logikk som ikke er DOM-avhengig (selector-generering, komponentkjede-parsing, re-ankring) skal også testes.
- Ferdig-kriteriet for MVP (`plan.md` §3) skal testes manuelt mot `examples/playground` før M1 regnes som ferdig.
- Er noe i planen uklart eller umulig, skriv det under «Åpne spørsmål» i `plan.md` i stedet for å gjette stort.
- Det som gjenstår, ligger som issues på GitHub (`gh issue list -R egeiran/pek`). `plan.md` §10 og §12 lenker til dem;
  hold dem i takt når noe blir gjort eller besluttet.
- Brukerrettet dokumentasjon: `README.md` (hva, oppsett, bruk), `TESTING.md` (manuell test, feilsøking). Oppdater dem
  i samme endring som en ny gest, et nytt verktøy eller en ny innstilling.
- Repoet er offentlig: ingen lokale stier med brukernavn, navn på andres prosjekter eller hemmeligheter i filer som
  sjekkes inn.
