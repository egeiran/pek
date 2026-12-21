// The overlay: ⌥-hover outline + label, ⌥-click popover, numbered pin dots, status polling, and Pek-modus
// (⌥⇧P: the same without holding a key, plus selected text, plan §7.12).
// Lives in a Shadow DOM host; never touches the page's DOM outside that host.
import type { PermissionMode, Pin, PinElement, SendRequest, SessionInfo } from "@pek/shared";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import { LIMITS } from "@pek/shared/limits";
import { alike } from "@/lib/alike";
import { containerFor, describeArea, dragged, fromOffset, locateArea, MIN_AREA, normalizeRect, offsetIn } from "@/lib/area";
import { describeMore, describePage, describeTarget, lazyDetails, toRect } from "@/lib/capture";
import { afterText, dotPosition } from "@/lib/dot";
import { around, showsIn, type Rect } from "@/lib/crop";
import { hoverLabel, toComponentChain } from "@/lib/component-chain";
import { ERROR_TEXT, shotMissingText, type PekErrorCode, type PinCrop, type PinDraft, type ReferenceChip } from "@/lib/messages";
import { inPek, isPekHost, isReferenceGesture, onHide, onInvoked, onPanelClosed, refMode, requestHide, requestPanel, requestRef } from "@/lib/ref-mode";
import { horizontal, type Edge } from "@/lib/rail";
import { coverage, shownOnly, span, toggle, toggleAll } from "@/lib/selection";
import { FieldHistory, isOwnEdit } from "@/lib/field-guard";
import { editableText, fallbackComment, fallbackReason, sameText } from "@/lib/text-edit";
import { deliveryLabel, nextPermission, PERMISSION_LABEL, pickerOptions, pinsLabel, sessionMeta, sessionPrompt, sessionTitle, type PickerOption } from "@/lib/picker";
import { requestChainEntries } from "@/lib/probe-client";
import { onModeToggle, pinMode } from "@/lib/mode";
import { escLayer, onEscKey } from "@/lib/esc";
import { useWakeShortcut } from "@/lib/ui/use-shortcut";
import { reanchor } from "@/lib/reanchor";
import { selectorFor } from "@/lib/selector";
import { textIndex, type TextIndex, type TextQuote } from "@/lib/text-quote";
import { caretAt, describeText, holderOf, locateText, pointInRects, quoteOf, rangeBetween, startsOnText, textRects, unionRect, type Caret } from "@/lib/text-range";
import { onDaemonContact, send, whileHidden } from "@/lib/send";
import { ShiftHold } from "@/lib/shift-hold";
import { ACTIVE_STATUSES, askToast, contactProblemAfter, daemonProblemAfter, fixedToast, newlyAsking, newlyFixed, newlyRejected, pickedUp, pinStateLabel, rejectToast, removedStatus, shownOnPage } from "@/lib/status";
import { plainText, Rich } from "@/lib/ui/rich";
import { backgroundsOf, DEFAULT_LOOK, LOOK_KEY, normalizeLook, pagePrefersDark, surfaceFor, type Surface, type Theme } from "@/lib/look";
import { SIZES } from "@/lib/ui/sizes";
import { attachAnswer } from "@/lib/attach";
import { ErrorLine } from "@/lib/ui/error-line";
import { MotionRow } from "@/lib/ui/motion-row";
import { busy, runMotion, type Motion } from "@/lib/motion";
import { ToastView, useToasts } from "@/lib/ui/toast";
import { CheckIcon, CloseIcon, OfflineIcon, Kbd, LibraryIcon, PagePlusIcon, PenIcon, PinsIcon, PlusIcon, PointerIcon, SendIcon, SparkIcon, TerminalIcon, TrashIcon } from "@/lib/ui/icons";
import { counts, elementsLabel, FILTER_LABEL, groupPins, pinWhere, removedLine, removedPins, REMOVED_DAYS, restoreOf, routeUrl, type PinFilter } from "@/lib/pin-list";
import { useRailEdge } from "@/lib/ui/use-rail";
import { Dock } from "./Dock";
import { LikeButton, PickBar, PickFrames } from "./PickBar";
import { realPointerClick } from "@/lib/real-click";
import { direction, offscreen, TALL_MARGIN, topmost, wholeInView, type Hit } from "@/lib/marker";

const POLL_MS = 2000;
/** How often a dev page asks whether an agent wants you to pick references. */
const PICK_POLL_MS = 3000;
const SESSION_POLL_MS = 5000; // what the session of an open, sent pin's card does (#25)
/** How often a text pin without its words looks again, without a DOM change (plan §7.12). */
const LOOSE_TEXT_RETRY_MS = 2000;
const POPOVER_WIDTH = SIZES.popoverWidth;
const POPOVER_HEIGHT = 150;
/** One row of «som denne» thumbnails with their captions (refs.css). */
const REFS_ROW_HEIGHT = 84;
/** «＋ 5 like til» and «＋ Flere» (#35). */
const MORE_ROW_HEIGHT = 36;
/** How many of the newest references the popover's strip offers; the rest are in the library. */
const RECENT_REFS = 24;

/** The sight on a pin that was found (#39): as long as its animation (style.css, pek-locate). */
const LOCATE_MS = 1600;
/** A trip to a pin whose scroll never says it ended (nothing could move): the sight comes after this at the latest. */
const TRIP_MAX_MS = 1500;

/** What is at a point of the page for `el`, Pek's own hosts left out (#39): is it covered by a sticky header? */
function hitOf(el: Element): (x: number, y: number) => Hit {
  return (x, y) => {
    const top = document.elementsFromPoint(x, y).find((hit) => !isPekHost(hit));
    if (!top) return "none";
    // An ancestor is hit when the element itself takes no pointer: that is not something on top of it.
    return top === el || el.contains(top) || top.contains(el) ? "self" : "other";
  };
}

/** The boxes of the containers round `el` that scroll or clip it (#39): an element cut off by one is not in view. */
function clipsOf(el: Element): DOMRect[] {
  const boxes: DOMRect[] = [];
  for (let parent = el.parentElement; parent && parent !== document.body && parent !== document.documentElement; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (style.overflowX !== "visible" || style.overflowY !== "visible") boxes.push(parent.getBoundingClientRect());
  }
  return boxes;
}

/** Mouse/pointer events that an ⌥-click must never deliver to the page. */
const BLOCKED_POINTER_EVENTS = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "auxclick", "dblclick"] as const;
/** In Pek-modus the page gets none of these either: no menu, no drag of its own (plan §7.12). */
const MODE_BLOCKED_EVENTS = ["contextmenu", "dragstart", "selectstart"] as const;
/** Events from inside the overlay that the page must not see (modals, shortcuts, focus traps). */
const ISOLATED_EVENTS = ["keydown", "keyup", "keypress", "focusin", "focusout"] as const;

interface Hover {
  el: Element;
  selector: string;
  label: string;
}

interface Draft {
  el: Element;
  selector: string;
  chain: string[];
  label: string;
  rect: DOMRect;
  text: string;
  saving: boolean;
  error?: PekErrorCode;
  errorDetail?: string;
  /** The element's own text when it can be edited in place (plan §7.7). */
  editable: string | null;
  /** «comment»: a pin; «edit»: change the text itself (⌥ + double-click or «Rediger teksten»). */
  mode: "comment" | "edit";
  /** Why an attempted text edit became a pin instead. */
  notice?: string;
  /** ⌥ + drag or «hele siden» (plan §7.9): `el` is then the smallest element around the area. */
  area?: { offset: Rect; wholePage: boolean };
  /** Selected text (plan §7.12): `el` is the element that holds all of it; `range` is exactly the words. */
  quote?: { quote: TextQuote; range: Range };
  /** «Gjør som dette» (plan §7.11): references from the bank to put on the pin. */
  references: ReferenceChip[];
  /** More elements in the same pin (#35), in the order they were picked. Only when the draft is on an element. */
  more: DraftItem[];
  /** «＋ Flere»: a plain click on the page adds or takes away; the box is a slim bar meanwhile. */
  adding: boolean;
  /** «Ta opp bevegelse» (#40 F): a filmstrip of the first element, recorded for this draft or on its way. */
  motion: Motion;
}

interface DraftItem {
  el: Element;
  selector: string;
  /** Its box when it was picked, should the page take it away before the save. */
  rect: DOMRect;
}

/** «Legg til flere» on a saved pin (#35): its other elements while they are being changed. */
interface Extend {
  pinId: string;
  /** `target`: saved before (kept as it was, also when it is not on the page now); else picked now. */
  items: ExtendItem[];
  /** What it had when it was opened: taken out and put in again, an element is what it was. */
  before: ExtendItem[];
  saving: boolean;
  error?: PekErrorCode;
}
interface ExtendItem {
  el: Element | null;
  target?: PinElement;
  selector: string;
}

/** The same elements as before, whatever was clicked on and off on the way. */
function unchanged(extend: Extend): boolean {
  return extend.items.length === extend.before.length && extend.items.every((item) => item.target !== undefined);
}

/** A pin's other element in the caches: by its selector, so a list changed from another tab never mixes two up. */
function itemKey(pinId: string, target: { selector: string }): string {
  return `${pinId}#${target.selector}`;
}

/** The elements a draft can take more of: a pin on an element, being commented (#35). */
function canTakeMore(draft: Draft | null): draft is Draft {
  return !!draft && draft.mode === "comment" && !draft.area && !draft.quote;
}

interface Toast {
  text: string;
  action?: { label: string; run: () => void };
}

/** «Send til økt» for a saved pin (plan §7.6). */
interface Picker {
  /** One pin, or several (#31): «Send N til økt», or the ones picked in the list. All in this repo. */
  pins: Pin[];
  rect: DOMRect;
  /** Opened from the rail: beside it, on this edge's side. */
  beside?: Edge;
  sessions: SessionInfo[] | null; // null while loading
  selected: number;
  permissionMode: PermissionMode;
  sending: boolean;
  error?: PekErrorCode;
  errorDetail?: string;
}

/** Which pins a picker is for, so a late answer is never applied to another picker. */
function pickerKeyOf(picker: Pick<Picker, "pins">): string {
  return picker.pins.map((pin) => pin.id).join(" ");
}

interface RepoState {
  repo: string | null;
  error?: PekErrorCode;
  checkedAt: number;
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
}

/** The element's typography, so the inline editor looks like the text it replaces. */
function fontOf(el: Element): CSSProperties {
  if (!el.isConnected) return {};
  const style = getComputedStyle(el);
  return {
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight as CSSProperties["fontWeight"],
    fontStyle: style.fontStyle,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    textTransform: style.textTransform as CSSProperties["textTransform"],
    textAlign: style.textAlign as CSSProperties["textAlign"],
    // Our own colour on our own background: the page cannot make the text in the field unreadable.
  };
}

/** Below the element if it fits, else above; like the popover, but its height depends on the rows. */
/** Rows are two lines, three when a session shows its last prompt. */
function pickerHeight(options: readonly PickerOption[] | null): number {
  if (!options) return 70 + 44;
  return 70 + options.reduce((sum, option) => sum + (option.kind === "session" && sessionPrompt(option.session) ? 60 : 44), 0);
}

/**
 * Where the picker goes: under (or over) what opened it. `beside`: opened from the rail (#31), so beside the rail,
 * towards the middle, as the list is, never on top of the rail's own buttons. `rect` is then the rail across, at the
 * height (or width) of the button.
 */
function pickerStyle(rect: DOMRect, height: number, beside?: Edge): CSSProperties {
  if (beside) {
    const gap = 10;
    const top = (value: number) => Math.min(Math.max(8, value), Math.max(8, innerHeight - height - 8));
    const left = (value: number) => Math.min(Math.max(8, value), Math.max(8, innerWidth - POPOVER_WIDTH - 8));
    const middleY = top(rect.top + rect.height / 2 - height / 2);
    const middleX = left(rect.left + rect.width / 2 - POPOVER_WIDTH / 2);
    if (beside === "right") return { top: middleY, left: left(rect.left - gap - POPOVER_WIDTH), width: POPOVER_WIDTH };
    if (beside === "left") return { top: middleY, left: left(rect.right + gap), width: POPOVER_WIDTH };
    if (beside === "top") return { top: top(rect.bottom + gap), left: middleX, width: POPOVER_WIDTH };
    return { top: top(rect.top - gap - height), left: middleX, width: POPOVER_WIDTH };
  }
  const below = rect.bottom + 8 + height < innerHeight;
  const top = below ? rect.bottom + 8 : Math.max(8, rect.top - 8 - height);
  const left = Math.min(Math.max(8, rect.left), Math.max(8, innerWidth - POPOVER_WIDTH - 8));
  return { top, left, width: POPOVER_WIDTH };
}

function nextFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    const step = (left: number) => (left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1)));
    step(count);
  });
}

const toDOMRect = (rect: Rect) => new DOMRect(rect.x, rect.y, rect.width, rect.height);

/** Where the draft's target is now: the element, the area inside its container, the selected words, or the viewport. */
function liveRect(draft: Draft): DOMRect {
  if (draft.area?.wholePage) return new DOMRect(0, 0, innerWidth, innerHeight);
  if (draft.quote) {
    const box = unionRect(textRects(draft.quote.range));
    return box ? toDOMRect(box) : draft.rect;
  }
  if (!draft.el.isConnected) return draft.rect;
  if (!draft.area) return draft.el.getBoundingClientRect();
  const rect = fromOffset(draft.el.getBoundingClientRect(), draft.area.offset);
  return new DOMRect(rect.x, rect.y, rect.width, rect.height);
}

/** Something the user typed or chose that closing the draft would throw away (an untouched edit is not). */
function hasInput(draft: Draft | null): boolean {
  if (!draft) return false;
  // References picked for it count (#40): «Ny pin med disse», or «som denne» before a word was written.
  // A recorded motion too (#40 F): two seconds of hovering are work.
  if (draft.more.length > 0 || draft.references.length > 0 || draft.motion.state === "done") return true;
  return draft.mode === "edit" ? draft.text !== (draft.editable ?? "") : draft.text.trim() !== "";
}

/**
 * `shadow` is the overlay's own shadow root. It is closed outside e2e (#30), so a listener on `window` sees only the
 * host in `composedPath()`, never the field or label inside: what is under the pointer or has focus in Pek is asked
 * of the root itself.
 */
export function Overlay({ host, shadow }: { host: HTMLElement; shadow: ShadowRoot }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [capturing, setCapturing] = useState(false);
  /** «Legg til flere» on a saved pin (#35). */
  const [extend, setExtend] = useState<Extend | null>(null);
  const extendRef = useRef(extend);
  extendRef.current = extend;
  /** ⇧ is held, not just for a capital letter: a pin being written can take more, so its box is see-through (#35). */
  const [shiftHeld, setShiftHeld] = useState(false);
  const duck = shiftHeld && canTakeMore(draft) && !draft.saving && !draft.adding;
  /** «＋ N like til» is under the pointer: show which they are. */
  const [showAlike, setShowAlike] = useState(false);
  /** A press Pek took to add or take away an element: its release and click are Pek's too. */
  const pickPress = useRef<{ x: number; y: number } | null>(null);
  /** When a click last added or took away: the double-click two of them make is Pek's too. */
  const lastPick = useRef(-Infinity);
  /** Where the elements of the saved pin being changed are now (a re-render of the page can replace a node). */
  const extendEls = useRef<(Element | null)[]>([]);
  /** The element with the dot of the saved pin being changed: it stays in. */
  const firstElement = useRef<Element | null>(null);
  /** What «＋ N like til» offers, per selection and DOM version. */
  const alikeCache = useRef<{ picked: Element[]; version: number; found: Element[] }>({ picked: [], version: -1, found: [] });
  /** Whether anything is placed on the page (dots, a draft, a card, a hover, the picker): only then follow layout. */
  const anchored = useRef(false);
  const [pins, setPins] = useState<Pin[]>([]);
  const [repoState, setRepoState] = useState<RepoState | null>(null);
  // One toast at a time; one with a button stays its time, and the next waits (#40, lib/toast-queue.ts).
  const { toasts, show: showToastNow, done: toastDone } = useToasts("overlay");
  const [openPin, setOpenPin] = useState<string | null>(null);
  const openPinRef = useRef(openPin);
  openPinRef.current = openPin;
  /** A dot's card and a draft with text can both be open: the one clicked last is on top. */
  const [front, setFront] = useState<"card" | "draft">("draft");
  const frontRef = useRef(front);
  frontRef.current = front;
  /** What is open beside the rail: the pin list (#30), or what is wrong with the daemon. */
  const [list, setList] = useState<"pins" | "daemon" | null>(null);
  /** The rail's edge (#30), the same on every site. */
  const [edge, moveRail] = useRailEdge();
  const [pinFilter, setPinFilter] = useState<PinFilter>("active");
  /** A row in the pin list opened to show its thread and actions (a pin without a dot here: no element, whole page). */
  const [expanded, setExpanded] = useState<string | null>(null);
  /**
   * A pin to open once it is on the page: picked in the list on another page (#30), or a fixed pin whose dot is not
   * shown yet. Kept until its element is found or `until` has passed (hydration, data that loads late).
   */
  const pendingOpen = useRef<{ id: string; until: number } | null>(null);
  /** The elements of the pins placed now, for «scroll to it» from the list. */
  const placedEls = useRef(new Map<string, Element>());
  /** Pins picked in the list (#31): sent, removed or given a reference together. Only those still shown count. */
  const [picked, setPicked] = useState<string[]>([]);
  const pickAnchor = useRef<string | null>(null);
  /**
   * «Legg ved referanse» on the picked pins (#31): the library, opened beside the rail, attaches to these until it is
   * closed or a draft opens. A snapshot: the list closes when the library opens.
   */
  const [attachTo, setAttachTo] = useState<string[] | null>(null);
  const attachToRef = useRef(attachTo);
  attachToRef.current = attachTo;
  useEffect(() => {
    if (list !== "pins") setPicked([]);
  }, [list]);
  useEffect(() => onPanelClosed(() => setAttachTo(null)), []);
  /** Pins just found (1.12, #39): the sight closes in on each of them once, when the scroll is done. */
  const [locate, setLocate] = useState<string[] | null>(null);
  /** Which way Pek is taking the page now (#39): that pill is lit until the scroll ends. */
  const [travel, setTravel] = useState<"up" | "down" | null>(null);
  /** The latest trip (#39): an older one that ends later does not light anything. */
  const trip = useRef(0);
  /**
   * ✓ or «Vis» on a toast about fixed pins (#39): go to these once the render with the fixed ones shown has placed
   * them. `card`: one pin, so its card opens too.
   */
  const pendingGo = useRef<{ ids: string[]; card: boolean } | null>(null);
  /** The user's comment being changed on a card or in the list (1.12): which pin, and the words so far. */
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  /** «Ikke fikset» (#40): the pin whose «Hva er fortsatt galt?» field is open, and what is typed there. */
  const [notFixed, setNotFixed] = useState<{ id: string; text: string } | null>(null);
  const notFixedRef = useRef(notFixed);
  notFixedRef.current = notFixed;
  /** «Fjernet de siste 14 dagene» at the bottom of the pin list (#40), folded out. */
  const [showRemoved, setShowRemoved] = useState(false);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  /** Whether the daemon writes a text edit into the code (#40); off, the edit becomes a pin for the agent. */
  const [writesCode, setWritesCode] = useState(false);
  /** «Skjermbilder er av» is said with the first pin saved without a picture since the page loaded, not every time (#40). */
  const saidShotsOff = useRef(false);
  const focusEdit = useRef<string | null>(null);
  /** The «Hva er fortsatt galt?» field to focus when it shows (#40). */
  const focusNotFixed = useRef<string | null>(null);
  /** Pek cannot reach its daemon (down, no token, wrong token, too old): a warning on the rail (#26). */
  const [daemonProblem, setDaemonProblem] = useState<PekErrorCode | null>(null);
  const noteDaemon = useCallback((result: { ok: true } | { ok: false; error: PekErrorCode }) => {
    setDaemonProblem((current) => daemonProblemAfter(current, result));
    // Back in contact: the panel about it closes too, or it would pop open by itself the next time.
    if (result.ok) setList((open) => (open === "daemon" ? null : open));
  }, []);
  // Every answer from background says how the daemon last answered (#40): a save or a send that found it down shows on
  // the rail at once, and one that reached it clears the warning. «For gammel» stays until a check of its version.
  const daemonProblemRef = useRef(daemonProblem);
  daemonProblemRef.current = daemonProblem;
  useEffect(
    () =>
      onDaemonContact((contact) => {
        const next = contactProblemAfter(daemonProblemRef.current, contact);
        daemonProblemRef.current = next;
        setDaemonProblem(next);
        if (next === null) setList((open) => (open === "daemon" ? null : open));
      }),
    [],
  );
  /** ⌥ is down (or was a moment ago): the rail offers «pin for hele siden». */
  const [altHeld, setAltHeld] = useState(false);
  const altTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const railHovered = useRef(false);
  /**
   * ⌥ + drag (plan §7.9), or any press in Pek-modus (§7.12): where it started, whether it went past the click
   * threshold, and what a drag makes: an area, or selected text from the caret where it started.
   */
  const gesture = useRef<{ x: number; y: number; moved: boolean; kind: "area" | "text"; caret: Caret | null; mode: boolean } | null>(null);
  /** Pek-modus (plan §7.12): ⌥⇧P or the rail. Hover, click and drag point without a key, until Esc or ⌥⇧P. */
  const [mode, setMode] = useState(false);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  // For the content script's answer to background and the capture UI beside it (#40): the wake key and the icon only
  // let Pek record while a box is open here.
  pinMode.on = mode;
  pinMode.box = draft !== null || extend !== null;
  /** The wake key as Chrome has it now, for the texts that name it (#40). */
  const shortcut = useWakeShortcut();
  /**
   * The pins made in this tab (#31, #40), kept by background: «N nye» on the rail are those of them still to be done
   * and sent nowhere. Not reset when the mode starts again: an Esc too many must not lose the batch.
   */
  const [fresh, setFresh] = useState<string[]>([]);
  useEffect(() => {
    void send("freshPins", { op: "get" }).then((result) => {
      if (result.ok) setFresh(result.data);
    });
  }, []);
  /** The highlighter while a text drag is under way. */
  const [selecting, setSelecting] = useState<Rect[] | null>(null);
  /**
   * Outside the mode: the user's own last text selection, as Pek built it from a real press and release
   * (never getSelection(), which the page can set). An ⌥-click inside it makes a text pin.
   */
  const plainPress = useRef<{ x: number; y: number; caret: Caret } | null>(null);
  const lastSelection = useRef<Range | null>(null);
  /** The element each pin from this page view was set on: it stays there while it lives, whatever text it shows (#8). */
  const ownElements = useRef(new Map<string, WeakRef<Element>>());
  /** The pointer went down without ⌥, so the page saw the press: its release and click are the page's too. */
  const pagePress = useRef(false);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  /** Answers being written to the agent's questions, by pin id (plan §7.10). */
  const [replies, setReplies] = useState<Record<string, string>>({});
  const repliesRef = useRef(replies);
  repliesRef.current = replies;
  const sendingReply = useRef(new Set<string>());
  /** Pins that have a dot right now; the rest are reached through the rail's lists. */
  const placedIds = useRef(new Set<string>());
  const focusReply = useRef<string | null>(null);
  /**
   * The reply field the user put the cursor in, with a real press (or «Svar»). Only there does Enter
   * send: a page script can focus our field and wait for an Enter the user meant for the page.
   */
  const replyArmed = useRef<string | null>(null);
  /** What each of our text fields has held, so only the user's own edits get in (lib/field-guard.ts). */
  const fieldHistory = useRef(new FieldHistory());
  /**
   * An edit taken but not rendered yet, by field: { from: the rendered value it was checked against, to }.
   * Fast typing can bring the next input event before React renders the last one. Cleared after every
   * render, so it never outlives the field (a new draft, a sent answer).
   */
  const pendingEdits = useRef(new Map<string, { from: string; to: string }>());
  /** Who a pin was sent to from this tab, by pin id: the card says «i kø hos «Pek #3»» instead of an id. */
  const [sentTo, setSentTo] = useState<Record<string, string>>({});
  /** The sessions a sent pin's card talks about: their names (never ids) and what they do now (#25). */
  const [sessionInfo, setSessionInfo] = useState<{ at: number; byId: Record<string, { title: string; status?: SessionInfo["status"] }> } | null>(null);
  /** Fixed pins are hidden until the user asks to see them (plan §7.5). */
  const [showFixed, setShowFixed] = useState(false);
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const showFixedRef = useRef(showFixed);
  showFixedRef.current = showFixed;
  const [path, setPath] = useState(location.pathname);
  const [domVersion, setDomVersion] = useState(0);
  const [, setFrame] = useState(0);
  /** ✓, or «Vis» on «Pin #N er fikset» (#39): show the fixed ones, then take you to these (the effect after render). */
  const showFixedPins = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    pendingGo.current = { ids, card: ids.length === 1 };
    setShowFixed(true);
    setFrame((n) => n + 1); // already shown: a render all the same, so the effect runs
  }, []);

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const pickerRef = useRef(picker);
  pickerRef.current = picker;
  const pickerElRef = useRef<HTMLDivElement>(null);
  /** Set by ⌥ + double-click before the draft for that element exists. */
  const editWanted = useRef<Element | null>(null);
  /**
   * The newest draft asked for. Starting one waits for the component chain and the repo, so two can be under way
   * (both clicks of a double-click): only the newest may set the draft, or the first click's could land after
   * the edit mode and turn it back into a comment.
   */
  const draftSeq = useRef(0);
  const hoverRef = useRef(hover);
  hoverRef.current = hover;
  const repoRef = useRef(repoState);
  repoRef.current = repoState;
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const chainCache = useRef(new WeakMap<Element, string[]>());
  const anchorCache = useRef(new Map<string, { el: Element | null; range?: Range | null; version: number; at: number }>());
  /** The page's text, indexed once per DOM version for every text pin on it (plan §7.12). */
  const pageIndex = useRef<{ version: number; at: number; index: TextIndex } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [theme, setTheme] = useState<Theme>(DEFAULT_LOOK.theme);
  const surfaceCache = useRef({ version: -1, map: new WeakMap<Element, Surface>() });
  const railSurfaceCache = useRef<{ edge: string; theme: Theme; version: number; at: number; surface: Surface } | null>(null);

  // The look (plan §7.8) is chosen on the options page; follow changes without a reload.
  useEffect(() => {
    void browser.storage.local.get(LOOK_KEY).then((stored) => setTheme(normalizeLook(stored[LOOK_KEY]).theme));
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === "local" && changes[LOOK_KEY]) setTheme(normalizeLook(changes[LOOK_KEY].newValue).theme);
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => browser.storage.onChanged.removeListener(onChanged);
  }, []);

  const isOurs = useCallback((event: Event) => event.composedPath().includes(host), [host]);

  /** `wait`: from the polling, so it waits behind a toast with a button (an «Angre») instead of taking its place. */
  const showToast = useCallback((text: string, action?: Toast["action"], wait = false) => showToastNow(text, action, wait), [showToastNow]);

  // ---- repo + pins ----

  /**
   * A found repo sticks for the tab's lifetime (the daemon resolves the repo from the origin on
   * every POST anyway). `force` only skips the 2 s cache of a failed lookup, e.g. right before saving.
   */
  const resolveRepo = useCallback(async (force = false): Promise<RepoState> => {
    const current = repoRef.current;
    if (current?.repo || (!force && current && Date.now() - current.checkedAt < 2000)) return current;
    const result = await send("resolve", { origin: location.origin });
    noteDaemon(result);
    const next: RepoState = result.ok
      ? { repo: result.data.repo, error: result.data.repo ? undefined : "no_repo", checkedAt: Date.now() }
      : { repo: null, error: result.error, checkedAt: Date.now() };
    repoRef.current = next;
    setRepoState(next);
    return next;
  }, [noteDaemon]);

  const refreshPins = useCallback(async () => {
    const repo = repoRef.current?.repo;
    if (!repo) return;
    const result = await send("listPins", { repo });
    noteDaemon(result);
    if (!result.ok) return;
    // The agent just finished one on this page: say so, since its dot is hidden from now on.
    const here = (pin: Pin) => pathOf(pin.page.url) === location.pathname;
    const fixed = newlyFixed(pinsRef.current, result.data).filter(here);
    const asking = newlyAsking(pinsRef.current, result.data).filter(here);
    // The agent turned one down (#40): say so, with its note; it is in «Fjernet» at the bottom of the list.
    const rejected = newlyRejected(pinsRef.current, result.data);
    pinsRef.current = result.data;
    setPins(result.data);
    const question = asking[0];
    if (question) {
      // The agent asked something: the answer is the next thing to do, so it wins over «fikset».
      showToast(askToast(question), {
        label: "Svar",
        run: () => {
          focusReply.current = question.id;
          const el = placedEls.current.get(question.id);
          if (el) showPlaced(question.id, el);
          else {
            setPinFilter("active");
            setExpanded(question.id);
            setList("pins");
          }
        },
      }, true);
    }
    // The toasts wait their turn (#40): an «Angre» is never taken away, and the question comes first.
    for (const pin of rejected) {
      showToast(rejectToast(pin), {
        label: "Vis",
        run: () => {
          setShowRemoved(true);
          setList("pins");
        },
      }, true);
    }
    if (fixed.length && !showFixedRef.current) showToast(fixedToast(fixed), { label: "Vis", run: () => showFixedPins(fixed.map((pin) => pin.id)) }, true);
  }, [showToast, noteDaemon, showFixedPins]);

  /** Send the answer typed under the agent's question. */
  const sendReply = useCallback(
    async (id: string) => {
      const text = repliesRef.current[id]?.trim();
      if (!text || sendingReply.current.has(id)) return;
      sendingReply.current.add(id);
      const result = await send("replyToPin", { id, text });
      sendingReply.current.delete(id);
      if (!result.ok) return showToast(ERROR_TEXT[result.error]);
      setReplies((current) => ({ ...current, [id]: "" }));
      setPins((list) => list.map((pin) => (pin.id === id ? result.data : pin)));
      // Say what happens next: an interactive session cannot be woken (plan §7.6, §7.10).
      showToast(
        result.data.deliverTo
          ? `Svar sendt på #${result.data.number}. Venter agenten, får den det nå – ellers når du skriver i økten.`
          : `Svar sendt på #${result.data.number}. Be agenten hente pinsene igjen.`,
      );
    },
    [showToast],
  );

  /** «Fjern»: hidden everywhere, the file stays, «Angre» sets the old status back. */
  const removePin = useCallback(
    async (pin: Pin) => {
      setOpenPin(null);
      const replace = (updated: Pin) => setPins((list) => list.map((p) => (p.id === updated.id ? updated : p)));
      const result = await send("setPinStatus", { id: pin.id, status: removedStatus(pin.status) });
      if (!result.ok) return showToast(ERROR_TEXT[result.error]);
      replace(result.data);
      showToast(`Pin #${pin.number} fjernet`, {
        label: "Angre",
        run: () =>
          void send("setPinStatus", { id: pin.id, status: pin.status }).then((back) =>
            back.ok ? replace(back.data) : showToast(ERROR_TEXT[back.error]),
          ),
      });
    },
    [showToast],
  );

  /** «Fjern» on the pins picked in the list (#31): one «Angre» puts each back as it was. */
  const removePins = useCallback(
    async (chosen: Pin[]) => {
      const replace = (updated: Pin[]) => {
        const byId = new Map(updated.map((pin) => [pin.id, pin]));
        setPins((list) => list.map((pin) => byId.get(pin.id) ?? pin));
      };
      const results = await Promise.all(chosen.map((pin) => send("setPinStatus", { id: pin.id, status: removedStatus(pin.status) })));
      const done = chosen.filter((_, index) => results[index]?.ok);
      replace(results.flatMap((result) => (result.ok ? [result.data] : [])));
      setPicked([]);
      const failed = results.find((result) => !result.ok);
      if (!done.length) return showToast(failed && !failed.ok ? ERROR_TEXT[failed.error] : "Ingenting ble fjernet");
      const label =
        done.length < chosen.length
          ? `${done.length} av ${chosen.length} fjernet`
          : done.length === 1
            ? `Pin #${done[0]!.number} fjernet`
            : `${pinsLabel(done.map((pin) => pin.number))} fjernet`;
      showToast(label, {
        label: "Angre",
        run: () =>
          void Promise.all(done.map((pin) => send("setPinStatus", { id: pin.id, status: pin.status }))).then((back) => {
            replace(back.flatMap((result) => (result.ok ? [result.data] : [])));
            if (back.some((result) => !result.ok)) showToast("Kunne ikke angre alle");
          }),
      });
    },
    [showToast],
  );

  /**
   * «Hent tilbake», «Ikke fikset», «Sett tilbake i køen» (#40): open again, so an agent gets it. What the user wrote
   * about what is still wrong goes in the pin's thread, as a line from them.
   */
  const reopenPin = useCallback(
    async (pin: Pin, to: "session" | "queue", said?: string) => {
      const result = await send("reopenPin", { id: pin.id, to });
      if (!result.ok) return showToast(ERROR_TEXT[result.error]);
      let updated = result.data;
      const text = said?.trim();
      if (text) {
        const reply = await send("replyToPin", { id: pin.id, text });
        if (reply.ok) updated = reply.data;
        else showToast(ERROR_TEXT[reply.error]);
      }
      setPins((list) => list.map((p) => (p.id === updated.id ? updated : p)));
      setNotFixed(null);
      showToast(
        updated.deliverTo
          ? `#${updated.number} er åpen igjen: økten får den med neste melding der`
          : `#${updated.number} er åpen igjen, i køen: neste økt hører om den`,
      );
    },
    [showToast],
  );

  const reopenRef = useRef(reopenPin);
  reopenRef.current = reopenPin;

  /** «Hent tilbake» in «Fjernet»: fixed again if it was removed after the fix, else open again (lib/pin-list.ts). */
  const restorePin = useCallback(
    async (pin: Pin) => {
      const how = restoreOf(pin);
      if ("reopen" in how) return reopenPin(pin, how.reopen);
      const result = await send("setPinStatus", { id: pin.id, status: how.status });
      if (!result.ok) return showToast(ERROR_TEXT[result.error]);
      setPins((list) => list.map((p) => (p.id === result.data.id ? result.data : p)));
      showToast(`#${pin.number} er tilbake under «Fikset»`);
    },
    [reopenPin, showToast],
  );

  useEffect(() => {
    void resolveRepo(true).then((state) => {
      if (state.repo) void refreshPins();
    });
  }, [resolveRepo, refreshPins]);

  const samePath = pins.filter((pin) => pathOf(pin.page.url) === path);
  anchored.current = samePath.length > 0 || draft !== null || openPin !== null || hover !== null || picker !== null || selecting !== null || extend !== null;
  const pagePins = samePath.filter((pin) => shownOnPage(pin.status, showFixed));
  const fixedHerePins = samePath.filter((pin) => pin.status === "fixed").sort((a, b) => a.number - b.number);
  const fixedHere = fixedHerePins.length;
  // Polling (below) runs while this page has active pins, or while the pin list is open (it shows the whole repo,
  // #30). Not for the whole repo all the time: a page without pins of its own re-rendered every 2 s for a list nobody
  // looked at (measured 1.12).
  const hasActive = pagePins.some((pin) => ACTIVE_STATUSES.includes(pin.status)) || (list === "pins" && pins.some((pin) => ACTIVE_STATUSES.includes(pin.status)));
  // Opening the list: its pins as they are now.
  useEffect(() => {
    if (list === "pins") void refreshPins();
  }, [list, refreshPins]);

  // Poll every 2 s while there is something to keep fresh (above, plan §7.5), and on focus.
  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refreshPins();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [hasActive, refreshPins]);

  // «Velg referanser» (plan §7.11): when an agent in this repo asks you to pick, say so with a toast
  // whose «Velg» opens the library on the pick. Checked every 3 s while the tab is visible.
  const repoKnown = repoState?.repo ?? null;
  const seenPicks = useRef(new Set<string>());
  useEffect(() => {
    if (!repoKnown) return;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const result = await send("openPicks", { repo: repoKnown });
      // A daemon from before picks (M3) has no /picks: that is «no picks», not a problem with the daemon (pins
      // and the rest work there), or the warning would blink between this poll and the pin poll.
      if (result.ok || result.error !== "old_daemon") noteDaemon(result);
      if (!result.ok) return;
      for (const pick of result.data) {
        if (seenPicks.current.has(pick.id)) continue;
        seenPicks.current.add(pick.id);
        showToast(`Agenten vil at du velger: «${pick.question}»`, { label: "Velg", run: () => requestPanel({ pick: pick.id }) }, true);
      }
    };
    void check();
    const timer = setInterval(() => void check(), PICK_POLL_MS);
    return () => clearInterval(timer);
  }, [repoKnown, showToast, noteDaemon]);

  useEffect(() => {
    const onFocus = () => void refreshPins();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [refreshPins]);

  // Client-side navigation (Next Link) changes the path without a reload.
  useEffect(() => {
    const timer = setInterval(() => setPath((current) => (current === location.pathname ? current : location.pathname)), 500);
    return () => clearInterval(timer);
  }, []);

  // Re-anchor after HMR / re-renders: bump a version on (debounced) DOM changes outside our host.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new MutationObserver((records) => {
      if (records.every((record) => host.contains(record.target) || record.target === host)) return;
      clearTimeout(timer);
      timer = setTimeout(() => setDomVersion((v) => v + 1), 300);
    });
    // `hidden` and `open` show or hide text that text pins are found in (plan §7.12); `style` would be too noisy.
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "id", "data-testid", "hidden", "open"] });
    // A theme switch on <html> (class="dark", data-theme, data-mode) changes what «Følger siden» sees. Its style
    // only when the colour scheme or background changes: pages write scroll state and scroll locks there often.
    const rootLook = () => {
      const style = getComputedStyle(document.documentElement);
      return `${style.colorScheme}|${style.backgroundColor}`;
    };
    let lastRootLook = rootLook();
    const rootObserver = new MutationObserver((records) => {
      const now = rootLook();
      const styleOnly = records.every((record) => record.attributeName === "style");
      if (styleOnly && now === lastRootLook) return;
      lastRootLook = now;
      clearTimeout(timer);
      timer = setTimeout(() => setDomVersion((v) => v + 1), 300);
    });
    rootObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-mode"] });
    return () => {
      observer.disconnect();
      rootObserver.disconnect();
      clearTimeout(timer);
    };
  }, [host]);

  // Keep dots and popover glued to their elements while scrolling/resizing. Only while something is anchored
  // to the page: on a page without pins, a draft, a card or a hover, there is nothing to move (it used to
  // re-render the whole overlay every second anyway).
  useEffect(() => {
    let scheduled = false;
    const schedule = () => {
      if (scheduled || !anchored.current) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        setFrame((f) => f + 1);
      });
    };
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    const timer = setInterval(schedule, 1000); // layout shifts
    return () => {
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
      clearInterval(timer);
    };
  }, []);

  // ---- hover ----

  const chainOf = useCallback(async (el: Element): Promise<string[]> => {
    const cached = chainCache.current.get(el);
    if (cached) return cached;
    const chain = toComponentChain(await requestChainEntries(el));
    chainCache.current.set(el, chain);
    return chain;
  }, []);

  const hoverElement = useCallback(
    (el: Element | null) => {
      if (!el || el === document.documentElement || el === document.body) {
        if (hoverRef.current) setHover(null);
        return;
      }
      if (hoverRef.current?.el === el) return;
      const selector = selectorFor(el);
      const known = chainCache.current.get(el);
      setHover({ el, selector, label: hoverLabel(known ?? [], selector) });
      if (!known) {
        void chainOf(el).then((chain) => {
          setHover((current) => (current?.el === el ? { ...current, label: hoverLabel(chain, selector) } : current));
        });
      }
    },
    [chainOf],
  );

  const elementAtPointer = useCallback((): Element | null => {
    const at = pointer.current;
    if (!at) return null;
    const el = document.elementFromPoint(at.x, at.y);
    return el && el !== host && !host.contains(el) ? el : null;
  }, [host]);

  // ---- composing ----

  const startDraft = useCallback(
    async (el: Element) => {
      // A new ⌥-click is what the user looks at now: an open card (nothing unsaved in it) goes.
      setOpenPin(null);
      setFront("draft");
      const current = draftRef.current;
      if (hasInput(current)) {
        // The box stays (#40), and says how to go on: a click on something else never throws it away.
        textareaRef.current?.focus();
        showToast(canTakeMore(current) ? "Lagre eller avbryt pinen først, eller hold ⇧ for å legge til flere" : "Lagre eller avbryt pinen først");
        return;
      }
      setHover(null);
      const seq = ++draftSeq.current;
      const selector = selectorFor(el);
      const rect = el.getBoundingClientRect();
      const chain = await chainOf(el);
      const state = await resolveRepo();
      if (seq !== draftSeq.current) return; // a newer draft was asked for meanwhile
      // Both clicks of an ⌥ + double-click start a draft; the later one must not undo the edit mode.
      const latest = draftRef.current;
      if (latest && latest.el === el && latest.mode === "edit") return;
      setDraft({
        el,
        selector,
        chain,
        label: hoverLabel(chain, selector),
        rect,
        text: "",
        saving: false,
        error: state.repo ? undefined : state.error,
        editable: editableText(el),
        references: [],
        more: [],
        adding: false,
        motion: { state: "none" },
        mode: editWanted.current === el && editableText(el) !== null ? "edit" : "comment",
        ...(editWanted.current === el && editableText(el) !== null ? { text: editableText(el) ?? "" } : {}),
      });
      if (editWanted.current === el) editWanted.current = null;
    },
    [chainOf, resolveRepo, showToast],
  );

  /** ⌥ + drag, or the rail's «hele siden»: a pin for an area, held by the smallest element around it. */
  const startAreaDraft = useCallback(
    /** `references`: «Ny pin med disse» from the library (#31), a pin for the whole page with them already on it. */
    async (area: Rect, wholePage = false, references: ReferenceChip[] = []) => {
      // Else Enter in the new draft would go to the picker and send the earlier pin.
      if (pickerRef.current) setPicker(null);
      setOpenPin(null);
      setFront("draft");
      setList(null);
      if (hasInput(draftRef.current)) {
        textareaRef.current?.focus();
        showToast("Lagre eller avbryt pinen først");
        return;
      }
      setHover(null);
      const seq = ++draftSeq.current;
      const container = wholePage ? document.body : containerFor(document, area, (el) => el === host || host.contains(el));
      const chain = wholePage ? [] : await chainOf(container);
      const state = await resolveRepo();
      if (seq !== draftSeq.current) return;
      const name = chain.at(-1);
      setDraft({
        el: container,
        selector: wholePage ? "body" : selectorFor(container),
        chain,
        label: wholePage ? `Hele siden · ${location.pathname}` : `Område ${Math.round(area.width)}×${Math.round(area.height)}${name ? ` · ${name}` : ""}`,
        rect: new DOMRect(area.x, area.y, area.width, area.height),
        text: "",
        saving: false,
        error: state.repo ? undefined : state.error,
        editable: null,
        references: references.slice(0, LIMITS.references),
        more: [],
        adding: false,
        motion: { state: "none" },
        mode: "comment",
        area: { offset: offsetIn(container.getBoundingClientRect(), area), wholePage },
      });
    },
    [chainOf, resolveRepo, host, showToast],
  );

  /** Selected text (plan §7.12): a pin on exactly these words, held by the element around all of them. */
  const startTextDraft = useCallback(
    async (range: Range) => {
      // Only words count: a drag over nothing but whitespace leaves the open card, list and picker alone.
      const selected = quoteOf(range);
      if (!selected || host.contains(selected.holder) || selected.holder === host) return;
      if (pickerRef.current) setPicker(null);
      setOpenPin(null);
      setFront("draft");
      setList(null);
      if (hasInput(draftRef.current)) {
        textareaRef.current?.focus();
        showToast("Lagre eller avbryt pinen først");
        return;
      }
      setHover(null);
      const seq = ++draftSeq.current;
      const box = unionRect(textRects(selected.range));
      const chain = await chainOf(selected.holder);
      const state = await resolveRepo();
      if (seq !== draftSeq.current) return;
      const name = chain.at(-1);
      const words = selected.quote.exact.length > 40 ? `${selected.quote.exact.slice(0, 39)}…` : selected.quote.exact;
      setDraft({
        el: selected.holder,
        selector: selectorFor(selected.holder),
        chain,
        label: `«${words}»${name ? ` · ${name}` : ""}`,
        rect: box ? toDOMRect(box) : selected.holder.getBoundingClientRect(),
        text: "",
        saving: false,
        error: state.repo ? undefined : state.error,
        editable: null,
        references: [],
        more: [],
        adding: false,
        motion: { state: "none" },
        mode: "comment",
        quote: { quote: selected.quote, range: selected.range },
      });
    },
    [chainOf, resolveRepo, host, showToast],
  );

  /** ⌥-click: on the user's own selection, a text pin; anywhere else, the element. */
  const pointAt = useCallback(
    (target: Element, x: number, y: number) => {
      const selection = lastSelection.current;
      if (selection && selection.startContainer.isConnected && pointInRects({ x, y }, textRects(selection), 2)) void startTextDraft(selection);
      else void startDraft(target);
    },
    [startDraft, startTextDraft],
  );

  const cancelDraft = useCallback(() => setDraft(null), []);

  /**
   * Room for a box that «Angre» brings back (#40): an empty box, or a saved pin's elements left as they were, give way;
   * one with something in it does not (false), and «Angre» is offered again.
   */
  const makeRoom = (): boolean => {
    const open = draftRef.current;
    const extending = extendRef.current;
    if ((open && (open.saving || hasInput(open))) || (extending && (extending.saving || !unchanged(extending)))) return false;
    if (open) {
      draftRef.current = null;
      setDraft(null);
    }
    if (extending) setExtend(null);
    return true;
  };
  const NO_ROOM = "Lagre eller avbryt den åpne boksen først, så kan du angre";

  const hidePek = useCallback((hidden: boolean) => {
    setCapturing(hidden);
    requestHide(hidden);
  }, []);

  // ---- several elements in one pin (#35, plan §7.13) ----

  /** The draft as it is from now: also for a click that comes before React has rendered this one. */
  const putDraft = useCallback((next: Draft) => {
    draftRef.current = next;
    setDraft(next);
  }, []);

  /** Back to the box from «＋ Flere», or into it. */
  const setAdding = useCallback(
    (adding: boolean) => {
      const current = draftRef.current;
      if (!canTakeMore(current) || current.saving || current.adding === adding) return;
      setShowAlike(false);
      setHover(null);
      putDraft({ ...current, adding });
    },
    [putDraft],
  );

  /** Takes element `index` (0: the first) out of the draft. The next one becomes the first; the last one stays. */
  const removeItem = useCallback(
    (index: number) => {
      const current = draftRef.current;
      if (!canTakeMore(current) || current.saving || current.more.length === 0) return;
      setHover(null);
      if (index > 0) {
        putDraft({ ...current, more: current.more.filter((_, i) => i !== index - 1) });
        return;
      }
      const [next, ...rest] = current.more;
      if (!next) return;
      const chain = chainCache.current.get(next.el) ?? [];
      // The motion was recorded of the first (#40 F): another one now, so it goes, as in the reference box.
      putDraft({ ...current, el: next.el, selector: next.selector, rect: next.rect, chain, label: hoverLabel(chain, next.selector), editable: editableText(next.el), more: rest, motion: { state: "none" } });
      void chainOf(next.el).then((known) => {
        const latest = draftRef.current;
        if (latest?.el === next.el && latest.chain.length === 0) putDraft({ ...latest, chain: known, label: hoverLabel(known, next.selector) });
      });
    },
    [chainOf, putDraft],
  );

  /** More elements into the draft or the saved pin, as many as there is room for. */
  const addItems = useCallback(
    (els: readonly Element[]) => {
      const usable = els.filter((el) => el !== document.body && el !== document.documentElement && !isPekHost(el));
      const full = () => showToast(`En pin tar maks ${LIMITS.pinElements} elementer`);
      const changing = extendRef.current;
      const current = draftRef.current;
      const here = changing ? extendEls.current : canTakeMore(current) ? [current.el, ...current.more.map((item) => item.el)] : null;
      if (!here || changing?.saving || current?.saving) return;
      const fresh = usable.filter((el) => !here.includes(el));
      const room = LIMITS.pinElements - (changing ? changing.items.length + 1 : here.length);
      const saved = (el: Element) => changing?.before.find((item) => item.el === el && !changing.items.includes(item));
      const taken = fresh.slice(0, Math.max(0, room));
      if (taken.length < fresh.length) full();
      if (taken.length === 0) return;
      const items = taken.map((el) => ({ el, selector: selectorFor(el), rect: el.getBoundingClientRect() }));
      if (changing) {
        const next = { ...changing, items: [...changing.items, ...items.map(({ el, selector }) => saved(el) ?? { el, selector })], error: undefined };
        extendRef.current = next;
        setExtend(next);
      } else if (current) putDraft({ ...current, more: [...current.more, ...items] });
      // Their names, for the box's title.
      void Promise.all(taken.map(chainOf)).then(() => setFrame((n) => n + 1));
    },
    [chainOf, putDraft, showToast],
  );

  /** A click on the page while picking: in if it was out, out if it was in. */
  const toggleItem = useCallback(
    (el: Element, first: Element | null) => {
      const changing = extendRef.current;
      if (changing) {
        if (changing.saving) return;
        const index = changing.items.findIndex((item, i) => item.el === el || extendEls.current[i] === el);
        if (index >= 0) {
          const next = { ...changing, items: changing.items.filter((_, i) => i !== index), error: undefined };
          extendRef.current = next;
          setExtend(next);
          setHover(null);
        } else if (el === first) showToast("Prikken står på dette elementet, så det blir med");
        else addItems([el]);
        return;
      }
      const current = draftRef.current;
      if (!canTakeMore(current)) return;
      const index = [current.el, ...current.more.map((item) => item.el)].indexOf(el);
      if (index >= 0) removeItem(index);
      else addItems([el]);
    },
    [addItems, removeItem, showToast],
  );

  /** The picture of several elements: one crop round those that show, each in a numbered frame. */
  const cropAround = useCallback((els: readonly (Element | null)[]): PinCrop => {
    const viewport = { width: innerWidth, height: innerHeight };
    const boxes = els.map((el) => (el?.isConnected ? toRect(el.getBoundingClientRect()) : null));
    const frames = boxes.flatMap((rect, i) => (rect && showsIn(rect, viewport) ? [{ rect, n: i + 1 }] : []));
    const rect = around(frames.map((frame) => frame.rect)) ?? boxes[0] ?? { x: 0, y: 0, width: 0, height: 0 };
    return { rect, viewport, maxWidth: 1600, ...(els.length > 1 ? { frames } : {}) };
  }, []);

  const saveExtend = useCallback(async (first: Element | null) => {
    const current = extendRef.current;
    if (!current || current.saving) return;
    const pin = pinsRef.current.find((other) => other.id === current.pinId);
    if (unchanged(current) || !pin) {
      setExtend(null);
      return;
    }
    const saving = { ...current, saving: true, error: undefined };
    extendRef.current = saving;
    setExtend(saving);
    const chains = await Promise.all(current.items.map((item) => (item.el && !item.target ? chainOf(item.el) : Promise.resolve([]))));
    const result = await whileHidden(hidePek, async () => {
      await nextFrames(2);
      const moreElements = current.items.flatMap((item, i) =>
        // A node the page has replaced since it was picked is not what you pointed at any more.
        item.target ? [item.target] : item.el?.isConnected ? [describeMore(item.el, item.selector, chains[i] ?? [], item.el.getBoundingClientRect())] : [],
      );
      // A new picture only with the pin's own element in it; else the old one says more.
      const shows = first?.isConnected && showsIn(toRect(first.getBoundingClientRect()), { width: innerWidth, height: innerHeight });
      return send("updatePinElements", { id: current.pinId, moreElements, crop: shows ? cropAround([first, ...current.items.flatMap((item, i) => (item.target || item.el?.isConnected ? [extendEls.current[i] ?? item.el] : []))]) : null });
    });
    if (!result.ok) {
      setExtend((latest) => (latest?.pinId === current.pinId ? { ...latest, saving: false, error: result.error } : latest));
      return;
    }
    for (const item of current.items) {
      if (!item.el || item.target) continue;
      ownElements.current.set(itemKey(current.pinId, item), new WeakRef(item.el));
      anchorCache.current.delete(itemKey(current.pinId, item));
    }
    setPins((list) => list.map((other) => (other.id === current.pinId ? result.data : other)));
    setExtend((latest) => (latest?.pinId === current.pinId ? null : latest));
    const total = result.data.moreElements.length + 1;
    const what = total === 1 ? "ett element" : `${total} elementer`;
    showToast(pin.deliverTo && pin.delivered ? `#${pin.number} gjelder ${what} nå. Økten får det med neste melding der.` : `#${pin.number} gjelder ${what} nå`);
  }, [chainOf, cropAround, hidePek, showToast]);

  /**
   * A row in the pin list (#30): on this page, scroll to its element and open its card, or open its thread in the
   * list when it has no dot; on another page, go there (same origin, the pin's path) and open it once loaded.
   */
  const openFromList = useCallback((pin: Pin, here: boolean) => {
    if (!here) {
      const url = routeUrl(pin, location.origin);
      if (!url) return;
      void send("openAfterLoad", { id: pin.id }).then(() => location.assign(url));
      return;
    }
    const el = placedEls.current.get(pin.id);
    const wholePage = pin.target.kind === "area" && pin.target.wholePage;
    if (!el && !wholePage && !shownOnPage(pin.status, showFixedRef.current)) {
      // A fixed pin, its dot hidden: show the fixed ones, and open its card once its dot is there.
      setShowFixed(true);
      waitToOpen(pin.id);
      setList(null);
      return;
    }
    if (!el) {
      setExpanded((current) => (current === pin.id ? null : pin.id));
      return;
    }
    showPlaced(pin.id, el);
  }, []);

  /** A pin with a dot: its card opens, and the page goes to it (a row in the list, a pill, «Svar»; #39). */
  function showPlaced(id: string, el: Element) {
    setList(null);
    goTo([{ id, el }]);
    if (draftRef.current && !hasInput(draftRef.current)) setDraft(null);
    setOpenPin(id);
    setFront("card");
  }

  /**
   * Take the page to these pins (1.12, #39): to the one highest up, smoothly (at once with reduced motion), also
   * sideways inside a scrolling container (a Gantt chart, a board). When it is there, the sight closes in once on each
   * of them on screen. Already wholly in view, under nothing of the page's: the page stays put, and the sight blinks.
   *
   * The scroll waits a frame. A row in the list is a button with focus; when the list closes, React puts focus back on
   * our host after the commit and puts the page's scroll back as it was then, which stopped a smooth scroll begun in
   * the same click before it had moved (found 18.12).
   */
  function goTo(targets: { id: string; el: Element }[]) {
    const seq = ++trip.current;
    setLocate(null);
    const arrive = () => {
      if (trip.current !== seq) return;
      setTravel(null);
      const viewport = { width: innerWidth, height: innerHeight };
      const seen = targets.filter(({ el }) => el.isConnected && showsIn(el.getBoundingClientRect(), viewport)).map(({ id }) => id);
      setLocate(seen.length > 0 ? seen : targets.slice(0, 1).map(({ id }) => id));
      setTimeout(() => {
        if (trip.current === seq) setLocate(null);
      }, LOCATE_MS);
    };
    requestAnimationFrame(() => {
      if (trip.current !== seq) return;
      const first = topmost(targets.filter(({ el }) => el.isConnected).map((target) => ({ ...target, rect: target.el.getBoundingClientRect() })));
      if (!first) return;
      const viewport = { width: document.documentElement.clientWidth || innerWidth, height: innerHeight };
      if (wholeInView(first.rect, viewport, hitOf(first.el), clipsOf(first.el))) return arrive();
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      const block = first.rect.height > innerHeight - TALL_MARGIN ? "start" : "center";
      first.el.scrollIntoView({ block, inline: "center", behavior: smooth ? "smooth" : "auto" });
      if (!smooth) return arrive();
      setTravel(direction(first.rect, innerHeight));
      let timer = 0;
      const done = () => {
        removeEventListener("scrollend", done, true);
        clearTimeout(timer);
        arrive();
      };
      // Any scroll that ends (the window, or the container it is in); or a scroll that never started.
      addEventListener("scrollend", done, { capture: true });
      timer = window.setTimeout(done, TRIP_MAX_MS);
    });
  }

  /** «Endre»: the comment becomes a field with the words in it; Enter saves, Esc keeps the old ones. */
  const startEditing = useCallback((pin: Pin) => {
    focusEdit.current = pin.id;
    setEditing({ id: pin.id, text: pin.comment });
  }, []);

  /** The pin as it is now (saved, or unchanged), or null when the save failed and the field stays open. */
  const saveComment = useCallback(
    async (id: string): Promise<Pin | null> => {
      const current = editingRef.current;
      if (!current || current.id !== id) return null;
      const comment = current.text.trim();
      const before = pinsRef.current.find((pin) => pin.id === id);
      if (!comment || comment === before?.comment) {
        setEditing(null);
        return before ?? null;
      }
      const result = await send("editPinComment", { id, comment });
      if (!result.ok) {
        showToast(ERROR_TEXT[result.error]);
        return null;
      }
      setEditing(null);
      setPins((list) => list.map((pin) => (pin.id === id ? result.data : pin)));
      // Delivered to a session already: its hook brings the new words with the next message there (plan §7.6).
      showToast(
        before?.deliverTo && before.delivered
          ? `#${result.data.number} er endret. Økten får den nye teksten med neste melding der.`
          : `#${result.data.number} er endret.`,
      );
      return result.data;
    },
    [showToast],
  );

  /** Open this pin once its element is on the page, or its row in the list after 3 s (a render is due then). */
  function waitToOpen(id: string) {
    pendingOpen.current = { id, until: Date.now() + 3000 };
    setFrame((n) => n + 1);
    setTimeout(() => setFrame((n) => n + 1), 3100);
  }

  // Picked in the list on another page: background kept which pin, for this tab, until this page asked.
  useEffect(() => {
    void send("takeOpenAfterLoad", {}).then((result) => {
      if (!result.ok || !result.data) return;
      waitToOpen(result.data);
    });
  }, []);
  useEffect(() => {
    const pending = pendingOpen.current;
    if (!pending) return;
    const pin = pins.find((p) => p.id === pending.id);
    const late = Date.now() > pending.until;
    if (!pin) {
      if (late) pendingOpen.current = null;
      return;
    }
    if (pathOf(pin.page.url) !== location.pathname) {
      pendingOpen.current = null;
      return;
    }
    const el = placedEls.current.get(pin.id);
    // A pin for the whole page never has a dot: its row at once, no waiting.
    const wholePage = pin.target.kind === "area" && pin.target.wholePage;
    if (el) {
      pendingOpen.current = null;
      goTo([{ id: pin.id, el }]);
      setOpenPin(pin.id);
      setFront("card");
    } else if (late || wholePage) {
      // Not on the page after all (no element, or a pin for the whole page): its row in the list, opened.
      pendingOpen.current = null;
      setPinFilter(pin.status === "fixed" ? "fixed" : "active");
      setExpanded(pin.id);
      setList("pins");
    }
  });
  // ✓ and «Vis» on fixed pins (#39): once the fixed ones are placed, go to them. None of them here: the list, on
  // «Fikset», with the first one's thread open (as for any pin without an element).
  useEffect(() => {
    const pending = pendingGo.current;
    if (!pending || !showFixed) return;
    pendingGo.current = null;
    const found = pending.ids.flatMap((id) => {
      const el = placedEls.current.get(id);
      return el ? [{ id, el }] : [];
    });
    const only = found.length === 1 ? found[0] : undefined;
    if (only && pending.card) return showPlaced(only.id, only.el);
    if (found.length > 0) {
      setList(null);
      return goTo(found);
    }
    setPinFilter("fixed");
    setExpanded(pending.ids[0] ?? null);
    setList("pins");
  });

  /**
   * Switch a fresh draft to editing its text (⌥ + double-click, or «Rediger teksten»). Not after a
   * fallback, and not over a comment the user has started typing.
   */
  const enterEditMode = useCallback((el?: Element) => {
    const current = draftRef.current;
    if (!current || current.saving || current.editable === null || current.mode === "edit") return;
    if (el && current.el !== el) return;
    if (current.notice || current.text.trim() || current.more.length > 0 || current.adding) return;
    editWanted.current = null;
    setDraft({ ...current, mode: "edit", text: current.editable, error: undefined });
  }, []);

  /**
   * The page should show the new text within a few seconds (HMR). If it does not, the match may
   * have been in the wrong place: say so, and offer undo once more.
   */
  const watchEdit = useCallback(
    async (draftAtSave: Draft, newText: string, where: string, undo: () => void, undone: () => boolean) => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (undone()) return;
        const el = draftAtSave.el.isConnected ? draftAtSave.el : document.querySelector(draftAtSave.selector);
        if (el && sameText(el.textContent, newText)) return;
      }
      if (!undone()) showToast(`Endret i ${where}, men siden viser det ikke ennå`, { label: "Angre", run: undo });
    },
    [showToast],
  );

  const applyEdit = useCallback(async () => {
    const current = draftRef.current;
    if (!current || current.saving || current.mode !== "edit" || current.editable === null) return;
    const newText = current.text;
    if (sameText(newText, current.editable)) {
      cancelDraft();
      return;
    }
    setDraft({ ...current, saving: true, error: undefined });
    const result = await send("editText", {
      edit: { origin: location.origin, oldText: current.editable, newText, componentChain: current.chain },
    });
    if (!result.ok) {
      setDraft((latest) => (latest ? { ...latest, saving: false, error: result.error, errorDetail: result.message } : latest));
      return;
    }
    const data = result.data;
    if (data.status !== "applied") {
      // Not unique, not found, or not safe to write: the same change as a pin, for an agent.
      setDraft({ ...current, saving: false, mode: "comment", text: fallbackComment(current.editable, newText, data), notice: fallbackReason(data) });
      return;
    }
    setDraft(null);
    draftRef.current = null;
    const where = `${data.edit.file}:${data.edit.line}`;
    let undone = false;
    const undo = () => {
      undone = true;
      void send("undoTextEdit", { id: data.edit.id }).then((r) => showToast(r.ok ? `Angret i ${where}` : `Kunne ikke angre: ${r.message}`));
    };
    showToast(`Endret i ${where}`, { label: "Angre", run: undo });
    void watchEdit(current, newText, where, undo, () => undone);
  }, [cancelDraft, showToast, watchEdit]);

  const openPicker = useCallback(async (pins: Pin[], rect: DOMRect, beside?: Edge) => {
    const first = pins[0];
    if (!first) return;
    if (hasInput(draftRef.current)) {
      showToast("Lagre eller avbryt utkastet først");
      return;
    }
    setDraft(null);
    setOpenPin(null);
    setList(null); // one of the two at a time: the list would lie on top of the picker (2.12)
    setPicker({ pins, rect, ...(beside ? { beside } : {}), sessions: null, selected: 0, permissionMode: "auto", sending: false });
    const result = await send("listSessions", { repo: first.repo });
    setPicker((current) =>
      current && pickerKeyOf(current) === pickerKeyOf({ pins })
        ? result.ok
          ? { ...current, sessions: result.data }
          : { ...current, sessions: [], error: result.error, errorDetail: result.message }
        : current,
    );
  }, [showToast]);

  const closePicker = useCallback(() => {
    const current = pickerRef.current;
    setPicker(null);
    if (current && !current.sending) {
      const one = current.pins.length === 1 ? current.pins[0] : undefined;
      if (one) showToast(one.deliverTo ? `Pin #${one.number}: uendret` : `Pin #${one.number} ligger i køen`);
      else {
        const label = pinsLabel(current.pins.map((pin) => pin.number));
        showToast(current.pins.some((pin) => pin.deliverTo) ? `${label}: uendret` : `${label} ligger i køen`);
      }
    }
  }, [showToast]);

  // The list (or the daemon panel) opened over the picker: the picker closes as with Esc (2.12).
  useEffect(() => {
    if (list) closePicker();
  }, [list, closePicker]);

  const sendFromPicker = useCallback(
    async (index?: number) => {
      const current = pickerRef.current;
      if (!current || current.sending || !current.sessions) return;
      const options = pickerOptions(current.sessions);
      const option: PickerOption | undefined = options[index ?? current.selected];
      if (!option) return;
      const request: SendRequest =
        option.kind === "session"
          ? { to: "session", sessionId: option.session.sessionId }
          : { to: "terminal", permissionMode: current.permissionMode };
      setPicker({ ...current, selected: index ?? current.selected, sending: true, error: undefined });
      // One pin the way it always went; several in one request, so a new Terminal session is one for all (#31).
      const only = current.pins.length === 1 ? current.pins[0] : undefined;
      const result = only
        ? await send("sendPin", { id: only.id, send: request }).then((r) => (r.ok ? { ...r, data: { pins: [r.data.pin], delivery: r.data.delivery } } : r))
        : await send("sendPins", { ids: current.pins.map((pin) => pin.id), send: request });
      // The user may have closed this picker (or opened another) while the request ran.
      const same = (latest: Picker | null) => latest !== null && pickerKeyOf(latest) === pickerKeyOf(current);
      if (!result.ok) {
        setPicker((latest) => (latest && same(latest) ? { ...latest, sending: false, error: result.error, errorDetail: result.message } : latest));
        return;
      }
      const sent = result.data.pins;
      const byId = new Map(sent.map((pin) => [pin.id, pin]));
      setPins((list) => list.map((pin) => byId.get(pin.id) ?? pin));
      setPicker((latest) => (same(latest) ? null : latest));
      const numbers = sent.map((pin) => pin.number);
      const what = pinsLabel(numbers);
      const title = option.kind === "session" ? sessionTitle(option.session) : `Pek ${numbers.map((n) => `#${n}`).join(" ")}`;
      setSentTo((current) => ({ ...current, ...Object.fromEntries(sent.map((pin) => [pin.id, title])) }));
      const subject = sent.length === 1 ? `Pin ${what}` : what;
      // A busy session takes it when its turn ends (the Stop hook, plan §7.6); an idle one at the next prompt.
      showToast(
        option.kind === "terminal"
          ? `${subject}: ny økt åpnes i Terminal (${PERMISSION_LABEL[current.permissionMode]})`
          : option.session.status === "busy"
            ? `${subject} står i kø hos «${title}». Når agenten er ferdig, spør den deg om den skal ta ${sent.length === 1 ? "den" : "dem"}.`
            : `${subject} sendt til «${title}». Skriv noe der, så får agenten ${sent.length === 1 ? "den" : "dem"}.`,
      );
    },
    [showToast],
  );


  const save = useCallback(
    async (thenPick: boolean) => {
      const current = draftRef.current;
      if (!current || current.saving || !current.text.trim()) return;
      // Both hide Pek and show it again when they are done: one at a time (#40 F).
      if (busy(current.motion)) {
        showToast("Vent til bevegelsen er tatt opp");
        return;
      }
      const state = await resolveRepo(true);
      if (!state.repo) {
        setDraft({ ...current, error: state.error ?? "no_repo" });
        return;
      }
      setDraft({ ...current, saving: true, error: undefined });
      const moreChains = await Promise.all(current.more.map((item) => chainOf(item.el)));
      // Hide the overlay (and the library panel) so the screenshot shows the page as the user sees it.
      let rect = liveRect(current);
      const result = await whileHidden(hidePek, async () => {
        await nextFrames(2);
        const el = current.el.isConnected ? current.el : null;
        rect = liveRect(current);
        const ignore = (node: Element) => node === host || host.contains(node);
        const pinDraft: PinDraft = {
          comment: current.text.trim(),
          sendNow: false, // set by the daemon when the pin is actually sent somewhere
          target: current.quote
            ? describeText(current.quote.quote, current.selector, current.el.tagName, current.chain, rect)
            : current.area
              ? describeArea(document, current.el, current.chain, rect, { wholePage: current.area.wholePage, ignore, scroll: { x: scrollX, y: scrollY } })
              : describeTarget(current.el, current.selector, current.chain, rect),
          moreElements: current.more.map((item, i) =>
            describeMore(item.el, item.selector, moreChains[i] ?? [], item.el.isConnected ? item.el.getBoundingClientRect() : item.rect),
          ),
          page: describePage(),
          references: current.references.map((ref) => ({ bankId: ref.id })),
          ...(el && !current.area ? { lazy: lazyDetails(el) } : {}),
        };
        return send("createPin", {
          draft: pinDraft,
          filmstrip: current.motion.state === "done",
          // A whole-page shot is scaled down: the agent needs the layout, not every pixel.
          crop: current.more.length > 0 ? cropAround([current.el, ...current.more.map((item) => item.el)]) : {
            rect: toRect(rect),
            viewport: { width: innerWidth, height: innerHeight },
            ...(current.area?.wholePage ? { maxWidth: 1600 } : {}),
            // The highlighter is hidden with the rest of Pek: background paints it into the picture.
            ...(current.quote ? { marks: textRects(current.quote.range) } : {}),
          },
        });
      });
      if (result.ok) {
        const { shotMissing, filmstripLost, ...created } = result.data;
        // Without the picture it asked for (#40): said in the toast; «skjermbilder er av» once per page load.
        const noShot = [shotMissingText(shotMissing, saidShotsOff.current), filmstripLost ? "bevegelsen gikk tapt: ta den opp på nytt" : ""].filter(Boolean).join("; ");
        if (shotMissing === "off") saidShotsOff.current = true;
        if (!current.area && !current.quote) ownElements.current.set(created.id, new WeakRef(current.el));
        for (const item of current.more) ownElements.current.set(itemKey(created.id, item), new WeakRef(item.el));
        setPins((list) => [...list.filter((pin) => pin.id !== created.id), created]);
        setDraft(null);
        draftRef.current = null; // openPicker checks for an unsaved draft before the next render
        // «N nye» on the rail (#31): what was made in this tab, to send in one go. Every new pin counts, made in
        // Pek-modus or with ⌥ (#40): the number says «new here», not «new in the mode».
        setFresh((list) => [...list.filter((id) => id !== result.data.id), result.data.id]);
        void send("freshPins", { op: "add", id: result.data.id });
        if (thenPick) void openPicker([created], rect);
        else {
          const saved = created;
          // «Angre» (#40): the pin goes again, and its box comes back with what was written. With another box open that
          // has something in it, nothing is deleted yet: «Angre» is offered again.
          const undo = (): void => {
            if (!makeRoom()) return showToast(NO_ROOM, { label: "Angre", run: undo });
            void send("undoPin", { id: saved.id }).then((undone) => {
              if (!undone.ok) return showToast(ERROR_TEXT[undone.error]);
              setPins((list) => list.filter((pin) => pin.id !== saved.id));
              setFresh((list) => list.filter((id) => id !== saved.id));
              // The motion went with the pin to the daemon, and is deleted with it: record it again if it is wanted.
              const back: Draft = { ...current, saving: false, adding: false, error: undefined, errorDetail: undefined, motion: { state: "none" } };
              if (!back.el.isConnected) return showToast(`Pin #${saved.number} er angret. Elementet finnes ikke på siden lenger`);
              if (makeRoom()) {
                draftRef.current = back;
                setDraft(back);
                setFront("draft");
              }
              showToast(`Pin #${saved.number} er angret`);
            });
          };
          showToast(`Pin #${saved.number}${current.more.length > 0 ? ` (${current.more.length + 1} elementer)` : ""} lagret i køen${noShot ? ` (${noShot})` : ""}`, {
            label: "Angre",
            run: undo,
          });
        }
      } else {
        const latest = draftRef.current ?? current;
        setDraft({ ...latest, saving: false, error: result.error, errorDetail: result.message });
      }
    },
    [resolveRepo, showToast, openPicker, host, hidePek, chainOf, cropAround],
  );

  /** Keys while the picker has focus: ↑↓ choose, Tab permission mode, Enter send, Esc close. */
  const pickerKey = useCallback(
    (event: KeyboardEvent) => {
      const current = pickerRef.current;
      if (!current) return;
      // A held ⌘↵ must not also confirm the picker it just opened: sending (or starting a new
      // session in auto mode) always takes a fresh key press.
      if (event.repeat) {
        event.preventDefault();
        return;
      }
      const count = current.sessions ? pickerOptions(current.sessions).length : 0;
      if (event.key === "Escape") {
        event.preventDefault();
        closePicker();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (!count) return;
        const step = event.key === "ArrowDown" ? 1 : -1;
        setPicker({ ...current, selected: (current.selected + step + count) % count });
      } else if (event.key === "Tab") {
        event.preventDefault();
        setPicker({ ...current, permissionMode: nextPermission(current.permissionMode) });
      } else if (event.key === "Enter") {
        event.preventDefault();
        void sendFromPicker();
      }
    },
    [closePicker, sendFromPicker],
  );

  // A reference's screenshot on this page (RefCapture, another host): the dots and the rail stay out of it.
  useEffect(() => onHide(setCapturing), []);

  // ---- «gjør som dette» (plan §7.11): references on the draft ----

  // Asked each time the text is opened for editing: the box says what Enter will do (#40).
  const editOpen = draft?.mode === "edit";
  useEffect(() => {
    if (!editOpen) return;
    let live = true;
    void send("health", {}).then((result) => {
      if (live) setWritesCode(result.ok && result.data.textEdits?.write === true);
    });
    return () => {
      live = false;
    };
  }, [editOpen]);

  const draftOpen = draft !== null && draft.mode === "comment";

  // «Ta opp bevegelse» (#40 F), as in the reference box: Chrome is asked when the box opens, and the wake key or the
  // icon with the box open says yes (background then only gives the permission, the mode stays as it is).
  const [canRecord, setCanRecord] = useState<boolean | null>(null);
  useEffect(() => {
    if (!draftOpen) return;
    let live = true;
    setCanRecord(null);
    void send("canRecord", {}).then((result) => {
      if (live) setCanRecord(result.ok && result.data.ok);
    });
    return () => {
      live = false;
    };
  }, [draftOpen]);
  useEffect(() => onInvoked(() => setCanRecord(true)), []);

  /** Count down (move the pointer over the element meanwhile), hide Pek, record ~2 s of the first element, come back. */
  const recordMotion = useCallback(async () => {
    const current = draftRef.current;
    if (!current || current.saving || current.mode !== "comment" || busy(current.motion)) return;
    // Chrome is asked before the countdown (#40): a «no» shows the key again at once, not after three seconds.
    const allowed = await send("canRecord", { verify: true });
    if (!allowed.ok || !allowed.data.ok) {
      setCanRecord(false);
      return;
    }
    const now = draftRef.current;
    if (now !== current || now.saving) return; // the box went, moved or started saving while Chrome was asked
    const error = await runMotion({
      // Only the draft it was started for: a box moved to another element starts again without it.
      set: (motion) => setDraft((latest) => (latest && latest.el === current.el ? { ...latest, motion } : latest)),
      stopped: () => draftRef.current?.el !== current.el || !!draftRef.current?.saving,
      record: () =>
        whileHidden(hidePek, async () => {
          await nextFrames(2);
          const live = draftRef.current;
          if (!live || live.el !== current.el) return { ok: false as const, error: "unknown" as const, message: "cancelled" };
          return send("recordFilmstrip", { rect: toRect(liveRect(live)), viewport: { width: innerWidth, height: innerHeight }, box: "pin" });
        }).then((result) => (draftRef.current?.el === current.el ? result : ("cancelled" as const))),
    });
    // What background thought Chrome allowed is gone (another origin since): the box asks for the key again.
    if (error === "not_invoked") setCanRecord(false);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [hidePek]);

  const [recentRefs, setRecentRefs] = useState<ReferenceChip[]>([]);
  useEffect(() => {
    // Tell background a draft is open here: a ⌥⇧-capture on another site can then attach to it.
    void send("setDraftTarget", { open: draftOpen });
    if (!draftOpen) return;
    let live = true;
    void send("recentReferences", { limit: RECENT_REFS }).then((result) => {
      if (live) setRecentRefs(result.ok ? result.data : []);
    });
    return () => {
      live = false;
    };
  }, [draftOpen]);
  useEffect(() => () => void send("setDraftTarget", { open: false }), []);

  const toggleReference = useCallback((chip: ReferenceChip) => {
    setDraft((current) => {
      if (!current) return current;
      const attached = current.references.some((ref) => ref.id === chip.id);
      if (attached) return { ...current, references: current.references.filter((ref) => ref.id !== chip.id) };
      if (current.references.length >= LIMITS.references) return current;
      return { ...current, references: [...current.references, chip] };
    });
  }, []);

  // From background: a capture elsewhere was attached to this draft («Legg ved utkastet»).
  useEffect(() => {
    const onMessage = (message: unknown, _sender: unknown, sendResponse: (answer: unknown) => void) => {
      const data = message as { type?: string; chip?: ReferenceChip; chips?: ReferenceChip[] } | null;
      // The library in this tab (#31): what a click on a picture attaches to. A draft first; else the pins picked in
      // the list when its «Legg ved» opened the library, with the references all of them have already.
      if (data?.type === "pek:library-target") {
        const current = draftRef.current;
        if (current?.mode === "comment") {
          sendResponse({ kind: "draft", refs: current.references.map((ref) => ref.id) });
          return;
        }
        const ids = attachToRef.current ?? [];
        const chosen = pinsRef.current
          .filter((pin) => ids.includes(pin.id) && ACTIVE_STATUSES.includes(pin.status))
          .sort((a, b) => a.number - b.number)
          .slice(0, LIMITS.sendMany);
        if (!chosen.length) {
          sendResponse(null);
          return;
        }
        const onAll = (bankId: string) => chosen.every((pin) => pin.references.some((ref) => ref.bankId === bankId));
        const bankIds = [...new Set(chosen.flatMap((pin) => pin.references.flatMap((ref) => (ref.bankId ? [ref.bankId] : []))))];
        sendResponse({ kind: "pins", ids: chosen.map((pin) => pin.id), numbers: chosen.map((pin) => pin.number), attached: bankIds.filter(onAll) });
        return;
      }
      // Background put references on pins of this repo (#31): show them.
      if (data?.type === "pek:pins-changed") {
        void refreshPins();
        sendResponse(true);
        return;
      }
      // «Ny pin med disse» in the library (#31): a pin for the whole page, with the picked references on it.
      if (data?.type === "pek:new-pin-with" && Array.isArray(data.chips)) {
        // Not over a draft: an open pin draft takes the references itself, and an edit with changes is not thrown away.
        if (draftRef.current?.mode === "comment" || hasInput(draftRef.current)) {
          sendResponse(false);
          return;
        }
        void startAreaDraft({ x: 0, y: 0, width: innerWidth, height: innerHeight }, true, data.chips);
        sendResponse(true);
        return;
      }
      if (data?.type === "pek:has-draft") {
        sendResponse(draftRef.current?.mode === "comment");
        return;
      }
      // The library panel: which references the draft has, and add or remove one.
      if (data?.type === "pek:draft-refs") {
        const current = draftRef.current;
        sendResponse(current?.mode === "comment" ? current.references.map((ref) => ref.id) : null);
        return;
      }
      if (data?.type === "pek:toggle-reference" && data.chip) {
        const current = draftRef.current;
        if (!current || current.mode !== "comment") {
          sendResponse(null);
          return;
        }
        const chip = data.chip;
        const attached = current.references.some((ref) => ref.id === chip.id);
        const references = attached
          ? current.references.filter((ref) => ref.id !== chip.id)
          : current.references.length >= LIMITS.references
            ? current.references
            : [...current.references, chip];
        draftRef.current = { ...current, references };
        setDraft((latest) => (latest ? { ...latest, references } : latest));
        if (!attached) setRecentRefs((list) => [chip, ...list.filter((ref) => ref.id !== chip.id)].slice(0, RECENT_REFS));
        sendResponse(references.map((ref) => ref.id));
        return;
      }
      if (data?.type !== "pek:attach-reference" || !data.chip) return;
      const chip = data.chip;
      if (!draftRef.current || draftRef.current.mode !== "comment") {
        sendResponse(false);
        return;
      }
      setRecentRefs((list) => [chip, ...list.filter((ref) => ref.id !== chip.id)].slice(0, RECENT_REFS));
      // Full (#40): say so, so the capture does not report «lagt ved» for a reference that is not.
      if (attachAnswer(draftRef.current.references, chip.id, LIMITS.references) === "full") {
        sendResponse("full");
        return;
      }
      setDraft((latest) => {
        if (!latest || latest.references.some((ref) => ref.id === chip.id) || latest.references.length >= LIMITS.references) return latest;
        return { ...latest, references: [...latest.references, chip] };
      });
      sendResponse(true);
    };
    browser.runtime.onMessage.addListener(onMessage);
    return () => browser.runtime.onMessage.removeListener(onMessage);
  }, [refreshPins, startAreaDraft]);

  // ---- Pek-modus (plan §7.12) ----

  /** On with ⌥⇧P (from background) or the rail; off with Esc, ⌥⇧P or the rail. Never from the page. */
  const toggleMode = useCallback(() => {
    const next = !modeRef.current;
    modeRef.current = next;
    setMode(next);
    gesture.current = null;
    lastSelection.current = null;
    plainPress.current = null;
    setMarquee(null);
    setSelecting(null);
    if (next) {
      void resolveRepo();
      // Nothing is outlined under an open box (#40): the outline would point past it.
      if (!draftRef.current && !extendRef.current && !refMode.drafting) hoverElement(elementAtPointer());
    } else setHover(null);
  }, [resolveRepo, hoverElement, elementAtPointer]);
  useEffect(() => onModeToggle(toggleMode), [toggleMode]);

  // ---- Esc (#40, lib/esc.ts): one rule in both hosts. What this host has open, closed top first ----

  /** Esc on a box: it closes; with words, more elements or references in it, «Angre» brings it back. */
  const closeDraftEsc = useCallback(() => {
    const current = draftRef.current;
    if (!current) return;
    draftRef.current = null;
    cancelDraft();
    // While it is being saved, Esc stops what can still be stopped (the pictures); nothing to bring back.
    if (current.saving || !hasInput(current)) return;
    const restore = (): void => {
      if (!current.el.isConnected) return showToast("Elementet finnes ikke på siden lenger");
      if (!makeRoom()) return showToast(NO_ROOM, { label: "Angre", run: restore });
      // A countdown or recording stopped with the box: what comes back is what was done.
      const back: Draft = { ...current, adding: false, saving: false, motion: busy(current.motion) ? { state: "none" } : current.motion };
      draftRef.current = back;
      setDraft(back);
      setFront("draft");
    };
    showToast(current.mode === "edit" ? "Endringen er lagt bort" : "Utkastet er lukket", { label: "Angre", run: restore });
  }, [cancelDraft, showToast]);

  /** Esc on more elements for a saved pin (#35): kept as it was; what was changed comes back with «Angre». */
  const closeExtendEsc = useCallback(() => {
    const current = extendRef.current;
    if (!current || current.saving) return;
    const els = extendEls.current;
    setExtend(null);
    if (unchanged(current)) return;
    const restore = (): void => {
      if (!makeRoom()) return showToast(NO_ROOM, { label: "Angre", run: restore });
      extendEls.current = els;
      setExtend({ ...current, saving: false });
    };
    showToast("Endringen er lagt bort", { label: "Angre", run: restore });
  }, [showToast]);

  const boxOpen = draft !== null;
  const pickBarOpen = !!draft?.adding || extend !== null;
  const fieldOpen = editing !== null || notFixed !== null;
  const pickerOpen = picker !== null;
  useLayoutEffect(() => {
    escLayer("picker", pickerOpen ? () => closePicker() : null);
  }, [pickerOpen, closePicker]);
  useLayoutEffect(() => {
    escLayer("pick-bar", pickBarOpen ? () => (extendRef.current ? closeExtendEsc() : setAdding(false)) : null);
  }, [pickBarOpen, closeExtendEsc, setAdding]);
  useLayoutEffect(() => {
    // A field with words that would be lost comes back with «Angre» too, while its card is open.
    const closeField = () => {
      const notFixedNow = notFixedRef.current;
      const editingNow = editingRef.current;
      if (notFixedNow) setNotFixed(null);
      else setEditing(null);
      const lost = notFixedNow
        ? notFixedNow.text.trim() !== ""
        : !!editingNow && editingNow.text !== (pinsRef.current.find((pin) => pin.id === editingNow.id)?.comment ?? "");
      if (!lost) return;
      showToast("Teksten er lagt bort", {
        label: "Angre",
        run: () => {
          if (notFixedNow) {
            focusNotFixed.current = notFixedNow.id;
            setNotFixed(notFixedNow);
          } else setEditing(editingNow);
        },
      });
    };
    escLayer("field", fieldOpen ? closeField : null);
  }, [fieldOpen, showToast]);
  useLayoutEffect(() => {
    // The box or the card, whichever is in front; the other is next.
    const close = () => {
      if (draftRef.current && (frontRef.current === "draft" || !openPinRef.current)) closeDraftEsc();
      else setOpenPin(null);
    };
    escLayer("pin", boxOpen || openPin !== null ? close : null);
  }, [boxOpen, openPin, closeDraftEsc]);
  useLayoutEffect(() => {
    escLayer("list", list !== null ? () => setList(null) : null);
  }, [list]);
  useLayoutEffect(() => {
    escLayer("mode", mode ? () => toggleMode() : null);
  }, [mode, toggleMode]);
  useLayoutEffect(
    () => () => {
      for (const layer of ["picker", "pick-bar", "field", "pin", "list", "mode"] as const) escLayer(layer, null);
    },
    [],
  );

  // ---- window listeners (capture phase, so we run before the page's own handlers) ----

  useEffect(() => {
    const endGesture = () => {
      gesture.current = null;
      setMarquee(null);
      setSelecting(null);
    };
    /**
     * A real pointer on the page that adds to a pin (#35): ⇧ while its box is open, any press after «＋ Flere» and on a
     * saved pin being changed. ⌥⇧ is a reference and ⌥ alone points at something new, as always.
     */
    const picksWith = (event: MouseEvent): boolean => {
      if (!event.isTrusted || inPek(event) || isReferenceGesture(event) || refMode.armed || refMode.drafting) return false;
      if (extendRef.current) return true;
      const current = draftRef.current;
      if (!canTakeMore(current) || current.saving) return false;
      return current.adding || (event.shiftKey && !event.altKey);
    };
    const onPointer = (event: MouseEvent) => {
      if (event.type === "pointerdown" && event.isTrusted) {
        // Anywhere in the answer's label (the field, its padding, the ⏎ chip) puts the cursor in the field. Asked of
        // our root: with a closed root, composedPath() from here stops at the host.
        const label = isOurs(event) ? shadow.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>(".pek-reply") : null;
        replyArmed.current = label?.querySelector<HTMLTextAreaElement>("textarea[data-reply-pin]")?.dataset.replyPin ?? null;
      }
      // Adding to a pin (#35): the whole press is Pek's, from pointerdown to click, or the page's drag would never end.
      if (event.type === "pointerdown" && event.isTrusted) pickPress.current = null;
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
        if (event.type === "click" && event.isTrusted && event.button === 0 && event.target instanceof Element && !inPek(event) && !dragged(press, { x: event.clientX, y: event.clientY })) {
          lastPick.current = event.timeStamp;
          toggleItem(event.target, firstElement.current);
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
      // ⌥ + press started a gesture: its release and click are ours, even if ⌥ was let go meanwhile.
      const current = gesture.current;
      if (current && (event.type === "pointerup" || event.type === "mouseup" || event.type === "click")) {
        if (event.type === "click" && isOurs(event)) {
          endGesture();
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type === "pointerup" && current.moved) {
          setMarquee(null);
          setSelecting(null);
          if (current.kind === "text") {
            // The words between where a real pointer went down and where it came up (plan §7.12).
            const end = event.isTrusted ? caretAt(document, event.clientX, event.clientY) : null;
            const range = end && current.caret ? rangeBetween(document, current.caret, end) : null;
            if (range) void startTextDraft(range);
          } else {
            const area = normalizeRect(current.x, current.y, event.clientX, event.clientY);
            if (event.isTrusted && area.width >= MIN_AREA && area.height >= MIN_AREA) {
              if (pickerRef.current) setPicker(null);
              void startAreaDraft(area);
            }
          }
        }
        if (event.type === "click") {
          endGesture();
          if (!current.moved && (event.altKey || current.mode) && event.isTrusted && event.button === 0 && event.target instanceof Element) {
            if (pickerRef.current) setPicker(null);
            // In the mode a click is the element: a selection from before the mode is not what you pointed at.
            if (current.mode) void startDraft(event.target);
            else pointAt(event.target, event.clientX, event.clientY);
          }
        }
        return;
      }
      // ⌥⇧ is «save as reference» (RefCapture, its own host): not ours, and neither is anything while it is armed.
      if (isReferenceGesture(event) || refMode.armed) return;
      if (refMode.drafting) {
        // A reference box is open in the other host (#40). A press that points at a pin (in Pek-modus, or with ⌥) never
        // reaches the page: an empty box gives way to it, and one with something in it stays and says so. Presses that
        // add pictures to the reference (⇧, «＋ Flere») are the box's.
        if (refMode.adding || (event.shiftKey && refMode.takesMore) || inPek(event) || !(modeRef.current || event.altKey)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type !== "pointerdown" || !event.isTrusted || event.button !== 0) return;
        if (!refMode.empty) {
          requestRef("nudge");
          return;
        }
        requestRef("cancel");
        // …and the press goes on as one for a pin, below.
      }
      // Pek-modus (plan §7.12): the page gets no presses or clicks; a plain press points. A drag that starts on a
      // letter marks text, one from anywhere else draws an area. Scrolling is untouched. With ⌥ it is the ⌥ path
      // below, as outside the mode: ⌥-drag is an area, ⌥ + double-click edits the text (review 1.12).
      if (modeRef.current && !inPek(event) && !event.altKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type !== "pointerdown" || !event.isTrusted || event.button !== 0 || !(event.target instanceof Element)) return;
        if (gesture.current) endGesture();
        const caret = startsOnText(document, event.clientX, event.clientY) ? caretAt(document, event.clientX, event.clientY) : null;
        gesture.current = { x: event.clientX, y: event.clientY, moved: false, kind: caret ? "text" : "area", caret, mode: true };
        return;
      }
      if (event.type === "pointerdown") {
        if (gesture.current) endGesture(); // a leftover from a gesture without a click
        pagePress.current = !event.altKey && !inPek(event);
        if (pagePress.current && event.isTrusted) {
          // A plain press on a letter may start a selection the user ⌥-clicks next (plan §7.12). Pek notes where a
          // real pointer went, so a selection the page makes with getSelection() never becomes a pin. Only a real
          // press resets it: a page's synthetic one must not be able to wipe the user's selection.
          lastSelection.current = null;
          plainPress.current = null;
          if (event.button === 0 && startsOnText(document, event.clientX, event.clientY)) {
            const caret = caretAt(document, event.clientX, event.clientY);
            if (caret) plainPress.current = { x: event.clientX, y: event.clientY, caret };
          }
        }
      }
      if (event.type === "pointerup" && event.isTrusted && !event.altKey && plainPress.current) {
        const press = plainPress.current;
        plainPress.current = null;
        if (dragged(press, { x: event.clientX, y: event.clientY })) {
          const end = caretAt(document, event.clientX, event.clientY);
          if (end) lastSelection.current = rangeBetween(document, press.caret, end);
        }
      }
      if (!event.altKey || inPek(event)) return;
      if (pagePress.current && event.type !== "pointerdown" && event.type !== "mousedown") {
        // ⌥ came down during a press the page saw (a slider, a sortable list): the release is the page's,
        // or its drag never ends. alt-guard still cancels the click's download.
        if (event.type === "click") pagePress.current = false;
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      // Only a real click: a page script can dispatch an alt-click (and Enter) to fake a pin.
      if (!event.isTrusted || event.button !== 0 || !(event.target instanceof Element)) return;
      if (event.type === "pointerdown") {
        gesture.current = { x: event.clientX, y: event.clientY, moved: false, kind: "area", caret: null, mode: false };
      } else if (event.type === "click") {
        if (pickerRef.current) setPicker(null);
        pointAt(event.target, event.clientX, event.clientY);
      } else if (event.type === "dblclick") {
        // ⌥ + double-click: edit the text in place (plan §7.7). The draft may still be loading.
        editWanted.current = event.target;
        enterEditMode(event.target);
      }
    };
    /**
     * ⌥ + drag. `pointermove`, not `mousemove`: once pointerdown is cancelled (it is, so the page
     * neither selects text nor drags a link), Chrome sends no mouse events until the button is released.
     */
    const onPointerMove = (event: PointerEvent) => {
      const current = gesture.current;
      // Trusted only: a page script's moves must not draw, or cancel, the user's drag.
      if (!current || !event.isPrimary || !event.isTrusted) return;
      pointer.current = { x: event.clientX, y: event.clientY };
      if (!(event.buttons & 1)) {
        // Released outside the window: no pointerup came.
        if (current.moved) endGesture();
        return;
      }
      if (!current.moved && dragged(current, pointer.current)) {
        current.moved = true;
        setHover(null);
      }
      if (!current.moved) return;
      if (current.kind === "text") {
        // Pek's own highlighter while you drag: there is no native selection (the press was cancelled).
        const end = current.caret ? caretAt(document, event.clientX, event.clientY) : null;
        const range = end && current.caret ? rangeBetween(document, current.caret, end) : null;
        setSelecting(range ? textRects(range) : []);
      } else setMarquee(normalizeRect(current.x, current.y, event.clientX, event.clientY));
    };
    const onMove = (event: MouseEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY };
      if (event.isTrusted && !event.shiftKey) hold.up();
      if (gesture.current?.moved) return;
      if (isReferenceGesture(event) || refMode.armed || refMode.drafting) {
        if (hoverRef.current) setHover(null);
        return;
      }
      if (picksWith(event)) {
        if (event.shiftKey) hold.moved();
        hoverElement(event.target instanceof Element ? event.target : null);
        return;
      }
      const pointing = event.altKey || modeRef.current;
      if (!pointing || draftRef.current) {
        // A draft is open: only what is being added is lit.
        if (hoverRef.current) setHover(null);
        return;
      }
      // Neither host is the page's (#40): the library's bar is not something to point at.
      hoverElement(inPek(event) ? null : event.target instanceof Element ? event.target : null);
    };
    const hold = new ShiftHold(setShiftHeld);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isTrusted) {
        if (event.key === "Shift" && !event.altKey && !event.metaKey && !event.ctrlKey) hold.down();
        else hold.typed();
      }
      // Esc closes the top of Pek's layers, in either host, whatever has focus (#40, lib/esc.ts).
      if (onEscKey(event)) return;
      // «＋ Flere», or a saved pin being changed (#35): the box is away, so Enter is the bar's («Ferdig»). The page's
      // own (a modal, a form) does not see it.
      // Not while a reference is being written, in the other host, or the picker is open: that key is theirs.
      if ((draftRef.current?.adding || extendRef.current) && !refMode.drafting && !refMode.armed && !pickerRef.current && event.isTrusted && !event.isComposing && event.key === "Enter" && !(shadow.activeElement instanceof HTMLTextAreaElement)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat) return;
        if (!extendRef.current) setAdding(false);
        else void saveExtend(firstElement.current);
        return;
      }
      // ⌘⏎ on an open card (#40): «Send til økt» for its pin, as in a new box. Not while something is being written.
      // The page's own ⌘⏎ (in its fields) stays the page's: only with the focus on nothing, or in Pek.
      const cardPin = openPinRef.current;
      const focus = document.activeElement;
      if (
        cardPin && event.key === "Enter" && (event.metaKey || event.ctrlKey) && event.isTrusted && !event.isComposing && !event.repeat &&
        !draftRef.current && !extendRef.current && !pickerRef.current && !refMode.drafting && !refMode.armed &&
        (focus === null || focus === document.body || focus === document.documentElement || isPekHost(focus)) &&
        !(shadow.activeElement instanceof HTMLTextAreaElement)
      ) {
        const pin = pinsRef.current.find((p) => p.id === cardPin);
        const card = shadow.querySelector(".pek-card");
        if (pin && ACTIVE_STATUSES.includes(pin.status) && card) {
          event.preventDefault();
          event.stopImmediatePropagation();
          void openPicker([pin], card.getBoundingClientRect());
          return;
        }
      }
      if (isOurs(event)) {
        // Typing still works (no preventDefault); the page just never hears about it.
        event.stopImmediatePropagation();
        if (!event.isTrusted) return;
        // The focused field, from our root (a closed root hides it from composedPath() here).
        const field = shadow.activeElement;
        if (field instanceof HTMLTextAreaElement && field.dataset.reopenPin) {
          if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            const pin = pinsRef.current.find((p) => p.id === field.dataset.reopenPin);
            if (pin && !event.repeat) void reopenRef.current(pin, "session", notFixedRef.current?.text);
          }
          return;
        }
        if (field instanceof HTMLTextAreaElement && field.dataset.editPin) {
          if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            const id = field.dataset.editPin;
            const rect = field.getBoundingClientRect();
            // ⌘⏎ as in a new box (#40): save, then «Send til økt» for the pin.
            const thenPick = event.metaKey || event.ctrlKey;
            // Only once it is saved: a failed save keeps the field open, with nothing on top of it.
            void saveComment(id).then((pin) => {
              if (thenPick && pin && ACTIVE_STATUSES.includes(pin.status)) void openPicker([pin], rect);
            });
          }
          return;
        }
        if (field instanceof HTMLTextAreaElement && field.dataset.replyPin) {
          if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            if (replyArmed.current === field.dataset.replyPin) void sendReply(field.dataset.replyPin);
          }
          return;
        }
        if (pickerRef.current) {
          pickerKey(event);
          return;
        }
        if (!draftRef.current) return;
        // ⇧+Enter is a new line, in the text being changed too (#40), as in every other field.
        if (event.key === "Enter" && !event.isComposing && !event.shiftKey) {
          event.preventDefault();
          if (event.repeat) return; // a held ⏎ that just closed «＋ Flere» must not also save
          if (draftRef.current.mode === "edit") void applyEdit();
          else void save(event.metaKey || event.ctrlKey);
        }
        return;
      }
      if (isReferenceGesture(event) || refMode.armed || refMode.drafting) {
        if (hoverRef.current) setHover(null);
        return;
      }
      if (event.key === "Alt") {
        clearTimeout(altTimer.current);
        if (event.isTrusted) setAltHeld(true);
      }
      if (event.key === "Alt" && !draftRef.current) {
        void resolveRepo();
        hoverElement(elementAtPointer());
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      // ⇧ let go, also while the cursor is in our own field (it usually is, #35): the box comes back.
      if (event.key === "Shift" && event.isTrusted) hold.up();
      if (isOurs(event)) {
        event.stopImmediatePropagation();
        return;
      }
      // ⇧ let go while ⌥ is still held: from «referanse» back to «pin», without waiting for the mouse to move.
      if (event.key === "Shift" && event.altKey && event.isTrusted && !refMode.armed && !refMode.drafting && !draftRef.current) {
        hoverElement(elementAtPointer());
        return;
      }
      if (event.key === "Alt") {
        if (!modeRef.current) setHover(null);
        // The rail stays a moment, so it can be reached with ⌥ let go; and while the pointer is on it.
        const hide = () => {
          if (railHovered.current) altTimer.current = setTimeout(hide, 500);
          else setAltHeld(false);
        };
        clearTimeout(altTimer.current);
        altTimer.current = setTimeout(hide, 1500);
      }
    };
    const onIsolated = (event: Event) => {
      if (isOurs(event)) event.stopImmediatePropagation();
    };
    const onModeBlocked = (event: Event) => {
      const picking = (!!draftRef.current?.adding || !!extendRef.current) && !inPek(event);
      if ((!modeRef.current && !picking) || inPek(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const onBlur = () => {
      setHover(null);
      hold.up();
      pickPress.current = null;
      setAltHeld(false);
      endGesture();
    };
    /** Touch or pen panning, or Chrome starting a native drag: the gesture is over. */
    const onCancel = (event: PointerEvent) => {
      if (gesture.current && event.isTrusted && event.isPrimary) endGesture();
    };

    const options = { capture: true } as const;
    for (const type of BLOCKED_POINTER_EVENTS) window.addEventListener(type, onPointer as EventListener, options);
    window.addEventListener("mousemove", onMove, options);
    window.addEventListener("pointermove", onPointerMove, options);
    window.addEventListener("pointercancel", onCancel, options);
    window.addEventListener("keydown", onKeyDown, options);
    window.addEventListener("keyup", onKeyUp, options);
    for (const type of ISOLATED_EVENTS) if (type !== "keydown" && type !== "keyup") window.addEventListener(type, onIsolated, options);
    window.addEventListener("blur", onBlur);
    for (const type of MODE_BLOCKED_EVENTS) window.addEventListener(type, onModeBlocked, options);
    return () => {
      hold.up();
      for (const type of BLOCKED_POINTER_EVENTS) window.removeEventListener(type, onPointer as EventListener, options);
      window.removeEventListener("mousemove", onMove, options);
      window.removeEventListener("pointermove", onPointerMove, options);
      window.removeEventListener("pointercancel", onCancel, options);
      for (const type of MODE_BLOCKED_EVENTS) window.removeEventListener(type, onModeBlocked, options);
      window.removeEventListener("keydown", onKeyDown, options);
      window.removeEventListener("keyup", onKeyUp, options);
      for (const type of ISOLATED_EVENTS) if (type !== "keydown" && type !== "keyup") window.removeEventListener(type, onIsolated, options);
      window.removeEventListener("blur", onBlur);
    };
  }, [isOurs, shadow, saveComment, startDraft, startAreaDraft, startTextDraft, pointAt, toggleMode, hoverElement, elementAtPointer, cancelDraft, save, resolveRepo, pickerKey, enterEditMode, applyEdit, sendReply, toggleItem, setAdding, saveExtend, openPicker]);

  useEffect(() => {
    if (!draft || draft.saving || draft.adding) return;
    textareaRef.current?.focus();
    if (draft.mode === "edit") textareaRef.current?.select(); // type to replace, arrows to adjust
  }, [draft?.el, draft?.saving, draft?.mode, draft?.quote?.range, draft?.adding]);

  // ⇧ held: what is under the pointer gets its sight at once, also under the see-through box; let go, it goes.
  useEffect(() => {
    if (duck) {
      const at = pointer.current;
      hoverElement(at ? (document.elementsFromPoint(at.x, at.y).find((el) => !isPekHost(el)) ?? null) : null);
    } else if (draftRef.current && !draftRef.current.adding) setHover(null);
  }, [duck, hoverElement]);

  // Changing a saved pin's elements (#35) gives way to anything else that opens, and to another page.
  const otherOpen = draft !== null || picker !== null || list !== null || openPin !== null;
  useEffect(() => {
    if (otherOpen) setExtend((current) => (current?.saving ? current : null));
  }, [otherOpen]);
  useEffect(() => setExtend(null), [path]);
  // The agent fixed it meanwhile, or it was removed elsewhere: nothing to change any more, so let the page go.
  const extendable = !extend || pins.some((pin) => pin.id === extend.pinId && ACTIVE_STATUSES.includes(pin.status));
  useEffect(() => {
    if (extendable) return;
    const number = pinsRef.current.find((pin) => pin.id === extendRef.current?.pinId)?.number;
    setExtend(null);
    showToast(`${number ? `#${number}` : "Pinen"} er ikke aktiv lenger, så elementene ble ikke endret`);
  }, [extendable, showToast]);

  // A sent pin's card names the session (not its id) and says what it does now: «levert til «Pek #3» · jobber»
  // (#25). Looked up when such a card opens or its pin is sent, and every 5 s while it stays open in a visible tab
  // and the pin is still active (a fixed pin needs only the name). Only then: /sessions runs `claude agents`, so
  // every tab polling it all the time would cost.
  const openPinNow = openPin ? pins.find((p) => p.id === openPin) : undefined;
  const openDeliverTo = openPinNow?.deliverTo;
  const openActive = !!openPinNow && ACTIVE_STATUSES.includes(openPinNow.status);
  useEffect(() => {
    const pin = openPin ? pinsRef.current.find((p) => p.id === openPin) : undefined;
    if (!pin?.deliverTo) return;
    let alive = true;
    const look = () => {
      if (document.visibilityState !== "visible") return;
      void send("listSessions", { repo: pin.repo }).then((result) => {
        if (alive && result.ok) setSessionInfo({ at: Date.now(), byId: Object.fromEntries(result.data.map((s) => [s.sessionId, { title: sessionTitle(s), status: s.status }])) });
      });
    };
    look();
    const timer = openActive ? setInterval(look, SESSION_POLL_MS) : undefined;
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [openPin, openDeliverTo, openActive]);

  // Rendered: the fields show what was taken, so nothing is pending any more.
  useLayoutEffect(() => {
    pendingEdits.current.clear();
  });

  // The picker takes focus so its keys stay inside the overlay (and out of the page).
  useEffect(() => {
    if (picker) pickerElRef.current?.focus();
  }, [picker ? pickerKeyOf(picker) : null]);

  // ---- render ----

  if (capturing) return null;

  const ignoreOurs = (candidate: Element) => candidate === host || host.contains(candidate);
  /** Not rendered (display:none, a closed tab panel): its box is 0×0 at 0,0, so nothing is placed on it (plan §7.4). */
  const shows = (el: Element) => el.getClientRects().length > 0;

  /** Where one element of a pin is now (plan §7.4): found again once per DOM version. `key`: the pin, and which of its elements. */
  const elementFor = (key: string, target: PinElement): Element | null => {
    const cached = anchorCache.current.get(key);
    if (cached && cached.version === domVersion && (!cached.el || cached.el.isConnected)) return cached.el;
    let el = reanchor(document, target, ignoreOurs);
    // Set in this page view and its text changed since (it rotates, #8): the element it was set on, while it
    // lives and still has the same selector. A reused node in another place (React reconciling a new sibling
    // into it) gets another selector, and the pin goes to the list rather than onto it (review 1.12).
    const own = el ? null : ownElements.current.get(key)?.deref();
    if (own?.isConnected && selectorFor(own) === target.selector) el = own;
    anchorCache.current.set(key, { el, version: domVersion, at: Date.now() });
    return el;
  };

  /** Every element of a pin, in order (#35); null for one that is not on the page now. An element counts once. */
  const elementsOf = (pin: Pin): (Element | null)[] => {
    if (pin.target.kind !== "element") return [];
    const seen = new Set<Element>();
    return [pin.target, ...(pin.moreElements ?? [])].map((target, i) => {
      const el = elementFor(i === 0 ? pin.id : itemKey(pin.id, target), target);
      if (!el || seen.has(el) || !shows(el)) return null;
      seen.add(el);
      return el;
    });
  };

  /**
   * An element pin's element, an area pin's container with the area inside it, or a text pin's words
   * (plan §7.4, §7.9, §7.12). A text pin's `rect` is its last line, where the dot sits; `rects` are the highlighter.
   * Several elements (#35): the first that is on the page.
   */
  const anchorFor = (pin: Pin): { el: Element; rect: DOMRect; rects?: Rect[] } | null => {
    const target = pin.target;
    if (target.kind === "element") {
      const own = elementFor(pin.id, target);
      const el = own && shows(own) ? own : pin.moreElements?.length ? (elementsOf(pin).find((other) => other !== null) ?? null) : null;
      return el ? { el, rect: el.getBoundingClientRect() } : null;
    }
    const cached = anchorCache.current.get(pin.id);
    const now = Date.now();
    let el: Element | null;
    let range: Range | null | undefined;
    // A text pin without its words is looked for again every few seconds: text shown by an inline style (a panel
    // opening) changes no attribute the DOM observer watches, and the page index leaves hidden text out.
    const retryLoose = target.kind === "text" && cached?.range === null && now - cached.at >= LOOSE_TEXT_RETRY_MS;
    if (cached && cached.version === domVersion && (!cached.el || cached.el.isConnected) && !retryLoose) {
      el = cached.el;
      range = cached.range;
    } else {
      if (target.kind === "text") {
        const stale = pageIndex.current?.version !== domVersion || (retryLoose && now - (pageIndex.current?.at ?? 0) >= LOOSE_TEXT_RETRY_MS);
        if (stale || !pageIndex.current) pageIndex.current = { version: domVersion, at: now, index: textIndex(document.body) };
        range = locateText(document, target, pageIndex.current.index);
        el = range ? holderOf(range) : null;
      } else el = locateArea(document, target, ignoreOurs)?.el ?? null;
      anchorCache.current.set(pin.id, { el, range, version: domVersion, at: now });
    }
    // «Uten element» rather than placed wrong (plan §7.4).
    if (!el || !shows(el)) return null;
    if (range) {
      const rects = textRects(range);
      const last = rects.at(-1);
      return last ? { el, rect: toDOMRect(last), rects } : null;
    }
    if (target.kind === "area" && target.container) {
      const rect = fromOffset(el.getBoundingClientRect(), target.container.offset);
      return { el, rect: new DOMRect(rect.x, rect.y, rect.width, rect.height) };
    }
    return { el, rect: el.getBoundingClientRect() };
  };

  const placed: { pin: Pin; el: Element; rect: DOMRect; rects?: Rect[] }[] = [];
  const loose: Pin[] = [];
  const wholePagePins: Pin[] = [];
  for (const pin of pagePins) {
    if (pin.target.kind === "area" && pin.target.wholePage) {
      wholePagePins.push(pin);
      continue;
    }
    const found = anchorFor(pin);
    if (found) placed.push({ pin, ...found });
    else loose.push(pin);
  }

  // «auto» look: paper or ink after what is behind each piece (cached per DOM version).
  if (surfaceCache.current.version !== domVersion) surfaceCache.current = { version: domVersion, map: new WeakMap() };
  // The page under an element, whatever the look: the sight's wash is stronger on light pages, where lime is faint.
  const groundOf = (el: Element): Surface => {
    const cached = surfaceCache.current.map.get(el);
    if (cached) return cached;
    const ground = surfaceFor(backgroundsOf(el), pagePrefersDark());
    surfaceCache.current.map.set(el, ground);
    return ground;
  };
  const surfaceOf = (el: Element | null | undefined): Surface => (theme === "auto" && el ? groundOf(el) : "dark");
  const surfaceAt = (x: number, y: number): Surface =>
    theme === "auto" ? surfaceOf(document.elementsFromPoint(x, y).find((el) => el !== host && !host.contains(el)) ?? document.body) : "dark";

  const hoverRect = hover?.el.isConnected ? hover.el.getBoundingClientRect() : null;
  const draftRect = draft ? liveRect(draft) : null;
  /** Selected text in the draft: the highlighter, and the last line the popover opens under (plan §7.12). */
  const draftMarks = draft?.quote ? textRects(draft.quote.range) : null;
  const draftLast = draftMarks?.at(-1);
  const popoverAnchor = draftLast ? toDOMRect(draftLast) : draftRect;

  // «Som denne» (plan §7.11): what is attached first, then the latest from the bank; a full row of 4 at least.
  const refChips = draft ? [...draft.references, ...recentRefs.filter((chip) => !draft.references.some((ref) => ref.id === chip.id))] : [];
  const showRefs = !!draft && draft.mode === "comment" && !draft.saving && refChips.length > 0;

  // Several elements in one pin (#35): what is picked, in the draft or on the saved pin being changed, and what is like it.
  const extendPin = extend ? pagePins.find((pin) => pin.id === extend.pinId) : undefined;
  const extendFirst = extendPin ? (elementsOf(extendPin)[0] ?? null) : null;
  firstElement.current = extendFirst;
  extendEls.current = extend && extendPin ? extend.items.map((item) => (item.target ? elementFor(itemKey(extendPin.id, item.target), item.target) : item.el)) : [];
  const pickedEls: (Element | null)[] = extend
    ? [extendFirst, ...extendEls.current]
    : canTakeMore(draft)
      ? [draft.el, ...draft.more.map((item) => item.el)]
      : [];
  const itemFrames = pickedEls.map((el) => (el?.isConnected ? { rect: el.getBoundingClientRect(), ground: groundOf(el) } : { rect: null, ground: "dark" }));
  const room = LIMITS.pinElements - pickedEls.length;
  const connected = pickedEls.filter((el): el is Element => !!el?.isConnected);
  const alikeKnown = alikeCache.current;
  if (alikeKnown.version !== domVersion || alikeKnown.picked.length !== connected.length || alikeKnown.picked.some((el, i) => el !== connected[i])) {
    const found = connected.length > 0 ? alike(connected, { ignore: isPekHost, visible: shows, max: Math.max(0, room) }) : [];
    alikeCache.current = { picked: connected, version: domVersion, found };
  }
  const alikeEls = pickedEls.length > 0 ? alikeCache.current.found.filter((el) => el.isConnected) : [];
  const likeButton = alikeEls.length > 0 && <LikeButton count={alikeEls.length} onShow={setShowAlike} onAdd={() => addItems(alikeEls)} />;
  const nameOf = (el: Element | null) => ({ componentChain: (el && chainCache.current.get(el)) ?? [], tagName: el?.tagName.toLowerCase() ?? "element" });
  const named = extend && extendPin?.target.kind === "element" ? [extendPin.target, ...extend.items.map((item) => item.target ?? nameOf(item.el))] : pickedEls.map(nameOf);
  const draftTitle = draft && draft.more.length > 0 ? elementsLabel(named) : (draft?.label ?? "");
  const takesMore = canTakeMore(draft) && !draft.saving;
  const popoverHeight = POPOVER_HEIGHT + (showRefs ? REFS_ROW_HEIGHT + 26 : 0) + (takesMore ? MORE_ROW_HEIGHT : 0);

  let popoverStyle: CSSProperties | undefined;
  if (draftRect && draft?.area?.wholePage) {
    // Below the rail when it is on the top edge (#30).
    popoverStyle = { top: edge === "top" ? 72 : 16, left: Math.max(8, (innerWidth - POPOVER_WIDTH) / 2), width: POPOVER_WIDTH };
  } else if (popoverAnchor) {
    const below = popoverAnchor.bottom + 8 + popoverHeight < innerHeight;
    const top = below ? popoverAnchor.bottom + 8 : Math.max(8, popoverAnchor.top - 8 - popoverHeight);
    const left = Math.min(Math.max(8, popoverAnchor.left), Math.max(8, innerWidth - POPOVER_WIDTH - 8));
    popoverStyle = { top, left, width: POPOVER_WIDTH };
  }

  const openPinData = openPin ? pagePins.find((pin) => pin.id === openPin) : undefined;
  const boxOf = (entry: (typeof placed)[number]): Rect => (entry.rects ? (unionRect(entry.rects) ?? entry.rect) : entry.rect);
  const locating = locate ? placed.filter((entry) => locate.includes(entry.pin.id)) : [];
  // The pills at the edge (#39): pins with a dot that are wholly above or below the window.
  const marker = offscreen(
    placed.map((entry) => {
      const box = boxOf(entry);
      return { id: entry.pin.id, rect: { top: box.y, bottom: box.y + box.height, left: box.x, right: box.x + box.width } };
    }),
    innerHeight,
  );
  const openPlaced = openPinData ? placed.find((entry) => entry.pin.id === openPinData.id) : undefined;
  const openPinRect = openPlaced?.rect;
  placedIds.current = new Set(placed.map((entry) => entry.pin.id));
  placedEls.current = new Map(placed.map((entry) => [entry.pin.id, entry.el]));
  const pinCounts = counts(pins);
  // «N nye» (#31, #40): made in this tab, still to be done and sent nowhere, oldest first.
  const freshPins = pins
    .filter((pin) => fresh.includes(pin.id) && ACTIVE_STATUSES.includes(pin.status) && !pin.deliverTo)
    .sort((a, b) => a.number - b.number)
    .slice(0, LIMITS.sendMany);

  /** «3 elementer · BuyButton · 1 finnes ikke på siden nå» on a pin's card (#35). */
  const elementsNote = (pin: Pin): string => {
    const missing = elementsOf(pin).filter((el) => el === null).length;
    return `${pinWhere(pin)}${missing > 0 ? ` · ${missing} finnes ikke på siden nå` : ""}`;
  };

  /** «Legg til flere» on a saved pin: its card closes, and clicks on the page add or take away until it is saved. */
  const startExtend = (pin: Pin) => {
    if (hasInput(draftRef.current)) {
      showToast("Lagre eller avbryt utkastet først");
      return;
    }
    const els = elementsOf(pin).slice(1);
    if (pickerRef.current) closePicker();
    setDraft(null);
    setOpenPin(null);
    setList(null);
    setHover(null);
    const items = (pin.moreElements ?? []).map((target, i) => ({ el: els[i] ?? null, target, selector: target.selector }));
    extendEls.current = els;
    setExtend({ pinId: pin.id, items, before: items, saving: false });
  };

  /** The conversation on a pin, and a field for the answer while the agent waits for one (plan §7.10). */
  /**
   * The new value of one of our fields, or null when it is not the user's own edit: untrusted, or not
   * what the input event says it did (the page set the value in between; lib/field-guard.ts). Checked
   * against the rendered value, and an edit taken since that React has not rendered yet.
   */
  const ownEdit = (key: string, rendered: string, event: ChangeEvent<HTMLTextAreaElement>): string | null => {
    if (!event.nativeEvent.isTrusted) return null;
    const next = event.target.value;
    const input = event.nativeEvent as Partial<InputEvent>;
    // A value the field never had from the user: Pek set it (a new draft, a pre-filled edit). It starts over.
    if (!fieldHistory.current.get(key).includes(rendered)) fieldHistory.current.forget(key);
    const history = fieldHistory.current.get(key);
    const pending = pendingEdits.current.get(key);
    const before = pending && pending.from === rendered ? [rendered, pending.to] : [rendered];
    if (!before.some((value) => isOwnEdit(value, next, input, history))) return null;
    fieldHistory.current.remember(key, rendered, next);
    pendingEdits.current.set(key, { from: rendered, to: next });
    return next;
  };

  const thread = (pin: Pin) => (
    <>
      {pin.thread.length > 0 && (
        <ol className="pek-thread">
          {pin.thread.slice(-6).map((message, index) => (
            <li key={`${message.at}-${index}`} className="pek-msg" data-from={message.from}>
              {message.from === "agent" && <SparkIcon />}
              <span>{message.text}</span>
            </li>
          ))}
        </ol>
      )}
      {pin.status === "needs_input" && pin.thread.at(-1)?.from === "agent" && (
        <label className="pek-reply">
          <textarea
            ref={(el) => {
              if (el && focusReply.current === pin.id) {
                focusReply.current = null;
                replyArmed.current = pin.id; // «Svar», a real click
                el.focus({ preventScroll: true }); // the page is on its way there (#39); a jump would stop it
              }
            }}
            data-reply-pin={pin.id}
            className="pek-reply__input"
            placeholder="Svar agenten …"
            rows={1}
            maxLength={LIMITS.message}
            value={replies[pin.id] ?? ""}
            onChange={(event) => {
              const text = ownEdit(`reply:${pin.id}`, replies[pin.id] ?? "", event);
              if (text !== null) setReplies((current) => ({ ...current, [pin.id]: text }));
            }}
          />
          <Kbd>⏎</Kbd>
        </label>
      )}
    </>
  );
  /** The user's comment as a field (1.12): Enter saves, Shift+Enter is a new line, Esc keeps the old words. */
  const commentEditor = (pin: Pin) => (
    <label className="pek-edit" data-testid="comment-editor">
      <textarea
        ref={(el) => {
          if (el && focusEdit.current === pin.id) {
            focusEdit.current = null;
            el.focus();
            el.setSelectionRange(el.value.length, el.value.length);
          }
        }}
        data-edit-pin={pin.id}
        className="pek-edit__input"
        rows={3}
        maxLength={LIMITS.comment}
        value={editing?.id === pin.id ? editing.text : pin.comment}
        onChange={(event) => {
          // Only the user's own typing (lib/field-guard.ts), as in every field of ours.
          const text = ownEdit(`comment-edit:${pin.id}`, editingRef.current?.text ?? "", event);
          if (text !== null) setEditing((current) => (current && current.id === pin.id ? { ...current, text } : current));
        }}
      />
      <span className="pek-keys">
        <span className="pek-keys__k"><Kbd>⏎</Kbd>lagre</span>
        <span className="pek-keys__k pek-keys__end"><Kbd>esc</Kbd></span>
      </span>
    </label>
  );
  /** «Ikke fikset» (#40): what is still wrong, if you want to say; Enter opens the pin again, Esc leaves it fixed. */
  const notFixedField = (pin: Pin) => (
    <label className="pek-edit" data-testid="not-fixed">
      <textarea
        ref={(el) => {
          if (el && focusNotFixed.current === pin.id) {
            focusNotFixed.current = null;
            el.focus();
          }
        }}
        data-reopen-pin={pin.id}
        className="pek-edit__input"
        rows={2}
        maxLength={LIMITS.message}
        placeholder="Hva er fortsatt galt? (valgfritt)"
        value={notFixed?.id === pin.id ? notFixed.text : ""}
        onChange={(event) => {
          const text = ownEdit(`not-fixed:${pin.id}`, notFixedRef.current?.text ?? "", event);
          if (text !== null) setNotFixed((current) => (current && current.id === pin.id ? { ...current, text } : current));
        }}
      />
      <span className="pek-keys">
        <span className="pek-keys__k"><Kbd>⏎</Kbd>åpne igjen</span>
        <span className="pek-keys__k pek-keys__end"><Kbd>esc</Kbd></span>
      </span>
    </label>
  );
  /** A fixed pin can be opened again (#40), and one an agent took but left can go back to the queue. */
  const reviveButton = (pin: Pin) =>
    pin.status === "fixed" && notFixed?.id !== pin.id ? (
      <button
        type="button"
        className="pek-button"
        data-testid="not-fixed-open"
        title="Ikke fikset: åpne pinen igjen, så agenten får den"
        tabIndex={-1}
        onClick={(event) => {
          if (!realPointerClick(event)) return;
          focusNotFixed.current = pin.id;
          setNotFixed({ id: pin.id, text: "" });
        }}
      >
        Ikke fikset
      </button>
    ) : pin.status === "in_progress" ? (
      <button
        type="button"
        className="pek-button pek-button--ghost"
        data-testid="requeue"
        title="Sett tilbake i køen: tatt av en økt som ikke jobber med den lenger? Neste økt hører om den"
        tabIndex={-1}
        onClick={(event) => {
          if (realPointerClick(event)) void reopenPin(pin, "queue");
        }}
      >
        Sett tilbake i køen
      </button>
    ) : null;
  /** «Fjernet de siste 14 dagene» at the bottom of the pin list (#40, board 3 B), with «Hent tilbake». */
  const removedSection = (removed: Pin[]) => (
    <section className="pek-pins__removed" data-testid="removed">
      <button
        type="button"
        className="pek-pins__removed-toggle"
        data-testid="removed-toggle"
        aria-expanded={showRemoved}
        tabIndex={-1}
        onClick={(event) => {
          if (realPointerClick(event)) setShowRemoved((open) => !open);
        }}
      >
        {showRemoved ? "▾" : "▸"} Fjernet de siste {REMOVED_DAYS} dagene ({removed.length})
      </button>
      {showRemoved && (
        <ul>
          {removed.map((pin) => (
            <li key={pin.id} data-pin-id={pin.id} className="pek-pins__row" data-testid="removed-row">
              <div className="pek-pins__line pek-pins__removed-line">
                <span className="pek-card__num">#{pin.number}</span>
                {/* Generated content, as the rest of the list: window.find() in the page does not reach it. */}
                <span className="pek-pins__comment pek-gen" data-t={pin.comment} aria-hidden="true" />
                <span className="pek-pins__meta" aria-hidden="true">
                  <span className="pek-pins__where pek-gen" data-t={removedLine(pin)} />
                </span>
                <button
                  type="button"
                  className="pek-button pek-button--sm"
                  data-testid="restore"
                  aria-label={`Hent tilbake #${pin.number}`}
                  tabIndex={-1}
                  onClick={(event) => {
                    if (realPointerClick(event)) void restorePin(pin);
                  }}
                >
                  Hent tilbake
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  /** «Endre» on a pin that is still to be done. */
  const editButton = (pin: Pin) =>
    ACTIVE_STATUSES.includes(pin.status) && editing?.id !== pin.id ? (
      <button
        type="button"
        className="pek-button pek-button--ghost pek-button--icon"
        data-testid="edit-comment"
        aria-label="Endre kommentaren"
        title="Endre kommentaren"
        tabIndex={-1}
        onClick={(event) => {
          if (realPointerClick(event)) startEditing(pin);
        }}
      >
        <PenIcon />
      </button>
    ) : null;

  // A daemon problem shows with ⌥, or when the page has dots (they may be stale): not on pages where you don't use Pek.
  // The rail stays while the daemon panel beside it is open (closed with its ×, or when contact is back).
  // The rail (#30): always in Pek-modus; else while the repo has active pins (the list is the overview), with ⌥,
  // with fixed pins to show, or something open beside it. A daemon problem shows where Pek is in use.
  const railShown =
    mode || altHeld || pinCounts.active > 0 || fixedHere > 0 || list !== null || (daemonProblem !== null && pagePins.length > 0);
  // What is under the rail, read at most twice a second: surfaceAt asks elementsFromPoint and computed styles, and
  // the rail is drawn on every scroll frame (measured 1.12).
  const railSurface = ((): Surface => {
    if (!railShown) return "dark";
    const cached = railSurfaceCache.current;
    const now = Date.now();
    if (cached && cached.edge === edge && cached.theme === theme && cached.version === domVersion && now - cached.at < 500) return cached.surface;
    const at = { right: [innerWidth - 28, innerHeight / 2], left: [28, innerHeight / 2], top: [innerWidth / 2, 28], bottom: [innerWidth / 2, innerHeight - 28] }[edge];
    const surface = surfaceAt(at[0]!, at[1]!);
    railSurfaceCache.current = { edge, theme, version: domVersion, at: now, surface };
    return surface;
  })();

  /** What is wrong with the daemon, and the one thing to do (#26), beside the rail. */
  const daemonPanel = (problem: PekErrorCode) => (
    <div className="pek-loose__list pek-daemon" data-surface={railSurface} role="status" data-testid="daemon-panel">
      <p className="pek-daemon__title">
        <OfflineIcon />
        {problem === "daemon_down" ? "Ingen kontakt med Pek" : problem === "old_daemon" ? "Daemonen er utdatert" : "Pek trenger tokenet"}
        <button
          type="button"
          className="pek-close pek-button pek-button--ghost pek-button--sm pek-button--icon"
          aria-label="Lukk"
          tabIndex={-1}
          onClick={(event) => {
            if (realPointerClick(event)) setList(null);
          }}
        >
          <CloseIcon />
        </button>
      </p>
      <p className="pek-daemon__text">
        <Rich text={ERROR_TEXT[problem]} />
      </p>
      <div className="pek-daemon__actions">
        {problem === "no_token" || problem === "bad_token" ? (
          <button
            type="button"
            className="pek-button pek-button--primary pek-button--sm"
            tabIndex={-1}
            onClick={(event) => {
              if (realPointerClick(event)) void send("openOptions", {});
            }}
          >
            Åpne innstillinger
          </button>
        ) : (
          <button
            type="button"
            className="pek-button pek-button--sm"
            tabIndex={-1}
            onClick={(event) => {
              if (!realPointerClick(event)) return;
              void send("health", {}).then((result) => {
                noteDaemon(result);
                if (result.ok) {
                  setList(null);
                  void resolveRepo(true).then((state) => {
                    if (state.repo) void refreshPins();
                  });
                }
              });
            }}
          >
            Prøv igjen
          </button>
        )}
      </div>
    </div>
  );

  /**
   * One pin in the list (#30). On this page with a dot: a click shows it there. On this page without one (no element,
   * whole page): a click opens its thread and actions here. On another page: a click goes there.
   */
  const groups = list === "pins" ? groupPins(pins, path, pinFilter) : null;
  const removedNow = list === "pins" ? removedPins(pins) : [];
  // The list's own order, for ⇧-click; a pick counts only while its pin is shown (another filter, a refresh).
  const shownOrder = groups ? [...groups.here, ...groups.elsewhere.flatMap((group) => group.pins)].map((pin) => pin.id) : [];
  const pickedShown = shownOnly(picked, shownOrder);
  const pickedPins = pickedShown
    .map((id) => pins.find((pin) => pin.id === id))
    .filter((pin): pin is Pin => pin !== undefined)
    .sort((a, b) => a.number - b.number);

  const pinRow = (pin: Pin, here: boolean) => {
    const dot = here && placedIds.current.has(pin.id);
    const wholePage = pin.target.kind === "area" && pin.target.wholePage;
    // «uten element» only for a pin that would have a dot now: a fixed pin's dot is just hidden (it opens on a click).
    // A pin for the whole page never has one, so it always opens in the list.
    const hidden = !wholePage && !shownOnPage(pin.status, showFixed);
    const several = here && !hidden && dot && (pin.moreElements?.length ?? 0) > 0 ? elementsOf(pin) : [];
    const missing = several.filter((el) => el === null).length;
    const tag = !here ? null : wholePage ? "hele siden" : missing > 0 ? `${several.length - missing} av ${several.length} her` : dot || hidden ? null : "uten element";
    const open = here && !dot && !hidden && expanded === pin.id;
    const isPicked = pickedShown.includes(pin.id);
    return (
      <li key={pin.id} data-pin-id={pin.id} className="pek-pins__row" data-open={open || undefined} data-picked={isPicked || undefined}>
        <div className="pek-pins__line">
        <button
          type="button"
          role="checkbox"
          className="pek-pins__check"
          data-testid="pin-check"
          aria-checked={isPicked}
          aria-label={`Velg #${pin.number}`}
          title={`Velg #${pin.number} (⇧-klikk for flere på rad)`}
          tabIndex={-1}
          onClick={(event) => {
            // Only a real click picks: a script on the page must not choose what is sent or removed (#31).
            if (!realPointerClick(event)) return;
            // The anchor is read now: the updater runs at render, after it has moved to this pin.
            const anchor = event.shiftKey ? pickAnchor.current : null;
            setPicked((list) => (anchor !== null ? span(shownOrder, list, anchor, pin.id) : toggle(list, pin.id)));
            pickAnchor.current = pin.id;
          }}
        >
          <CheckIcon />
        </button>
        <button
          type="button"
          className="pek-pins__main"
          data-testid="pin-row"
          tabIndex={-1}
          title={here ? (dot ? "Vis på siden" : open ? "Lukk" : "Vis tråden") : `Gå til ${pathOf(pin.page.url)}`}
          aria-label={`#${pin.number} ${pin.comment} – ${pinWhere(pin)} – ${pinStateLabel(pin)}`}
          onClick={(event) => {
            if (realPointerClick(event)) openFromList(pin, here);
          }}
        >
          <span className="pek-card__num">#{pin.number}</span>
          {/* Drawn as generated content (`.pek-gen`): window.find() in the page reaches text even in a closed shadow
              root, never generated content (review 1.12). The list shows every page's pins. */}
          <span className="pek-pins__comment pek-gen" data-t={pin.comment} aria-hidden="true" />
          <span className="pek-pins__meta" aria-hidden="true">
            <span className="pek-pins__where pek-gen" data-t={pinWhere(pin)} />
            {tag && <span className="pek-pins__tag">{tag}</span>}
            <span className="pek-state" data-status={pin.status} data-delivered={pickedUp(pin) || undefined}>
              {pinStateLabel(pin)}
            </span>
          </span>
        </button>
        </div>
        {open && (
          <div className="pek-pins__detail">
            {editing?.id === pin.id && commentEditor(pin)}
            {notFixed?.id === pin.id && notFixedField(pin)}
            {pin.statusNote && (
              <p className="pek-card__note">
                <SparkIcon />
                <span>{pin.statusNote}</span>
              </p>
            )}
            {thread(pin)}
            <div className="pek-card__actions">
              <span style={{ marginLeft: "auto" }} />
              {reviveButton(pin)}
              {editButton(pin)}
              {ACTIVE_STATUSES.includes(pin.status) && (
                <button
                  type="button"
                  className="pek-button pek-button--primary"
                  data-testid="send"
                  aria-label="Send til økt"
                  title="Send til økt"
                  tabIndex={-1}
                  onClick={(event) => {
                    if (!realPointerClick(event)) return;
                    setList(null);
                    void openPicker([pin], event.currentTarget.getBoundingClientRect());
                  }}
                >
                  <SendIcon />
                </button>
              )}
              <button
                type="button"
                className="pek-button pek-button--danger"
                data-testid="remove"
                aria-label="Fjern"
                title="Fjern: skjul pinen fra siden, hooken og list_pins"
                tabIndex={-1}
                onClick={(event) => {
                  if (realPointerClick(event)) void removePin(pin);
                }}
              >
                <TrashIcon />
              </button>
            </div>
          </div>
        )}
      </li>
    );
  };

  /** «Velg alle» over the list (2.12): every pin shown, on all pages. A label you can see, not only a box. */
  const pickEverything = () => {
    const state = coverage(pickedShown, shownOrder);
    return (
      <button
        type="button"
        role="checkbox"
        className="pek-pins__all"
        data-testid="pick-everything"
        aria-checked={state === "all" ? true : state === "some" ? "mixed" : false}
        title={state === "all" ? "Ta bort valget på alle" : "Velg alle i listen, på alle sider"}
        tabIndex={-1}
        onClick={(event) => {
          if (!realPointerClick(event)) return;
          pickAnchor.current = null;
          setPicked((list) => toggleAll(shownOnly(list, shownOrder), shownOrder));
        }}
      >
        <span className="pek-pins__check" aria-hidden="true">{state === "some" ? <span className="pek-pins__mixed" /> : <CheckIcon />}</span>
        Velg alle
        <span className="pek-pins__count">{shownOrder.length}</span>
      </button>
    );
  };

  /** «Velg alle» for one page's pins in the list: a box that is ticked, mixed or empty. */
  const pickAll = (ids: string[], label: string) => {
    const state = coverage(pickedShown, ids);
    return (
      <button
        type="button"
        role="checkbox"
        className="pek-pins__check"
        data-testid="pick-all"
        aria-checked={state === "all" ? true : state === "some" ? "mixed" : false}
        aria-label={label}
        title={label}
        tabIndex={-1}
        onClick={(event) => {
          if (realPointerClick(event)) setPicked((list) => toggleAll(list, ids));
        }}
      >
        {state === "some" ? <span className="pek-pins__mixed" /> : <CheckIcon />}
      </button>
    );
  };

  /** A page's own box only when it says something the others do not: several pins there, and other pages too. */
  const pageBox = (here: Pin[]) => here.length > 1 && here.length < shownOrder.length;

  /** What can be done with the pins picked in the list (#31). Sending takes active pins, at most 20 at a time. */
  const bulkBar = (chosen: Pin[]) => {
    const active = chosen.every((pin) => ACTIVE_STATUSES.includes(pin.status));
    const tooMany = chosen.length > LIMITS.sendMany;
    return (
      <div className="pek-pins__bulk" role="toolbar" aria-label="De valgte pinsene" data-testid="pins-bulk">
        <span className="pek-pins__bulk-n">
          {chosen.length} valgt
          {active && tooMany && <span className="pek-pins__bulk-max"> · maks {LIMITS.sendMany} om gangen</span>}
        </span>
        <button
          type="button"
          className="pek-button pek-button--ghost pek-button--sm"
          data-testid="bulk-none"
          tabIndex={-1}
          onClick={(event) => {
            if (realPointerClick(event)) setPicked([]);
          }}
        >
          Ingen
        </button>
        <span style={{ marginLeft: "auto" }} />
        {active && (
          <button
            type="button"
            className="pek-button pek-button--sm pek-button--icon"
            data-testid="bulk-attach"
            aria-label="Legg ved en referanse fra biblioteket"
            disabled={tooMany}
            title={tooMany ? `Maks ${LIMITS.sendMany} om gangen` : "Legg ved en referanse fra biblioteket på alle de valgte"}
            tabIndex={-1}
            onClick={(event) => {
              if (!realPointerClick(event)) return;
              setAttachTo(chosen.map((pin) => pin.id));
              setList(null); // the library opens where the list is
              requestPanel({ beside: true, open: true });
            }}
          >
            <LibraryIcon />
          </button>
        )}
        <button
          type="button"
          className="pek-button pek-button--danger pek-button--sm pek-button--icon"
          data-testid="bulk-remove"
          aria-label="Fjern de valgte"
          title="Fjern de valgte: skjul dem fra siden, hooken og list_pins"
          tabIndex={-1}
          onClick={(event) => {
            if (realPointerClick(event)) void removePins(chosen);
          }}
        >
          <TrashIcon />
        </button>
        {active && (
          <button
            type="button"
            className="pek-button pek-button--primary pek-button--sm"
            data-testid="bulk-send"
            disabled={tooMany}
            title={tooMany ? `Maks ${LIMITS.sendMany} om gangen` : `Send ${pinsLabel(chosen.map((pin) => pin.number))} til én økt`}
            tabIndex={-1}
            onClick={(event) => {
              if (!realPointerClick(event)) return;
              const rect = event.currentTarget.getBoundingClientRect();
              setList(null);
              void openPicker(chosen, rect);
            }}
          >
            <SendIcon /> Send
          </button>
        )}
      </div>
    );
  };

  const pinsPanel = groups && (
    <div
      className="pek-pins pek-loose__list"
      data-surface={railSurface}
      role="dialog"
      aria-label="Pins i repoet"
      data-testid="pins-panel"
    >
      <div className="pek-pins__head">
        <span className="pek-pins__title">Pins</span>
        <button
          type="button"
          className="pek-close pek-button pek-button--ghost pek-button--sm pek-button--icon"
          aria-label="Lukk"
          tabIndex={-1}
          onClick={(event) => {
            if (realPointerClick(event)) setList(null);
          }}
        >
          <CloseIcon />
        </button>
      </div>
      <div className="pek-pins__filters" role="tablist" aria-label="Vis">
        {(["active", "waiting", "fixed"] as const).map((filter) => (
          <button
            key={filter}
            type="button"
            role="tab"
            className="pek-pins__filter"
            data-filter={filter}
            aria-selected={pinFilter === filter}
            tabIndex={-1}
            onClick={(event) => {
              if (!realPointerClick(event)) return;
              setPinFilter(filter);
              setPicked([]); // a pick is for what you see
            }}
          >
            {FILTER_LABEL[filter]}
            <span className="pek-pins__count">{pinCounts[filter]}</span>
          </button>
        ))}
      </div>
      {groups.here.length === 0 && groups.elsewhere.length === 0 && (
        <p className="pek-pins__empty">{pinFilter === "active" ? "Ingen aktive pins i repoet." : pinFilter === "waiting" ? "Ingen pins venter på deg." : "Ingen fiksede pins."}</p>
      )}
      {shownOrder.length > 1 && pickEverything()}
      {groups.here.length > 0 && (
        <section className="pek-pins__page">
          <div className="pek-pins__section">
            {pageBox(groups.here) && pickAll(groups.here.map((pin) => pin.id), "Velg alle på denne siden")}
            <h3 className="pek-pins__route" data-route="here">Denne siden</h3>
          </div>
          <ul>{groups.here.map((pin) => pinRow(pin, true))}</ul>
        </section>
      )}
      {groups.elsewhere.map((group) => (
        <section key={group.route} className="pek-pins__page">
          <div className="pek-pins__section">
            {pageBox(group.pins) && pickAll(group.pins.map((pin) => pin.id), `Velg alle på ${group.route}`)}
            <h3 className="pek-pins__route pek-gen" data-route={group.route} data-t={group.route} />
          </div>
          <ul>{group.pins.map((pin) => pinRow(pin, false))}</ul>
        </section>
      ))}
      {removedNow.length > 0 && removedSection(removedNow)}
      {pickedPins.length > 0 && bulkBar(pickedPins)}
    </div>
  );


  // The pills (#39, decided 6.12): midway on the top and bottom edge, or at the end of the rail when it is on that edge.
  const besideRail = (dir: "up" | "down") => railShown && edge === (dir === "up" ? "top" : "bottom");
  const pill = (dir: "up" | "down") => {
    const side = marker[dir];
    const nearest = side.nearest ? placed.find((entry) => entry.pin.id === side.nearest) : undefined;
    if (!nearest) return null;
    const label = `${side.count} ${side.count === 1 ? "pin" : "pins"} ${dir === "up" ? "over" : "under"}. Gå til #${nearest.pin.number}`;
    return (
      <button
        key={dir}
        type="button"
        className="pek-marker"
        data-dir={dir}
        data-hot={travel === dir || undefined}
        data-testid={`marker-${dir}`}
        aria-label={label}
        title={label}
        tabIndex={-1}
        onClick={(event) => {
          if (realPointerClick(event)) showPlaced(nearest.pin.id, nearest.el);
        }}
      >
        {/* Only numbers, never a comment, and drawn as generated content like the list (review 1.12). */}
        <span className="pek-gen" data-t={`${dir === "up" ? "↑" : "↓"} ${side.count}`} aria-hidden="true" />
      </button>
    );
  };
  const downPillBelow = marker.down.count > 0 && !besideRail("down");

  return (
    <div className="pek-layer" data-theme={theme} data-rail={edge} data-marker-down={downPillBelow || undefined}>
      {hoverRect && hover && (
        <>
          {/* Keyed by element: a new element restarts the shimmer's delay. */}
          {!pickedEls.includes(hover.el) && <div key={hover.selector} className="pek-outline" data-ground={groundOf(hover.el)} style={{ top: hoverRect.top, left: hoverRect.left, width: hoverRect.width, height: hoverRect.height }} />}
          <div className="pek-label" data-surface={surfaceOf(hover.el)} style={{ top: Math.max(0, hoverRect.top - 28), left: Math.max(0, hoverRect.left) }}>
            {pickedEls.length > 0 && (extend || draft) ? `${pickedEls.includes(hover.el) ? "−" : "＋"} ` : ""}
            {hover.label}
          </div>
        </>
      )}

      {draftRect &&
        (draft?.area?.wholePage ? (
          <div className="pek-outline pek-outline--page" />
        ) : draftMarks ? (
          draftMarks.map((mark, index) => <div key={index} className="pek-highlight pek-highlight--active" style={{ top: mark.y, left: mark.x, width: mark.width, height: mark.height }} />)
        ) : draft && draft.more.length > 0 ? (
          <PickFrames kind="pin" items={itemFrames} onRemove={draft.saving ? undefined : removeItem} />
        ) : draft?.area ? (
          <div className="pek-area pek-area--active" style={{ top: draftRect.top, left: draftRect.left, width: draftRect.width, height: draftRect.height }} />
        ) : (
          <div className="pek-outline pek-outline--active" data-ground={draft ? groundOf(draft.el) : undefined} style={{ top: draftRect.top, left: draftRect.left, width: draftRect.width, height: draftRect.height }} />
        ))}

      {extend && (
        <PickFrames
          kind="pin"
          items={itemFrames}
          onRemove={
            extend.saving
              ? undefined
              : (index) => {
                  const el = pickedEls[index];
                  if (el) toggleItem(el, extendFirst);
                }
          }
        />
      )}
      {showAlike &&
        alikeEls.map((el, index) => {
          const rect = el.getBoundingClientRect();
          return <div key={index} className="pek-outline pek-outline--alike" data-testid="alike-frame" data-ground={groundOf(el)} style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} />;
        })}

      {selecting?.map((mark, index) => (
        <div key={index} className="pek-highlight pek-highlight--active" data-testid="selecting" style={{ top: mark.y, left: mark.x, width: mark.width, height: mark.height }} />
      ))}

      {marquee && (
        <div className="pek-area" style={{ top: marquee.y, left: marquee.x, width: marquee.width, height: marquee.height }}>
          <span className="pek-area__size">
            {Math.round(marquee.width)} × {Math.round(marquee.height)}
          </span>
        </div>
      )}

      {/* Found (1.12, #39): the sight closes in once on each, when the page is there. */}
      {locating.map((entry) => {
        const box = boxOf(entry);
        return (
          <div
            key={`locate-${entry.pin.id}`}
            className="pek-outline pek-outline--locate"
            data-testid="locate"
            data-pin-id={entry.pin.id}
            style={{ top: box.y, left: box.x, width: box.width, height: box.height }}
          />
        );
      })}

      {/* Several elements (#35): the dot is on the first, and the open card shows them all. */}
      {openPlaced && (openPlaced.pin.moreElements?.length ?? 0) > 0 && (
        <PickFrames
          kind="pin"
          items={elementsOf(openPlaced.pin).map((el) => (el ? { rect: el.getBoundingClientRect(), ground: groundOf(el) } : { rect: null, ground: "dark" }))}
        />
      )}
      {openPlaced && openPlaced.pin.target.kind === "area" && (
        <div className="pek-area pek-area--pin" style={{ top: openPlaced.rect.top, left: openPlaced.rect.left, width: openPlaced.rect.width, height: openPlaced.rect.height }} />
      )}

      {/* Selected text: a faint highlighter on the words, stronger while its card is open (plan §7.12). */}
      {placed.map(({ pin, rects }) =>
        rects?.map((mark, index) => (
          <div
            key={`${pin.id}-${index}`}
            className="pek-highlight"
            data-pin-id={pin.id}
            data-open={openPin === pin.id || undefined}
            style={{ top: mark.y, left: mark.x, width: mark.width, height: mark.height }}
          />
        )),
      )}

      {!besideRail("up") && pill("up")}
      {!besideRail("down") && pill("down")}

      {placed.map(({ pin, el, rect }) => (
        <button
          key={pin.id}
          type="button"
          className="pek-dot"
          data-status={pin.status}
          data-delivered={pickedUp(pin) || undefined}
          data-pin-id={pin.id}
          data-surface={surfaceOf(el)}
          title={`#${pin.number} ${pin.comment} – ${pinStateLabel(pin)}`}
          style={dotPosition(pin.target.kind === "text" ? afterText(rect) : rect, { width: document.documentElement.clientWidth || innerWidth, height: innerHeight })}
          tabIndex={-1}
          onClick={(event) => {
            if (!realPointerClick(event)) return;
            if (openPin === pin.id) return setOpenPin(null);
            // An empty draft just closes; one with text stays, under the card, until the user goes back to it.
            if (draftRef.current && !hasInput(draftRef.current)) setDraft(null);
            setOpenPin(pin.id);
            setFront("card");
          }}
        >
          {pin.number}
        </button>
      ))}

      {openPinData && openPinRect && (
        <div
          className="pek-card pek-enter"
          data-surface={surfaceOf(openPlaced?.el)}
          style={{ top: openPinRect.top + 16, left: Math.min(openPinRect.right - 10, innerWidth - SIZES.cardWidth - 12), zIndex: front === "card" ? 2 : 1 }}
          onPointerDown={() => setFront("card")}
        >
          <div className="pek-card__head">
            <span className="pek-card__num">#{openPinData.number}</span>
            <span className="pek-state" data-status={openPinData.status} data-delivered={pickedUp(openPinData) || undefined}>
              {pinStateLabel(openPinData)}
            </span>
            <button type="button" className="pek-close pek-button pek-button--ghost pek-button--sm pek-button--icon" aria-label="Lukk" tabIndex={-1} onClick={() => setOpenPin(null)}>
              <CloseIcon />
            </button>
          </div>
          {editing?.id === openPinData.id ? commentEditor(openPinData) : <p className="pek-card__comment">{openPinData.comment}</p>}
          {notFixed?.id === openPinData.id && notFixedField(openPinData)}
          {(openPinData.moreElements?.length ?? 0) > 0 && (
            <p className="pek-card__meta" data-testid="card-elements">
              <span>{elementsNote(openPinData)}</span>
            </p>
          )}
          {openPinData.statusNote && (
            <p className="pek-card__note">
              <SparkIcon />
              <span>{openPinData.statusNote}</span>
            </p>
          )}
          {thread(openPinData)}
          {openPinData.deliverTo && (
            <p className="pek-card__meta">
              <TerminalIcon />
              <span>
                {deliveryLabel(
                  openPinData.delivered,
                  sentTo[openPinData.id] ?? sessionInfo?.byId[openPinData.deliverTo]?.title,
                  !!sessionInfo,
                  sessionInfo?.byId[openPinData.deliverTo]?.status,
                )}
              </span>
            </p>
          )}
          <div className="pek-card__actions">
            {reviveButton(openPinData)}
            {editButton(openPinData)}
            {openPinData.target.kind === "element" && ACTIVE_STATUSES.includes(openPinData.status) && (
              <button
                type="button"
                className="pek-button"
                data-testid="extend"
                aria-label="Legg til flere elementer"
                title="Legg til flere elementer i denne pinen"
                tabIndex={-1}
                onClick={(event) => {
                  if (realPointerClick(event)) startExtend(openPinData);
                }}
              >
                <PlusIcon />
              </button>
            )}
            {ACTIVE_STATUSES.includes(openPinData.status) && (
              <button
                type="button"
                className="pek-button pek-button--primary"
                data-testid="send"
                aria-label="Send til økt"
                title="Send til økt"
                tabIndex={-1}
                onClick={(event) => {
                  if (realPointerClick(event)) void openPicker([openPinData], openPinRect);
                }}
              >
                <SendIcon />
              </button>
            )}
            <button
              type="button"
              className="pek-button pek-button--danger"
              data-testid="remove"
              aria-label="Fjern"
              title={openPinData.status === "fixed" ? "Fjern: skjul den fiksede pinen" : "Fjern: skjul pinen fra siden, hooken og list_pins"}
              tabIndex={-1}
              onClick={(event) => {
                if (realPointerClick(event)) void removePin(openPinData);
              }}
            >
              <TrashIcon />
            </button>

          </div>
        </div>
      )}

      {railShown && (
        <Dock
          edge={edge}
          onMove={moveRail}
          surface={railSurface}
          label="Pek"
          onHover={(inside) => (railHovered.current = inside)}
          beside={besideRail("up") ? pill("up") : besideRail("down") ? pill("down") : null}
          panel={list === "pins" ? pinsPanel : list === "daemon" && daemonProblem ? daemonPanel(daemonProblem) : null}
        >
          <button
            type="button"
            className="pek-rail__btn"
            data-kind="mode"
            data-testid="mode"
            aria-pressed={mode}
            aria-label={mode ? "Pek-modus er på: esc eller klikk for å avslutte" : `Pek-modus: pek uten å holde ⌥${shortcut ? ` (${shortcut})` : ""}`}
            title={mode ? "Pek-modus er på: esc eller klikk for å avslutte" : `Pek-modus: pek uten å holde ⌥${shortcut ? ` (${shortcut})` : ""}`}
            tabIndex={-1}
            onClick={(event) => {
              if (realPointerClick(event)) toggleMode();
            }}
          >
            <PointerIcon />
          </button>
          <button
            type="button"
            className="pek-rail__btn"
            data-kind="pins"
            data-testid="pins"
            data-waiting={pinCounts.waiting > 0 || undefined}
            aria-expanded={list === "pins"}
            aria-label={`Pins i repoet: ${pinCounts.active} aktive${pinCounts.waiting ? `, ${pinCounts.waiting} venter på deg` : ""}`}
            title={`Pins i repoet: ${pinCounts.active} aktive${pinCounts.waiting ? `, ${pinCounts.waiting} venter på deg` : ""}`}
            tabIndex={-1}
            onClick={(event) => {
              if (realPointerClick(event)) setList((v) => (v === "pins" ? null : "pins"));
            }}
          >
            <PinsIcon />
            {pinCounts.active > 0 && <span className="pek-rail__n">{pinCounts.active}</span>}
          </button>
          {freshPins.length > 0 && (
            <button
              type="button"
              className="pek-rail__btn"
              data-kind="send-fresh"
              data-testid="send-fresh"
              aria-label={`Send ${freshPins.length} nye til økt (${pinsLabel(freshPins.map((pin) => pin.number))})`}
              title={`Send ${freshPins.length} nye til økt: ${pinsLabel(freshPins.map((pin) => pin.number))}, laget her og ikke sendt ennå`}
              tabIndex={-1}
              onClick={(event) => {
                if (!realPointerClick(event)) return;
                setList(null);
                // Beside the rail, not on it: the rail across, at the button.
                const button = event.currentTarget.getBoundingClientRect();
                const rail = event.currentTarget.closest(".pek-rail")?.getBoundingClientRect() ?? button;
                const across = horizontal(edge) ? new DOMRect(button.left, rail.top, button.width, rail.height) : new DOMRect(rail.left, button.top, rail.width, button.height);
                void openPicker(freshPins, across, edge);
              }}
            >
              <SendIcon />
              <span className="pek-rail__n">{freshPins.length}</span>
            </button>
          )}
          <button
            type="button"
            className="pek-rail__btn"
            data-kind="new-page"
            data-testid="page-pin"
            aria-label="Ny pin for hele siden"
            title="Ny pin for hele siden"
            tabIndex={-1}
            onClick={(event) => {
              if (realPointerClick(event)) void startAreaDraft({ x: 0, y: 0, width: innerWidth, height: innerHeight }, true);
            }}
          >
            <PagePlusIcon />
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
              if (!realPointerClick(event)) return;
              setList(null); // the library opens where the list is
              requestPanel({ beside: true });
            }}
          >
            <LibraryIcon />
          </button>
          {fixedHere > 0 && (
            <button
              type="button"
              className="pek-rail__btn"
              data-kind="fixed"
              data-testid="toggle-fixed"
              aria-pressed={showFixed}
              aria-label={showFixed ? "Skjul fiksede pins" : `Vis ${fixedHere} fiksede pins`}
              title={showFixed ? "Skjul fiksede pins" : `Vis ${fixedHere} fiksede pins`}
              tabIndex={-1}
              onClick={(event) => {
                if (!realPointerClick(event)) return;
                // On: shown, and the page goes to them (#39). Off: hidden again, the page stays.
                if (showFixed) setShowFixed(false);
                else showFixedPins(fixedHerePins.map((pin) => pin.id));
              }}
            >
              <CheckIcon />
              <span className="pek-rail__n">{fixedHere}</span>
            </button>
          )}
          {daemonProblem && (
            <button
              type="button"
              className="pek-rail__btn"
              data-kind="daemon"
              data-testid="daemon-status"
              data-problem={daemonProblem}
              aria-expanded={list === "daemon"}
              aria-label={plainText(ERROR_TEXT[daemonProblem])}
              title={plainText(ERROR_TEXT[daemonProblem])}
              tabIndex={-1}
              onClick={(event) => {
                if (realPointerClick(event)) setList((v) => (v === "daemon" ? null : "daemon"));
              }}
            >
              <OfflineIcon />
            </button>
          )}
        </Dock>
      )}

      {/* «＋ Flere» (#35): the box gives way to a slim bar, and any click on the page adds or takes away. */}
      {draft?.adding && (
        <PickBar
          kind="pin"
          edge={edge}
          surface={surfaceAt(innerWidth / 2, innerHeight - 44)}
          title={draftTitle}
          count={pickedEls.length}
          max={LIMITS.pinElements}
          like={likeButton}
          done="Ferdig"
          doneLabel="Ferdig med å velge: skriv hva som skal gjøres"
          onDone={() => setAdding(false)}
        />
      )}
      {extend && extendPin && (
        <PickBar
          kind="pin"
          edge={edge}
          surface={surfaceAt(innerWidth / 2, innerHeight - 44)}
          title={`#${extendPin.number} · ${pickedEls.length > 1 ? elementsLabel(named) : extendPin.comment.slice(0, 60)}`}
          count={pickedEls.length}
          max={LIMITS.pinElements}
          like={likeButton}
          done="Lagre"
          doneLabel={`Lagre elementene i #${extendPin.number}`}
          onDone={() => void saveExtend(extendFirst)}
          onCancel={() => setExtend(null)}
          busy={extend.saving}
          error={extend.error ? <Rich text={ERROR_TEXT[extend.error]} /> : undefined}
        />
      )}

      {draft && !draft.adding && popoverStyle && (draft.mode === "edit" && draftRect ? (
        // Edit the text in place: same font as the element, inside our own layer (the page's DOM is untouched).
        <div
          className="pek-inline pek-enter"
          data-surface={surfaceOf(draft.el)}
          style={{ top: draftRect.top - 6, left: draftRect.left - 6, width: Math.max(draftRect.width + 12, 220), zIndex: front === "draft" ? 2 : 1 }}
          onPointerDown={() => setFront("draft")}
          role="dialog"
          aria-label="Rediger teksten"
        >
          <textarea
            ref={textareaRef}
            className="pek-inline__input"
            style={{ ...fontOf(draft.el), minHeight: draftRect.height + 4 }}
            value={draft.text}
            disabled={draft.saving}
            rows={Math.max(1, Math.round(draftRect.height / 24))}
            maxLength={LIMITS.editText}
            onChange={(event) => {
              const text = ownEdit("edit", draft.text, event);
              if (text !== null) setDraft((current) => (current ? { ...current, text } : current));
            }}
          />
          {draft.error && <ErrorLine error={draft.error} detail={draft.errorDetail} origin={location.origin} />}
          <div className="pek-keys">
            {draft.saving ? (
              writesCode ? "Skriver til koden …" : "Lagrer …"
            ) : (
              <>
                <span className="pek-keys__k" title={writesCode ? undefined : "Pek skriver ikke i koden selv (av i innstillingene): endringen blir en pin, så agenten gjør den"}>
                  <Kbd>⏎</Kbd>
                  {writesCode ? "lagre i koden" : "lag en pin av det"}
                </span>
                <span className="pek-keys__k pek-keys__end"><Kbd>esc</Kbd></span>
              </>
            )}
          </div>
        </div>
      ) : (
        <div
          className="pek-popover pek-enter"
          data-duck={duck || undefined}
          data-surface={surfaceOf(draft.el)}
          style={{ ...popoverStyle, zIndex: front === "draft" ? 2 : 1 }}
          onPointerDown={() => setFront("draft")}
          role="dialog"
          aria-label="Ny Pek-pin"
        >
          <div className="pek-popover__head">
            <div className="pek-popover__label" title={draftTitle}>{draftTitle}</div>
            {draft.editable !== null && draft.more.length === 0 && draft.motion.state === "none" && !draft.notice && !draft.text.trim() && !draft.saving && (
              <button
                type="button"
                className="pek-button pek-button--sm pek-popover__edit"
                title="Rediger teksten direkte (⌥ + dobbeltklikk)"
                tabIndex={-1}
                onClick={(event) => {
                  if (realPointerClick(event)) enterEditMode();
                }}
              >
                <PenIcon />
                tekst
              </button>
            )}
          </div>
          {draft.notice && <div className="pek-popover__notice">{draft.notice}</div>}
          <textarea
            ref={textareaRef}
            className="pek-popover__input"
            placeholder={draft.more.length > 0 ? "Hva skal gjøres med alle?" : "Hva vil du endre?"}
            value={draft.text}
            disabled={draft.saving}
            rows={3}
            maxLength={LIMITS.comment}
            onChange={(event) => {
              // A page script can set the value (and fire `input`): only the user's own edits count, and
              // React puts ours back.
              const text = ownEdit("comment", draft.text, event);
              if (text !== null) setDraft((current) => (current ? { ...current, text } : current));
            }}
          />
          {takesMore && (
            <div className="pek-more">
              {likeButton}
              <button
                type="button"
                className="pek-button pek-button--sm"
                data-testid="add-more"
                title={room > 0 ? "Legg til flere elementer i samme pin (eller hold ⇧ og klikk på dem)" : `En pin tar maks ${LIMITS.pinElements} elementer`}
                tabIndex={-1}
                onClick={(event) => {
                  if (realPointerClick(event)) setAdding(true);
                }}
              >
                {draft.more.length > 0 ? "＋ Flere / ta bort" : "＋ Flere"}
              </button>
            </div>
          )}
          {showRefs && (
            <div className="pek-refs" aria-label="Referanser">
              <div className="pek-refs__head">
                <span className="pek-refs__title">Som denne</span>
                <span className="pek-refs__hint">{draft.references.length ? `${draft.references.length} lagt ved` : "klikk for å legge ved"}</span>
              </div>
              <div className="pek-refs__strip" data-testid="refs-strip">
                {/* «alle» first (#30): at the end it was out of sight until you scrolled the row. */}
                <button
                  type="button"
                  className="pek-ref-chip pek-ref-chip--all"
                  data-testid="refs-all"
                  tabIndex={-1}
                  title="Åpne biblioteket: søk, tagger og alt du har lagret"
                  onClick={(event) => {
                    if (realPointerClick(event)) requestPanel(true);
                  }}
                >
                  <span className="pek-ref-chip__frame">
                    <LibraryIcon />
                  </span>
                  <span className="pek-ref-chip__host">alle</span>
                </button>
                {refChips.map((chip) => {
                  const attached = draft.references.some((ref) => ref.id === chip.id);
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      className="pek-ref-chip"
                      data-attached={attached}
                      tabIndex={-1}
                      title={`${chip.host}${chip.pictures ? ` · ${chip.pictures} bilder` : ""}${chip.note ? ` – ${chip.note}` : ""}${attached ? " (klikk for å ta bort)" : " (klikk for å legge ved)"}`}
                      aria-pressed={attached}
                      onClick={(event) => {
                        if (realPointerClick(event)) toggleReference(chip);
                      }}
                    >
                      <span className="pek-ref-chip__frame">
                        {chip.thumb ? <img src={chip.thumb} alt="" /> : <span className="pek-ref-chip__none">{chip.host.slice(0, 12)}</span>}
                        <span className="pek-ref-chip__mark" aria-hidden="true">{attached ? <CheckIcon /> : "+"}</span>
                      </span>
                      <span className="pek-ref-chip__host">{chip.host}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <MotionRow
            motion={draft.motion}
            canRecord={canRecord}
            shortcut={shortcut}
            saving={draft.saving}
            onRecord={() => void recordMotion()}
            onClear={() => setDraft((latest) => (latest ? { ...latest, motion: { state: "none" } } : latest))}
          />
          {draft.error && <ErrorLine error={draft.error} detail={draft.errorDetail} origin={location.origin} />}
          <div className="pek-keys">
            {draft.saving ? (
              "Lagrer …"
            ) : (
              <>
                <span className="pek-keys__k"><Kbd>⏎</Kbd>kø</span>
                <span className="pek-keys__k"><Kbd>⌘⏎</Kbd>send til økt</span>
                <span className="pek-keys__k pek-keys__end"><Kbd>esc</Kbd></span>
              </>
            )}
          </div>
        </div>
      ))}

      {picker && (
        <div
          ref={pickerElRef}
          className="pek-popover pek-picker pek-enter"
          data-surface={surfaceAt(picker.rect.left + picker.rect.width / 2, picker.rect.top + picker.rect.height / 2)}
          style={pickerStyle(picker.rect, pickerHeight(picker.sessions ? pickerOptions(picker.sessions) : null), picker.beside)}
          role="dialog"
          aria-label={`Send ${pinsLabel(picker.pins.map((pin) => pin.number))} til en Claude-økt`}
          tabIndex={-1}
        >
          <div className="pek-popover__label" data-testid="picker-label">
            Send {pinsLabel(picker.pins.map((pin) => pin.number))} til
          </div>
          {!picker.sessions ? (
            <div className="pek-keys">Finner økter …</div>
          ) : (
            <ul className="pek-picker__list" role="listbox">
              {pickerOptions(picker.sessions).map((option, index) => (
                <li
                  key={option.kind === "session" ? option.session.sessionId : "terminal"}
                  role="option"
                  aria-selected={index === picker.selected}
                  className="pek-picker__option"
                  data-kind={option.kind}
                  onClick={(event) => {
                    if (realPointerClick(event)) void sendFromPicker(index);
                  }}
                >
                  {option.kind === "session" ? (
                    <>
                      <span className="pek-picker__title">
                        <span className="pek-picker__name">{sessionTitle(option.session)}</span>
                        {index === 0 && <span className="pek-picker__tag">forslag</span>}
                      </span>
                      {sessionPrompt(option.session) && <span className="pek-picker__prompt">{sessionPrompt(option.session)}</span>}
                      <span className="pek-picker__meta">{sessionMeta(option.session, Date.now())}</span>
                    </>
                  ) : (
                    <>
                      <span className="pek-picker__title">
                        <TerminalIcon />
                        Ny økt i Terminal
                      </span>
                      <span className="pek-picker__meta">
                        tillatelser <strong data-testid="permission-mode">{PERMISSION_LABEL[picker.permissionMode]}</strong> · <Kbd>tab</Kbd> bytter
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {picker.error && <ErrorLine error={picker.error} detail={picker.errorDetail} origin={location.origin} />}
          <div className="pek-keys">
            {picker.sending ? (
              "Sender …"
            ) : (
              <>
                <span className="pek-keys__k"><Kbd>↑↓</Kbd></span>
                <span className="pek-keys__k"><Kbd>⏎</Kbd>send</span>
                <span className="pek-keys__k pek-keys__end">
                  <Kbd>esc</Kbd>
                  {picker.pins.some((pin) => pin.deliverTo) ? "uendret" : "behold i køen"}
                </span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Pek-modus (#30): a thin lime line round the window, and the mode button lit on the rail. */}
      {mode && <div className="pek-frame" data-kind="pin" data-testid="mode-frame" role="status" aria-label="Pek-modus er på: esc avslutter" />}

      <ToastView toasts={toasts} done={toastDone} surface={surfaceAt(innerWidth / 2, innerHeight - 44)} />
    </div>
  );
}
