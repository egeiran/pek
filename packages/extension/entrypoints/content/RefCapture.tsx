// «Gjør som dette» (plan §7.11): ⌥⇧-hover outlines an element, ⌥⇧-click (or ⌥⇧-drag for an area)
// opens a small popover, Enter saves it in the bank. After the wake key (⌥⇧P, Pek-modus, plan §7.12) a
// plain click does the same, and a plain drag over text saves the words and their typography, until Esc
// or ⌥⇧P again. Runs on dev pages beside the overlay (its own Shadow DOM host), and on any
// other site once the wake key or the idle listener loads it; there, nothing of your pins or
// sessions is ever shown or fetched (background refuses it from those pages anyway).
import { LIMITS } from "@pek/shared/limits";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import { alike } from "@/lib/alike";
import { containerFor, dragged, elementsInside, MIN_AREA, normalizeRect } from "@/lib/area";
import { toRect } from "@/lib/capture";
import type { Rect } from "@/lib/crop";
import { captureArea, captureElement, captureItem, captureText, parseTags } from "@/lib/design-capture";
import { FieldHistory, isOwnEdit } from "@/lib/field-guard";
import { backgroundsOf, pagePrefersDark, surfaceFor, type Surface } from "@/lib/look";
import { ERROR_TEXT, type CapturedItem, type DaemonContact, type DraftTarget, type PekErrorCode } from "@/lib/messages";
import { escLayer, onEscKey } from "@/lib/esc";
import { busy, runMotion, type Motion } from "@/lib/motion";
import { inPek, isPekHost, isReferenceGesture, onArm, onInvoked, onRefRequest, refHasInput, refMode, requestHide, requestPanel } from "@/lib/ref-mode";
import { selectorFor } from "@/lib/selector";
import { wakeHint } from "@/lib/shortcut";
import { caretAt, pointInRects, quoteOf, rangeBetween, startsOnText, textRects, unionRect, type Caret } from "@/lib/text-range";
import { onDaemonContact, send, whileHidden } from "@/lib/send";
import { ShiftHold } from "@/lib/shift-hold";
import { rememberScroll, stagePictures } from "@/lib/stage";
import { BankPanel } from "./BankPanel";
import { CheckIcon, CloseIcon, Kbd, LibraryIcon, OfflineIcon, PagePlusIcon, PointerIcon, StackIcon } from "@/lib/ui/icons";
import { useRailEdge } from "@/lib/ui/use-rail";
import { Dock } from "./Dock";
import { LikeButton, PickBar, PickFrames } from "./PickBar";
import { SIZES } from "@/lib/ui/sizes";
import { plainText, Rich } from "@/lib/ui/rich";
import { ErrorLine } from "@/lib/ui/error-line";
import { ToastView, useToasts } from "@/lib/ui/toast";
import { useLook } from "@/lib/ui/use-look";
import { useWakeShortcut } from "@/lib/ui/use-shortcut";

const POPOVER_WIDTH = SIZES.popoverWidth; // the same width as a pin's popover (#26; it was 300)
const POPOVER_HEIGHT = 176; // with the row «＋ Flere» (#35)
const BLOCKED = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "auxclick", "dblclick", "contextmenu"] as const;
/** Not `input`: stopping it at the window would keep it from React's own listener in our shadow root. */
const ISOLATED = ["keypress", "focusin", "focusout"] as const;

interface Draft {
  kind: "element" | "area" | "text";
  el: Element;
  rect: DOMRect;
  /** More elements in the same reference (#35), in the order they were picked. Only when the first is an element. */
  more: Element[];
  /** «＋ Flere»: a plain click on the page adds or takes away; the box is a slim bar meanwhile. */
  adding: boolean;
  area?: Rect;
  /** Selected text (plan §7.12): exactly these words; `el` holds all of them, `styled` is where the first one sits. */
  words?: { exact: string; range: Range; styled: Element };
  label: string;
  note: string;
  saving: boolean;
  error?: PekErrorCode;
  target: DraftTarget | null;
  attach: boolean;
  /** Motion (plan §7.11): a filmstrip recorded for this capture, or on its way. */
  motion: Motion;
}

interface Toast {
  text: string;
  action?: { label: string; run: () => void };
}

/**
 * «Fanget her» (#30): what this tab saved on this page. Only what the content script itself already had: nothing from
 * the bank is ever shown on another site (plan §7.11). Background keeps it for the tab, so a reload does not lose it (#40).
 */
type Captured = CapturedItem;

/** Background lets a tab delete only what it saved in the last 2 minutes (plan §7.11). */
const UNDO_MS = 2 * 60_000;

function nextFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    const step = (left: number) => (left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1)));
    step(count);
  });
}

function realPointerClick(event: { isTrusted: boolean; detail: number }): boolean {
  return event.isTrusted && event.detail > 0;
}

// A key per element, so the sight remounts when the pointer moves on and its shimmer waits again (as for a pin).
const elementKeys = new WeakMap<Element, number>();
let lastElementKey = 0;
function keyOf(el: Element): number {
  let key = elementKeys.get(el);
  if (key === undefined) elementKeys.set(el, (key = ++lastElementKey));
  return key;
}

function labelOf(el: Element): string {
  const selector = selectorFor(el);
  return selector.length > 48 ? `${selector.slice(0, 47)}…` : selector;
}

export function RefCapture({ host, where }: { host: HTMLElement; where: "dev" | "foreign" }) {
  const [hover, setHover] = useState<Element | null>(null);
  const [armed, setArmed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  // One toast at a time; one with a button stays its time, and the next waits (#40, lib/toast-queue.ts).
  const { toasts, show: showToastNow, done: toastDone } = useToasts("refs");
  const [capturing, setCapturing] = useState(false);
  /** ⇧ is held, not just for a capital letter: an open reference can take more, so its box is see-through (#35). */
  const [shiftHeld, setShiftHeld] = useState(false);
  const duck = shiftHeld && draft?.kind === "element" && !draft.saving && !draft.adding;
  /** «＋ N like til» is under the pointer: show which they are. */
  const [showAlike, setShowAlike] = useState(false);
  /** A press that adds or takes away an element, and where it went down: the whole of it is Pek's. */
  const pickPress = useRef<{ x: number; y: number } | null>(null);
  /** When a click last added or took away: the double-click two of them make is Pek's too. */
  const lastPick = useRef(-Infinity);
  const alikeCache = useRef<{ picked: Element[]; at: number; found: Element[] }>({ picked: [], at: 0, found: [] });
  const theme = useLook(); // followed live (#26)
  const [edge, moveRail] = useRailEdge();
  const [captured, setCaptured] = useState<Captured[]>([]);
  const [showCaptured, setShowCaptured] = useState(false);
  /** How the daemon last answered (#40): «ingen kontakt» on this rail too, not only on a dev page's. */
  const [daemonProblem, setDaemonProblem] = useState<DaemonContact>(null);
  useEffect(() => onDaemonContact(setDaemonProblem), []);
  // Kept by background for this tab and page (#40): what was saved before a reload is still there, with «Angre».
  useEffect(() => {
    void send("capturedHere", { op: "get" }).then((result) => {
      if (result.ok && result.data.length > 0) setCaptured((list) => (list.length > 0 ? list : result.data));
    });
  }, []);
  /** Whether Chrome lets Pek record this tab now (#40): after the wake key or the icon, on this origin. Null: not asked yet. */
  const [canRecord, setCanRecord] = useState<boolean | null>(null);
  const shortcut = useWakeShortcut();
  // «Angre» goes when background would refuse it (2 minutes): look again every 10 s while the list is open.
  useEffect(() => {
    if (!showCaptured) return;
    const timer = setInterval(() => setFrame((n) => n + 1), 10_000);
    return () => clearInterval(timer);
  }, [showCaptured]);
  const [, setFrame] = useState(0);
  const draftRef = useRef<Draft | null>(null);
  const armedRef = useRef(false);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  /**
   * Outside the mode: the user's own last text selection, as Pek built it from a real press and release (never
   * getSelection(), which the page can set). An ⌥⇧-click inside it makes a text reference, as ⌥-click a text pin (#40).
   */
  const plainPress = useRef<{ x: number; y: number; caret: Caret } | null>(null);
  const lastSelection = useRef<Range | null>(null);
  /**
   * A press: what a drag makes (an area, or selected text from the caret where it started), and whether it was a plain
   * press in Pek-modus (then a click is the element, not a selection from before the mode).
   */
  const gesture = useRef<{ x: number; y: number; moved: boolean; caret: Caret | null; mode: boolean } | null>(null);
  /** The highlighter while a text drag is under way. */
  const [selecting, setSelecting] = useState<Rect[] | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const history = useRef(new FieldHistory());
  draftRef.current = draft;
  armedRef.current = armed;

  useEffect(() => {
    refMode.armed = armed;
    refMode.drafting = draft !== null;
    refMode.empty = !refHasInput(draft);
    refMode.adding = !!draft?.adding;
    refMode.takesMore = draft?.kind === "element" && !draft.saving;
  }, [armed, draft]);

  const isOurs = useCallback((event: Event) => event.composedPath().includes(host), [host]);

  /** `wait`: from the polling, so it waits behind a toast with a button (an «Angre») instead of taking its place. */
  const showToast = useCallback((text: string, action?: Toast["action"], wait = false) => showToastNow(text, action, wait), [showToastNow]);

  const elementAt = useCallback(
    (x: number, y: number): Element | null => {
      const el = document.elementsFromPoint(x, y).find((node) => !isPekHost(node)) ?? null;
      return el && el !== document.documentElement && el !== document.body ? el : null;
    },
    [host],
  );

  const disarm = useCallback(() => {
    setArmed(false);
    setHover(null);
  }, []);

  /** A box with something in it stays (#40): it says how to go on, and the new one is not opened. */
  const nudge = useCallback(() => {
    textareaRef.current?.focus();
    const more = draftRef.current?.kind === "element" ? ", eller hold ⇧ for å legge til flere" : "";
    showToast(`Lagre (⏎) eller avbryt (esc) referansen først${more}`);
  }, [showToast]);

  /** Whether Chrome lets Pek record this tab now; asked when a box opens. */
  const askRecord = useCallback(() => {
    void send("canRecord", {}).then((result) => setCanRecord(result.ok && result.data.ok));
  }, []);

  const open = useCallback(async (kind: Draft["kind"], el: Element, area?: Rect, label?: string) => {
    if (refHasInput(draftRef.current)) {
      nudge();
      return;
    }
    setHover(null);
    setShowCaptured(false);
    askRecord();
    const targetResult = await send("draftTarget", {});
    const target = targetResult.ok ? targetResult.data : null;
    const rect = el.getBoundingClientRect();
    setDraft({
      kind,
      el,
      rect: area ? new DOMRect(area.x, area.y, area.width, area.height) : rect,
      more: [],
      adding: false,
      ...(area ? { area } : {}),
      label: label ?? (kind === "area" ? `område ${Math.round(area?.width ?? 0)}×${Math.round(area?.height ?? 0)}` : labelOf(el)),
      note: "",
      saving: false,
      target,
      attach: target !== null,
      motion: { state: "none" },
    });
  }, [nudge, askRecord]);

  /** Selected text: a reference to exactly these words and their typography (plan §7.12). */
  const openText = useCallback(async (range: Range) => {
    const selected = quoteOf(range);
    if (!selected || selected.holder === host || host.contains(selected.holder)) return;
    if (refHasInput(draftRef.current)) {
      nudge();
      return;
    }
    setHover(null);
    askRecord();
    const first = selected.range.startContainer;
    const styled = first.nodeType === 1 ? (first as Element) : (first.parentElement ?? selected.holder);
    const box = unionRect(textRects(selected.range));
    const targetResult = await send("draftTarget", {});
    const target = targetResult.ok ? targetResult.data : null;
    const exact = selected.quote.exact;
    setDraft({
      kind: "text",
      el: selected.holder,
      rect: box ? new DOMRect(box.x, box.y, box.width, box.height) : selected.holder.getBoundingClientRect(),
      more: [],
      adding: false,
      words: { exact, range: selected.range, styled },
      label: `«${exact.length > 40 ? `${exact.slice(0, 39)}…` : exact}»`,
      note: "",
      saving: false,
      target,
      attach: target !== null,
      motion: { state: "none" },
    });
  }, [host, nudge, askRecord]);

  /** The draft's rect now, in viewport CSS px. */
  const rectOf = (current: Draft): Rect => {
    if (current.words) return unionRect(textRects(current.words.range)) ?? toRect(current.rect);
    return current.area ?? toRect(current.el.isConnected ? current.el.getBoundingClientRect() : current.rect);
  };

  /** Pek out of the picture (here, and the overlay's dots and rail on a dev page) while a screenshot is taken. */
  const hidePek = useCallback((hidden: boolean) => {
    setCapturing(hidden);
    requestHide(hidden);
  }, []);

  /** ⏺: count down (move the pointer over the element meanwhile), hide Pek, record ~2 s, come back (lib/motion.ts). */
  const recordMotion = useCallback(async () => {
    const current = draftRef.current;
    if (!current || current.saving || busy(current.motion)) return;
    // Chrome is asked before the countdown (#40): a «no» shows the key again at once, not after three seconds.
    const allowed = await send("canRecord", { verify: true });
    if (!allowed.ok || !allowed.data.ok) {
      setCanRecord(false);
      return;
    }
    const now = draftRef.current;
    if (!now || now.saving || busy(now.motion)) return; // the box went, or started saving, while Chrome was asked
    const error = await runMotion({
      set: (motion) => setDraft((latest) => (latest ? { ...latest, motion } : latest)),
      stopped: () => !draftRef.current || draftRef.current.saving,
      record: () =>
        whileHidden(hidePek, async () => {
          await nextFrames(2);
          // Cancelled while Pek was getting out of the picture: nothing to record.
          const now = draftRef.current;
          if (!now) return { ok: false as const, error: "unknown" as const, message: "cancelled" };
          return send("recordFilmstrip", { rect: rectOf(now), viewport: { width: innerWidth, height: innerHeight } });
        }).then((result) => (draftRef.current ? result : "cancelled" as const)),
    });
    // What background thought Chrome allowed is gone (another origin since): the box asks for the key again.
    if (error === "not_invoked") setCanRecord(false);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [hidePek]);

  const cancel = useCallback(() => {
    // Gone at once for the overlay beside it too (#40): the rest of a press that closed it belongs to a pin.
    draftRef.current = null;
    refMode.drafting = false;
    refMode.empty = true;
    refMode.adding = false;
    refMode.takesMore = false;
    setDraft(null);
    setShowAlike(false);
    history.current.forget("note");
  }, []);

  // ---- several pictures in one reference (#35, plan §7.13) ----

  const putDraft = useCallback((next: Draft) => {
    draftRef.current = next;
    setDraft(next);
  }, []);

  const setAdding = useCallback(
    (adding: boolean) => {
      const current = draftRef.current;
      if (!current || current.kind !== "element" || current.saving || current.adding === adding) return;
      setShowAlike(false);
      setHover(null);
      putDraft({ ...current, adding });
    },
    [putDraft],
  );

  const addItems = useCallback(
    (els: readonly Element[]) => {
      const current = draftRef.current;
      if (!current || current.kind !== "element" || current.saving) return;
      const here = [current.el, ...current.more];
      const fresh = els.filter((el) => !here.includes(el));
      const taken = fresh.slice(0, Math.max(0, LIMITS.refPictures - here.length));
      if (taken.length < fresh.length) showToast(`En referanse tar maks ${LIMITS.refPictures} bilder`);
      if (taken.length > 0) putDraft({ ...current, more: [...current.more, ...taken] });
    },
    [putDraft, showToast],
  );

  /** Takes picture `index` out (0: the first; the next becomes it). The last one stays. */
  const removeItem = useCallback(
    (index: number) => {
      const current = draftRef.current;
      if (!current || current.saving || current.more.length === 0) return;
      setHover(null);
      const [first, ...rest] = [current.el, ...current.more].filter((_, i) => i !== index);
      // The motion was recorded of the first: another one now, so it goes.
      if (first) putDraft({ ...current, el: first, more: rest, rect: first.getBoundingClientRect(), label: labelOf(first), ...(index === 0 ? { motion: { state: "none" as const } } : {}) });
    },
    [putDraft],
  );

  const toggleItem = useCallback(
    (el: Element) => {
      const current = draftRef.current;
      if (!current) return;
      const index = [current.el, ...current.more].indexOf(el);
      if (index >= 0) removeItem(index);
      else addItems([el]);
    },
    [addItems, removeItem],
  );

  /** «Angre» in the toast or «Fanget her»: out of the bank again (background allows it for 2 minutes). */
  const undoCapture = useCallback(
    async (id: string) => {
      const undo = await send("deleteReference", { id });
      if (undo.ok) {
        void send("capturedHere", { op: "remove", id });
        setCaptured((list) => {
          const rest = list.filter((item) => item.id !== id);
          if (rest.length === 0) setShowCaptured(false); // nothing left to show, and its button is off then
          return rest;
        });
      } else setCaptured((list) => list.map((item) => (item.id === id ? { ...item, at: 0 } : item))); // too late: no «Angre»
      // A page may only take back what it saved in the last two minutes; after that, the library can (#40).
      showToast(undo.ok ? "Fjernet fra biblioteket" : undo.error === "not_allowed" ? "For sent å angre her: slett den i biblioteket" : ERROR_TEXT[undo.error]);
    },
    [showToast],
  );

  const save = useCallback(async () => {
    const current = draftRef.current;
    if (!current || current.saving) return;
    // Both hide Pek and show it again when they are done: one at a time.
    if (busy(current.motion)) {
      showToast("Vent til bevegelsen er tatt opp");
      return;
    }
    putDraft({ ...current, saving: true, error: undefined });
    const { note, tags } = parseTags(current.note);
    const saveId = `${Date.now()}-${Math.random()}`;
    /** Esc while the pictures are taken (seconds, when Pek scrolls to them): nothing more is taken, and nothing saved. */
    const stopped = () => draftRef.current?.saving !== true || document.visibilityState !== "visible";
    let cancelled = false;
    // Hide Pek (here, and the overlay's dots and rail on a dev page) so the screenshot shows the page as you see it.
    const result = await whileHidden(hidePek, async () => {
      await nextFrames(2);
      const rect = rectOf(current);
      const ignore = (node: Element) => node === host || host.contains(node);
      const capture = current.words
        ? captureText(current.words.exact, current.el, current.words.styled, rect)
        : current.kind === "area"
          ? captureArea(current.el, elementsInside(current.el, rect, ignore), rect)
          : captureElement(current.el);
      const items = current.more.map((el) => captureItem(el));
      if (current.more.length > 0) {
        // All the pictures first (scrolling to those out of sight), kept by background until the save right after.
        const els = [current.el, ...current.more];
        await stagePictures(els, {
          rectOf: (el) => toRect(el.getBoundingClientRect()),
          viewport: () => ({ width: innerWidth, height: innerHeight }),
          stopped,
          take: async (shots) => {
            const staged = await send("stageShots", { save: saveId, shots, viewport: { width: innerWidth, height: innerHeight } });
            return staged.ok ? staged.data.taken : [];
          },
          scrollTo: (el) => el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }),
          remember: rememberScroll,
          wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        });
        if (draftRef.current?.saving !== true) {
          cancelled = true;
          return { ok: false as const, error: "unknown" as const, message: "cancelled" };
        }
      }
      return send("saveReference", {
        capture,
        ...(items.length > 0 ? { items, save: saveId } : {}),
        note,
        tags,
        // The highlighter is hidden with the rest of Pek: background paints it into the picture.
        crop: { rect, viewport: { width: innerWidth, height: innerHeight }, ...(current.words ? { marks: textRects(current.words.range) } : {}) },
        attach: current.attach && current.target !== null,
        filmstrip: current.motion.state === "done",
      });
    });
    if (cancelled) {
      showToast("Avbrutt, ingenting ble lagret");
      return;
    }
    if (!result.ok) {
      setDraft((latest) => (latest ? { ...latest, saving: false, error: result.error } : latest));
      return;
    }
    setDraft(null);
    setShowAlike(false);
    history.current.forget("note");
    // Pek-modus stays on after a save (plan §7.12): the point is to capture one thing after another.
    const id = result.data.ref.id;
    const pictures = current.more.length + 1;
    const missing = [result.data.ref, ...result.data.ref.items].filter((picture) => !picture.hasImage).length;
    const label = pictures > 1 ? `${pictures} bilder · ${current.label}` : current.label;
    const item: Captured = { id, label, note, tags, at: Date.now() };
    setCaptured((list) => [item, ...list].slice(0, 20));
    void send("capturedHere", { op: "add", item });
    // What did not happen is said (#40): a picture Chrome would not take, a motion lost, a draft that was full.
    const lost = `${result.data.filmstripLost ? " (bevegelsen gikk tapt: ta den opp på nytt)" : ""}${missing > 0 ? (pictures > 1 ? ` (${missing} uten bilde)` : " (uten bilde: Chrome tok det ikke)") : ""}`;
    const what = pictures > 1 ? `${pictures} bilder lagret som én referanse` : "Lagret i biblioteket";
    const where = result.data.attachedTo
      ? `${what} og lagt ved utkastet på ${result.data.attachedTo}`
      : result.data.attachFull
        ? `${what}, men ikke lagt ved: ${ERROR_TEXT.too_many_references.replace("Pinen", "utkastet")}`
        : `${what} · utløper om 60 dager uten bruk`;
    showToast(`${where}${lost}`, {
      label: "Angre",
      run: () => void undoCapture(id),
    });
  }, [showToast, host, hidePek, undoCapture, putDraft]);

  // Loaded by the idle listener's ⌥⇧-press: open on what was pressed (the listener kept the page from seeing it). A drag
  // is an area, as once the UI is here (#40): wait for the listener to see the release, which may come after this.
  useEffect(() => {
    type Point = { x: number; y: number };
    type Pending = Point & { at: number; end?: Point; done?: boolean; selection?: { start: Point; end: Point } | null };
    const scope = globalThis as unknown as { __pekPendingCapture?: Pending };
    const pending = scope.__pekPendingCapture;
    if (!pending || Date.now() - pending.at > 5000) {
      delete scope.__pekPendingCapture;
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      if (!pending.done && Date.now() - pending.at < 5000) {
        timer = setTimeout(settle, 50);
        return;
      }
      delete scope.__pekPendingCapture;
      const end = pending.end;
      if (end && dragged(pending, end)) {
        const area = normalizeRect(pending.x, pending.y, end.x, end.y);
        if (area.width >= MIN_AREA && area.height >= MIN_AREA) void open("area", containerFor(document, area, (el) => el === host || host.contains(el)), area);
        return;
      }
      // A click in the words the user selected just before: a reference to those words, as once the UI is here.
      const selected = pending.selection;
      if (selected && startsOnText(document, selected.start.x, selected.start.y)) {
        const start = caretAt(document, selected.start.x, selected.start.y);
        const stop = caretAt(document, selected.end.x, selected.end.y);
        const range = start && stop ? rangeBetween(document, start, stop) : null;
        if (range && pointInRects(pending, textRects(range), 2)) {
          void openText(range);
          return;
        }
      }
      const el = elementAt(pending.x, pending.y);
      if (el) void open("element", el);
    };
    settle();
    return () => clearTimeout(timer);
  }, [elementAt, open, openText, host]);

  // The wake key (⌥⇧P), from background via the content script: Pek-modus in this tab, or off again.
  useEffect(
    () =>
      onArm(() => {
        if (armedRef.current) {
          armedRef.current = false;
          disarm();
          return;
        }
        armedRef.current = true;
        setArmed(true);
        if (pointer.current) setHover(elementAt(pointer.current.x, pointer.current.y));
      }),
    [elementAt, disarm],
  );

  // ---- Esc (#40, lib/esc.ts): one rule in both hosts ----

  /** Esc on the reference box: it closes; with a note, more pictures or a motion, «Angre» brings it back. */
  const closeRefEsc = useCallback(() => {
    const current = draftRef.current;
    if (!current) return;
    cancel();
    // While the pictures are taken, Esc stops the save: nothing is saved, and the toast says so.
    if (current.saving || !refHasInput(current)) return;
    const restore = (): void => {
      if (!current.el.isConnected) return showToast("Elementet finnes ikke på siden lenger");
      // An empty box gives way; one with something in it does not, and «Angre» is offered again.
      const open = draftRef.current;
      if (open && (open.saving || refHasInput(open))) return showToast("Lagre eller avbryt den åpne referansen først, så kan du angre", { label: "Angre", run: restore });
      if (open) cancel();
      putDraft({ ...current, adding: false, saving: false, motion: busy(current.motion) ? { state: "none" } : current.motion });
    };
    showToast("Referansen er lukket", { label: "Angre", run: restore });
  }, [cancel, showToast, putDraft]);

  const refBoxOpen = draft !== null;
  useEffect(() => {
    // «＋ Flere» first goes back to the box.
    escLayer("ref-box", refBoxOpen ? () => (draftRef.current?.adding ? setAdding(false) : closeRefEsc()) : null);
  }, [refBoxOpen, closeRefEsc, setAdding]);
  useEffect(() => {
    escLayer("captured", showCaptured ? () => setShowCaptured(false) : null);
  }, [showCaptured]);
  useEffect(() => {
    escLayer("ref-mode", armed ? () => disarm() : null);
  }, [armed, disarm]);
  useEffect(
    () => () => {
      for (const layer of ["ref-box", "captured", "ref-mode"] as const) escLayer(layer, null);
    },
    [],
  );

  // The wake key or the icon with the box open (#40): Chrome lets Pek record now; nothing else changes.
  useEffect(() => onInvoked(() => setCanRecord(true)), []);

  // Pin Pek-modus on a dev page (the overlay, #40): a plain click is the mode's. An empty box gives way to it; one with
  // something in it stays and says how to go on.
  useEffect(
    () =>
      onRefRequest((request) => {
        if (!draftRef.current) return;
        if (request === "cancel" && !refHasInput(draftRef.current)) cancel();
        else nudge();
      }),
    [cancel, nudge],
  );

  // ---- window listeners, capture phase: before the page's own handlers ----
  useEffect(() => {
    const active = (event: MouseEvent | KeyboardEvent) => armedRef.current || isReferenceGesture(event);
    const endGesture = () => {
      gesture.current = null;
      setMarquee(null);
      setSelecting(null);
    };
    /**
     * A real press on the page that adds to the open reference (#35): ⇧ (with or without ⌥, the gesture that opened
     * it), or any press after «＋ Flere».
     */
    const picksWith = (event: MouseEvent): boolean => {
      const open = draftRef.current;
      if (!event.isTrusted || inPek(event) || !open || open.kind !== "element" || open.saving) return false;
      return open.adding || event.shiftKey;
    };
    const onPointer = (event: MouseEvent) => {
      if (event.type === "pointerdown" && event.isTrusted) pickPress.current = null;
      // Outside the mode, a plain press on a letter may start a selection the user ⌥⇧-clicks next (#40, as for a pin):
      // Pek notes where a real pointer went. Only a real press resets it, so a page script cannot wipe it.
      if (!armedRef.current && event.isTrusted && !event.altKey && !inPek(event)) {
        if (event.type === "pointerdown") {
          lastSelection.current = null;
          plainPress.current = null;
          if (event.button === 0 && startsOnText(document, event.clientX, event.clientY)) {
            const caret = caretAt(document, event.clientX, event.clientY);
            if (caret) plainPress.current = { x: event.clientX, y: event.clientY, caret };
          }
        } else if (event.type === "pointerup" && plainPress.current) {
          const press = plainPress.current;
          plainPress.current = null;
          if (dragged(press, { x: event.clientX, y: event.clientY })) {
            const end = caretAt(document, event.clientX, event.clientY);
            if (end) lastSelection.current = rangeBetween(document, press.caret, end);
          }
        }
      }
      if (event.type === "dblclick" && event.isTrusted && event.timeStamp - lastPick.current < 1000) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (pickPress.current && event.isTrusted) {
        const press = pickPress.current;
        if (event.type === "click") pickPress.current = null;
        if (event.type === "click" && event.detail === 0) return; // a key on one of the page's buttons, not this press
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type === "click" && event.isTrusted && event.button === 0 && !inPek(event) && !dragged(press, { x: event.clientX, y: event.clientY })) {
          const el = elementAt(event.clientX, event.clientY);
          lastPick.current = event.timeStamp;
          if (el) toggleItem(el);
        }
        return;
      }
      if (event.type === "pointerdown" && picksWith(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (gesture.current) endGesture();
        pickPress.current = { x: event.clientX, y: event.clientY };
        return;
      }
      const current = gesture.current;
      if (current && (event.type === "pointerup" || event.type === "mouseup" || event.type === "click")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type === "pointerup" && current.moved) {
          setMarquee(null);
          setSelecting(null);
          if (current.caret) {
            // The words between where a real pointer went down and came up; never getSelection() (plan §7.12).
            const end = event.isTrusted ? caretAt(document, event.clientX, event.clientY) : null;
            const range = end ? rangeBetween(document, current.caret, end) : null;
            if (range) void openText(range);
          } else {
            const area = normalizeRect(current.x, current.y, event.clientX, event.clientY);
            if (event.isTrusted && area.width >= MIN_AREA && area.height >= MIN_AREA) {
              void open("area", containerFor(document, area, (el) => el === host || host.contains(el)), area);
            }
          }
        }
        if (event.type === "click") {
          endGesture();
          if (!current.moved && event.isTrusted && event.button === 0) {
            // ⌥⇧-click in the user's own selection: a reference to those words (#40). In the mode a click is the element.
            const selection = lastSelection.current;
            if (!current.mode && selection?.startContainer.isConnected && pointInRects({ x: event.clientX, y: event.clientY }, textRects(selection), 2)) {
              void openText(selection);
              return;
            }
            const el = elementAt(event.clientX, event.clientY);
            if (el) void open("element", el);
          }
        }
        return;
      }
      if (isOurs(event) || (!active(event) && (!draftRef.current?.adding || inPek(event)))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // Only real presses: a page script can dispatch a ⌥⇧-click to save something in your bank.
      if (!event.isTrusted || event.button !== 0) return;
      if (draftRef.current) {
        // A box is open (#40): an empty one gives way to the new press; one with something in it stays and says so.
        if (event.type !== "pointerdown") return;
        if (refHasInput(draftRef.current)) {
          nudge();
          return;
        }
        cancel();
      }
      if (event.type === "pointerdown") {
        // In Pek-modus a plain drag that starts on a letter marks text; with ⌥ (or a start off the text) it is an area.
        const plain = armedRef.current && !event.altKey;
        const onText = plain && startsOnText(document, event.clientX, event.clientY);
        gesture.current = { x: event.clientX, y: event.clientY, moved: false, caret: onText ? caretAt(document, event.clientX, event.clientY) : null, mode: plain };
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!event.isTrusted) return;
      pointer.current = { x: event.clientX, y: event.clientY };
      if (!event.shiftKey) hold.up();
      const current = gesture.current;
      if (current && event.isPrimary) {
        if (!(event.buttons & 1)) {
          if (current.moved) endGesture();
          return;
        }
        if (!current.moved && dragged(current, pointer.current)) {
          current.moved = true;
          setHover(null);
        }
        if (!current.moved) return;
        if (current.caret) {
          const end = caretAt(document, event.clientX, event.clientY);
          const range = end ? rangeBetween(document, current.caret, end) : null;
          setSelecting(range ? textRects(range) : []);
        } else setMarquee(normalizeRect(current.x, current.y, event.clientX, event.clientY));
        return;
      }
      if (picksWith(event)) {
        if (event.shiftKey) hold.moved();
        setHover(elementAt(event.clientX, event.clientY));
        return;
      }
      if (draftRef.current) {
        setHover((currentHover) => (currentHover ? null : currentHover));
        return;
      }
      if (isOurs(event)) return;
      if (active(event)) setHover(elementAt(event.clientX, event.clientY));
      else setHover((currentHover) => (currentHover ? null : currentHover));
    };
    const hold = new ShiftHold(setShiftHeld);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isTrusted) {
        if (event.key === "Shift" && !event.metaKey && !event.ctrlKey) hold.down();
        else if (event.key !== "Alt") hold.typed(); // ⌥⇧ is how the reference was opened, and adds to it too
      }
      // Esc closes the top of Pek's layers, in either host, whatever has focus (#40, lib/esc.ts).
      if (onEscKey(event)) return;
      // «＋ Flere» (#35): the box is away, so Enter goes back to it; the page does not see it.
      if (draftRef.current?.adding && event.isTrusted && !event.isComposing && event.key === "Enter") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) setAdding(false);
        return;
      }
      if (isOurs(event)) {
        // Typing works (no preventDefault); the page just never hears about it.
        event.stopImmediatePropagation();
        if (!event.isTrusted || !draftRef.current) return;
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          if (!event.repeat) void save(); // a held ⏎ that just closed «＋ Flere» must not also save
        }
        return;
      }
      if (event.isTrusted && (event.key === "Shift" || event.key === "Alt") && isReferenceGesture(event) && pointer.current && !draftRef.current) {
        setHover(elementAt(pointer.current.x, pointer.current.y));
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      // ⇧ let go, also while the cursor is in our own field (it usually is, #35): the box comes back.
      if (event.key === "Shift" && event.isTrusted) hold.up();
      if (isOurs(event)) {
        event.stopImmediatePropagation();
        return;
      }
      if ((event.key === "Shift" || event.key === "Alt") && (draftRef.current ? !draftRef.current.adding : !armedRef.current)) setHover(null);
    };
    const onIsolated = (event: Event) => {
      if (isOurs(event)) event.stopImmediatePropagation();
    };
    const onScroll = () => setFrame((n) => n + 1);
    const options = { capture: true } as const;
    for (const type of BLOCKED) window.addEventListener(type, onPointer as EventListener, options);
    window.addEventListener("pointermove", onPointerMove, options);
    window.addEventListener("keydown", onKeyDown, options);
    window.addEventListener("keyup", onKeyUp, options);
    for (const type of ISOLATED) window.addEventListener(type, onIsolated, options);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    const onBlur = () => {
      endGesture();
      hold.up();
    };
    window.addEventListener("blur", onBlur);
    return () => {
      hold.up();
      for (const type of BLOCKED) window.removeEventListener(type, onPointer as EventListener, options);
      window.removeEventListener("pointermove", onPointerMove, options);
      window.removeEventListener("keydown", onKeyDown, options);
      window.removeEventListener("keyup", onKeyUp, options);
      for (const type of ISOLATED) window.removeEventListener(type, onIsolated, options);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("blur", onBlur);
    };
  }, [host, isOurs, elementAt, open, openText, cancel, save, disarm, toggleItem, setAdding, nudge]);

  // ⇧ held: what is under the pointer gets its sight at once, also under the see-through box; let go, it goes.
  useEffect(() => {
    const at = pointer.current;
    if (duck) setHover(at ? elementAt(at.x, at.y) : null);
    else if (draftRef.current && !draftRef.current.adding) setHover(null);
  }, [duck, elementAt]);

  // The page under an element, whatever the look: the sight's glow is stronger on light pages.
  const groundOf = (el: Element): Surface => surfaceFor(backgroundsOf(el), pagePrefersDark());
  const surfaceOf = (el: Element | null | undefined): Surface => (theme === "auto" && el ? groundOf(el) : "dark");
  // Read once per element, not on every pointer move and scroll frame while capture is armed.
  const drafting = !!draft;
  const hoverGround = useMemo(() => (hover && !drafting ? groundOf(hover) : null), [hover, drafting]);

  /** The note counts only as your own typing: a page script cannot write «your» note (lib/field-guard.ts). */
  const onNote = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const current = draftRef.current;
    if (!current || !event.nativeEvent.isTrusted) return;
    const next = event.target.value;
    if (!history.current.get("note").includes(current.note)) history.current.forget("note");
    if (!isOwnEdit(current.note, next, event.nativeEvent as Partial<InputEvent>, history.current.get("note"))) return;
    history.current.remember("note", current.note, next);
    setDraft({ ...current, note: next });
  };

  const railAt = { right: [innerWidth - 28, innerHeight / 2], left: [28, innerHeight / 2], top: [innerWidth / 2, 28], bottom: [innerWidth / 2, innerHeight - 28] }[edge];
  const groundAt = (x: number, y: number): Surface =>
    groundOf(document.elementsFromPoint(x, y).find((el) => el !== host && !host.contains(el)) ?? document.body);
  const surfaceAt = (x: number, y: number): Surface => (theme === "auto" ? groundAt(x, y) : "dark");

  const railSurface: Surface = armed && where === "foreign" ? surfaceAt(railAt[0]!, railAt[1]!) : "dark";
  /** «Fanget her» (#30): this tab's captures on this page, with «Angre» while background still allows it. */
  const capturedPanel = (
    <div className="pek-loose__list pek-captured" data-surface={railSurface} role="dialog" aria-label="Fanget her" data-testid="captured-panel">
      <p className="pek-pins__title">Fanget her</p>
      <ul>
        {captured.map((item) => (
          <li key={item.id} data-ref-id={item.id}>
            <div className="pek-loose__head">
              <span className="pek-ref-badge">referanse</span>
              <span className="pek-loose__comment">{item.label}</span>
            </div>
            {(item.note || item.tags.length > 0) && (
              <p className="pek-captured__note">
                {item.note}
                {item.tags.length > 0 && <span className="pek-captured__tags"> {item.tags.map((tag) => `#${tag}`).join(" ")}</span>}
              </p>
            )}
            {Date.now() - item.at < UNDO_MS && (
              <div className="pek-card__actions">
                <span style={{ marginLeft: "auto" }} />
                <button
                  type="button"
                  className="pek-button pek-button--sm"
                  data-testid="captured-undo"
                  tabIndex={-1}
                  onClick={(event) => {
                    if (realPointerClick(event)) void undoCapture(item.id);
                  }}
                >
                  Angre
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="pek-pins__empty">Notat og tagger endrer du i biblioteket.</p>
    </div>
  );

  // The library is a sibling of the click-through layer, first in both branches so it keeps its state.
  const panel = <BankPanel groundAt={groundAt} capturing={capturing} theme={theme} />;
  if (capturing) return <>{panel}</>;

  const hoverRect = hover?.isConnected ? hover.getBoundingClientRect() : null;
  const draftRect = draft ? (draft.area ? new DOMRect(draft.area.x, draft.area.y, draft.area.width, draft.area.height) : draft.el.isConnected ? draft.el.getBoundingClientRect() : draft.rect) : null;
  /** Selected text: the highlighter, and the last line the popover opens under (plan §7.12). */
  const pickedEls = draft?.kind === "element" ? [draft.el, ...draft.more] : [];
  const roomLeft = LIMITS.refPictures - pickedEls.length;
  // What is like the picked (#35): looked for when the selection changes, and now and then as the page does.
  const known = alikeCache.current;
  if (pickedEls.length > 0 && (Date.now() - known.at > 1000 || known.picked.length !== pickedEls.length || known.picked.some((el, i) => el !== pickedEls[i]))) {
    const ignore = isPekHost;
    alikeCache.current = { picked: pickedEls, at: Date.now(), found: alike(pickedEls, { ignore, visible: (el) => el.getClientRects().length > 0, max: Math.max(0, roomLeft) }) };
  }
  const alikeEls = pickedEls.length > 0 ? alikeCache.current.found.filter((el) => el.isConnected) : [];
  const likeButton = alikeEls.length > 0 && <LikeButton count={alikeEls.length} onShow={setShowAlike} onAdd={() => addItems(alikeEls)} />;
  const draftTitle = draft ? (draft.more.length > 0 ? `${pickedEls.length} bilder · ${draft.label}` : draft.label) : "";
  const marks = draft?.words ? textRects(draft.words.range) : null;
  const lastMark = marks?.at(-1);
  const popoverAnchor = lastMark ? new DOMRect(lastMark.x, lastMark.y, lastMark.width, lastMark.height) : draftRect;
  let popoverStyle: CSSProperties | undefined;
  const wholePage = !!draft?.area && draft.area.x === 0 && draft.area.y === 0 && draft.area.width === innerWidth;
  if (wholePage) {
    // «Hele siden»: at the top in the middle, and below a rail on the top edge (#30).
    popoverStyle = { top: edge === "top" ? 72 : 16, left: Math.max(8, (innerWidth - POPOVER_WIDTH) / 2), width: POPOVER_WIDTH };
  } else if (popoverAnchor) {
    const below = popoverAnchor.bottom + 8 + POPOVER_HEIGHT < innerHeight;
    const top = below ? popoverAnchor.bottom + 8 : Math.max(8, popoverAnchor.top - 8 - POPOVER_HEIGHT);
    const left = Math.min(Math.max(8, popoverAnchor.left), Math.max(8, innerWidth - POPOVER_WIDTH - 8));
    popoverStyle = { top, left, width: POPOVER_WIDTH };
  }

  return (
    <>
    {panel}
    <div className="pek-layer" data-theme={theme} data-where={where} data-rail={edge}>
      {hover && hoverRect && (hoverGround || draft) && (
        <>
          {!pickedEls.includes(hover) && <div key={keyOf(hover)} className="pek-outline pek-outline--ref" data-ground={hoverGround ?? groundOf(hover)} style={{ top: hoverRect.top, left: hoverRect.left, width: hoverRect.width, height: hoverRect.height }} />}
          <div className="pek-label pek-label--ref" data-surface={surfaceOf(hover)} style={{ top: Math.max(0, hoverRect.top - 28), left: Math.max(0, hoverRect.left) }}>
            {draft ? (pickedEls.includes(hover) ? "− " : "＋ ") : "referanse · "}
            {labelOf(hover as Element)}
          </div>
        </>
      )}
      {marquee && <div className="pek-area pek-area--ref" style={{ top: marquee.y, left: marquee.x, width: marquee.width, height: marquee.height }} />}
      {(marks ?? selecting)?.map((mark, index) => (
        <div key={index} className="pek-highlight pek-highlight--ref" data-testid="ref-highlight" style={{ top: mark.y, left: mark.x, width: mark.width, height: mark.height }} />
      ))}
      {draft && draft.more.length > 0 && (
        <PickFrames
          kind="ref"
          items={pickedEls.map((el) => (el.isConnected ? { rect: el.getBoundingClientRect(), ground: groundOf(el) } : { rect: null, ground: "dark" }))}
          onRemove={draft.saving ? undefined : removeItem}
        />
      )}
      {showAlike &&
        alikeEls.map((el, index) => {
          const rect = el.getBoundingClientRect();
          return <div key={index} className="pek-outline pek-outline--ref pek-outline--alike" data-testid="alike-frame" data-ground={groundOf(el)} style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} />;
        })}
      {draft?.adding && (
        <PickBar
          kind="ref"
          edge={edge}
          surface={surfaceAt(innerWidth / 2, innerHeight - 44)}
          title={draftTitle}
          count={pickedEls.length}
          max={LIMITS.refPictures}
          like={likeButton}
          done="Ferdig"
          doneLabel="Ferdig med å velge: skriv hva du liker"
          onDone={() => setAdding(false)}
        />
      )}
      {draftRect && draft && !marks && draft.more.length === 0 && <div className="pek-outline pek-outline--ref pek-outline--active" data-ground={groundOf(draft.el)} style={{ top: draftRect.top, left: draftRect.left, width: draftRect.width, height: draftRect.height }} />}
      {draft && !draft.adding && (
        <div className="pek-popover pek-ref-popover pek-enter" data-duck={duck || undefined} data-surface={surfaceOf(draft.el)} style={popoverStyle} role="dialog" aria-label="Ny referanse">
          <div className="pek-popover__head">
            <div className="pek-popover__label" title={draftTitle}>
              <span className="pek-ref-badge">referanse</span> {draftTitle}
            </div>
          </div>
          <textarea
            ref={textareaRef}
            // Focused in the same commit that shows it: a key typed right after the click lands here, not in the page.
            autoFocus
            className="pek-popover__input"
            placeholder="Hva liker du her? #tagger (valgfritt)"
            value={draft.note}
            disabled={draft.saving}
            rows={2}
            maxLength={LIMITS.refNote}
            onChange={onNote}
          />
          {draft.kind === "element" && !draft.saving && (
            <div className="pek-more">
              {likeButton}
              <button
                type="button"
                className="pek-button pek-button--sm"
                data-testid="add-more"
                title={roomLeft > 0 ? "Legg til flere bilder i samme referanse (eller hold ⇧ og klikk på dem)" : `En referanse tar maks ${LIMITS.refPictures} bilder`}
                tabIndex={-1}
                onClick={(event) => {
                  if (realPointerClick(event)) setAdding(true);
                }}
              >
                {draft.more.length > 0 ? "＋ Flere / ta bort" : "＋ Flere"}
              </button>
            </div>
          )}
          {draft.target && (
            <button
              type="button"
              className="pek-ref-attach"
              aria-pressed={draft.attach}
              tabIndex={-1}
              onClick={(event) => {
                if (realPointerClick(event)) setDraft({ ...draft, attach: !draft.attach });
              }}
            >
              <span className="pek-ref-attach__box" aria-hidden="true">{draft.attach && <CheckIcon />}</span>
              Legg ved utkastet på {draft.target.origin.replace(/^https?:\/\//, "")}
            </button>
          )}
          <div className="pek-ref-motion">
            {draft.motion.state === "done" ? (
              <span className="pek-ref-motion__done">
                Bevegelse tatt opp · {draft.motion.frames} bilder
                <button type="button" className="pek-ref-motion__x" tabIndex={-1} aria-label="Fjern bevegelsen" onClick={(event) => realPointerClick(event) && setDraft({ ...draft, motion: { state: "none" } })}>
                  <CloseIcon />
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="pek-ref-motion__record"
                data-testid="record-motion"
                data-needs-key={canRecord === false || undefined}
                tabIndex={-1}
                // Chrome records a tab only after the wake key or the icon there (#40): until then the button says so
                // and stays off, instead of counting down to an error.
                disabled={draft.saving || busy(draft.motion) || !canRecord}
                title={canRecord ? "Ta opp ~2 sekunder av elementet (hover, animasjoner)" : `Opptak krever ${wakeHint(shortcut)} i fanen, mens boksen er åpen`}
                onClick={(event) => realPointerClick(event) && void recordMotion()}
              >
                <span className="pek-ref-motion__dot" aria-hidden="true" />
                {draft.motion.state === "countdown" ? `Beveg musa over elementet … ${draft.motion.left}` : "Ta opp bevegelse"}
              </button>
            )}
            {canRecord === false && draft.motion.state !== "done" && (
              <span className="pek-ref-motion__needs" data-testid="record-needs">
                Opptak krever {shortcut ? <Kbd>{shortcut}</Kbd> : "Pek-ikonet"} i fanen
              </span>
            )}
          </div>
          {draft.motion.state === "error" && <ErrorLine error={draft.motion.error} />}
          {draft.error && <ErrorLine error={draft.error} settings={where !== "foreign"} />}
          <div className="pek-keys">
            {draft.saving ? (
              draft.more.length > 0 ? "Tar bildene …" : "Lagrer …"
            ) : (
              <>
                <span className="pek-keys__k"><Kbd>⏎</Kbd>lagre i biblioteket</span>
                <span className="pek-keys__k pek-keys__end"><Kbd>esc</Kbd></span>
              </>
            )}
          </div>
        </div>
      )}
      {/* Pek-modus (#30): a thin blue line round the window instead of a pill in the page's header. */}
      {armed && <div className="pek-frame" data-kind="ref" data-testid="mode-frame" role="status" aria-label="Pek-modus er på: esc avslutter" />}
      {armed && where === "foreign" && (
        <Dock
          edge={edge}
          onMove={moveRail}
          surface={railSurface}
          label="Pek"
          panel={showCaptured ? capturedPanel : null}
        >
          <button
            type="button"
            className="pek-rail__btn"
            data-kind="mode"
            data-testid="mode"
            aria-pressed="true"
            aria-label="Pek-modus er på: esc eller klikk for å avslutte"
            title="Pek-modus er på: esc eller klikk for å avslutte"
            tabIndex={-1}
            onClick={(event) => {
              if (realPointerClick(event)) disarm();
            }}
          >
            <PointerIcon />
          </button>
          <button
            type="button"
            className="pek-rail__btn"
            data-kind="library"
            data-testid="rail-library"
            aria-label="Biblioteket: referansene dine"
            title="Biblioteket: referansene dine"
            tabIndex={-1}
            onClick={(event) => {
              if (realPointerClick(event)) requestPanel({ beside: true });
            }}
          >
            <LibraryIcon />
          </button>
          <button
            type="button"
            className="pek-rail__btn"
            data-kind="new-page"
            data-testid="page-ref"
            aria-label="Hele siden som referanse"
            title="Hele siden som referanse (det du ser nå)"
            tabIndex={-1}
            onClick={(event) => {
              if (realPointerClick(event)) void open("area", document.body, { x: 0, y: 0, width: innerWidth, height: innerHeight }, "hele siden");
            }}
          >
            <PagePlusIcon />
          </button>
          <button
            type="button"
            className="pek-rail__btn"
            data-kind="captured"
            data-testid="captured"
            aria-expanded={showCaptured}
            aria-label={`Fanget her: ${captured.length}`}
            title={`Fanget her: ${captured.length}`}
            disabled={captured.length === 0}
            tabIndex={-1}
            onClick={(event) => {
              if (realPointerClick(event)) setShowCaptured((v) => !v);
            }}
          >
            <StackIcon />
            {captured.length > 0 && <span className="pek-rail__n">{captured.length}</span>}
          </button>
          {daemonProblem && (
            <button
              type="button"
              className="pek-rail__btn"
              data-kind="daemon"
              data-testid="daemon-status"
              data-problem={daemonProblem}
              aria-label={plainText(ERROR_TEXT[daemonProblem])}
              title={plainText(ERROR_TEXT[daemonProblem])}
              tabIndex={-1}
              onClick={(event) => {
                if (realPointerClick(event)) showToast(ERROR_TEXT[daemonProblem]);
              }}
            >
              <OfflineIcon />
            </button>
          )}
        </Dock>
      )}
      <ToastView toasts={toasts} done={toastDone} surface={surfaceAt(innerWidth / 2, innerHeight - 44)} />
    </div>
    </>
  );
}
