# Teste Pek

Denne guiden tar deg gjennom en full manuell test, steg for steg. Alt kjører lokalt.
Hva Pek er, og en kortere oppsettsguide: [`README.md`](README.md). Kjente feil og det som gjenstår: [issues](https://github.com/egeiran/pek/issues).
Har du allerede satt opp M1, gå rett til **«Nytt i M3»** og **«Nytt i M2»** under. Ellers: start på §1 (ca. 20 minutter første gang).

> Stiene under antar at repoet ligger i `~/dev/Prosjekter/pek`. Ligger det et annet sted, bytt ut den delen.
> Bytter du Node-versjon med nvm, endres stien til `node`. Kjør da `pek uninstall` og `pek install` (eller `pek setup` og gjør det for hånd).

## Nytt 2.12: Flere i én pin og i én referanse (#35)

Last extensionen på nytt, start daemonen på nytt (protokoll 9), og start Claude-økter på nytt: en eldre økt ser bare det
første elementet og det første bildet.

- [ ] **⇧-klikk:** ⌥-klikk på en knapp i et kort, og ⇧-klikk på knappen i et annet. Begge får ramme og tall, boksen sier
      «2 elementer», og siden merker ingenting. ⇧-klikk igjen tar det bort.
- [ ] **Hold ⇧:** boksen blir gjennomsiktig, og det du peker på, får «＋», uten at du flytter musa. Slipp: boksen er
      tilbake. Skriv en stor bokstav: boksen blinker ikke.
- [ ] **Like:** «＋ N like til» i boksen. Hold pekeren over: de rammes inn. Klikk: de er med.
- [ ] **«＋ Flere»:** boksen blir en smal linje nederst. Vanlige klikk legger til og tar bort, også på lenker. Enter eller
      Esc går tilbake til boksen, med det du hadde skrevet.
- [ ] **Lagre:** én prikk, på det første. Klikk den: alle får ramme og tall. Si «fiks pinsene mine»: agenten retter alle.
- [ ] **Lagret pin:** «＋» på kortet, klikk på et element til, Enter. Er pinen sendt, får økten den igjen.
- [ ] **Referanse:** på en annen side, ⌥⇧P og klikk på et kort, ⇧-klikk på et til (gjerne ett lenger ned). Lagre: Pek ruller
      dit og tilbake. Biblioteket har ett kort med «3 bilder».

## Nytt 1.12: Skinnen (#30) og «Fang» på Generelt

Last extensionen på nytt (daemonen er uendret).
- [ ] **Ikonet:** klikk Pek-ikonet i verktøylinjen på localhost. Modusknappen øverst på skinnen lyser lime, og en tynn
      lime ramme går rundt vinduet (ingen pille). Klikk ikonet igjen: av.
- [ ] **Flytt skinnen:** ta tak i grepet nederst på skinnen og dra den mot venstre kant, toppen og bunnen. Mens du drar,
      er den bare pekerknappen; når du slipper, glir den til kanten og ruller seg ut. De fire plassene vises mens du
      drar, og den lander på den som lyser (vannrett oppe og nede). Dra den langs bunnen mot høyre: den går til høyre. Last siden på nytt, og åpne en annen side: den er der du la den.
- [ ] **Endre en pin:** blyanten på kortet til en åpen pin: skriv om kommentaren og trykk Enter. `.pek/pins/` har den nye
      teksten. Gjør det samme på en pin du har sendt til en økt: neste melding der har pinen med den nye teksten.
- [ ] **Send N nye (#31, #40):** slå på Pek-modus (⌥⇧P), pek på tre ting og lagre dem med Enter. En lime knapp med «3» står
      på skinnen. Slå modusen av og lagre én til med ⌥-klikk: «4». Trykk Esc (modusen av): knappen står. Klikk den: velgeren sier «Send #a, #b og #c til». Velg «Ny økt i
      Terminal»: ett vindu, og prompten nevner alle tre. Knappen er borte.
- [ ] **Velg i listen (#31):** åpne pin-listen. «Velg alle» øverst velger alle, på alle sider, og tar dem av igjen. Kryss av én pin og ⇧-klikk en lenger ned: alle imellom er valgt. Linjen
      nederst sier «N valgt». «Fjern»: de forsvinner; «Angre» i toasten: hver er tilbake slik den var. Velg to aktive og
      trykk biblioteksknappen i linjen: biblioteket åpnes og sier «Klikk et bilde for å legge det ved #a og #b». Klikk et
      bilde: begge pinsene har referansen (`.pek/pins/`).
- [ ] **Biblioteket, mange om gangen (#31):** kryss av to kort (⇧-klikk). Skriv `#test` i feltet nederst og trykk Enter:
      begge har taggen. Klikk `#test ×`: borte igjen. «Behold» på alle. «Slett» spør «Slett 2?» først. Lukk biblioteket,
      åpne det fra skinnen uten utkast, velg to kort og «Ny pin med disse»: en pin for hele siden åpnes med begge på.
- [ ] **Forslag som plakat (#32):** be en agent kjøre `/pek-inspire` eller `suggest_reference` med tittel, farger og font.
      Forslaget står først i biblioteket, med fargene som striper, tittelen og fonten, merket «fra agenten»; hold musa
      over det for «hvorfor». «Avvis» fjerner det.
- [ ] **Pin-listen:** knappen under modusknappen viser tallet på aktive pins (en oransje prikk når en venter på deg).
      Listen har denne siden først og så de andre sidene. Klikk en pin med prikk: siden scroller dit og kortet åpnes.
      Siden glir dit og siktet blinker på elementet. Klikk en pin på en annen side: Pek går dit og åpner den. Pins uten element og for hele siden er merket og foldes ut.
- [ ] **Ta deg dit (#39):** gjør vinduet lavt (eller siden lang), så noen prikker er under bretten.
      - Pillen «↓ N» står midt nederst. Klikk den: siden glir til den nærmeste, pillen er lime på veien, siktet lukker seg
        om elementet, og kortet åpnes. Klikk igjen: den neste.
      - Klikk en pin i listen som alt er på skjermen: siden står stille, siktet blinker.
      - Flytt skinnen til toppen eller bunnen: pillen står ved enden av skinnen. En toast legger seg over pillen nederst.
      - La agenten fikse en pin under bretten og klikk «Vis»: siden går dit og kortet åpnes. ✓ av og på gjør det samme.
      - La agenten spørre på en pin under bretten og klikk «Svar»: siden går dit, og markøren står i svarfeltet.
- [ ] **Biblioteket:** knappen på skinnen åpner det ved siden av skinnen, ikke oppå.
- [ ] **På en annen side:** ⌥⇧P eller ikonet gir en blå ramme og skinnen. Hele siden som referanse (side-ikonet), og
      «Fanget her» viser det du har lagret der, med «Angre», også etter at du har lastet siden på nytt.
- [ ] **Innstillinger:** «Pek-modus og fanging» står på Generelt («Fang på alle sider» og «aldri her»), ikke under
      Referanser. Tastene skrives ⌥⇧ overalt.

## Nytt 1.12: Pek-modus og markert tekst

Etter oppdatering: start daemonen på nytt (protokoll 6; `pek doctor` sier fra om en gammel), last extensionen på nytt, og
**start Claude-økter på nytt**: en økt fra før kjører en gammel `pek mcp`, og der feiler `list_pins` med en gang det
finnes en tekstpin i repoet.
- [ ] **Pek-modus på localhost:** trykk **⌥⇧P** i playground. En lime ramme går rundt vinduet. Beveg musa uten å holde
      noe: siktet følger. Klikk «Bestill nå»: popoveren åpnes, men modalen gjør ikke det. Lagre med Enter: rammen står
      fortsatt. Scroll virker. **Esc** avslutter (knappen øverst på skinnen gjør det samme).
- [ ] **Markert tekst:** i Pek-modus, dra over et par ord i et produktkort. Du ser en lime merkepenn mens du drar, og
      popoveren åpnes under siste linje med ordene i tittelen. Lagre. Ordene har en svak merkepenn og prikken ved
      slutten. Last siden på nytt: de er der fortsatt. `list_pins` sier «tekst «…» i ProductCard».
- [ ] **På tvers:** dra fra navnet til beskrivelsen i et kort. Pinen hører til kortet.
- [ ] **Uten modus:** marker et ord som vanlig med musa, hold ⌥ og klikk i markeringen: en tekstpin. Dobbeltklikk på et
      ord og ⌥-klikk gir en vanlig elementpin (ikke støttet ennå).
- [ ] **Tekst som roterer (#8):** på `/pricing` bytter «Ukens bønne» ord hvert 2. sekund. ⌥-klikk ordet og lagre:
      prikken blir stående mens ordet bytter, og etter en reload.
- [ ] **Tekstreferanse:** på en annen side, ⌥⇧P, og dra over en overskrift. Merkepennen er blå. Lagre: i biblioteket
      står det «tekst» og typografien på kortet (f.eks. «Inter · 48px/56px · 700»). Modusen står til Esc.
- [ ] **Agenten:** si «fiks pinsene mine» med en tekstpin i køen. Agenten finner ordene i koden og endrer akkurat dem.

## Nytt i M3: «Gjør som dette» (referanser fra andres sider)

Etter oppdatering: start daemonen på nytt (`pek doctor` sier fra om en gammel), last extensionen på nytt på
`chrome://extensions`, og start nye Claude-økter. Det siste er viktig: en økt som startet før oppdateringen, kjører en
gammel `pek mcp`, som verken har de nye verktøyene eller gjerdet rundt sidens innhold, og som viser referansene på en
pin rett i JSON-en.
- [ ] **Hurtigtasten:** på en hvilken som helst side (en du liker utseendet på), trykk **⌥⇧P**. En blå ramme går
      rundt vinduet, og skinnen kommer. Klikk en knapp, skriv `liker radiusen #knapp`, Enter. Toasten sier «Lagret i biblioteket», og modusen
      står til Esc.
      `ls ~/.pek/refs` viser en `.json`, en `.png` og en `.thumb.png`. Står det ingen hurtigtast i innstillingene, sett
      den på `chrome://extensions/shortcuts`.
- [ ] **Område:** ⌥⇧P, og dra over en seksjon i stedet for å klikke.
- [ ] **Vedlegg fra en annen fane:** ⌥-klikk noe på localhost (utkastet står åpent), gå til en annen side, ⌥⇧P og klikk.
      Popoveren viser «Legg ved utkastet på localhost:3000» (på). Enter. Tilbake på localhost har utkastet et lite bilde
      under «som denne». Skriv `gjør denne som referansen`, Enter.
- [ ] **Vedlegg fra biblioteket:** ⌥-klikk noe nytt på localhost: «som denne» viser de siste referansene. Klikk ett for å
      legge det ved (klikk igjen tar det bort).
- [ ] **⌥⇧ på localhost:** hold ⌥⇧ og beveg musa: blå hjørner og en blå glød mot kanten (en pin har lime). ⌥⇧-klikk lagrer en referanse, ikke en pin.
- [ ] **«Fang på alle sider»** (Generelt i innstillingene, av som standard): slå på, last en side på nytt, og
      ⌥⇧-klikk et element: boksen åpnes uten hurtigtasten, og siden får ikke klikket. Å bare holde ⌥⇧ gjør ingenting.
      Legg siden i «aldri her», last på nytt: ⌥⇧-klikk gjør ingenting der (hurtigtasten virker fortsatt).
- [ ] **Agenten:** si «fiks pinsene mine». `list_pins` sier «– 1 referanse (siden du fanget fra)», og agenten henter den med
      `get_pin`/`get_reference` og lager noe tilsvarende med prosjektets egne farger, uten å kopiere sidens tekst.
- [ ] **Angre:** «Angre» i toasten etter en lagring fjerner referansen fra biblioteket.
- [ ] **Biblioteket:** knappen på skinnen (i Pek-modus på en hvilken som helst side), eller «alle» først i raden «som denne».
      Panelet flyter over siden. Dra det i toppen mot venstre kant: det fester seg der, og ligger der neste gang. Fold
      det sammen (–) og åpne pillen igjen. Søk, klikk en tagg, merk «behold» (nålen), slett (to klikk). Med et utkast
      åpent på localhost legger et klikk på et bilde det ved utkastet, og «som denne» i popoveren følger med.
- [ ] **Innstillingene** ligger nå bak tannhjulet nederst i biblioteket (eller høyreklikk Pek-ikonet → Alternativer).
      Fanen **Referanser** har smaksprofilen og hele biblioteket i stor visning. «Fang på alle sider» står på Generelt.
- [ ] **Bevegelse:** trykk ⌥⇧P på en side med en hover-effekt, klikk elementet, «Ta opp bevegelse», og før musa over
      elementet når nedtellingen er ferdig. Popoveren sier «Bevegelse tatt opp · 8 bilder». Lagre, og be agenten se på
      den (`get_reference` med `filmstrip`).
- [ ] **Bevegelse på en pin (#40 F):** ⌥-klikk et element med en hover-effekt på localhost. Pin-boksen har «Ta opp
      bevegelse» (grå til ⌥⇧P er trykket i fanen; trykk den med boksen åpen). Ta opp, skriv en kommentar og lagre.
      Be agenten se på den uten å nevne bevegelsen («Se på den nyeste pinen min og si hva du ser»). Den skal hente
      bevegelsen selv (`get_screenshot` med `filmstrip: true`) og beskrive hoveren.
- [ ] **Bevegelse uten tasten først (#40):** last siden på nytt, ⌥⇧-klikk et element med en hover-effekt og skriv et
      notat. Knappen er grå og sier «Opptak krever ⌥⇧P i fanen». Trykk ⌥⇧P: knappen blir klar, notatet står, og Pek-modus
      er like av som før (på localhost: ingen lime ramme). Klikk «Ta opp bevegelse»: det virker.
- [ ] **Boks åpen i Pek-modus (#40):** på localhost i Pek-modus, ⌥⇧-klikk overskriften og skriv et notat. Klikk en lenke:
      siden går ingen steder, boksen står og sier «Lagre (⏎) eller avbryt (esc) referansen først». Tøm notatet og klikk
      lenken igjen: referanseboksen går, og en pin-boks åpnes der. Klikk på bibliotekets topplinje i Pek-modus: ingen pin.
- [ ] **Tekst som referanse (#40):** marker noen ord på en annen side, og ⌥⇧-klikk i markeringen: popoveren viser ordene
      i «…», og referansen er tekst. ⌥⇧-dra er et område, også første gang etter «Fang på alle sider».
- [ ] **Inkognito (#40):** åpne localhost i et inkognitovindu: ingen skinne, ⌥⇧P og ikonet gjør ingenting.
- [ ] **Esc (#40):** ⌥-klikk noe og skriv et ord. Klikk på siden (fokus ut av boksen) og trykk Esc: boksen lukkes, og
      toasten sier «Utkastet er lukket» med «Angre». «Angre» gir boksen tilbake med ordet. I Pek-modus med pin-listen
      åpen: Esc lukker listen først, så modusen. Det samme med biblioteket og «Fanget her». En referanseboks med notat
      lukkes med «Angre» på samme måte.
- [ ] **Angre etter lagring (#40):** lagre en pin, og klikk «Angre» i toasten med en gang: pinen er borte fra
      `.pek/pins/`, og boksen står med teksten.
- [ ] **Fjernet (#40):** fjern en pin, og be agenten avvise en annen med et notat (`set_status wontfix`). En toast sier
      «Agenten avviste #N: …». Nederst i pin-listen: «Fjernet de siste 14 dagene (2)», med «Fjernet av deg» og «Avvist av
      agenten: «…»». «Hent tilbake» på den avviste: den er åpen igjen.
- [ ] **Ikke fikset og Sett tilbake i køen (#40):** la agenten fikse en pin, åpne kortet (filteret «Fikset» i listen),
      «Ikke fikset», skriv hva som er galt og trykk Enter: pinen er åpen, og tråden har det du skrev. La agenten sette en
      pin i arbeid (`in_progress`) og avslutt økten: «Sett tilbake i køen» på kortet, og neste økt hører om den.
- [ ] **Toastene (#40):** fjern en pin (toasten har «Angre») og la agenten fikse en annen i samme øyeblikk: «Angre» står
      sine 10 sekunder med «+1», og «fikset»-toasten kommer etterpå.
- [ ] **Biblioteket (#40):** blyanten på et kort gjør notatet og taggene til ett felt (`ny tanke #ny`, Enter). «Avvis» på
      et forslag har «Angre» i noen sekunder.
- [ ] **Ingen kontakt (#40):** stopp daemonen. Lagre en pin: boksen sier «Pek-daemonen svarer ikke. Start den med
      `pek start`» (kommandoen som kode), og skinnen blir rød med en gang. Åpne biblioteket på en annen side: det sier det
      samme, med «Prøv igjen». Start daemonen, og «Prøv igjen» henter biblioteket.
- [ ] **Uten bilde (#40):** slå av skjermbilder i innstillingene og lagre en pin: toasten sier «uten bilde: skjermbilder
      er av i innstillingene» første gang etter at siden er lastet.
- [ ] **Fullt utkast (#40):** et utkast med 10 referanser, og ⌥⇧-klikk noe på en annen side: toasten sier «Lagret i
      biblioteket, men ikke lagt ved: utkastet har allerede 10 referanser».
- [ ] **Tekstredigering (#40):** ⌥ + dobbeltklikk en tekst. ⇧+Enter gir ny linje. Med skriving av sier boksen «⏎ lag en pin
      av det», med skriving på «⏎ lagre i koden».
- [ ] **⌘⏎ (#40):** på et åpent kort åpner ⌘⏎ «Send til økt». I kommentarfeltet (blyanten) lagrer ⌘⏎ og åpner velgeren.
- [ ] **Innstillingene (#40):** tastelisten har ⇧-klikk, «＋ Flere», ⌥⇧-dra og esc. Med skjermbilder av står «Fang på alle
      sider» som av, med «Av: krever skjermbilder».
- [ ] **Valg:** be agenten «finn noe i biblioteket som passer til prisboksen, og la meg velge». En toast på localhost sier
      «Agenten vil at du velger». «Velg» åpner biblioteket på valget; velg ett og «Send valget». Agenten fortsetter med det.
- [ ] **Skills:** kjør `pek install` (den legger `pek-reference` og `pek-inspire` i `~/.claude/skills/`). I en ny økt:
      `/pek-inspire pricing card`. `pek doctor` sier «Skills: pek-reference, pek-inspire».

## Nytt i M2: «Send til økt» (test dette nå)

**Først (28.11): kjør `pek install` én gang.** Den legger til Stop-hooken ved siden av den du har. Da plukker en økt som
jobber, opp pins du sender den, så snart den er ferdig med det den holder på med. `pek doctor` sier «Stop-hook: ikke
registrert» til du har gjort det. Start deretter nye Claude-økter.
- [ ] Send en pin (⌘ + Enter) til en økt som jobber med noe annet. Når den er ferdig, oppsummerer agenten pinen og spør
      «Skal jeg ta #… nå?». Svar «ja», så tar den den.
- [ ] Send en pin til en økt som står og venter: den får pinen når du skriver noe der (som før).

**Oppdater først** (etter `git pull`, eller når jeg sier at en ny versjon er bygget):
1. Terminalfane 1: stopp daemonen (Ctrl+C) og kjør `pek start` igjen. Den skal skrive `claude: …/claude`.
2. `chrome://extensions` → ↻ på Pek. Last fanene med dev-sidene på nytt.
3. `pek doctor http://localhost:3000` i repoet: ingen ✗ eller !, og en linje «Claude-økter i repoet».
   Kjører daemonen et eldre bygg enn det som ligger på disk, sier `pek doctor` fra.

**Sjekkliste** (bruk gjerne et ekte prosjekt):
- [ ] Start `claude` i repoet i en terminal og skriv én melding (f.eks. «hei»).
- [ ] ⌥-klikk et element, skriv en kommentar og trykk **⌘ + Enter**. Velgeren åpnes. Økten din står øverst med
      «forslag»: øktens tittel, det du sist skrev der i kursiv, og «terminal · ledig · aktiv nå · <navn>» eller lignende.
      Nederst står «Ny økt i Terminal». Har du to økter i repoet: ser du hvilken som er hvilken?
- [ ] Trykk **Enter**. Toasten sier «sendt til «…». Skriv noe der» (eller «står i kø hos «…»» hvis økten jobber).
      Kortet på prikken sier «i kø hos «…»» til agenten har fått den, så «levert til «…»» (navnet på økten, aldri id-en),
      og hva økten gjør nå («· jobber», «· venter på svar», «· ledig»). Når hooken har levert pinen, blir prikken lime med
      dobbel ring («Plukket opp» i tooltip og på kortet), før agenten har sagt noe selv.
- [ ] Skriv f.eks. «fiks den» i økten. Agenten har pinen fra hooken («Brukeren sendte 1 pin til denne økten»), fikser
      den, og prikken forsvinner: toasten sier «Pin #… er fikset: …» med «Vis».
- [ ] ⌥-klikk noe annet, ⌘ + Enter, **↓** til «Ny økt i Terminal», **Tab** til «redigerer fritt», og **Enter**. Et nytt
      Terminal-vindu åpner seg med `claude` og prompten «Fiks Pek-pinen #…». Agenten begynner selv: prikken blir
      lime med dobbel ring (plukket opp), får en lime bue hvis agenten sier at den jobber, og forsvinner når pinen er fikset.
      (Sier Claude at mappen ikke er godkjent: godta, og prøv igjen.)
- [ ] Lagre to pins med vanlig **Enter**. Skriv noe i en økt i repoet: du får bare én linje, «[Pek] 2 nye pins venter
      i køen (#…)». Skriv «fiks pinsene mine»: agenten henter dem selv med `list_pins`.
- [ ] Klikk en åpen prikk → **Send til økt …** på kortet → samme velger.
- [ ] **Esc** i velgeren: «Pin #… ligger i køen».
- [ ] **Fjern:** klikk en prikk og søppelbøtta. Prikken forsvinner, og toasten sier «Pin #… fjernet» med «Angre». Angre gir
      prikken tilbake. En fjernet pin kommer ikke i hooken eller i `list_pins`.
- [ ] **Fikset skjules:** når agenten setter en pin til fikset mens siden er åpen, forsvinner prikken og toasten sier
      «Pin #… er fikset: …» med «Vis». Haken på skinnen (eller «Vis») viser de fiksede, lyse prikkene igjen.
- [ ] **Utseende:** i innstillingene (høyreklikk Pek-ikonet → Alternativer) velger du «Følger siden» eller «Alltid mørkt»
      (de to små bildene). Det skifter med en gang i åpne faner, også i biblioteket og fangingen, og innstillingssiden
      selv blir mørk med «Alltid mørkt». Ser panelene riktige ut på en mørk side og over en gradient (hero-en)?
- [ ] **Daemonen nede:** stopp `pek start` og hold ⌥ på localhost. Skinnen til høyre får et rødt ikon; klikk det: «Ingen
      kontakt med Pek», `pek start` som kode, og «Prøv igjen». Start daemonen og klikk «Prøv igjen»: ikonet forsvinner.
- [ ] Kort og utkast: åpne kortet til en prikk og ⌥-klikk noe: kortet lukkes. Klikk en prikk mens et tomt utkast er åpent:
      utkastet lukkes. Har du skrevet noe i utkastet, blir det liggende, men det du klikket sist ligger øverst.
- [ ] **VS Code og desktop-appen** (hvis du bruker dem): start Claude Code i samme repo der og skriv én melding. Står
      økten i velgeren? Står det «terminal» eller «annen app»? Det svarer på S7.

**Spørsmål i tråden** (nytt, §7.10 i planen):
- [ ] Lag en tvetydig pin («gjør den større») og send den til en økt. Be agenten: «spør meg på pinen hvis noe er uklart».
      Prikken blir oransje, og toasten viser spørsmålet med «Svar».
- [ ] Klikk «Svar», skriv svaret og trykk Enter. Venter agenten (`get_replies`), fortsetter den med en gang. Ellers: skriv
      noe i økten, så får den svaret fra hooken.

**Område og hele siden** (nytt, §7.9 i planen):
- [ ] Hold ⌥ og **dra** over noe som henger sammen, f.eks. to kort. Et stiplet område med mål følger musa, og popoveren
      sier «Område B×H · <komponent>». Skriv og trykk Enter. Prikken havner i områdets øvre høyre hjørne.
- [ ] Start draget på en lenke og på tekst: siden skal ikke navigere eller markere tekst.
- [ ] Skinnen har et side-ikon med pluss (hold ⌥ hvis den ikke vises). Klikk det. Popoveren sier «Hele siden».
      Lagre: pinen står i pin-listen på skinnen, merket «hele siden».
- [ ] Be agenten fikse et område. Fant den riktig komponent ut fra «område … i <komponent> – «tekst»»?
- [ ] Last siden på nytt: område-prikken kommer tilbake på samme sted.

**Rediger tekst** (nytt, §7.7 i planen). Som standard skriver Pek *ikke* i koden selv: endringen blir en pin med
nøyaktig fil og linje. Vil du prøve direkte skriving, legg `"textEdits": { "write": true }` i `~/.pek/config.json`
(den leses ved hver redigering, ingen omstart). Les §7.7 og «Åpne spørsmål» i planen først.
- [ ] Med skriving **av** (standard): ⌥ + dobbeltklikk på en overskrift, skriv ny tekst, Enter. Popoveren blir en kommentar
      «Endre teksten «…» til «…» (står trolig i <fil>:<linje>)». Enter legger den i køen, ⌘↵ sender den til en økt.
Med skriving **på**:
- [ ] **⌥ + dobbeltklikk** på en overskrift eller knapp med bare tekst (eller ⌥-klikk og «Rediger teksten» i popoveren):
      et tekstfelt med samme skrift legger seg over teksten, med teksten markert. Skriv ny tekst og trykk **Enter**.
      Toasten sier «Endret i <fil>:<linje>», og siden viser den nye teksten etter et øyeblikk (HMR). `git diff` viser én linje.
- [ ] Trykk **Angre** i toasten: teksten og filen er som før.
- [ ] Prøv en tekst som kommer fra data (et kort eller en liste fra `const FEATURES = [...]`): Pek skriver den *ikke* selv.
      Popoveren blir en kommentar «Endre teksten «…» til «…» (står trolig i <fil>:<linje>)», med grunnen over. Enter legger
      den i køen, ⌘↵ sender den til en økt.
- [ ] Skriv `<b>` i den nye teksten: samme fallback, med grunnen «{ } < >».

**`pek install`** (nytt): registrerer MCP-serveren (gjennom `claude mcp add`) og legger hooken i `~/.claude/settings.json`,
så du slipper å lime inn noe. Den rører bare Pek sine oppføringer, tar backup av settings.json før den endrer den, og nekter
å endre en settings.json som ikke er gyldig JSON.
- [ ] I repoet, med oppsettet du har fra før: `pek install --dry-run`. Etter M3 viser den → for de to skillsene
      (`pek-reference`, `pek-inspire`) og ellers ingen → eller ✗. Står det noe annet, lim inn utskriften (ikke kjør `pek install` før vi har sett på det).
- [ ] (Valgfritt, f.eks. på en annen maskin, eller etter `pek uninstall`): `pek install` registrerer MCP og hook. Etterpå
      sier `pek doctor` ✓ for begge, og `pek install --dry-run` sier «Alt er allerede satt opp».

Fortell meg: Er forslaget øverst riktig økt? Er velgeren rask nok? Er «Skriv noe der» et greit kompromiss for en økt
som allerede kjører?

## 0. Det som allerede er testet automatisk

| Hva | Kommando | Resultat 27.11 |
|---|---|---|
| Enhetstester (skjema og grenser, daemon, lagring, økter, sending, worktrees, MCP, hook, `pek doctor`, `pek install`/`uninstall` mot en falsk `claude` og midlertidige mapper, tekstsøk og -skriving med JS og oxc som orakler, økttitler, selector, komponentkjede, re-ankring, crop, velgeren) | `pnpm -r test` | 291 grønne (shared 24, extension 55, daemon 212) |
| Referanser (§7.11, 29.11): banken (utløp, «behold», tak, forslag, kopier på pins, symlinker), valg og smaksprofil, gjerdet rundt sidens innhold i MCP, skills i `pek install`/`uninstall`/`doctor`, rensing av HTML og designverdier, filmstripens geometri, panelets plassering, «aldri her», og at «arm» fra hurtigtasten ikke forsvinner før fangingen er lastet | `pnpm -r test` | 361 grønne (shared 31, extension 77, daemon 253) |
| Referanser i ekte Chrome (13 steg): lytteren er av som standard; ⌥⇧-klikk på en annen side lagrer notat, tagger, designverdier og bilde uten at knappens handler kjører; siden kan ikke fake ⌥⇧-klikk; «Legg ved utkastet» fra en annen fane; «som denne» og biblioteket (søk, behold, legg ved, dra, fest, pille, verktøylinjeikonet; siden kan ikke lese det); et valg fra MCP via toasten til pinen; forslag, smaksprofil og Referanser-fanen; et ekte filmstripe-opptak; ⇧-tapp tilbake til pin; «aldri her» og fangemodus | `pnpm e2e` | 43/43 grønne (hele løkken) |
| Pek-modus og markert tekst (§7.12, 1.12): tekstankring (mellomromsmodell, sitat, prefix/suffix, på tvers av elementer), stabile selectorer (#8), merkepennen i bildet, typografi, modus-køen, skjema og `summarizePin`, MCP med tekstpin og typografi i gjerdet | `pnpm -r test` | 431 grønne (shared 35, extension 135, daemon 261) |
| Skinnen (#30) og «Fang» på Generelt (#32), 1.12: plasseringen på fire kanter, pin-listen (gruppering, filter, navigasjon bare til stien pinen står under) | `pnpm -r test` | 440 grønne (shared 36, extension 142, daemon 262) |
| Mange om gangen (#31) og plakater (#32), 1.12: `POST /pins/send` (én Terminal-økt for alle, alt eller ingenting, tilbake slik det var når Terminal feiler, blandede repoer), en referanse lagt ved en levert pin leveres igjen, plakatens felt og farger (bare `#rrggbb`) gjennom HTTP og den bygde MCP-shimen, valget (klikk, ⇧-spenn, velg alle, bare det som vises), navnene i velgeren | `pnpm -r test` | 455 grønne (shared 38, extension 147, daemon 270) |
| Flere i én i ekte Chrome (4 nye steg): ⇧-klikk legger til og tar bort uten at sidens knapp merker det, et script kan ikke; «＋ N like til», tallene, en prikk, rammene i bildet, `list_pins`/`get_screenshot`; «＋ Flere» (lenker følges ikke, Esc beholder ordene); lagret pin (reload, legge til, Esc, levert på nytt, det første elementet borte); fire bilder i én referanse på en annen side, ett av dem langt nede (rulles dit og tilbake), ett kort, alle til agenten, også fra en pin | `pnpm e2e` | 65/65 grønne (hele løkken) |
| Mange om gangen i ekte Chrome (4 nye steg, og plakaten i forslagssteget): «N nye» og én Terminal for alle, også etter Esc, som et script ikke kan trykke; avkrysning i listen med ⇧-spenn og «Fjern» med én «Angre», som et script ikke kan krysse av; «Legg ved» på valgte pins; biblioteket (⇧-spenn, tagg på og av, behold, slett etter bekreftelse, «Ny pin med disse»); plakaten med farger, tittel, font og «hvorfor» i tooltip | `pnpm e2e` | 61/61 grønne (hele løkken) |
| Skinnen i ekte Chrome (7 nye steg): rammen og den lysende knappen, draget i grepet og plassen etter reload, at siden ikke kan dra den, pin-listen og en pin som åpnes på en annen side, rammen ikke i bildet, ikonet slår modusen av og på, skinnen på en annen side («hele siden», «Fanget her» med angre), og det vanlige bygget med lukket root: svar til agenten på siden og at `window.find` ikke finner listens tekst; blinket når en pin finnes fra listen, og endring av en kommentar | `pnpm e2e` | 57/57 grønne (hele løkken) |
| Inkonsekvenser C + D (#40, 6.12) i ekte Chrome (2 nye steg og tre utvidet): en lagring med daemonen borte viser feillinjen (`pek start` som kode) i pin-boksen; på en annen side står feilen i referanseboksen uten «Åpne innstillinger», og skinnen der blir rød etter lagringen alene; ⇧+Enter i tekstredigeringen gir ny linje og skriver ingenting, og boksen sier «lagre i koden» med skriving på; ⌘⏎ på et åpent kort åpner velgeren (Esc-teksten «behold i køen» for en kø-pin), og i kommentarfeltet lagrer ⌘⏎ først; «Lagret i biblioteket». Enhetstester for «full»-svaret, kontaktstatusen på skinnen og i biblioteket, «uten bilde» og feiltekstene | `pnpm e2e`, `pnpm -r test` | 82/82 grønne (hele løkken, to ganger på rad) |
| Inkonsekvenser E + F (#40, 7.12) i ekte Chrome (1 nytt steg, ett strammet inn): pin-boksen er grå til ikonet trykkes med boksen åpen (Pek-modus står av), tar opp 8 bilder, en referanseboks over den tar opp og lagrer sin egen, og pinen har fortsatt sin filmstripe på disk, over HTTP og i `get_screenshot { filmstrip: true }`; Esc rett etter ⌥ + dobbeltklikk lukker tekstredigeringen. Vitest for svar på kø-pins, pins uten kjørende økt, `PEK_PORT`/`PEK_HOME` ved install og doctor, og pinens filmstripe i MCP | `pnpm e2e`, `pnpm -r test` | 83/83 grønne (hele løkken, to ganger på rad) |
| Bevegelse for agenten (18.12): `get_pin` sier hvorfor bevegelsen skal ses, `get_screenshot` uten `filmstrip` på en pin med bevegelse sier at stillbildet ikke viser den, og en pin uten bevegelse får bare bildet; verktøybeskrivelsene sier det samme | `pnpm -r test` | 576 grønne (shared 44, extension 219, daemon 313) |
| Ta deg dit (#39, #40 G, 18.12) i ekte Chrome (1 nytt steg, ett rettet): på en side langt lengre enn vinduet tar raden i listen, pillen «↓ N», «Vis» på «fikset», ✓ og «Svar» siden dit (`scrollY` endrer seg), siktet lukker seg om pinen og kortet åpnes; en pin som alt er synlig, flytter ikke siden; et klikk fra et script på pillen gjør ingenting; redusert bevegelse hopper; en pin valgt på en annen side scroller dit etter lasting. Vitest for pillenes tall, «helt synlig» under en sticky header, retning og den øverste. Et opptak som ikke starter rett etter et annet i samme fane, prøves én gang til (#40 F feilet av og til med Chrome 159) | `pnpm e2e`, `pnpm -r test` | 84/84 grønne; 584 enhetstester (shared 44, extension 227, daemon 313) |
| Inkonsekvenser B (#40, 6.12) i ekte Chrome (5 nye steg og to utvidet): Esc med fokus på siden lukker en boks med tekst med «Angre», som gir teksten tilbake, og listen før modusen; «Angre» etter lagring sletter pinen og gir boksen tilbake, men ikke mens en annen boks har tekst (da tilbys «Angre» igjen); en toast fra pollingen venter bak en «Angre» med «+1» og kommer etterpå; «Fjernet» med «Fjernet av deg» og agentens notat, «Hent tilbake», «Ikke fikset» med tekst i tråden, «Sett tilbake i køen»; referanseboksen med notat og «Angre»; notat og tagger endret i biblioteket; «Avvis» med «Angre» (står på disk etter 9 s) og slettet når biblioteket lukkes; Esc fra bibliotekets egen ramme; et utkast med bare referanser kommer tilbake; «Fanget her» og biblioteket lukkes før modusen. Enhetstester for Esc-lagene, toast-køen, «Fjernet»-filteret og «avvist»-toasten | `pnpm e2e`, `pnpm -r test` | 80/80 grønne (hele løkken) |
| Inkonsekvenser A (#40, 5.12) i ekte Chrome (10 nye steg): «Ta opp bevegelse» er grå med «Opptak krever …» etter et vanlig ⌥⇧-klikk, ikonet med boksen åpen gjør den klar uten å slå på modusen og uten å røre notatet, et ekte opptak (Chrome spørres før nedtellingen), og «Fanget her» med «Angre» etter en reload; tillatelsen glemmes etter en annen origin og tilbake; i det vanlige bygget (uten forhåndstillatelser) husker background origin gjennom activeTab alene, også over en reload; første ⌥⇧-dra fra lytteren er et område, og ⌥⇧-klikk i en markering er en tekstreferanse; på localhost slår ikonet ikke pin-modusen på under en referanseboks; i Pek-modus når et klikk med en boks åpen aldri siden (en med notat blir, også for «hele siden»; en tom viker), på localhost og på en annen side; ⌥-dra fra en bokstav er et område; bibliotekets «−» og referanse-toastens «Angre» virker i Pek-modus; «N nye» teller en ⌥-pin. Enhetstester for påkalling per origin, snarveitekst, nedtellingen og «har innhold» | `pnpm e2e`, `pnpm -r test` | 75/75 grønne (hele løkken) |
| Pek-modus i ekte Chrome (6 nye steg): modusen på localhost (hover og klikk uten tast, siden får ikke klikket, står etter lagring, scroll, Esc, sidens modal ser ikke Esc, syntetiske trykk gjør ingenting); tekstpin med sitat, komponent og merkepenn i bildet, `list_pins`/`get_pin`; markering på tvers og etter reload; ⌥-klikk i egen markering, ikke i sidens; et roterende ord (#8); tekstreferanse med typografi på en annen side | `pnpm e2e` | 50/50 grønne (hele løkken) |
| Hele løkken i ekte Chrome uten agent (30 steg, inkl. rediger tekst og angre). Inkluderer at siden ikke kan lage falske pins eller styre velgeren, at tekst siden setter inn i et felt ikke blir med ved neste tastetrykk, at siden ikke kan sende et svar med et Enter den styrer inn i feltet, at ⌥ under sidens eget trykk lar siden få slippet, at «hele siden» lukker velgeren, at et skjult element gir en pin uten element, at ⌥-klikk mens siden laster ikke laster ned, at kort og utkast ikke legger seg oppå hverandre, og «Send til økt» med en falsk `claude` og Terminal | `pnpm e2e` | 30/30 grønne |
| «Send til økt» mot det ekte: `claude agents` gjennom `/sessions`, og et ekte Terminal-vindu fra launcheren | (manuelt skript) | Riktige økter; vinduet startet `claude` med riktig økt-id, navn og modus |
| Skjermbilde på Retina (synlig vindu på MacBook-skjermen) | `PEK_E2E_HEADED=1 pnpm e2e` | 2×, skarpt |
| Registreringskommandoen fra `pek setup` (mot en midlertidig `HOME`) | `claude mcp add …` + `claude mcp list` | ✔ Connected |
| Uavhengig kodegjennomgang (korrekthet og sikkerhet) | – | Se under |
| Ekte agent (Sonnet) mot en kopi av playground: (1) kø + «fiks pinsene mine» → `list_pins`; (2) sendt pin + oppstartsprompten fra «Ny økt i Terminal»; (3) område over to kort → riktig komponent; (4) agenten spør med `ask`, svaret gis på siden | `pnpm --filter e2e agent` (`AGENT_SCENARIOS=3,4` for bare noen) | 1–2 bestått 27.11, 3–4 bestått 28.11 (i 4 ble agenten bedt om å spørre; om den spør av seg selv er ikke testet) |
| Ferdig-kriteriet manuelt, på et ekte prosjekt | – | Bestått: seks pins `fixed` med notater |
| Ekte Claude Code i Terminal leser hooken og bruker MCP-verktøyene | (manuelt skript) | Bestått |

**Gjennomgangen:** de 3 alvorlige funnene er rettet, og hver av dem har en test som feilet før rettelsen:
- en pin-fil i repoet kunne styre hvor daemonen skrev;
- teksten fra hooken kunne forfalskes og bli vilkårlig lang;
- siden kunne lage en pin selv.

Av de mindre funnene er 4 rettet med test:
- symlinket `.pek/` og skjermbilder;
- for stort skjermbilde;
- ødelagt id gir nå 400, ikke 500;
- ⌥-klikk mens siden laster.

Tre punkter sto åpne i `plan.md` §12: levert, men aldri vist; hook og MCP i ulike repoer; åpen Shadow DOM. Den siste
er løst 1.12: overlayet og fangingen har en lukket shadow root (åpen bare i e2e-bygget).

Ikke testet automatisk: at et ekte Terminal-vindu åpner seg fra velgeren (testet for seg i spike S9), og om økter i
VS Code og desktop-appen dukker opp i velgeren (S7). Se sjekklisten over.

## 1. Bygg (én gang, og etter hver `git pull`)

```bash
cd ~/dev/Prosjekter/pek
pnpm install
pnpm -r build
```

Valgfritt, men praktisk: et alias i `~/.zshrc`:

```bash
alias pek="node ~/dev/Prosjekter/pek/packages/daemon/dist/cli.js"
```

Resten av guiden skriver `pek …`. Uten alias, skriv `node ~/dev/Prosjekter/pek/packages/daemon/dist/cli.js …`.

## 2. Start daemonen (terminalfane 1)

```bash
pek start
```

Du skal se `pek 0.3.0 lytter på http://127.0.0.1:4747` (versjonen er den `pek --version` gir). La den stå. Her logges hver pin som lagres.
Første gang lages tokenet i `~/.pek/token`.

## 3. Installer extensionen i Chrome

1. **Fjern spike-extensionen fra M0** hvis den fortsatt er lastet («Pek spike S1 – component chain»). Den fanger også ⌥-klikk.
2. Gå til `chrome://extensions`, slå på **Utviklermodus** (øverst til høyre), klikk **Last inn upakket** og velg mappen
   `~/dev/Prosjekter/pek/packages/extension/.output/chrome-mv3`.
3. Innstillingssiden åpnes av seg selv første gang. Senere: høyreklikk Pek-ikonet → Alternativer, eller tannhjulet nederst
   i biblioteket (Pek-ikonet slår på Pek-modus). Fest ikonet via puslespill-ikonet.
4. Kopier tokenet: `pek token | pbcopy`. Lim det inn, la porten stå på 4747, og klikk **Lagre og test**.
   ✅ Forventet: «Tilkoblet · pek 0.3.0» ved Daemon, og skjemaet foldes bort (det kommer tilbake med «Endre»).
   Versjonen øverst (ved Pek-logoen) er extensionens; er de ulike, sier siden fra.
5. **Skjermbilder:** klikk **Tillat** ved Skjermbilder. Chrome spør om tilgang til «alle nettsteder». Godta.
   ✅ Forventet: «På» ved Skjermbilder. Fortell meg hvis dialogen ikke kommer, eller hvis den sier noe rart.

Etter en ny `pnpm -r build`: klikk ↻ på Pek-kortet i `chrome://extensions`. Åpne localhost-faner får det nye scriptet automatisk.
(Bruk den bygde mappen. `pnpm --filter extension dev` virker også, men åpner ikke Chrome selv: da laster du inn `.output/chrome-mv3-dev` i stedet, og har to Pek-er hvis begge er lastet inn.)

## 4. Start playground (terminalfane 2)

```bash
cd ~/dev/Prosjekter/pek
pnpm --filter playground dev
```

Åpne adressen Next skriver ut, vanligvis `http://localhost:3000`. Er 3000 opptatt (f.eks. av et annet prosjekt), velger Next selv 3001. Pek virker på alle porter, men bruk den adressen Next viser i resten av guiden.

> ⚠️ Hvis et ⌥-klikk på en lenke **laster ned en fil**, mangler content scriptet i fanen. Last fanen på nytt (⌘R) og si fra.
> Det skal ikke skje lenger, heller ikke mens siden laster: extensionen injiserer seg i åpne faner ved installasjon og oppdatering.

## 5. Test i nettleseren (uten agent)

Gå gjennom listen og noter det som ikke stemmer:

- [ ] Hold **⌥** og beveg musen over «Priser» i headeren. Du skal se fire lime hjørner rundt den, en lime glød mot kanten, et glimt som går over den når musa hviler, og en lime etikett som `NavButton · a.rounded-lg.px-4:nth-of-type(2)`.
- [ ] Slipp ⌥. Rammen forsvinner.
- [ ] **⌥ + klikk** på «Priser». En popover åpner seg under knappen, og siden **navigerer ikke** og laster ikke ned noe.
- [ ] Skriv `gjør denne mindre og mer diskret` og trykk **Enter**. Toasten viser «Pin #1 lagret», og en prikk med «1» sitter i hjørnet av knappen.
- [ ] I terminalfane 1 logger daemonen pinen. I repoet: `ls .pek/pins`, `cat .pek/QUEUE.md`, og `open .pek/shots/*.png` for å se utsnittet. Det skal være skarpt og vise knappen med litt marg.
- [ ] ⌥-klikk på «Legg i kurv» og trykk **Esc**. Knappen skal fortsatt si «Legg i kurv», så siden fikk ikke klikket.
- [ ] Klikk «Bestill nå» (vanlig klikk) for å åpne modalen. ⌥-klikk «Send bestilling», skriv litt og trykk **Esc**. Bare popoveren lukkes, modalen blir stående, og ingenting havner i e-postfeltet.
- [ ] I modalen: ⌥-klikk «Send bestilling», skriv `gjør knappen grønn` og trykk **⌘ + Enter**. Velgeren åpnes (se «Nytt i M2»). Trykk **Esc**: pinen ligger i køen, og modalen er fortsatt åpen.
- [ ] Lukk modalen. Pin #2 står i pin-listen på skinnen, merket «uten element», fordi knappen ikke er på siden lenger.
- [ ] Last siden på nytt. Prikk #1 kommer tilbake på samme sted.
- [ ] Gå til «Priser» (vanlig klikk). Prikkene fra forsiden vises ikke på `/pricing`.

Pins fra playground havner i `~/dev/Prosjekter/pek/.pek/`. Mappen er lagt i `.git/info/exclude`, så git ser den ikke.
Start på nytt med `rm -rf ~/dev/Prosjekter/pek/.pek`.

## 6. Koble Pek til Claude Code

**Enklest:** `pek install`. Se gjerne først hva den vil gjøre med `pek install --dry-run`. Den registrerer MCP-serveren
(gjennom `claude mcp add`) og legger hooken i `~/.claude/settings.json` med backup ved siden av. Alt annet i filen blir stående,
og er filen ikke gyldig JSON, endrer den ingenting. Den legger også de to skillsene (`pek-reference`, `pek-inspire`) i
`~/.claude/skills/` og lager tokenet. Kjøres den på nytt, endrer den ingenting.

**For hånd:** `pek setup` skriver ut kommandoene med de riktige stiene for din maskin: absolutt sti til `node` og til
`packages/daemon/dist/cli.js` (GUI-apper har ofte ikke skallets PATH, og `npx` er for tregt for hooken). I korthet:

```bash
claude mcp add --scope user pek -- <node> <pek>/packages/daemon/dist/cli.js mcp
```

og i `~/.claude/settings.json` samme kommando, `<node> <pek>/packages/daemon/dist/cli.js hook`, under både
`hooks.UserPromptSubmit` og `hooks.Stop` (se §8 i planen). Har filen allerede `"hooks"`, legg dem inn i det eksisterende objektet.
Skillsene legger bare `pek install` inn.

Hooken kjører på hver prompt og hver gang en tur er ferdig, i alle prosjekter. Den tar ca. 60–100 ms og er helt stille
når det ikke finnes noe til økten, når repoet ikke har pins, eller når daemonen er nede.

**Sjekk:** start `claude` i repoet, skriv `/mcp`. `pek` skal stå som tilkoblet, med tolv verktøy (`list_pins`, `get_pin`,
`get_screenshot`, `set_status`, `ask`, `get_replies`, `list_references`, `get_reference`, `describe_reference`,
`suggest_reference`, `pick_references`, `taste`).

**Eller kjør `pek doctor` i repoet** (med adressen til playground som argument, f.eks. `pek doctor http://localhost:3001`).
Rapporten bare leser, og viser:
- om token, daemon, MCP og hook er på plass;
- hvilket repo adressen havner i;
- alle pins, og hvilke som fortsatt venter på neste prompt.

Den leverer ingenting og endrer ingenting.

## 7. Ferdig-kriteriet (Terminal)

Fra plan.md §3: *Jeg ⌥-klikker en knapp på localhost:3000, skriver «gjør mindre», skriver «fiks pins» i Claude Code (Terminal), og knappen blir mindre, uten at jeg har limt inn noe.*

1. Daemonen og playground kjører, og extensionen er tilkoblet.
2. Start gjerne med en tom kø: `rm -rf ~/dev/Prosjekter/pek/.pek` og last siden på nytt.
3. ⌥-klikk «Priser», skriv `gjør mindre` og trykk Enter.
4. I en ny terminal: `cd ~/dev/Prosjekter/pek/examples/playground && claude`. Skriv `fiks pins`.

   > Fra M2 nevner hooken nye pins i køen med én linje, i hver økt, og agenten henter dem med `list_pins`. Ingen økt «spiser» dem lenger.
5. ✅ Forventet:
   - Agenten vet om pin #1 uten at du har limt inn noe (hooken nevnte den, og agenten henter den med `list_pins`).
   - Den kaller kanskje `get_pin` eller `get_screenshot`, endrer `components/NavButton.tsx` og/eller `NavMenu.tsx`, og kaller `set_status` med `fixed` og et notat.
   - I nettleseren blir knappen mindre (HMR). Innen 2 sekunder forsvinner prikken, og toasten sier «Pin #1 er fikset: …».
     «Vis» (eller haken på skinnen) viser prikken igjen; klikk den for å se notatet.
6. Rydd etterpå: `git checkout examples/playground` og `rm -rf .pek`.

## 8. VS Code og desktop (valgfritt, men nyttig)

Gjenta punkt 7 i Claude Code i VS Code og i desktop-appen (**lokal** økt, ikke sky).
For desktop er dette samtidig den manglende S2-testen: kommer hookens tekst fram til agenten?

## 9. Hva jeg vil høre om

Når noe ikke virker: lim inn utskriften fra `pek doctor <adressen>` sammen med beskrivelsen.

- Feil komponentkjede eller etikett på et element (send et skjermbilde og hva du forventet).
- Popover eller prikker som havner feil eller dekker noe viktig.
- Alt der siden reagerer på et ⌥-klikk eller på tastetrykk i popoveren.
- Om skjermbildet er uskarpt eller feil utsnitt.
- Om agenten bommer på hvilken kode den skal endre. Hva sto i pinen (`get_pin`), og hva gjorde den?
- Treghet: hooken, lagring av en pin, eller polling.

## 10. Feilsøking

| Symptom | Sjekk |
|---|---|
| Usikker på hva som er galt | `pek doctor <adressen>` i repoet. Linjer med ✗ er feil, ! er advarsler |
| «Pek-daemonen svarer ikke», eller rødt ikon på skinnen | Kjører `pek start`? Samme port i innstillingene som daemonen (4747)? Klikk ikonet og «Prøv igjen» |
| «Tokenet stemmer ikke» | `pek token \| pbcopy` og lim inn på nytt |
| «Fant ingen dev-server i et git-repo» | Kjører dev-serveren, og ligger mappen i et git-repo? Test: `curl -s -H "x-pek-token: $(cat ~/.pek/token)" "http://127.0.0.1:4747/resolve?origin=http://localhost:3000"` |
| ⌥-hover virker, men ⌥-klikk gjør ingenting | Spike-extensionen fra M0 («Pek spike S1 – component chain») er fortsatt lastet og spiser klikket. Fjern den i `chrome://extensions` og last fanen på nytt |
| ⌥-klikk laster ned en fil | Content scriptet mangler. Last fanen på nytt |
| Ingen prikker etter reload | Samme path? Prikker vises bare på siden pinen ble laget på. Ellers står den i pin-listen på skinnen, merket «uten element». Fiksede pins er skjult: haken på skinnen viser dem |
| Agenten ser ingen pins | `/mcp` i Claude Code, og om hooken står i `~/.claude/settings.json`. Hooken nevner kø-pins én gang per økt; be agenten bruke `list_pins` |
| Velgeren viser ingen økter | Kjører `claude` i samme repo? Skriv én melding i økten, så har hooken sett den. `pek doctor <adressen>` viser hvilke økter daemonen ser |
| «Daemonen er eldre enn extensionen» | Stopp `pek start` (Ctrl+C) og start den igjen |
| Tekstredigering blir pins selv om `write` er `true` | `pek doctor` sier «Config: … er ikke gyldig JSON» hvis f.eks. `{ }` rundt mangler. Hele filen skal være `{ "textEdits": { "write": true } }` |
| Velgeren viser bare navn som «repo-40» | Økten har ingen tittel ennå (ingen melding skrevet), eller Claude Code har endret transkripsjonsformatet. Skriv én melding i økten og åpne velgeren igjen |
| Vil ikke at Pek skriver i koden selv | Det er standard. Har du slått det på, fjern `textEdits` fra `~/.pek/config.json` (eller sett `write` til `false`). Da blir hver redigering en pin med fil og linje, og tekstredigeringen lover ikke «lagre i koden» |
| «Fant ikke `claude`» | Daemonen ble startet fra et skall uten `claude` på PATH. Start `pek start` fra en vanlig terminal |
| Logger | Daemonen: terminalfane 1. Extensionen: `chrome://extensions` → Pek → «service worker» (background) og DevTools-konsollen på siden |

## 11. Fjerne alt igjen

```bash
pek uninstall                # fjerner MCP-registreringen, hookene og skillsene (se først: pek uninstall --dry-run)
rm -rf ~/.pek ~/dev/Prosjekter/pek/.pek
```

For hånd i stedet for `pek uninstall`:
- `claude mcp remove --scope user pek`;
- fjern oppføringene med «cli.js hook» under både `UserPromptSubmit` og `Stop` i `~/.claude/settings.json`;
- slett mappene `~/.claude/skills/pek-reference` og `~/.claude/skills/pek-inspire`, hvis `SKILL.md` i dem har
  linjen `pek:managed` (ellers er det en annen skill med samme navn).

Og fjern Pek i `chrome://extensions`.

## Automatiske tester (for utvikling)

```bash
pnpm -r test                 # enhetstester (vitest)
pnpm e2e                     # bygger alt og kjører hele løkken i Chrome for Testing (ca. 30 s)
PEK_E2E_HEADED=1 pnpm e2e    # samme, med synlig nettleservindu
pnpm --filter e2e agent      # ferdig-kriteriet med ekte claude -p (koster tokens; krever at playground kjører)
pnpm --filter e2e shots <mappe>   # faste skjermbilder av alle flatene + målinger (metrics.json), for før/etter
```

`shots` er ingen test: den tar de samme ~20 bildene hver gang (innstillinger lys/mørk, hover, popover på lys, mørk og
gradient-flate, velger, prikker, kort, toast, skinne, område, fanging, biblioteket, daemonen nede) og måler
arbeid på hovedtråden i tomgang (med og uten Pek, med og uten prikker), hover- og popover-tid, hookens kjøretid og
størrelsen på bygget. Kjør den på to bygg og sammenlign mappene. Den bruker port 4795 og 3110 (eller playground-en du
har i gang), og må ikke kjøre samtidig med `pnpm e2e`.

E2E og agent-testen kjører isolert: midlertidig `PEK_HOME`, egne porter (4791/4793) og pins i et midlertidig repo.
De rører ikke `~/.pek`, port 4747 eller repoene dine; pins havner i et midlertidig repo selv om siden er din playground.
Next 16 tillater bare én `next dev` per mappe, så testene **gjenbruker playground-en du har i gang** (de leser `examples/playground/.next/dev/lock`). Kjører den ikke, starter `pnpm e2e` sin egen på port 3100 og stopper den etterpå. Agent-testen krever at den kjører.
