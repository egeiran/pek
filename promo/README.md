# Promovideo

En 30 sekunders promovideo for Pek (1920×1080, 60 fps, med lyd). Den er tegnet som en nettside og rendret bilde for
bilde, så den blir like jevn uansett hvor rask maskinen er.

```bash
node promo/render.mjs --sfx     # lydhendelsene (klikk, taster, whoosh) → promo/out/sfx.json
python3 promo/audio.py          # musikk og lydeffekter, syntetisert → promo/out/soundtrack.wav
node promo/render.mjs           # videoen → promo/out/pek-promo.mp4 (ca. 10 min)
```

- `promo.html` er hele animasjonen. Alt som beveger seg, er en funksjon av tiden: `window.__seek(t)` tegner bildet
  ved `t` sekunder. Åpne den i Chrome med `#t=12.3` for å se ett øyeblikk, eller `#play` for å se den i sanntid.
  Den bruker Peks egne farger og fonter (`docs/fonts`), og Inter for Kaffebaren-siden (må være installert).
- `render.mjs` tar skjermbilder med Chromium (Playwright) og setter dem sammen med ffmpeg. Hvert bilde er snittet av
  seks delbilder over en halv bildeperiode, som gir bevegelsesuskarphet. `--stills 3.5,8,20` lagrer enkeltbilder,
  `--from`/`--to` rendrer et utsnitt.
- `audio.py` lager lyden med numpy: 120 BPM, så klippene lander på slaget. Ingen samples, ingenting lastes ned.

Innhold, i rekkefølge: sikte med ⌥, pin med kommentar, ⌘⏎ til en ny Claude-økt, agenten spør og du svarer på siden,
fiksen vises live, så et område, tekstendring, markerte ord og Pek-modus med pin-listen samtidig, referanse med
bevegelse fra en annen side inn i biblioteket, «gjør som dette» på en ny pin, og til slutt at alt blir på maskinen.
