// packages/shared/src/pin.ts
// Eneste sannhetskilde for Pek sitt dataformat. Endringer her må reflekteres i plan.md.

import { z } from "zod";
import { LIMITS } from "./limits.js";

export { LIMITS };

export const PIN_SCHEMA_VERSION = 1;

export const PinStatus = z.enum([
  "open",        // nettopp opprettet
  "in_progress", // agenten jobber med den
  "needs_input", // agenten har stilt et spørsmål (v1)
  "fixed",       // agenten mener den er løst
  "verified",    // visuelt verifisert (av agent eller bruker)
  "wontfix",     // avvist / ikke relevant
]);
export type PinStatus = z.infer<typeof PinStatus>;

const Rect = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

/** Hva pinen peker på. */
export const PinTarget = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("element"),
    selector: z.string().max(LIMITS.selector),      // stabil CSS-selector
    tagName: z.string().max(LIMITS.shortText),      // "button"
    text: z.string().max(LIMITS.shortText).optional(), // synlig tekst, trimmet
    classes: z.array(z.string().max(LIMITS.shortText)).max(LIMITS.classes).default([]),
    role: z.string().max(LIMITS.shortText).optional(),
    ariaLabel: z.string().max(LIMITS.label).optional(),
    componentChain: z.array(z.string().max(LIMITS.componentName)).max(6).default([]), // ytterst → innerst, maks 6
    rect: Rect,                                     // relativt til viewport ved opprettelse
  }),
  z.object({
    kind: z.literal("area"),                        // ⌥ + dra, eller hele siden (M2)
    viewportRect: Rect,
    documentRect: Rect,                             // inkl. scroll
    elementsInside: z.array(z.string().max(LIMITS.selector)).max(LIMITS.elementsInside).default([]), // selectors for elementer helt innenfor
    wholePage: z.boolean().optional(),              // pin for hele siden (det synlige utsnittet), ikke et område
    container: z
      .object({
        selector: z.string().max(LIMITS.selector),  // minste element som rommer hele området
        componentChain: z.array(z.string().max(LIMITS.componentName)).max(6).default([]), // ytterst → innerst
        offset: Rect,                               // området relativt til elementets øvre venstre hjørne (re-ankring)
      })
      .optional(),
    text: z.string().max(LIMITS.label).optional(),  // synlig tekst i området, kuttet
    scene: z.record(z.string(), z.unknown()).optional(),        // canvas/Three.js: data fra window.__PEK_SCENE__
  }),
]);
export type PinTarget = z.infer<typeof PinTarget>;

/** Kontekst om siden pinen ble satt på. */
export const PinPage = z.object({
  url: z.string().max(LIMITS.url).url(),
  origin: z.string().max(LIMITS.shortText), // "http://localhost:3000"
  route: z.string().max(LIMITS.url),        // "/pricing"
  title: z.string().max(LIMITS.label).optional(),
  viewport: z.object({ width: z.number(), height: z.number(), dpr: z.number() }),
  colorScheme: z.enum(["light", "dark"]).optional(),
});
export type PinPage = z.infer<typeof PinPage>;

const ComputedStyles = z
  .record(z.string().max(LIMITS.componentName), z.string().max(LIMITS.label))
  .refine((styles) => Object.keys(styles).length <= LIMITS.styles, `maks ${LIMITS.styles} egenskaper`);

/** Fanges alltid, men sendes til agenten bare når den ber om det. */
export const PinLazy = z.object({
  hasScreenshot: z.boolean().default(false),           // bildet ligger i .pek/shots/<id>.png
  computedStyles: ComputedStyles.optional(),           // utvalgte egenskaper
  outerHTML: z.string().max(2048).optional(),
  consoleErrors: z.array(z.string().max(LIMITS.consoleError)).max(10).optional(),
});
export type PinLazy = z.infer<typeof PinLazy>;

/** «Gjør som dette»-referanse fra en annen side (v2). */
export const PinReference = z.object({
  url: z.string().max(LIMITS.url).url(),
  note: z.string().max(LIMITS.comment).optional(),
  outerHTML: z.string().max(4096).optional(),
  computedStyles: ComputedStyles.optional(),
  screenshotFile: z.string().max(LIMITS.shortText).optional(), // relativt til .pek/
});
export type PinReference = z.infer<typeof PinReference>;

export const PinMessage = z.object({
  from: z.enum(["user", "agent"]),
  text: z.string().min(1).max(LIMITS.message),
  at: z.string().datetime(),
});
export type PinMessage = z.infer<typeof PinMessage>;

export const Pin = z.object({
  schemaVersion: z.literal(PIN_SCHEMA_VERSION),
  id: z.string(),                // f.eks. nanoid(10)
  number: z.number().int(),      // løpenummer per repo, vises på prikken (#3)
  repo: z.string(),              // absolutt sti til repo-root
  comment: z.string().min(1).max(LIMITS.comment),
  sendNow: z.boolean().default(false), // ⌘ + Enter
  status: PinStatus,
  statusNote: z.string().max(LIMITS.statusNote).optional(), // kort melding fra agenten, vises i overlayet
  delivered: z.boolean().default(false), // har hooken lagt den inn i en prompt?
  deliverTo: z.string().uuid().optional(),   // «Send til økt»: bare denne Claude-økten får pinen av hooken
  deliveredTo: z.string().uuid().optional(), // økten som fikk den
  target: PinTarget,
  page: PinPage,
  lazy: PinLazy,
  references: z.array(PinReference).max(LIMITS.references).default([]),
  thread: z.array(PinMessage).max(LIMITS.thread).default([]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Pin = z.infer<typeof Pin>;

/** Det extensionen sender til POST /pins. Daemonen fyller resten. */
export const PinCreate = Pin.pick({
  comment: true,
  sendNow: true,
  target: true,
  page: true,
  references: true,
}).extend({
  lazy: PinLazy.omit({ hasScreenshot: true }).optional(),
  screenshotPngBase64: z.string().optional(),
});
export type PinCreate = z.infer<typeof PinCreate>;

/** PATCH /pins/:id */
export const PinUpdate = z.object({
  status: PinStatus.optional(),
  statusNote: z.string().max(LIMITS.statusNote).optional(),
  delivered: z.boolean().optional(),
});
export type PinUpdate = z.infer<typeof PinUpdate>;

/**
 * Én linje, maks `max` tegn. Linjeskift og kontrolltegn blir mellomrom, så verken en kommentar
 * med Shift+Enter eller et komponentnavn fra siden kan lage egne linjer i hooken eller list_pins.
 */
export function oneLine(value: string, max: number): string {
  const flat = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/ {2,}/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Claude Codes tillatelsesmoduser som Pek kan starte en økt med. Aldri bypassPermissions/dontAsk. */
export const PermissionMode = z.enum(["auto", "acceptEdits", "manual", "plan"]);
export type PermissionMode = z.infer<typeof PermissionMode>;

/** POST /pins/:id/send – hvor pinen skal. Prompten bygger daemonen selv; ingen fritekst her. */
export const SendRequest = z.discriminatedUnion("to", [
  z.object({ to: z.literal("session"), sessionId: z.string().uuid() }),
  z.object({ to: z.literal("terminal"), permissionMode: PermissionMode.default("auto") }),
]);
export type SendRequest = z.infer<typeof SendRequest>;

/**
 * POST /text-edits – rediger en tekst på siden direkte i kildekoden (plan §7.7). Repoet og filen
 * finner daemonen selv fra `origin`; klienten sender aldri stier.
 */
export const TextEditRequest = z.object({
  origin: z.string().max(LIMITS.shortText),
  oldText: z.string().min(1).max(LIMITS.editText),
  newText: z.string().max(LIMITS.editText),
  componentChain: z.array(z.string().max(LIMITS.componentName)).max(6).default([]),
});
export type TextEditRequest = z.infer<typeof TextEditRequest>;

/**
 * Svaret fra POST /text-edits. `seenAt`: der teksten står, men ikke kan skrives direkte (data, attributter,
 * komponenter); pinen viser det som «står trolig i …».
 */
export type TextEditResult =
  | { status: "applied"; edit: { id: string; file: string; line: number } }
  | { status: "ambiguous" | "none"; candidates: { file: string; line: number }[]; seenAt?: { file: string; line: number }[] }
  | { status: "unsafe"; reason: string; candidates: { file: string; line: number }[]; seenAt?: { file: string; line: number }[] };

/** En Claude Code-økt i repoet, slik velgeren i overlayet viser den (GET /sessions). */
export const SessionInfo = z.object({
  sessionId: z.string().uuid(),
  name: z.string().max(LIMITS.label).optional(),        // Claude Codes navn, f.eks. «butikk-40»
  title: z.string().max(LIMITS.shortText).optional(),   // øktens tittel: /rename eller Claudes egen (én linje)
  lastPrompt: z.string().max(LIMITS.shortText).optional(), // det brukeren skrev sist i økten (én linje, kuttet)
  kind: z.enum(["interactive", "background", "unknown"]),
  status: z.enum(["busy", "idle", "waiting"]).optional(), // waiting: økten venter på svar fra brukeren
  cwd: z.string(),
  startedAt: z.number().optional(),   // ms
  lastPromptAt: z.number().optional(), // ms, sist hooken kjørte i økten
  lastActiveAt: z.number().optional(), // ms, sist øktens transkripsjon endret seg
});
export type SessionInfo = z.infer<typeof SessionInfo>;

/** Kort form som list_pins og hooken bruker – holder konteksten liten. Hele pinen: get_pin. */
/** "NavButton (Header > NavMenu)": innermost component + up to two nearest parents. */
function componentName(componentChain: readonly string[]): string | undefined {
  const chain = componentChain.map((name) => oneLine(name, 60));
  const name = chain.at(-1);
  const parents = chain.slice(-3, -1);
  return name && parents.length > 0 ? `${name} (${parents.join(" > ")})` : name;
}

export function summarizePin(p: Pin): string {
  let where: string;
  const target = p.target;
  if (target.kind === "element") {
    where = [componentName(target.componentChain), oneLine(target.selector, 200)].filter(Boolean).join(" – ");
  } else if (target.wholePage) {
    where = "hele siden";
  } else {
    // "område 396×176 i ProductList (HomePage) – «Colombia Huila Karamell …»": the component and text find the code.
    const component = target.container ? componentName(target.container.componentChain) : undefined;
    const size = `område ${Math.round(target.viewportRect.width)}×${Math.round(target.viewportRect.height)}`;
    where = [component ? `${size} i ${component}` : size, target.text ? `«${oneLine(target.text, 120)}»` : undefined]
      .filter(Boolean)
      .join(" – ");
  }
  // The thread's last word (plan §7.10): an open question, or the user's answer to one.
  const last = p.thread?.at(-1); // `?.`: a pin from an older daemon may lack it, and the hook must not throw
  const thread = !last ? "" : last.from === "agent" ? ` – agenten spurte: «${oneLine(last.text, 200)}»` : ` – brukeren svarte: «${oneLine(last.text, 300)}»`;
  return `#${p.number} «${oneLine(p.comment, 300)}» – ${where} – ${oneLine(p.page.route, 200)} [${p.status}] (id: ${oneLine(p.id, 64)})${thread}`;
}
