# S5 – Extension-background → `http://127.0.0.1:4747`

**Spørsmål:** Kan extension-background kalle `http://127.0.0.1:4747` uten CORS- eller Private/Local Network Access-problemer?

**Resultat: 🟢 grønn** – `fetch` fra background får 200 med token. Kjøring: `s5-run.log`.

Stub-daemonen (`stub-daemon.mjs`) lytter bare på 127.0.0.1, sender **ingen** CORS-headere, krever `X-Pek-Token` og logger alle forespørsler.

| Test | Resultat | Daemonen så |
|---|---|---|
| Background **med** `host_permissions: ["http://127.0.0.1:4747/*"]`, GET /health + token | 200 | `GET`, **ingen Origin**, ingen preflight |
| Samme uten token | 401 (lesbar) | `GET` |
| Samme, POST /pins med JSON + token | 200 | `POST`, `Origin: chrome-extension://<id>`, ingen preflight |
| Background **uten** `host_permissions`, GET + token | `Failed to fetch` | `OPTIONS` (preflight) fra `chrome-extension://<id>`, blokkert av CORS |
| Side → content script → background → daemon | 200 | `GET` |
| Content script rett mot daemonen (negativ kontroll) | `Failed to fetch` | `OPTIONS` med `Origin: http://127.0.0.1:4749`, blokkert |
| **LNA-kontroll:** side som Chrome behandler som offentlig (`--ip-address-space-overrides=127.0.0.1:4751=public`) → enkel `no-cors` GET mot daemonen | henger (permission-prompt) | **ingenting** – stoppet av Local Network Access før sending |
| Background med host-permission, mens aktiv fane er den «offentlige» siden | 200 | `GET` |

Kontrollen viser at Local Network Access er **aktiv** i testnettleseren, og at background-kall likevel går gjennom. Extension-origin rammes ikke av LNA i Chrome 159.

## Konsekvenser for M1

- Manifestet må ha `host_permissions: ["http://127.0.0.1:4747/*"]`. Da omgår background CORS helt.
- **Daemonen trenger ingen CORS og bør ikke sende `Access-Control-Allow-*`.** Da blokkerer nettleseren alle vanlige sider (og content scripts) automatisk. Planens «CORS: tillat kun `chrome-extension://<id>`» (§5) er unødvendig med host-permission.
- `Origin` mangler på GET fra background, så Origin kan ikke brukes til autentisering. **Tokenet er den eneste barrieren.** Anbefaling: sjekk også at `Host` er `127.0.0.1:4747` eller `localhost:4747`, mot DNS rebinding.
- Regelen «all fetch via background» er bekreftet: content scripts blokkeres.

## Kjør selv

```bash
pnpm install && node run.mjs
```

Testet i Chrome for Testing 159 (fra Playwright-cachen), ikke i din Chrome 158. Vanlig Chrome skal visstnok ignorere `--load-extension` fra versjon 137 – ikke sjekket her. Manuelt i din Chrome:

1. `node stub-daemon.mjs s5-test-token`
2. Last `ext-host/` utpakket i `chrome://extensions`.
3. Klikk «service worker» → konsoll: `await daemonFetch({ token: "s5-test-token" })` → `{status: 200, …}`
