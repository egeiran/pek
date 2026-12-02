// Uten zod-import, så extensionen kan bruke grensene uten å ta med skjemaene (`@pek/shared/limits`).

/**
 * Lengdegrenser. Mye av dette styres av siden (komponentnavn, data-testid, tittel), og alt kan
 * havne i agentens kontekst. Extensionen kutter før den sender; daemonen avviser resten.
 */
export const LIMITS = {
  comment: 4000,
  editText: 500,       // tekst som redigeres direkte i kildekoden
  statusNote: 280,
  message: 4000,
  selector: 1000,
  shortText: 200,      // tagName, role, én klasse, tekst
  label: 500,          // aria-label, sidetittel, en computed style-verdi
  componentName: 100,
  classes: 40,
  url: 4096,
  styles: 60,
  consoleError: 1000,
  elementsInside: 100,
  references: 10,
  // Flere elementer i én pin (#35): det første (prikken) og inntil ni til
  pinElements: 10,
  moreClasses: 20,     // per element utover det første: færre og kortere, for alle står i get_pin
  moreClass: 100,
  thread: 500,
  // Markert tekst (plan §7.12): teksten nøyaktig, og litt før og etter for å finne den igjen (TextQuoteSelector)
  quote: 1000,
  quoteContext: 64,
  // «Gjør som dette» og banken (plan §7.11)
  refNote: 500,        // din notat ved fanging
  refDescription: 500, // agentens beskrivelse
  refTags: 8,
  refTag: 30,
  refHtml: 4096,       // renset outerHTML
  refTokens: 12,       // per liste i designsammendraget (farger, fonter …)
  // Flere bilder i én referanse (#35): det første og inntil fem til, hvert med kortere HTML
  refPictures: 6,
  refItemHtml: 1500,
  refItemsText: 24_000, // så mange tegn av de andre utsnittene får agenten i ett get_reference
  refVariables: 40,    // CSS-variabler i bruk
  refRepos: 10,        // repoer referansen er brukt i
  refWhy: 300,         // agentens begrunnelse for et forslag
  // Agentens plakat for et forslag (#32): det den så, siden Pek ikke henter bilder
  posterTitle: 60,
  posterColors: 5,
  posterFont: 60,
  // «Send N til økt» (#31): så mange pins går i én økt om gangen
  sendMany: 20,
} as const;

/** Banken i ~/.pek/refs (plan §7.11): utløp, tak og forslag. */
export const BANK = {
  maxItems: 500,
  maxBytes: 1_000_000_000,
  expiryDays: 60,          // uten bruk; «behold» stopper utløpet
  expiringSoonDays: 7,
  maxSuggestions: 20,
  suggestionExpiryDays: 14,
  taste: 3000,             // ~/.pek/taste.md
  pickCandidates: 12,
  pickWaitSeconds: 45,
  filmstripFrames: 8,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Når en referanse i banken utløper (ms), eller null for «behold». Et forslag fra agenten utløper
 * etter `suggestionExpiryDays` fra det ble foreslått; alt annet etter `expiryDays` uten bruk.
 */
export function referenceExpiresAt(ref: {
  state: "saved" | "suggested";
  keep: boolean;
  capturedAt: string;
  lastUsedAt: string;
}): number | null {
  if (ref.state === "suggested") return Date.parse(ref.capturedAt) + BANK.suggestionExpiryDays * DAY_MS;
  if (ref.keep) return null;
  return Date.parse(ref.lastUsedAt) + BANK.expiryDays * DAY_MS;
}
