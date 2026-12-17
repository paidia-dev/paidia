/**
 * The reader's action (docs/plan.md D115, D109 row 6): what the kernel counts as the reader
 * pressing something. `by` of a call is the event that caused it, and it counts only if all hold:
 *
 * - it is a real event of this realm: its type, time stamp and keys are read with the platform's
 *   own getters, taken from real events at start-up (`startReader`), so an object that only
 *   looks like an event, a `Proxy` of one or an event from another frame's realm throws or
 *   fails the `instanceof` and is refused;
 * - it is trusted, and a `click`, a `keydown` of Enter or Space (not repeating, not composing)
 *   or Mod+Enter, or a `command` whose `source` took a trusted `click` in the same task;
 * - it is younger than 5 s (the platform's transient activation is about as long);
 * - it has not been used by another line of connections (`admit.ts` keeps that).
 *
 * A capture listener on the document records each trusted press's path as it is dispatched,
 * when the elements are as the reader saw them: which control names an act (`data-pg-act`) and
 * which registered element names the remote's host, connected, visible, with the host in its text
 * (`names()`).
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
  /** `event.timeStamp`. */
  readonly stamp: number;
  /** The acts the controls on its path name. */
  readonly acts: ReadonlySet<Act>;
  /** The explicit chord Mod+Enter: it names the run itself. */
  readonly chord: boolean;
  /** The hosts that registered, visible elements on the path named when it was pressed. */
  readonly hosts: ReadonlySet<string>;
  /** Of those, the hosts a blocking question's button named. */
  readonly asked: ReadonlySet<string>;
}

type Slot = (this: unknown) => unknown;

interface Getters {
  type: Slot;
  stamp: Slot;
  key: Slot | undefined;
  repeat: Slot | undefined;
  composing: Slot | undefined;
  ctrl: Slot | undefined;
  meta: Slot | undefined;
  source: Slot | undefined;
  command: Slot | undefined;
}

let getters: Getters | undefined;
let started = false;

const accessor = (target: object | undefined, name: string): Slot | undefined => {
  if (target === undefined) return undefined;
  const get = Object.getOwnPropertyDescriptor(target, name)?.get;
  return typeof get === "function" ? (get as Slot) : undefined;
};

/** The presses the capture listener recorded, by event. */
const presses = new WeakMap<object, Press>();
/** The `command` events that were the reader's when they were dispatched (`isReaderPress`). */
const commands = new WeakSet<object>();
/** The most recent trusted click, until the task ends: a `command`'s `source` is looked up in it. */
let recentClick: { event: object; press: Press; path: readonly Element[] } | undefined;

/** Elements that name the remote's host, with the host each names (`names()`) and whether it is the question's button. */
const naming = new Map<Element, { host: string; question: boolean }>();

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

/** The acts the path names and the hosts it passed through, as the elements are now. */
function record(event: Event, type: string, path: readonly Element[]): Press | undefined {
  const g = getters;
  if (!g) return undefined;
  const acts = new Set<Act>();
  const hosts = new Set<string>();
  const asked = new Set<string>();
  for (const el of path) {
    const act = el.getAttribute("data-pg-act");
    if (act === "run" || act === "activate") acts.add(act);
    const named = naming.get(el);
    if (
      named !== undefined &&
      el.isConnected &&
      el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false &&
      (el.textContent ?? "").includes(named.host)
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
    stamp: Reflect.apply(g.stamp, event, []) as number,
    acts,
    chord: key === "Enter" && (ctrl || meta),
    hosts,
    asked,
  };
}

function onDispatch(event: Event): void {
  const g = getters;
  if (!g) return;
  try {
    const type = Reflect.apply(g.type, event, []) as string;
    if (!trusted(event)) return;
    const path = event.composedPath().filter(isElement);
    const press = record(event, type, path);
    if (!press) return;
    presses.set(event, press);
    if (type === "click") {
      recentClick = { event, press, path };
      setTimeout(() => {
        if (recentClick?.event === event) recentClick = undefined;
      }, 0);
    }
  } catch {
    // Not a real event: nothing is recorded.
  }
}

/**
 * A command is judged as it is dispatched, while its click is this task's: a control that loads
 * before it acts (Copy, Download) asks later.
 */
function onCommand(event: Event): void {
  if (typeof inspect(event) !== "string") commands.add(event);
}

/**
 * Installs the capture listener and takes the platform's getters, once. Called by `configure`
 * and `open`, before a page's own scripts can have changed the prototypes in a way that outlives
 * the first use (a site that does so first is the site's own script, D109 row 6). Throws
 * `two-copies` if another copy's kernel started on this page.
 *
 * Nothing on `Object.prototype` changes or stops the start: the marker's descriptor and the
 * listeners' options inherit nothing. The marker comes last, so a start that failed
 * can be tried again: a listener that is there already is not added twice.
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
  const key = typeof KeyboardEvent === "undefined" ? undefined : KeyboardEvent.prototype;
  const command =
    typeof (globalThis as { CommandEvent?: { prototype: object } }).CommandEvent === "undefined"
      ? undefined
      : (globalThis as unknown as { CommandEvent: { prototype: object } }).CommandEvent.prototype;
  getters = {
    type: accessor(Event.prototype, "type") ?? (() => ""),
    stamp: accessor(Event.prototype, "timeStamp") ?? (() => 0),
    key: accessor(key, "key"),
    repeat: accessor(key, "repeat"),
    composing: accessor(key, "isComposing"),
    ctrl: accessor(key, "ctrlKey"),
    meta: accessor(key, "metaKey"),
    source: accessor(command, "source"),
    command: accessor(command, "command"),
  };
  for (const type of ["click", "keydown"] as const)
    document.addEventListener(type, onDispatch, own({ capture: true }));
  document.addEventListener("command", onCommand, own({ capture: true }));
  Object.defineProperty(
    globalThis,
    KERNEL,
    own({ value: mine, writable: false, enumerable: false, configurable: false }),
  );
  started = true;
}

/**
 * Whether `by` is the reader's press (D115, D153): what `inspect` takes for one, without the
 * use-once rule, which admission alone keeps (`admit.ts`). A trusted event of this realm that the
 * page's listener saw, younger than 5 s: a `click`, a `keydown` of Enter (or of Space on a control
 * that names an act) that is neither repeating nor composing, or a `command` whose `source` took a
 * trusted click in the same task, so a script's `click()` on a `commandfor` button is none. A
 * `command` is judged as it is dispatched, while its click is this task's: a control that loads
 * before it acts (Copy, Download) asks later, and its age is judged again then. For the controls
 * that act on the page and admit nothing; `@paidia/core/controls` exports it.
 */
export function isReaderPress(by: unknown): boolean {
  const now = performance.now();
  if (typeof inspect(by, now) !== "string") return true;
  const g = getters;
  const event = eventOf(by);
  if (!g || !event || !commands.has(event) || !trusted(event)) return false;
  const stamp = Reflect.apply(g.stamp, event, []) as number;
  return now - stamp < PRESS_MS && now - stamp >= -1;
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
    let press = presses.get(event);
    if (type === "command") {
      const source = g.source ? Reflect.apply(g.source, event, []) : undefined;
      const click = recentClick;
      if (!click || !isElement(source) || !click.path.includes(source))
        return "a command not from a trusted click in this task";
      // The command names the act: a site's own button with `command="--run"` needs no attribute.
      const name = g.command ? Reflect.apply(g.command, event, []) : undefined;
      const act: Act | undefined =
        name === "--run" ? "run" : name === "--activate" ? "activate" : undefined;
      press = act
        ? { ...click.press, event, acts: new Set([...click.press.acts, act]) }
        : click.press;
    } else if (type === "click") {
      if (!press) return "a click the page's listener did not see";
    } else if (type === "keydown") {
      if (!press) return "a key the page's listener did not see";
      if (g.repeat && Reflect.apply(g.repeat, event, [])) return "a repeating key";
      if (g.composing && Reflect.apply(g.composing, event, [])) return "a key during composition";
      const key = type === "keydown" && g.key ? (Reflect.apply(g.key, event, []) as string) : "";
      if (!(key === "Enter" || key === " " || key === "Spacebar"))
        return "a key that does not press";
      if (key !== "Enter" && !press.acts.size) return "a key on no control";
    } else return `a ${type} event does not press`;
    return press;
  } catch {
    return "not a real event of this realm";
  }
}
