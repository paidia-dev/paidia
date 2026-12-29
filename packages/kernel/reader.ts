/**
 * The reader's action (docs/plan.md D115, D109 row 6): what the kernel counts as the reader
 * pressing something. `by` of a call is the event that caused it, and it counts only if all hold:
 *
 * - it is a real event of this realm: its type, time stamp and keys are read with the platform's
 *   own getters, taken from real events at start-up (`startReader`), so an object that only
 *   looks like an event, a `Proxy` of one or an event from another frame's realm throws or
 *   fails the `instanceof` and is refused;
 * - it is trusted, and a `click`, a `keydown` of Enter or Space (not repeating, not composing)
 *   or Mod+Enter, or a `command` whose `source` took a trusted `click` in the same task, as it was
 *   dispatched (`onCommand`);
 * - it is younger than 5 s (the platform's transient activation is about as long);
 * - it has not been used by another line of connections (`admit.ts` keeps that).
 *
 * A capture listener on the document records each trusted press's path as it is dispatched,
 * when the elements are as the reader saw them: which control names an act (`data-pg-act`, the
 * control pressed only, `actOf`) and which registered element names the remote's host, connected,
 * visible, with the host in the text it shows (`names()`); a question's only for a press of a control
 * inside it, never of its words. A click the browser gives a control for the
 * reader's press of something else (a `<label>` or its access key, Enter in a field of the
 * control's form) names neither (`ownClick`, `pressedElsewhere`), and neither does Enter or Space
 * on a control that has the focus from such a press (`lends`). A key held down names nothing
 * either, nor the click the browser gives for it (`refusal`): its repeats, and the key that was
 * already down when the focus came to a control, until it is released (D158). Space clicks when
 * it is released, so its click is judged by its first keydown, if the focus stayed where that
 * was. An agreement is a press that began after its question was on the page. A press is as old as
 * its beginning, the pointer or the key going down, whatever else comes before the release
 * (`began`): a text that came between the two is not the one the reader pressed for.
 *
 * Nothing here runs when the module is imported (the build drops modules without side
 * effects): `startReader()` installs the listener and takes the getters. It refuses to start a
 * second kernel on the page (D135): each would have settings of its own, so one that a site set
 * through the first would not hold for what the second runs.
 */
import { PlaygroundError } from "../protocol/error.ts";
import { own } from "../protocol/freeze.ts";

/** Constants of the build (`element/constants.ts`). */
declare const __PAIDIA_BUILT__: boolean | undefined;
declare const __PAIDIA_VERSION__: string | undefined;

/** Where the kernel of a page leaves which copy of the framework it is of. */
const KERNEL = Symbol.for("paidia.kernel");

/** A copy of the framework: its version, and the directory of the npm package it is from. */
interface Copy {
  readonly version: string;
  readonly tree: string;
}

const copy = (): Copy =>
  Object.freeze({
    version: typeof __PAIDIA_VERSION__ === "undefined" ? "unbuilt" : __PAIDIA_VERSION__,
    tree:
      typeof __PAIDIA_BUILT__ === "undefined" ? "packages/" : __PAIDIA_BUILT__ ? "cdn/" : "dist/",
  });

/** How old an event may be, in ms. */
export const PRESS_MS = 5000;

/** What a control names when it is pressed. */
export type Act = "run" | "activate";

/** What the kernel took from a valid press when it was dispatched. */
export interface Press {
  /** The event (a `command`'s own, or the click behind it). */
  readonly event: object;
  /**
   * When it began: the `timeStamp` of the pointer or the key going down behind a click, else the
   * event's. `-Infinity` where that cannot be told, so it admits no foreign text (`began`).
   */
  readonly stamp: number;
  /** The acts the controls on its path name. */
  readonly acts: ReadonlySet<Act>;
  /** The explicit chord Mod+Enter: it names the run itself. */
  readonly chord: boolean;
  /** The hosts that registered, visible elements on the path named when it was pressed. */
  readonly hosts: ReadonlySet<string>;
  /** Of those, the hosts a blocking question's button named. */
  readonly asked: ReadonlySet<string>;
  /** What had the focus as it was dispatched, if anything had. */
  readonly focus?: Element | undefined;
  /** The browser made it for something else, or a held key did: it names nothing (`emptied`). */
  readonly emptied?: true;
}

type Slot = (this: unknown) => unknown;

interface Getters {
  type: Slot;
  stamp: Slot;
  key: Slot | undefined;
  repeat: Slot | undefined;
  button: Slot | undefined;
  pointer: Slot | undefined;
  pointerType: Slot | undefined;
  phase: Slot | undefined;
  prevented: Slot | undefined;
  composing: Slot | undefined;
  ctrl: Slot | undefined;
  meta: Slot | undefined;
  source: Slot | undefined;
  command: Slot | undefined;
  shown: Slot | undefined;
  active: Slot | undefined;
}

let getters: Getters | undefined;
/** The listeners are there (`hearPresses`). */
let hears = false;
/** The kernel started, and its marker is on the page (`startReader`). */
let started = false;

const accessor = (target: object | undefined, name: string): Slot | undefined => {
  if (target === undefined) return undefined;
  const get = Object.getOwnPropertyDescriptor(target, name)?.get;
  return typeof get === "function" ? (get as Slot) : undefined;
};

/** The presses the capture listener recorded, by event. */
const presses = new WeakMap<object, Press>();
/** The press behind each `command`, or why it has none, as it was dispatched (`onCommand`). */
const commands = new WeakMap<object, Press | string>();
/**
 * The most recent trusted click, until the task ends: a `command`'s `source` is looked up in it.
 * `refused`: why it names nothing (`refusal`); `forwarded`, the browser gave it to the control for
 * a press elsewhere (`pressedElsewhere`).
 */
let recentClick:
  | {
      event: object;
      press: Press;
      path: readonly Element[];
      refused: "forwarded" | "held" | undefined;
    }
  | undefined;

/**
 * The reader's own input behind what the browser does next (D157): the last trusted `pointerdown`
 * or `keydown`, with its path. A click takes it: the click the browser dispatches next, on a
 * `<label>`'s control say, has none. A key's goes when the focus moves, and all of it when the
 * window loses the focus. A click the browser makes by itself sends mouse events at most, never
 * a `pointerdown`.
 */
export interface Behind {
  /** A pointer went down; else a key. */
  readonly pointer: boolean;
  /** The key was Enter or Space, not held, on a control whose focus is the reader's (`lent`). */
  readonly press: boolean;
  /**
   * The key was held (D158): a repeat, or a key that was already down when the focus moved. It
   * presses nothing until it is released, and the click the browser gives for it names nothing.
   */
  readonly held: boolean;
  /** The event's path, its target first. */
  readonly path: readonly unknown[];
}

let behind: Behind | undefined;

/** A press that began and may still end in a click. */
interface Begun {
  /** The `timeStamp` of the pointer or the key going down. */
  readonly stamp: number;
  /** What it went down on; of a key held on, what its repeats came to also. */
  readonly path: readonly unknown[];
  /** When it came up again, or was up as good as: Enter clicks when it goes down. */
  up?: number | undefined;
}

/**
 * The presses that began (D115), by what went down: a pointer (its id), the mouse's main button
 * (`"mouse"`: while another button is down, it sends a `mousedown` and no `pointerdown`), Enter and
 * Space. One ends with its click, with its `pointercancel`, and once it is up when the next pointer
 * goes down. Nothing else ends it, unlike `behind`: a key, a second finger or the window losing the
 * focus before the release makes a press no younger.
 */
const begun = new Map<unknown, Begun>();

/**
 * Whether a pointer made a click, else a key, an access key or an assistive tool, whose click has the
 * `pointerId` -1. Undefined in a browser whose clicks are no `PointerEvent`, where the getter throws.
 */
function byPointer(click: Event, g: Getters): boolean | undefined {
  try {
    return g.pointer && Reflect.apply(g.pointer, click, []) !== -1;
  } catch {
    return undefined;
  }
}

/**
 * When the press began that a click at `stamp` on `target` ends: with the oldest that went down on
 * it. Not to be told (`-Infinity`) for a `pointed` click (`byPointer`) if no pointer went down on the
 * target and one went down elsewhere, whose click is still to come: a tap is clicked where the finger
 * lifts, on what has moved there. Else nothing went down for it (a button's access key, an assistive
 * tool's activation): it is a press by itself.
 */
function began(target: unknown, stamp: number, pointed: boolean | undefined): number {
  let first = stamp;
  let last = Number.NEGATIVE_INFINITY;
  let key = false;
  let elsewhere = false;
  for (const [by, press] of begun) {
    // The click of one that is long up would have come.
    if (press.up !== undefined && stamp - press.up >= PRESS_MS) begun.delete(by);
    else if (press.path.includes(target)) {
      first = Math.min(first, press.stamp);
      if (press.up !== undefined && press.up >= last) {
        last = press.up;
        key = isPressKey(by);
      }
    } else if (typeof by === "number")
      elsewhere ||= press.up !== undefined || stamp - press.stamp < PRESS_MS;
  }
  // Nothing that went down on the target came up and made the click.
  if (last < 0) return elsewhere && pointed !== false ? last : first;
  // What came up last did. A key's click leaves the pointers': a tap's may still come.
  for (const [by, press] of begun)
    if (press.up !== undefined && isPressKey(by) === key && press.path.includes(target))
      begun.delete(by);
  return first;
}

/**
 * The element whose focus is not the reader's (D157): the browser put it there for the reader's
 * press of something else, or for the page's address (`lends`). Enter and Space on it are no
 * press, and a click with no press of its own names nothing there, until a pointer goes down on
 * it or the reader's own key brings the focus.
 */
let lent: Element | undefined;

/**
 * Enter and Space as they are down now (a trusted `keydown` that no `keyup` has released yet),
 * each with the element it went down on.
 */
const down = new Map<string, Element | undefined>();
/**
 * Of those, the keys that were down when the focus moved: they press nothing until released. A
 * key's later keydown on another element marks it too, as a `focusin` does: inside one shadow
 * root the document sees none (its path stops where its target and `relatedTarget` meet).
 */
const stale = new Set<string>();
/**
 * Space as its first keydown left it, until it is released: the browser clicks for Space at its
 * `keyup`, after any repeats, and that click is judged by the press that began it (D158).
 */
let space: Behind | undefined;

/**
 * When the reader last did something: a pointer or a key went down, or the window lost the focus, to a frame or
 * another window. A key held down and a modifier alone are nothing new.
 */
let latest = Number.NEGATIVE_INFINITY;
const MODIFIER = /^(?:Shift|Control|Alt|AltGraph|Meta|CapsLock)$/;

/**
 * The Tab that went down in this task: the browser moves the focus for it once its listeners are done
 * (`turnsTo`). `moved` is the first `focusin` after it: a script may answer that one with a focus of its own.
 */
let tab: { readonly event: Event; moved?: Event } | undefined;

/** Enter and Space press the control that has the focus. */
const isPressKey = (key: unknown): boolean => key === "Enter" || key === " " || key === "Spacebar";
const isSpace = (key: unknown): boolean => key === " " || key === "Spacebar";

/** A press that names nothing: no act, no host, no question, no Mod+Enter (D158). */
export const emptied = (press: Press): Press => ({
  ...press,
  acts: new Set(),
  chord: false,
  hosts: new Set(),
  asked: new Set(),
  emptied: true,
});

/**
 * Whether a trusted click has the reader's press of its target behind it: a pointer went down on
 * it, or Enter or Space, since the last click.
 */
export const ownClick = (before: Behind | undefined, target: unknown): boolean =>
  before !== undefined && (before.pointer || before.press) && before.path.includes(target);

/**
 * Why a trusted click names nothing of what is on its path (no act, no host, no question), or
 * `undefined` when it names what is there. `forwarded`: it has no press of its own (`ownClick`)
 * and the browser gave it for a press elsewhere (`pressedElsewhere`) or onto a focus that is not
 * the reader's (`lentTo`). `held`: the key behind it was held (D158), whatever the target; that
 * it is a plain button does not make it count, as a click with no input behind it would.
 */
export function refusal(
  before: Behind | undefined,
  target: Element | undefined,
  lentTo: Element | undefined,
): "forwarded" | "held" | undefined {
  if (!ownClick(before, target) && (pressedElsewhere(target, before) || target === lentTo))
    return "forwarded";
  return before?.held === true ? "held" : undefined;
}

/**
 * Whether the browser clicks `target` for the reader's press of something else: a `<label>` labels
 * it (a click on the label, the label's access key), it submits its form and the key before was
 * in another field of that form (the browser clicks a form's button inside the handling of Enter
 * in a field, and at no other time), or it is no control at all. The label, the field and their
 * `for` and `form` may be content's, and the browser makes the click trusted, so a click with no
 * press of its own (`ownClick`) on such a target names no act and no host. A control's own
 * `accesskey` and an assistive tool's activation also come with no press: they count on a control
 * that nothing else presses. A labelled button stays refused for them: the label, which may be
 * content's, is the name an assistive tool reads for it.
 */
export function pressedElsewhere(target: Element | undefined, before: Behind | undefined): boolean {
  if (target?.localName === "paidia-control") return false;
  if (target?.localName !== "button") return true;
  const { labels, form, type } = target as HTMLButtonElement;
  if (labels?.length !== 0) return true;
  const field = before?.pointer === false ? before.path[0] : undefined;
  return (
    form != null &&
    type === "submit" &&
    field !== target &&
    (field as { form?: unknown } | undefined)?.form === form
  );
}

/**
 * Whether the focus that `target` gets is not the reader's (`lent`). It is theirs when a pointer
 * went down on the target or a key came before (Tab, an arrow, an access key, whose click is
 * judged by itself). Else it is lent when the target had a lent focus already (the window coming
 * back), when it is the page's `:target` (a link to its id, the page's address), and when the
 * browser gave it a click in this task (`forwarded`: a `<label>`, where the click comes first).
 * Any other focus with no input before it is a script's or an assistive tool's, and counts.
 * `startReader` lends a focus that was there before it by the same two signs.
 */
export function lends(
  target: unknown,
  before: Behind | undefined,
  forwarded: boolean,
  isTarget: boolean,
  had: boolean,
): boolean {
  if (before !== undefined && (!before.pointer || before.path.includes(target))) return false;
  return had || isTarget || forwarded;
}

/** Elements that name the remote's host, with the host each names (`names()`) and whether it is the question's button. */
const naming = new Map<Element, { host: string; question: boolean }>();

/**
 * Whether the reader can read `host` in `element`: in the text it shows (`innerText`), without what a
 * rule hides or a slot's content replaces, and in any case, as `text-transform` changes that.
 */
function names(element: Element, host: string): boolean {
  try {
    const shown = getters?.shown && Reflect.apply(getters.shown, element, []);
    return typeof shown === "string" && shown.toLowerCase().includes(host.toLowerCase());
  } catch {
    // Not an HTML element: it has no `innerText`.
    return false;
  }
}

/** Registers an element that names `host`; the function returned unregisters it. */
export function nameHost(element: Element, host: string, question = false): () => void {
  const entry = { host, question };
  naming.set(element, entry);
  return () => {
    if (naming.get(element) === entry) naming.delete(element);
  };
}

/**
 * Whether a real event is trusted. `isTrusted` is an unforgeable own accessor of each event, so
 * its getter is read from the event itself, after `type` (a platform getter, which throws for
 * anything that is not a real event) has proved it is one; a getter that is not the platform's
 * (configurable) is refused.
 */
function trusted(event: Event): boolean {
  const d = Object.getOwnPropertyDescriptor(event, "isTrusted");
  if (d?.configurable !== false || typeof d.get !== "function") return false;
  return Reflect.apply(d.get, event, []) === true;
}

const isElement = (node: unknown): node is Element =>
  typeof Element !== "undefined" && node instanceof Element;

/** A control a press can be of: a button, or a `<paidia-control>`, which names its act itself. */
const isControl = (el: Element): boolean =>
  el.localName === "button" || el.localName === "paidia-control";

/**
 * What a press inside it belongs to, not to a control around it: a field, a link, the editor, a
 * playground or an output.
 */
const isBoundary = (el: Element): boolean =>
  /^(?:a|input|select|textarea|summary|paidia-playground|paidia-output)$/.test(el.localName) ||
  el.hasAttribute("contenteditable");

/**
 * The act of the control pressed (D115, D157): the first button or `<paidia-control>` on the
 * path, when no field, editor or playground comes before it; a button's own `data-pg-act`, else
 * that of the `<paidia-control>` it is drawn in, when that is the next control on the path. An
 * element around the control, or around a playground, names nothing: content that wraps a
 * playground in `data-pg-act` makes no key or click inside it the reader's act.
 */
export function actOf(path: readonly Element[]): Act | undefined {
  const named = (el: Element): Act | undefined => {
    const act = el.getAttribute("data-pg-act");
    return act === "run" || act === "activate" ? act : undefined;
  };
  const at = path.findIndex((el) => isControl(el) || isBoundary(el));
  const pressed = path[at];
  if (pressed === undefined || !isControl(pressed)) return undefined;
  const own = named(pressed);
  if (own !== undefined || pressed.localName === "paidia-control") return own;
  const next = path.slice(at + 1).find((el) => isControl(el) || isBoundary(el));
  return next?.localName === "paidia-control" ? named(next) : undefined;
}

/** The act the path names and the hosts it passed through, as the elements are now, of a press that began at `stamp`. */
function record(
  event: Event,
  type: string,
  path: readonly Element[],
  stamp: number,
): Press | undefined {
  const g = getters;
  if (!g) return undefined;
  const acts = new Set<Act>();
  const act = actOf(path);
  if (act !== undefined) acts.add(act);
  const hosts = new Set<string>();
  const asked = new Set<string>();
  // The control pressed, as `actOf` finds it: a question names its host only for a press of a
  // control inside it (its agreeing button), never one of its words (D158).
  const at = path.findIndex((el) => isControl(el) || isBoundary(el));
  const control = path[at] !== undefined && isControl(path[at]) ? at : -1;
  for (const [i, el] of path.entries()) {
    const named = naming.get(el);
    if (
      named !== undefined &&
      (!named.question || (control !== -1 && control < i)) &&
      el.isConnected &&
      el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false &&
      names(el, named.host)
    ) {
      hosts.add(named.host);
      if (named.question) asked.add(named.host);
    }
  }
  const key = type === "keydown" && g.key ? (Reflect.apply(g.key, event, []) as string) : "";
  const ctrl = type === "keydown" && g.ctrl ? (Reflect.apply(g.ctrl, event, []) as boolean) : false;
  const meta = type === "keydown" && g.meta ? (Reflect.apply(g.meta, event, []) as boolean) : false;
  return {
    event,
    stamp,
    acts,
    chord: key === "Enter" && (ctrl || meta),
    hosts,
    asked,
    focus: focusNow(),
  };
}

/** The element that has the focus, inside the shadow roots it is in; none if it is the page's body. */
function focusNow(): Element | undefined {
  // By the getter: an `<iframe name="activeElement">` of the page's content takes the place of the property.
  let at = getters?.active && (Reflect.apply(getters.active, document, []) as Element | null);
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return !at || at === document.body || at === document.documentElement ? undefined : at;
}

function onDispatch(event: Event): void {
  const g = getters;
  if (!g) return;
  try {
    const type = Reflect.apply(g.type, event, []) as string;
    if (!trusted(event)) return;
    // A click takes the input behind it and a key replaces it, whatever fails below.
    const before = behind;
    if (type !== "focusin") behind = undefined;
    const path = event.composedPath().filter(isElement);
    const target = path[0];
    const stamp = Reflect.apply(g.stamp, event, []) as number;
    if (type === "pointerdown") {
      latest = stamp;
      behind = { pointer: true, press: false, held: false, path };
      if (lent !== undefined && path.includes(lent)) lent = undefined;
      return;
    }
    if (type === "focusin") {
      if (tab) tab.moved ??= event;
      // The key that brought the focus is behind no click on what has it now.
      if (before?.pointer === false) behind = undefined;
      // A key down now was pressed on what had the focus: here it presses nothing until released.
      for (const key of down.keys()) stale.add(key);
      space = undefined;
      const given = recentClick?.refused === "forwarded" && recentClick.path[0] === target;
      lent =
        target !== undefined &&
        lends(target, before, given, target.matches(":target"), target === lent)
          ? target
          : undefined;
      return;
    }
    if (type === "keydown") {
      const key = g.key ? (Reflect.apply(g.key, event, []) as string) : "";
      const repeat = g.repeat ? Reflect.apply(g.repeat, event, []) === true : false;
      if (!repeat && !down.has(key) && !MODIFIER.test(key)) latest = stamp;
      if (key === "Tab") {
        tab = { event };
        setTimeout(() => {
          if (tab?.event === event) tab = undefined;
        }, 0);
      }
    }
    const since = type === "click" ? began(target, stamp, byPointer(event, g)) : stamp;
    const recorded = record(event, type, path, since);
    if (!recorded) return;
    const onLent = lent !== undefined && path.includes(lent);
    let held = false;
    if (type === "keydown") {
      const key = g.key ? (Reflect.apply(g.key, event, []) as string) : "";
      const repeat = g.repeat ? Reflect.apply(g.repeat, event, []) === true : false;
      if (down.has(key) && down.get(key) !== target) stale.add(key);
      held = isPressKey(key) && (repeat || stale.has(key));
      if (isPressKey(key) && !down.has(key)) down.set(key, target);
      behind = { pointer: false, press: isPressKey(key) && !onLent && !held, held, path };
      if (isPressKey(key)) {
        const first = repeat ? begun.get(key) : undefined;
        const on = first?.path ?? [];
        begun.set(key, {
          stamp: first?.stamp ?? stamp,
          path: on.includes(target) ? on : [...on, ...path],
          up: isSpace(key) ? undefined : stamp,
        });
      }
      if (isSpace(key) && !held) space = behind;
    }
    // What the browser gave the target names nothing, nor the click a held key gives, and neither
    // does a key on a lent focus or a held key.
    const refused = type === "click" ? refusal(before, target, lent) : undefined;
    if (refused === "forwarded" && target?.matches(":focus")) lent = target;
    const press: Press =
      refused !== undefined || (type === "keydown" && (onLent || held))
        ? emptied(recorded)
        : recorded;
    presses.set(event, press);
    if (type === "click") {
      recentClick = { event, press, path, refused };
      setTimeout(() => {
        if (recentClick?.event === event) recentClick = undefined;
      }, 0);
    }
  } catch {
    // Not a real event: nothing is recorded.
  }
}

/**
 * The pointers and the mouse's main button, down and up (`begun`). The other buttons press nothing,
 * and neither do the mouse events that a browser sends for a tap: they come once the finger is up,
 * where it lifted, and the tap began when it went down.
 */
function onPointer(event: Event): void {
  const g = getters;
  if (!g) return;
  try {
    const type = Reflect.apply(g.type, event, []) as string;
    if (!trusted(event)) return;
    const stamp = Reflect.apply(g.stamp, event, []) as number;
    const mouse = type === "mousedown" || type === "mouseup";
    const by = mouse ? "mouse" : g.pointer ? Reflect.apply(g.pointer, event, []) : 0;
    const main = !g.button || Reflect.apply(g.button, event, []) === 0;
    const press = begun.get(by);
    if (type === "pointercancel") begun.delete(by);
    else if (type === "pointerup" || type === "mouseup") {
      if (press && (main || !mouse)) press.up = stamp;
    } else {
      let tap = false;
      for (const [other, { up }] of begun)
        if (up !== undefined) {
          if (!mouse) begun.delete(other);
          else if (typeof other === "number") tap = true;
        }
      if (main && !tap) begun.set(by, { stamp, path: event.composedPath() });
    }
  } catch {
    // Not a real event: nothing began.
  }
}

/**
 * A key released: it may press again (`stale`). The browser clicks for Space now, where one of its
 * keydowns was, whatever key came between: that click is judged by the first keydown if that was
 * here and the focus has not moved since, and by a held key otherwise.
 */
function onKeyup(event: Event): void {
  const g = getters;
  if (!g?.key) return;
  try {
    if (!trusted(event)) return;
    const key = Reflect.apply(g.key, event, []) as string;
    const target = event.composedPath().find(isElement);
    // In a text Space clicks nothing: a pointer that went down since keeps what is behind its click.
    const clicks = target?.localName === "button" || behind?.pointer !== true;
    const press = begun.get(key);
    const here = isSpace(key) && press?.path.includes(target);
    if (clicks && here) {
      const own = space !== undefined && !stale.has(key) && space.path[0] === target;
      behind = own ? space : { pointer: false, press: false, held: true, path: [target] };
    }
    if (isSpace(key)) space = undefined;
    // Enter clicked when it went down, and Space clicks nothing elsewhere.
    if (here && press) press.up = Reflect.apply(g.stamp, event, []) as number;
    else begun.delete(key);
    down.delete(key);
    stale.delete(key);
  } catch {
    // Not a real event.
  }
}

/**
 * The window lost the focus: its own `blur`, not an element's passing through it. The keys
 * released elsewhere send no `keyup` here, so all count as released, and none clicks anything.
 */
function onBlur(event: Event): void {
  if (event.target !== globalThis) return;
  latest = Math.max(latest, event.timeStamp);
  behind = undefined;
  space = undefined;
  for (const key of down.keys()) begun.delete(key);
  down.clear();
  stale.clear();
}

/**
 * A command is judged as it is dispatched, while its click is this task's, and the verdict stays
 * the event's: what acts on it may still have to load (a playground below the fold, Copy). The
 * command names the act: a site's own button with `command="--run"` needs no attribute.
 */
function onCommand(event: Event): void {
  const g = getters;
  if (!g) return;
  try {
    // The event's own type, not a script's word for it: the getter throws for any other object.
    if (Reflect.apply(g.type, event, []) !== "command" || !trusted(event)) return;
    const source = g.source ? Reflect.apply(g.source, event, []) : undefined;
    const click = recentClick;
    if (!click || !isElement(source) || !click.path.includes(source)) {
      commands.set(event, "a command not from a trusted click in its task");
      return;
    }
    const name = g.command ? Reflect.apply(g.command, event, []) : undefined;
    // A click a label forwarded, or a held key gave, names no act, through a command neither.
    commands.set(
      event,
      name === "--run" && click.refused === undefined
        ? { ...click.press, event, acts: new Set([...click.press.acts, "run" as const]) }
        : click.press,
    );
  } catch {
    // Not a real event: it has no press.
  }
}

/**
 * Starts this copy's kernel for the page, once: it hears the reader's presses (`hearPresses`) and leaves its
 * marker. Called by `configure` and `open`, and by an element that keeps a press from before its code is
 * there (D110). Throws `two-copies` if another copy's kernel started on this page.
 *
 * Nothing on `Object.prototype` changes or stops the start: the marker's descriptor and the
 * listeners' options inherit nothing. The marker comes last, so a start that failed can be tried again.
 */
export function startReader(): void {
  if (started || typeof document === "undefined") return;
  const first = (globalThis as { [KERNEL]?: Copy })[KERNEL];
  const mine = copy();
  if (first !== undefined)
    throw new PlaygroundError(
      "two-copies",
      `Paidia ${first.version} from ${first.tree} runs on this page, and a second copy (${mine.version} from ${mine.tree}) does not start. Load it once: in one bundle, or by script tags from one address, not both`,
    );
  hearPresses();
  Object.defineProperty(
    globalThis,
    KERNEL,
    own({ value: mine, writable: false, enumerable: false, configurable: false }),
  );
  started = true;
}

/**
 * Installs the capture listener and takes the platform's getters, once, before a page's own scripts can have
 * changed the prototypes in a way that outlives the first use (a site that does so first is the site's own
 * script, D109 row 6). It is enough for `isReaderPress`, so stored items call it on a page with no playground: they
 * have a file to save or a sound, and run nothing. It leaves no marker, so another copy may still start.
 * After a failure it can be tried again: a listener that is there already is not added twice.
 */
export function hearPresses(): void {
  if (hears || typeof document === "undefined") return;
  const key = typeof KeyboardEvent === "undefined" ? undefined : KeyboardEvent.prototype;
  const mouse = typeof MouseEvent === "undefined" ? undefined : MouseEvent.prototype;
  const pointer = typeof PointerEvent === "undefined" ? undefined : PointerEvent.prototype;
  const command =
    typeof (globalThis as { CommandEvent?: { prototype: object } }).CommandEvent === "undefined"
      ? undefined
      : (globalThis as unknown as { CommandEvent: { prototype: object } }).CommandEvent.prototype;
  getters = {
    type: accessor(Event.prototype, "type") ?? (() => ""),
    stamp: accessor(Event.prototype, "timeStamp") ?? (() => 0),
    key: accessor(key, "key"),
    repeat: accessor(key, "repeat"),
    button: accessor(mouse, "button"),
    pointer: accessor(pointer, "pointerId"),
    pointerType: accessor(pointer, "pointerType"),
    phase: accessor(Event.prototype, "eventPhase"),
    prevented: accessor(Event.prototype, "defaultPrevented"),
    composing: accessor(key, "isComposing"),
    ctrl: accessor(key, "ctrlKey"),
    meta: accessor(key, "metaKey"),
    source: accessor(command, "source"),
    command: accessor(command, "command"),
    shown: accessor(
      typeof HTMLElement === "undefined" ? undefined : HTMLElement.prototype,
      "innerText",
    ),
    active: accessor(
      typeof Document === "undefined" ? undefined : Document.prototype,
      "activeElement",
    ),
  };
  // A focus from before these listeners is lent if it can be: the page's address or a click on
  // a `<label>` may have given it.
  const { active } = getters;
  const focused = active && Reflect.apply(active, document, []);
  if (
    isElement(focused) &&
    (focused.matches(":target") || (focused as Partial<HTMLButtonElement>).labels?.length)
  )
    lent = focused;
  for (const type of ["click", "keydown", "pointerdown", "focusin"] as const)
    document.addEventListener(type, onDispatch, own({ capture: true }));
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "pointercancel"])
    document.addEventListener(type, onPointer, own({ capture: true }));
  document.addEventListener("keyup", onKeyup, own({ capture: true }));
  addEventListener("blur", onBlur, own({ capture: true }));
  document.addEventListener("command", onCommand, own({ capture: true }));
  hears = true;
}

/**
 * Whether `by` is the reader's press (D115, D153): what `inspect` takes for one, without the
 * use-once rule, which admission alone keeps (`admit.ts`). For the controls that act on the page and
 * admit nothing; `@paidia/core/controls` exports it.
 */
export function isReaderPress(by: unknown): boolean {
  return typeof inspect(by) !== "string";
}

/** When the reader's press behind `by` began (`Press.stamp`); undefined where `by` is none. */
export function pressBegan(by: unknown): number | undefined {
  const press = inspect(by);
  return typeof press === "string" ? undefined : press.stamp;
}

/**
 * Whether the reader went on since the press behind `by`: they pressed a pointer or a key, left the page, or the focus
 * is on something that neither had it at that press nor is `near`. An assistive tool moves the focus with no pointer and
 * no key. What comes late by that press, a question say, then takes no focus from where they are. However old the press is;
 * `true` where `by` is none.
 */
export function wentOn(by: unknown, near: (focus: Element) => boolean): boolean {
  const event = eventOf(by);
  const press = event && (presses.get(event) ?? commands.get(event));
  if (typeof press !== "object" || latest > press.stamp) return true;
  const focus = focusNow();
  return focus !== undefined && focus !== press.focus && !near(focus);
}

/** Whether the browser gave the focus `event` for the reader's Tab, and no script did. */
function byTab(event: Event, g: Getters): boolean {
  if (!tab || !g.phase || !g.prevented) return false;
  tab.moved ??= event;
  return (
    tab.moved === event &&
    // Its listeners are done, and none kept the browser from it.
    Reflect.apply(g.phase, tab.event, []) === 0 &&
    Reflect.apply(g.prevented, tab.event, []) === false
  );
}

/**
 * Whether `by`, an event in an editor, is the reader turning to it (D249): a click, the mouse or a key of
 * theirs going down there, or the focus that their Tab brings. Not a finger that goes down, which may
 * scroll past; a key held down since before; a modifier alone; a click that a `<label>` of the editor's field
 * forwards; or a focus that a script gives.
 */
export function turnsTo(by: unknown, now = performance.now()): boolean {
  const g = getters;
  const event = eventOf(by);
  if (!g || !event) return false;
  try {
    const type = Reflect.apply(g.type, event, []) as string;
    if (!trusted(event)) return false;
    const stamp = Reflect.apply(g.stamp, event, []) as number;
    if (typeof stamp !== "number" || now - stamp >= PRESS_MS) return false;
    if (type === "click") {
      const [on] = event.composedPath() as Partial<HTMLTextAreaElement>[];
      return !(presses.get(event)?.emptied && on?.labels?.length);
    }
    if (type === "pointerdown")
      return g.pointerType !== undefined && Reflect.apply(g.pointerType, event, []) === "mouse";
    if (type === "focusin") return byTab(event, g);
    if (type !== "keydown" || !g.key || !g.repeat) return false;
    const key = Reflect.apply(g.key, event, []) as string;
    return Reflect.apply(g.repeat, event, []) === false && !MODIFIER.test(key);
  } catch {
    // Not a real event.
    return false;
  }
}

/** `by` as an event: a framework's synthetic event is read through its `nativeEvent`. */
export function eventOf(by: unknown): Event | undefined {
  if (typeof Event === "undefined") return undefined;
  let candidate: unknown = by;
  if (typeof candidate === "object" && candidate !== null && !(candidate instanceof Event)) {
    try {
      candidate = (candidate as { nativeEvent?: unknown }).nativeEvent;
    } catch {
      return undefined;
    }
  }
  return candidate instanceof Event ? candidate : undefined;
}

/**
 * The press behind `by`, or why it is not one. `now` is `performance.now()` (a test passes its
 * own). The use-once rule is the caller's (`admit.ts`).
 */
export function inspect(by: unknown, now = performance.now()): Press | string {
  const g = getters;
  if (!g) return "the reader's action is not started";
  const event = eventOf(by);
  if (!event) return "not an event";
  try {
    const type = Reflect.apply(g.type, event, []) as string;
    if (!trusted(event)) return "not a trusted event";
    const stamp = Reflect.apply(g.stamp, event, []) as number;
    if (typeof stamp !== "number" || now - stamp >= PRESS_MS || now - stamp < -1)
      return "older than 5 s";
    const press = presses.get(event);
    if (type === "command")
      return commands.get(event) ?? "a command the page's listener did not see";
    if (type === "click") {
      if (!press) return "a click the page's listener did not see";
    } else if (type === "keydown") {
      if (!press) return "a key the page's listener did not see";
      if (g.repeat && Reflect.apply(g.repeat, event, [])) return "a repeating key";
      if (g.composing && Reflect.apply(g.composing, event, [])) return "a key during composition";
      const key = type === "keydown" && g.key ? (Reflect.apply(g.key, event, []) as string) : "";
      if (!isPressKey(key)) return "a key that does not press";
      if (key !== "Enter" && !press.acts.size) return "a key on no control";
    } else return `a ${type} event does not press`;
    return press;
  } catch {
    return "not a real event of this realm";
  }
}
