# S6 – `captureVisibleTab` + crop på Retina

**Spørsmål:** Gir `captureVisibleTab` + crop et skarpt bilde på Retina?

**Resultat: 🟢 grønn** – croppen er i full enhetsoppløsning og pikselnøyaktig. Kjøring: `s6-run.log`, bilder i `out/`.

Kjørt med synlig vindu på den innebygde Retina-skjermen **uten** Playwright-emulering (`viewport: null`), så `devicePixelRatio` er ekte 2. Croppen gjøres i background med `createImageBitmap` + `OffscreenCanvas` (1:1-kopi, ingen skalering).

| Case | Resultat |
|---|---|
| A: element 200×100 CSS px, scrollet (scrollY 870) | DPR 2, capture 2400×1518 for viewport 1200×759, crop **496×296** = (200+2·24)·2 ✅, rød kantpiksel nøyaktig der den skal være ✅, 0,5px-hårstrek = nøyaktig 1 enhetspiksel ✅ |
| B: element 4 px fra venstre kant | marginen klemmes til viewporten: 456×296 = (4+200+24)·2 ✅ |
| C: sidezoom 125 % | DPR 2,5. Målt skala `bitmap.width / innerWidth` = 2,5, crop 620×370 ✅ |
| D: bare host-permission for siden | ❌ `Either the '<all_urls>' or 'activeTab' permission is required.` |

Jeg har sett på `out/A-target-native-dpr.png` og `out/C-zoom-125.png`: tekst på 11 px og hårstreken er skarpe.

## Konsekvenser for M1

- **Testet (D):** host-permission for siden alene er ikke nok – Chrome krever `<all_urls>` eller `activeTab`. Med `<all_urls>` virker det (A–C).
- **Ikke testet:** ifølge dokumentasjonen gis `activeTab` bare når brukeren aktiverer extensionen (ikon, tastatursnarvei, kontekstmeny), ikke ved ⌥-klikk på siden. Stemmer det, må M1 ha `host_permissions: ["<all_urls>"]`. Det gir en bred advarsel ved installasjon, men er greit for et lokalt verktøy.
- Bruk skala = `bitmap.width / innerWidth`, ikke `devicePixelRatio` alene. Det er det samme uten zoom, men robust med zoom.
- Ifølge dokumentasjonen er kallet begrenset til 2 per sekund (`MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND`). Det er ikke testet; runneren venter 600 ms mellom kall.
- Ikke testet: overlayet (outline, popover, prikker) må skjules før capture, ellers kommer det med i bildet.

## Kjør selv

```bash
pnpm install && node run.mjs     # åpner et Chrome for Testing-vindu i noen sekunder
```
