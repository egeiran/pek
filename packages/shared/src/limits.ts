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
  thread: 500,
} as const;
