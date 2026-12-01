# S11 – markering bygget av Pek selv (#29)

Kast-script. Kjør: `node spikes/s11-text-selection/run.mjs` (Chrome for Testing fra Playwright-cachen, siden
serveres av `page.route`, ingenting går på nett).

Spørsmålet: kan Pek bygge en tekstmarkering selv fra ekte pekerkoordinater (`caretPositionFromPoint`), i stedet for
å lese `getSelection()`, som siden kan sette?

| # | Spørsmål | Svar (1.12, Chrome for Testing 159) |
|---|---|---|
| a | Finnes `document.caretPositionFromPoint`? | **Ja.** `caretRangeFromPoint` beholdes som reserve. |
| b | Treffer den sidens tekst under et overlay med `pointer-events: none` i en shadow root? | **Ja.** |
| c | Tomrom, og til høyre for en linje? | Tomrom gir `null`. Til høyre for linjen gir en caret, men punktet ligger utenfor tegnets rektangel, så «starter på tekst» må sjekke tegnets `getClientRects()`, ikke bare at det finnes en caret. |
| d | `user-select: none`? | Gir **likevel** en caret i teksten. Pek må sjekke `user-select` på foreldreelementet selv. |
| e | Med `pointerdown`/`mousedown` kansellert i capture-fasen på `window`: native markering, sidens hendelser, lenke-drag? | Ingen native markering, ingen hendelser til siden, ingen `dragstart`, ingen navigering, også når draget starter på en lenke. Rangen fra de to punktene er riktig. |
| f | Over to avsnitt, baklengs? | Riktig tekst etter `compareBoundaryPoints`; felles forelder er `body` her (to rektangler). |
| g | Utenfor modusen: virker vanlig markering, og står den etter et ⌥-klikk som kansellerer `pointerdown`/`mousedown`? | **Ja** til begge. |
