# S3 – Port → repo på macOS

**Spørsmål:** Gir `lsof` → pid → cwd → `git rev-parse` riktig repo-root for port 3000 når `next dev` er startet via `pnpm dev`?

**Resultat: 🟢 grønn.**

```bash
node port-to-repo.mjs 3000
```

Med S1-fixturen startet via `pnpm dev` (i `spikes/s1-component-chain/app`):

```json
{ "port": 3000, "pids": [89550], "repo": "/Users/deg/dev/pek",
  "walks": [[{ "pid": 89550, "ppid": 89548, "command": "next-server (v15.5.29)",
              "cwd": ".../pek/spikes/s1-component-chain/app",
              "gitRoot": "/Users/deg/dev/pek" }]],
  "ms": 44 }
```

Prosesstreet: `pnpm dev` → `sh -c … next dev` → `node …/next dev -p 3000` → **`next-server (v15.5.29)`**, som er den som lytter. Alle i kjeden har cwd i app-mappen. Lytteren har selv cwd i repoet, så **vandring i prosesstreet var ikke nødvendig** for Next. Etter at serveren ble stoppet: `pids: [], repo: null`.

## Kanttilfeller (testet)

| Tilfelle | Resultat |
|---|---|
| Ubrukt port | `repo: null` |
| Lytter med cwd utenfor git, forelder = launchd | `repo: null` |
| Lytter som gjør `chdir("/")`, startet fra et shell i repoet | `repo` funnet via forelderen (vandring 1 nivå opp) |

Tid uten cache: 44–74 ms (flere `lsof`/`ps`/`git`-kall). 30 s cache per port, som planen sier, holder.

## Merknader til M1

- Vandring oppover kan gi **feil** repo hvis en forelder (tmux, IDE, terminal-multiplekser) har cwd i et annet repo. Begrens dybden (f.eks. 3) og logg hva som ble valgt.
- Ikke testet: en dev-server i Docker eller på en annen maskin gir trolig ingen brukbar cwd, og da trengs origin-mapping (`~/.pek/config.json`, v1).
- Monorepo: `git rev-parse` gir repo-roten, ikke app-mappen. Det stemmer med at hooken og MCP-shimen også bruker git-root av sin cwd.
