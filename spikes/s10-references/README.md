# S10 – referanser fra andres sider (#16)

Kast-script. Kjør: `node run.mjs` og `node run-invoked.mjs` (Chrome for Testing fra Playwright-cachen,
`foreign.test` mappes til 127.0.0.1 med `--host-resolver-rules`, så ingenting går på nett).

| # | Spørsmål | Svar (29.11, Chrome for Testing 1255) |
|---|---|---|
| a | Kan `tabCapture.getMediaStreamId` brukes etter et ⇧⌥-klikk på siden? | **Nei.** Selv med `<all_urls>`: «Extension has not been invoked for the current page (see activeTab permission)». Det krever at brukeren har påkalt extensionen i fanen (verktøylinjeknapp, hurtigtast, kontekstmeny). Etter en påkalling virker det, også etter navigering innen samme origin. |
| a2 | Bilder fra strømmen? | Offscreen-dokument + `getUserMedia({ chromeMediaSource: "tab" })` + `ImageCapture.grabFrame()` gir ekte bilder (en `<video>` + `drawImage` ga svarte). Strømmen er skjermstørrelse med svarte kanter (letterbox): be om viewportens størrelse eller regn ut innholdsrektangelet. Ca. 290 ms mellom bilder med 250 ms pause, så 8 bilder på ~2 s går. |
| a3 | `captureVisibleTab` som filmstripe? | Nei: maks 2 kall per sekund (`MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND`). |
| a4 | Kan e2e påkalle extensionen? | Ja: `--enable-unsafe-extension-debugging` + CDP `Extensions.triggerAction` på et **tab**-target (`Target.getTargets({ filter: [{ type: "tab" }] })`), fra en nettleser-økt. Det gir activeTab som et klikk på verktøylinjen. Hurtigtasten (`commands`) kan ikke trykkes i automatisering. |
| b | Lastes en extension-iframe (web_accessible_resources, `use_dynamic_url`) på en side med streng CSP (`frame-src 'none'; default-src 'none'`)? | **Ja**, og sidens script får `contentDocument === null` (kan ikke lese panelet). |
| c | Lister `getComputedStyle` CSS-variabler? | **Ja**, også arvede (`--brand` og `--radius` fra `:root`, `--local` fra elementet). På en Tailwind-side blir det hundrevis, så de må filtreres. |
| d | Når klikk inn i biblioteket (extension-iframe i en shadow root)? (`node click.mjs`, `ext2/`) | I synlig vindu: alltid. **Headless** (e2e): ikke når iframen klippes med runde hjørner (`overflow: hidden` + `border-radius` på beholderen, eller `border-radius` på iframen). Hver for seg går det. Panelet klipper derfor ikke: iframen ligger 5 px inn, innenfor hjørnene. |
| e | Ser biblioteket riktig ut i e2e-skjermbildene? (`node scale.mjs`) | **Nei, bare der:** headless med `deviceScaleFactor: 2` gir en iframe fra en annen prosess halv bredde inni (150 px i en 300 px iframe), så innholdet tegnes dobbelt så stort. Synlig vindu og uten emulering: riktig (300). Gjelder ikke brukere. |
