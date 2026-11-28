# S7–S9: Claude-økter som Pek kan sende pins til (27.11)

Spørsmål: kan Pek finne økter som kjører, starte nye, og vite hvilken økt hooken kjører i?
Testet med Claude Code 2.1.332 på macOS, Sonnet.

## S7 – finne økter: ✅ (terminal), ⏳ VS Code og desktop

`claude agents --json` lister aktive økter, både interaktive og bakgrunnsøkter:

```json
{"pid":26494,"cwd":"/…/mitt-prosjekt","kind":"interactive","startedAt":1795808779065,
 "sessionId":"9d2c…","name":"mitt-prosjekt-9d","status":"busy"}
{"pid":61657,"id":"2663d16a","cwd":"/…/sandbox","kind":"background",
 "sessionId":"2663d16a-7faf-…","name":"pek-spike-s8","status":"idle","state":"blocked"}
```

- `status`: `busy` eller `idle`. Bakgrunnsøkter har også `state` (f.eks. `done` eller `blocked`).
- Den korte `id` er de første 8 tegnene av `sessionId`.
- Ikke testet ennå: om økter i VS Code og desktop-appen også vises.

## S8 – starte en bakgrunnsøkt: starter ✅, fikser en pin ⏳

`claude --bg -n <navn> --permission-mode auto "<prompt>"` startet fra en prosess uten terminal (slik
daemonen kjører) og returnerte etter 1 s med `backgrounded · 2663d16a · <navn>`.

- **`--session-id` ignoreres med `--bg`** («--bg manages the session id»). Id-en må leses fra
  utskriften. Uten `--bg` virker `--session-id` som før.
- **Mappen må være godkjent («trusted»).** I en ny mappe svarer den «Workspace not trusted. Run
  `claude` in … once and accept the trust prompt». Repoer der brukeren har kjørt `claude`, er
  godkjent, også mapper inne i dem. Pek godkjenner aldri en mappe på vegne av brukeren; den sier fra.
- **Bakgrunnsøkter redigerer i en egen git-worktree.** Redigeringen ble avvist fordi filen var
  ignorert av git, og dermed ikke med i worktreen. Konsekvens: en bakgrunnsagent endrer en kopi, og
  localhost viser ingenting før endringen er flettet inn. Isolasjonen kan slås av
  (`"worktree": {"bgIsolation": "none"}`), men det gjør ikke Pek. **Beslutning 27.11:** «ny økt» er
  et Terminal-vindu (interaktivt, rett i repoet). Bakgrunn er et ekstra valg og jobber i worktree.
- Ikke testet ennå: at en bakgrunnsøkt faktisk fikser en pin (redigerer en sporet fil i worktreen,
  og kommer gjennom `get_pin`/`set_status` når cwd er en worktree).
- Hookens stdin i en bakgrunnsøkt: `session_id`, `transcript_path`, `cwd`, `permission_mode`,
  `prompt`, `session_title` m.m. Altså vet hooken hvilken økt den kjører i.

## S9 – åpne en ny Terminal-økt: ✅

`open -a Terminal <fil>.command` (kjørbar zsh-fil, `#!/bin/zsh -l`) åpner et nytt vindu uten
noen tillatelsesdialog i macOS (ingen AppleScript-automatisering). Login-skallet har `claude`
på PATH. Uten `--bg` kan Pek velge økt-id selv med `--session-id <uuid>`, og merke pinen for den
økten før den starter. ✅ Testet: `claude -p --session-id <uuid>` → hookens `session_id` er nøyaktig den.
