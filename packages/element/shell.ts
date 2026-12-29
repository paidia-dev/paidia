/**
 * An element that answers before its chunk is there (docs/plan.md D69). The
 * elements are defined by `define.js` as these small shells; each loads
 * its implementation (the model, the plain-DOM view) when its `load` attribute says
 * (D110): `visible` (the default) when it comes within one viewport of the
 * visible area, `idle` when the browser is idle, `click` on the first pointer,
 * focus or key in it, `eager` when it is connected. One that waits to come near and whose
 * language the site wants ready ahead of the reader (`ahead`, D175) loads also once the page has
 * loaded and the browser is idle, however far below it is. Neither loads one that is not drawn, in a
 * closed `<details>` or a tab that is not shown (D196): it waits until it is. A method, a property
 * being set, an element that needs it (a view's playground, a cell's earlier
 * cells) or the page's address (`called`, a share link of it) loads it at once.
 *
 * A shell keeps everything a page may do before then:
 *
 * - attributes and their properties work at once (a property is its attribute, read by its
 *   row's type);
 * - a method (`run`, `reset`, …) loads the implementation and runs once it is
 *   there, returning a promise of what it returns; one that returns nothing (`stop`, `release`, `focus`)
 *   returns nothing here too; `early` properties answer from what is known (`value` is the
 *   page's code), with the type they have once it is there;
 * - a property set to a value it does not take, or a method given an argument it does not take,
 *   is a `TypeError` at once, naming it (`checks`, `args`);
 * - what a page sets of its own (`setup`, `markers`, `messages`, …) the shell holds for good, and
 *   the implementation reads it there (`held.ts`, D225);
 * - a property set before the element was upgraded is taken over by its accessor, a function too; one
 *   it does not take is reported and left out;
 * - states for CSS go to `ElementInternals.states` (`:state(name)`);
 * - an element whose spec has a `form` value (`<paidia-playground>`: its code) is a form control.
 *
 * The implementation does the rest, and fires the events on the shell.
 *
 * A shell is typed against its implementation (D139, D118): the spec names members of `M`, the
 * element's members the chunk implements, and the chunk has a function for each row of the
 * element's attribute table `T`. An attribute's change reaches that function with the value read
 * by the row's type; the function does what the row's `live` says.
 */
import {
  type AttributeRow,
  type AttributeTable,
  type AttributeValue,
  type LoadWhen,
  type OptionOf,
  optionOf,
  type PropertyOf,
  readAttribute,
} from "../data/attributes.ts";
import { onceOnline } from "../data/online.ts";
import { siteAnswers } from "../data/site-answers.ts";
import { isReaderPress, onConfigure, startReader } from "../kernel/index.ts";
import { inStill, programOf, type Seen, stillRun } from "./early.ts";
import { Held, type HeldRow, type HeldTable } from "./held.ts";
import { attributeValue, flagOff, flagRefused, inDocument } from "./read.ts";

/**
 * What a change of each attribute of a table does: one function per row, named by the row's
 * option, given the value read by the row's type. A row with no function does not compile.
 */
export type AttributeHandlers<T extends AttributeTable> = {
  readonly [K in keyof T & string as OptionOf<T, K>]: (value: AttributeValue<T[K]>) => void;
};

/** What a chunk gives a shell besides the element's members. */
export interface Implementation<T extends AttributeTable, H extends HeldTable> {
  /** The element is connected (again): draw. */
  connected(): void;
  /** The form the element is in was reset: the page's text comes back. */
  formReset?(): void;
  /** A `<fieldset disabled>` or `disabled` made the element disabled, or no longer: read-only, controls unavailable. */
  formDisabled?(disabled: boolean): void;
  /** The browser restores what it kept (`mode` `restore`), or fills it in (`autocomplete`). */
  formRestore?(state: string, mode: "restore" | "autocomplete"): void;
  /** It was disconnected: detach the editor, and let go of the engine after the grace period. */
  disconnected(): void;
  /** It moved by `moveBefore()`: keep everything. */
  moved(): void;
  /** What a change of each attribute of the element's table does. */
  readonly attributes: AttributeHandlers<T>;
  /** What to do when the page set one of the properties the shell holds: one function per row (D225). */
  readonly properties: { readonly [K in keyof H & string]: () => void };
  /**
   * The last press from before this was there (`ShellSpec.keepsPress`); admission still weighs it.
   * `saw`: of the still picture's Run, the program that stood there as the press began.
   */
  press?(event: Event, saw?: readonly Seen[]): void;
}

/**
 * What makes the implementation of an element whose members are `M`, whose table is `T` and whose
 * held properties are `H`. A promise where this host needs another chunk from the start: one that does not
 * come is the element's own code not there, which the shell asks for again (D247).
 */
export type Factory<M, T extends AttributeTable, H extends HeldTable> = (
  host: HTMLElement,
  states: Set<string> | undefined,
  internals: ElementInternals | undefined,
  held: Held<H>,
) => (Implementation<T, H> & M) | Promise<Implementation<T, H> & M>;

/** The members of `M` that are methods. */
export type MethodsOf<M> = {
  [K in keyof M & string]: M[K] extends (...args: never[]) => unknown ? K : never;
}[keyof M & string];

/** The members of `M` that are methods returning nothing: called once the implementation is there. */
export type VoidMethodsOf<M> = {
  [K in MethodsOf<M>]: M[K] extends (...args: never[]) => void
    ? M[K] extends (...args: never[]) => PromiseLike<unknown>
      ? never
      : K
    : never;
}[MethodsOf<M>];

/** The members of `M` that are properties. */
export type PropertiesOf<M> = Exclude<keyof M & string, MethodsOf<M>>;

/**
 * Whether a value a page gave fits: `undefined` if it does, else what is wrong, starting with the
 * `path` it is given (`markers: expected …`). Made from a schema (`specs.ts`).
 */
export type Check = (value: unknown, path: string) => string | undefined;

/** What an argument of a method may be, by position; `undefined` is always an absent argument. */
type ArgumentChecks<F> = F extends (...args: infer A) => unknown
  ? { readonly [I in keyof A]: Check }
  : never;

/** A spec checked against the element's members `M`, its attribute table `T` and its held properties `H`. */
export interface TypedSpec<M, T extends AttributeTable, H extends HeldTable> extends ShellSpec {
  table: T;
  attributes: readonly (keyof T & string)[];
  reflected: readonly Reflected<keyof T & string>[];
  held: H;
  early: { readonly [K in PropertiesOf<M>]?: (host: HTMLElement) => M[K] };
  writable: readonly PropertiesOf<M>[];
  resets?: { readonly [K in PropertiesOf<M>]?: PropertiesOf<M> };
  forms?: { readonly [K in PropertiesOf<M>]?: (value: never) => M[K] };
  /** What a property set from script must be: an early one's, or a reflected one's. */
  checks: { readonly [K in PropertiesOf<M> | PropertyOf<T, keyof T & string>]?: Check };
  lazy?: readonly PropertiesOf<M>[];
  methods: readonly Exclude<MethodsOf<M>, VoidMethodsOf<M>>[];
  queued?: readonly VoidMethodsOf<M>[];
  args: { readonly [K in MethodsOf<M>]: ArgumentChecks<M[K]> };
  load: () => Promise<Factory<M, T, H>>;
}

/** A property that is an attribute's value: read as its row reads it (`reflectedValue`). */
export interface Reflected<A extends string = string> {
  name: string;
  attribute: A;
  type: AttributeRow["type"];
  /** The row's `flag`: `true` is the attribute alone, `false` none. */
  flag: boolean;
}

/** What the shell itself needs of an implementation: its members are reached by the spec's names. */
type AnyImplementation = Omit<Implementation<AttributeTable, HeldTable>, "attributes"> & {
  readonly attributes: Readonly<Record<string, (value: never) => void>>;
};

/** An element as data; written as a `TypedSpec` of its members and table, read as this. */
export interface ShellSpec {
  tag: string;
  /** The element's attributes (D139): each row is observed, parsed by its type, and handed to the implementation. */
  table: AttributeTable;
  /** The observed attributes: the table's names. */
  attributes: readonly string[];
  /** Properties that are an attribute's value: name, attribute, and the row's type. */
  reflected: readonly Reflected[];
  /** The properties the page owns, which the shell holds (D225). */
  held: HeldTable;
  /** Properties the implementation owns, with the value they have before it is there. */
  early: { readonly [name: string]: ((host: HTMLElement) => unknown) | undefined };
  /** Those among them a page may set. */
  writable: readonly string[];
  /**
   * What a page may set each of them to: any other value is a `TypeError` at the set, before and
   * after the implementation is there. `null` and `undefined` always mean unset. A held property's
   * is in its row.
   */
  checks: { readonly [name: string]: Check | undefined };
  /**
   * What a set of a property takes away of another: `items`, the `provenance` said of the ones before. What is
   * said so counts only once the element is defined: before that nobody can tell what was set after it.
   */
  resets?: { readonly [name: string]: string | undefined };
  /** The form a value set before the implementation is there reads back in, as it does after. */
  forms?: { readonly [name: string]: ((value: never) => unknown) | undefined };
  /** Properties whose value is a promise that waits for the implementation (`ready`). */
  lazy?: readonly string[] | undefined;
  /**
   * Methods: the implementation's, called as they are once it is there; before then the call loads
   * it and returns a promise of what the method returns.
   */
  methods: readonly string[];
  /** Methods that return nothing: before the implementation is there, the call loads it and runs then. */
  queued?: readonly string[] | undefined;
  /**
   * What each method's arguments may be, by position: any other is a `TypeError` at the call, before
   * and after the implementation is there. An `undefined` argument is an absent one.
   */
  args: { readonly [method: string]: readonly Check[] };
  /**
   * A form-associated element (D118): `value` is what the form submits under its `name` before the
   * implementation is there; `form` and `labels` are the element's own.
   */
  form?: { value: (host: HTMLElement) => string };
  /** Called once, when the element first connects: what the page's markup said is kept (D123). */
  seen?: (host: HTMLElement) => void;
  /**
   * Load at the last event of this type on the element, keep it until the implementation is there,
   * then hand it to its `press(event)` (D61): a site's own button exists before the chunk does, in a
   * `<paidia-control>` (`click`) or with `command="--run"` for a playground (`command`). The kernel
   * judges it as it is dispatched, and the reader's rule decides (trusted, at most 5 s old, unused,
   * D115, D153).
   */
  keepsPress?: "click" | "command";
  /**
   * The element's still picture may have a Run (`stillRun`, D230): the reader's press of it is kept too, with the
   * program that stood there as it began, and what comes before the click does not load, which would take the
   * button from under it.
   */
  stillRun?: true;
  /** Loads the chunk. */
  load: () => Promise<
    (
      host: HTMLElement,
      states: Set<string> | undefined,
      internals: ElementInternals | undefined,
      // Each chunk takes its own table's.
      held: never,
    ) => AnyImplementation | Promise<AnyImplementation>
  >;
  /** Elements whose implementation this one's needs, loaded with it whatever their `load`. */
  needs?: (host: HTMLElement) => readonly Element[];
  /** Whether the page's address asks for it (a share link): it loads at once, shown or not. */
  called?: (host: HTMLElement) => boolean;
  /** The attribute that names it for a screen reader (`#name`): with it the element is a group. */
  named?: string;
  /** Whether the site wants it ready ahead of the reader (D175), asked once the page has loaded. */
  ahead?: (host: HTMLElement) => boolean;
}

/** The properties a page may set that are no attribute's value: the held ones, and the implementation's. */
export const settable = (spec: ShellSpec): string[] => [
  ...Object.keys(spec.held),
  ...spec.writable,
];

/** What loads a shell's implementation now, by element. */
const loaders = new WeakMap<Element, () => void>();

/** Loads `element`'s implementation now, if it is a shell that has not started to. */
export function wake(element: Element | null | undefined): void {
  if (element) loaders.get(element)?.();
}

/** One observer for every shell that waits to come near: within a viewport of the visible area. */
let nearby: IntersectionObserver | undefined;
/** What waits on each observed element: the host itself, or a stand-in for hosts with no area. */
const whenNear = new WeakMap<Element, Set<() => void>>();
/** The element a host's wait moved to (see `standIn`), by waiting call, so that stopping unobserves it. */
const movedTo = new WeakMap<() => void, Element>();

/**
 * Whether the host is drawn, near or far: not in something hidden, such as a closed `<details>` or a
 * tab that is not shown (D196). An element that adds no box of its own is as its parent is.
 */
function drawn(host: Element): boolean {
  for (let at: Element | null = host; at; at = at.parentElement)
    if (getComputedStyle(at).display !== "contents") return at.checkVisibility();
  return true;
}

/** The nearest ancestor with a box, for a host that has none. */
function standIn(host: Element): Element | undefined {
  for (let up = host.parentElement; up; up = up.parentElement) {
    const box = up.getBoundingClientRect();
    if (box.width * box.height > 0) return up;
  }
  return undefined;
}

function watch(target: Element, then: () => void): void {
  const waiting = whenNear.get(target) ?? new Set<() => void>();
  whenNear.set(target, waiting);
  waiting.add(then);
  nearby?.observe(target);
}

function unwatch(target: Element, then: () => void): void {
  const waiting = whenNear.get(target);
  waiting?.delete(then);
  if (waiting?.size === 0) {
    whenNear.delete(target);
    nearby?.unobserve(target);
  }
}

/**
 * Calls `then` once `host` is near; returns what stops waiting. At once where nothing can tell.
 * A host with no area (an empty view before it loads) can report "not intersecting" while it is in
 * view, when a clipping ancestor's pixel-snapped edge lies a fraction beyond it (WebKit): its
 * first entry then moves the wait to the nearest ancestor with a box. One that is not drawn keeps its
 * wait, and hears when it is.
 */
function onceNear(host: Element, then: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    then();
    return () => {};
  }
  nearby ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const waiting = whenNear.get(entry.target);
        if (!waiting) continue;
        if (entry.isIntersecting) {
          for (const call of [...waiting]) call();
        } else if (
          waiting.size > 0 &&
          entry.boundingClientRect.width * entry.boundingClientRect.height === 0 &&
          drawn(entry.target)
        ) {
          // Hosts waiting here have no area: wait on the ancestor instead.
          const target = standIn(entry.target);
          if (!target) continue;
          nearby?.unobserve(entry.target);
          whenNear.delete(entry.target);
          for (const call of waiting) {
            movedTo.set(call, target);
            watch(target, call);
          }
        }
      }
    },
    { rootMargin: "100%" },
  );
  watch(host, then);
  return () => {
    unwatch(movedTo.get(then) ?? host, then);
    movedTo.delete(then);
  };
}

/** Calls `then` once as `when` says of the host; returns what stops waiting. */
function onceWanted(host: HTMLElement, when: Exclude<LoadWhen, "eager">, then: () => void) {
  if (when === "visible") return onceNear(host, then);
  if (when === "idle") {
    const g = globalThis as {
      requestIdleCallback?: (f: () => void) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (g.requestIdleCallback) {
      const id = g.requestIdleCallback(then);
      return () => g.cancelIdleCallback?.(id);
    }
    const id = setTimeout(then, 1);
    return () => clearTimeout(id);
  }
  const events = ["pointerdown", "focusin", "keydown"] as const;
  const heard = (event: Event) => {
    if (!inStill(host, event.target)) then();
  };
  for (const type of events) host.addEventListener(type, heard);
  return () => {
    for (const type of events) host.removeEventListener(type, heard);
  };
}

/**
 * Calls `then` when `host` comes into view, having been out of it since this was asked: scrolled to
 * again, or for the first time where its load began ahead. Returns what stops waiting.
 */
function onceBack(host: Element, then: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") return () => {};
  const { width, height } = host.getBoundingClientRect();
  let away = false;
  const seen = new IntersectionObserver((entries) => {
    if (!entries.at(-1)?.isIntersecting) away = true;
    else if (away) then();
  });
  seen.observe(width * height > 0 ? host : (standIn(host) ?? host));
  return () => seen.disconnect();
}

/**
 * Calls `then` at the reader's next turn to an element that something did not load for (a press, a key or the
 * focus in it, or that it comes into view), and when the browser is online (D247); returns what stops waiting.
 */
export function onceTurned(host: HTMLElement, then: () => void): () => void {
  const stops = [onceWanted(host, "click", then), onceBack(host, then), onceOnline(then)];
  return () => {
    for (const stop of stops) stop();
  };
}

/** Calls `then` once when the page has loaded and, if `host` is drawn and wants it then, the browser is idle; returns what stops waiting. */
function onceAhead(host: HTMLElement, wants: (host: HTMLElement) => boolean, then: () => void) {
  let stop = () => removeEventListener("load", loaded);
  const loaded = () => {
    if (drawn(host) && wants(host)) stop = onceWanted(host, "idle", then);
  };
  if (document.readyState === "complete") loaded();
  else addEventListener("load", loaded, { once: true });
  return () => stop();
}

/**
 * A reflected property's value: a `boolean` row is whether the attribute is there and not `false`, a
 * `number` or `duration-ms` row its number (`undefined` when absent or not a number it takes),
 * a `string` or `words` row its text, `""` when absent (as HTML reflects a string). A row that is a
 * flag too reads `false` when absent or `false`, and `true` with no word (as HTML's `hidden`), so what is
 * read can be written back; an empty text written to it is none (the setter, below).
 */
export function reflectedValue(
  { type, flag }: Pick<AttributeRow, "type"> & { readonly flag?: boolean | undefined },
  raw: string | null,
): string | boolean | number | undefined {
  if (type === "boolean" || type === "number" || type === "duration-ms")
    return raw === null
      ? type === "boolean"
        ? false
        : undefined
      : (readAttribute({ type }, raw).value as boolean | number | undefined);
  if (flag) return raw !== null && raw !== "false" && (raw.trim() === "" || raw);
  return raw ?? "";
}

function refuse(tag: string, problem: string | undefined): void {
  if (problem !== undefined) throw new TypeError(`<${tag}>.${problem}`);
}

/** A `TypeError` naming `<tag>.path` and what it takes, unless `value` fits. */
function check(tag: string, path: string, fits: Check | undefined, value: unknown) {
  // `null` and `undefined` unset a property.
  if (value !== undefined && value !== null) refuse(tag, fits?.(value, path));
}

/** A method's arguments, each checked by its position's check: one left out is none, and `null` is no value. */
function checkArgs(spec: ShellSpec, name: string, args: readonly unknown[]): void {
  const checks = spec.args[name] ?? [];
  for (const [i, fits] of checks.entries())
    if (args[i] !== undefined) refuse(spec.tag, fits(args[i], `${name}() argument ${i + 1}`));
}

/** Starts the kernel's listener; a page with two copies hears of it when a playground starts (D135). */
function hearReader(): void {
  try {
    startReader();
  } catch {
    // `open()` throws it again, where the playground says it.
  }
}

/** Calls the implementation's method that the spec names. */
function call(impl: AnyImplementation, name: string, args: readonly unknown[]): unknown {
  return Reflect.apply(Reflect.get(impl, name), impl, args);
}

const WORDS = { load: () => import("./not-loaded-words.ts") };

/** `pageUpdated` in English, for where the file with the words does not come either. */
export const NOT_LOADED = "The page may have changed since you opened it. Load it again.";

/**
 * A line below the code of `host` which says that the page should be loaded again (D247): its own code did
 * not come at the reader's next turn either, and the server answers. Then the file is gone, or this browser
 * does not ask for it again: WebKit keeps the failure of a script that another one imports for as long as the page
 * is open. None while the server does not answer: that passes. With a `slot` it is not taken for code.
 */
async function notLoadedLine(host: HTMLElement): Promise<HTMLElement | undefined> {
  if (!(await siteAnswers())) return undefined;
  const text = await WORDS.load()
    .then((m) => m.notLoadedWords(host))
    .catch(() => NOT_LOADED);
  const line = document.createElement("p");
  line.className = "pg-not-loaded";
  line.slot = "not-loaded";
  line.role = "alert";
  line.textContent = text;
  return line;
}

/**
 * Makes the custom element class for a spec. Where there is no DOM (a page rendered on a server) the
 * class is there to be imported and named, and no element of it can be made.
 */
export function makeShell(spec: ShellSpec): CustomElementConstructor {
  const Base =
    typeof HTMLElement === "undefined" ? (class {} as unknown as typeof HTMLElement) : HTMLElement;
  const shell = class extends Base {
    static readonly observedAttributes = spec.attributes;
    static readonly formAssociated = spec.form !== undefined;
    #internals: ElementInternals | undefined;
    #disabled = false;
    #impl: AnyImplementation | undefined;
    #loading: Promise<AnyImplementation> | undefined;
    readonly #queue: ((impl: AnyImplementation) => void)[] = [];
    readonly #states: Set<string> | undefined;
    readonly #held: Held<HeldTable> = new Held(this, spec.held);
    /** What was set of the implementation's own properties before it was there, in that order. */
    readonly #pending = new Map<string, unknown>();
    #stopWaiting: (() => void) | undefined;
    #early: [event: Event, saw?: readonly Seen[]] | undefined;
    /** The console was told that the implementation did not load. */
    #told = false;
    /** The reader is told, or about to be (`notLoadedLine`). */
    #telling = false;
    #line: HTMLElement | undefined;

    constructor() {
      super();
      loaders.set(this, () => void this.#load());
      if (spec.keepsPress)
        this.addEventListener(spec.keepsPress, (event) => {
          if (this.#impl) return;
          this.#early = [event];
          void this.#load();
        });
      if (spec.stillRun) this.#keepStillRun();
      const internals =
        typeof this.attachInternals === "function" ? this.attachInternals() : undefined;
      this.#internals = internals;
      this.#states = (internals as { states?: Set<string> } | undefined)?.states;
      // A property set before the element was upgraded sits on the instance and would shadow its accessor.
      const own = this as unknown as Record<string, unknown>;
      const taken: [string, unknown][] = [];
      for (const name of [...spec.reflected.map((r) => r.name), ...settable(spec)])
        if (Object.hasOwn(this, name)) {
          taken.push([name, own[name]]);
          delete own[name];
        }
      // A method is the element's: nothing a page put there replaces it.
      for (const name of [...spec.methods, ...(spec.queued ?? [])])
        if (Object.hasOwn(this, name)) delete own[name];
      const said = Object.values(spec.resets ?? {});
      // A value it does not take is said as a script's error, and the element works without it.
      for (const [name, value] of taken)
        try {
          if (!said.includes(name)) own[name] = value;
          else {
            check(spec.tag, name, spec.checks[name], value);
            if ((value ?? own[name]) !== own[name])
              console.warn(
                `<${spec.tag}>.${name} was set before the element was defined and does not count: set it again after the value it is about, once customElements.whenDefined("${spec.tag}") has resolved.`,
              );
          }
        } catch (error) {
          reportError(error);
        }
    }

    /**
     * The press of the still picture's Run (D230). It is for the program that stood there when the pointer or the
     * key went down; a click with neither, an assistive tool's, for the one that stands there with it.
     */
    #keepStillRun(): void {
      let began: readonly Seen[] | undefined;
      const begins = (event: PointerEvent | KeyboardEvent) => {
        // A second finger, a key held down and any other key begin no press.
        const press =
          "key" in event ? !event.repeat && /^(Enter| )$/.test(event.key) : event.isPrimary;
        if (press && stillRun(this, event.target)) began = programOf(this);
      };
      this.addEventListener("pointerdown", begins);
      this.addEventListener("keydown", begins);
      this.addEventListener("click", (event) => {
        const button = stillRun(this, event.target);
        if (!button || this.#disabled || !isReaderPress(event)) return;
        const saw = began ?? programOf(this);
        began = undefined;
        if (this.#impl) {
          this.#impl.press?.(event, saw);
          return;
        }
        button.ariaBusy = "true";
        this.#early = [event, saw];
        this.#load()
          .catch(reportError)
          .finally(() => {
            button.ariaBusy = null;
          });
      });
    }

    /** When it loads: its `load`, else what the site says for all, else once it comes near. */
    #when(): LoadWhen {
      return "load" in spec.table
        ? ((attributeValue(this, spec.table, "load") as LoadWhen | undefined) ?? "visible")
        : "visible";
    }

    /** Waits for the moment `load` names, or loads now. */
    #wait(): void {
      this.#stopWaiting?.();
      this.#stopWaiting = undefined;
      const when = this.#when();
      const load = () => void this.#load();
      if (when === "eager" || spec.called?.(this)) {
        load();
        return;
      }
      // The site says its defaults after `define.js` made the elements that were there.
      const again = () => {
        if (this.#when() !== when || spec.called?.(this)) this.#wait();
      };
      const stops = [onceWanted(this, when, load), onConfigure(again)];
      if (when === "visible" && spec.ahead) stops.push(onceAhead(this, spec.ahead, load));
      this.#stopWaiting = () => {
        for (const stop of stops) stop();
      };
    }

    /** It did not come a second time: the reader hears what they can do. */
    #tellReader(): void {
      if (this.#telling) return;
      this.#telling = true;
      void notLoadedLine(this).then((line) => {
        this.#telling = line !== undefined;
        if (!line || this.#impl) return;
        this.#line = line;
        this.append(line);
      });
    }

    #load(): Promise<AnyImplementation> {
      this.#stopWaiting?.();
      this.#stopWaiting = undefined;
      if (this.#loading) return this.#loading;
      // The browser may come online before it is known that this load failed: then it is asked once more.
      let online = false;
      const off = onceOnline(() => {
        online = true;
      });
      const making = spec
        .load()
        .then((factory) => factory(this, this.#states, this.#internals, this.#held as never));
      this.#loading = making.then((impl) => {
        this.#line?.remove();
        this.#impl = impl;
        if (this.#disabled) impl.formDisabled?.(true);
        // The implementation reads the attributes as they are; what changes later reaches it below.
        for (const [name, value] of this.#pending) Reflect.set(impl, name, value);
        this.#pending.clear();
        for (const run of this.#queue.splice(0)) run(impl);
        const early = this.#early;
        this.#early = undefined;
        if (early) impl.press?.(...early);
        if (this.isConnected) impl.connected();
        return impl;
      });
      // The chunk did not come: the next ask tries again. A press that was kept for it is over: what
      // comes late runs nothing.
      this.#loading.then(off, (error: unknown) => {
        off();
        if (this.#impl) return;
        this.#loading = undefined;
        this.#early = undefined;
        if (!this.#told)
          console.error(
            `<${spec.tag}${this.id ? ` id="${this.id}"` : ""}> did not load, and is asked for again when the reader turns to it: ${error instanceof Error ? error.message : String(error)}`,
          );
        else if (spec.stillRun) this.#tellReader();
        this.#told = true;
        if (!this.isConnected) return;
        this.#stopWaiting?.();
        this.#stopWaiting = onceTurned(this, () => void this.#load());
        if (online) void this.#load();
      });
      // Set before waking them, so that cells naming each other wake each other once.
      for (const element of spec.needs?.(this) ?? []) wake(element);
      return this.#loading;
    }

    /** What a method of the element does when the implementation is there. */
    #soon<T>(run: (impl: AnyImplementation) => T): Promise<T> {
      return this.#impl ? Promise.resolve(run(this.#impl)) : this.#load().then(run);
    }

    connectedCallback(): void {
      // The kernel must see a press that is kept as it is dispatched (D153).
      if (spec.keepsPress) hearReader();
      inDocument(this, true);
      if (!this.#impl) spec.seen?.(this);
      this.#nameGroup();
      this.#formValue();
      if (this.#impl) this.#impl.connected();
      else if (!this.#loading) this.#wait();
    }

    /**
     * With its `named` attribute the element is a group of that name, by its internals: a `role` or an
     * `aria-label` that the page wrote on it wins. Without one it is no group: an empty name helps nobody.
     */
    #nameGroup(): void {
      const internals = this.#internals;
      if (!spec.named || !internals) return;
      const name = this.getAttribute(spec.named) || null;
      internals.role = name === null ? null : "group";
      internals.ariaLabel = name;
    }

    /**
     * Before the implementation is there, the form has the page's text under the element's `name`. It is no state
     * to restore: the page may have another one by then (D246).
     */
    #formValue(): void {
      if (spec.form && !this.#impl && this.hasAttribute("name"))
        this.#internals?.setFormValue(spec.form.value(this), null);
    }

    formDisabledCallback(disabled: boolean): void {
      this.#disabled = disabled;
      this.#impl?.formDisabled?.(disabled);
    }

    formResetCallback(): void {
      if (this.#impl) this.#impl.formReset?.();
      else this.#formValue();
    }

    formStateRestoreCallback(state: unknown, mode: "restore" | "autocomplete"): void {
      if (typeof state !== "string") return;
      const restore = (impl: AnyImplementation) => impl.formRestore?.(state, mode);
      if (this.#impl) restore(this.#impl);
      else {
        this.#queue.push(restore);
        void this.#load();
      }
    }

    disconnectedCallback(): void {
      inDocument(this, false);
      this.#stopWaiting?.();
      this.#stopWaiting = undefined;
      this.#impl?.disconnected();
    }

    /** `moveBefore()` calls this instead of disconnecting and connecting. */
    connectedMoveCallback(): void {
      this.#impl?.moved();
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
      if (name === "name") this.#formValue();
      if (name === spec.named) this.#nameGroup();
      if ((name === "load" || name === "preload") && this.#stopWaiting) this.#wait();
      else if (this.#loading) for (const element of spec.needs?.(this) ?? []) wake(element);
      this.#held.attributeChanged(name, value);
      const row = spec.table[name];
      // The row's function, by its option, with the value its type reads (D139).
      if (row && this.#impl)
        this.#impl.attributes[optionOf(name, row)]?.(
          attributeValue(this, spec.table, name) as never,
        );
    }

    static {
      // biome-ignore lint/complexity/noThisInStatic: the class being defined
      const proto = this.prototype as unknown as Record<string, unknown>;
      for (const { name, attribute, type, flag } of spec.reflected) {
        Object.defineProperty(proto, name, {
          configurable: true,
          get(this: HTMLElement) {
            return reflectedValue({ type, flag }, this.getAttribute(attribute));
          },
          set(this: InstanceType<typeof shell>, value: unknown) {
            check(spec.tag, name, spec.checks[name], value);
            const byLanguage = spec.table[attribute]?.byLanguage;
            // A wrapper gives the element the text of its `false`, as a property or as an attribute.
            if (byLanguage && value === "false") value = false;
            // A number row's property takes a number: a string is its attribute's to parse.
            if (
              (type === "number" || type === "duration-ms") &&
              value !== null &&
              value !== undefined &&
              (typeof value !== "number" || !Number.isFinite(value))
            )
              throw new TypeError(`<${spec.tag}>.${name}: expected a finite number`);
            /** Sets the attribute, or takes it away. */
            const put = (text: string | undefined) =>
              text === undefined
                ? this.removeAttribute(attribute)
                : this.setAttribute(attribute, text);
            const off = () => put(flagOff(attribute, spec.table[attribute]));
            if (type === "boolean") {
              const is = reflectedValue({ type }, this.getAttribute(attribute));
              if (!value) off();
              else if (!is) put("");
              if (byLanguage) {
                flagRefused(this, value === false);
                const now = this.getAttribute(attribute);
                this.attributeChangedCallback(attribute, now, now);
              }
            }
            // A flag: `true` is the attribute alone, whatever it said before.
            else if (flag && value === true) put("");
            else if (flag && value === false) off();
            else {
              const text: unknown = Array.isArray(value) ? value.join(" ") : value;
              // None; for a flag also an empty text and an empty list, as HTML's `hidden` takes them: a
              // framework writes `""` to the property of a prop that is gone.
              const none = text === null || text === undefined || (flag && text === "");
              put(none ? undefined : String(text));
            }
          },
        });
      }
      if (spec.form)
        for (const name of ["form", "labels"] as const)
          Object.defineProperty(proto, name, {
            configurable: true,
            get(this: InstanceType<typeof shell>) {
              return this.#internals?.[name] ?? (name === "labels" ? [] : null);
            },
          });
      for (const [name, row] of Object.entries<HeldRow>(spec.held))
        Object.defineProperty(proto, name, {
          configurable: true,
          get(this: InstanceType<typeof shell>) {
            return this.#held.get(name);
          },
          set(this: InstanceType<typeof shell>, value: unknown) {
            check(spec.tag, name, row.check, value);
            this.#held.set(name, value);
            if (this.#impl) this.#impl.properties[name]?.();
            else void this.#load();
          },
        });
      for (const name of Object.keys(spec.early)) {
        const writable = spec.writable.includes(name);
        Object.defineProperty(proto, name, {
          configurable: true,
          get(this: InstanceType<typeof shell>) {
            const impl = this.#impl;
            if (impl) return Reflect.get(impl, name);
            const set = this.#pending.get(name);
            if (set !== undefined) return set;
            return (spec.early[name] as (host: HTMLElement) => unknown)(this);
          },
          ...(writable
            ? {
                set(this: InstanceType<typeof shell>, value: unknown) {
                  check(spec.tag, name, spec.checks[name], value);
                  if (this.#impl) Reflect.set(this.#impl, name, value);
                  else {
                    const form = spec.forms?.[name];
                    this.#pending.delete(name);
                    this.#pending.delete(spec.resets?.[name] ?? "");
                    this.#pending.set(
                      name,
                      value === null || value === undefined
                        ? undefined
                        : form
                          ? form(value as never)
                          : value,
                    );
                    void this.#load();
                  }
                },
              }
            : {}),
        });
      }
      for (const name of spec.lazy ?? [])
        Object.defineProperty(proto, name, {
          configurable: true,
          get(this: InstanceType<typeof shell>) {
            return this.#soon((impl) => Reflect.get(impl, name));
          },
        });
      for (const name of spec.methods)
        Object.defineProperty(proto, name, {
          configurable: true,
          writable: true,
          value(this: InstanceType<typeof shell>, ...args: unknown[]) {
            // A method that returns a promise rejects with a wrong argument's `TypeError`, as a
            // WebIDL operation does; it never throws.
            try {
              checkArgs(spec, name, args);
            } catch (error) {
              return Promise.reject(error);
            }
            const impl = this.#impl;
            return impl
              ? call(impl, name, args)
              : this.#load().then((made) => call(made, name, args));
          },
        });
      for (const name of spec.queued ?? [])
        Object.defineProperty(proto, name, {
          configurable: true,
          writable: true,
          value(this: InstanceType<typeof shell>, ...args: unknown[]): void {
            checkArgs(spec, name, args);
            const impl = this.#impl;
            if (impl) call(impl, name, args);
            // It answers nothing, so a load that failed is said by `#load` alone.
            else
              void this.#load().then(
                (made) => call(made, name, args),
                () => {},
              );
          },
        });
    }
  };
  return shell;
}

let warned = false;

/**
 * Defines a tag once: a second copy of this module does not throw, and says so once. Nothing where
 * there is no DOM.
 */
export function defineOnce(tag: string, element: CustomElementConstructor): void {
  if (typeof customElements === "undefined") return;
  if (!customElements.get(tag)) {
    customElements.define(tag, element);
    // WebKit (27.2, measured 2026-12-29) leaves out an element that a script copied from a template with
    // `importNode()` before any had read `customElements`: it belongs to no registry. Svelte and Solid copy theirs so.
    for (const left of globalThis.document?.querySelectorAll(`${tag}:not(:defined)`) ?? [])
      customElements.initialize?.(left);
  } else if (!warned) {
    warned = true;
    console.warn(
      `paidia: another copy of the framework defined <${tag}>, and this copy's elements are not used. Load the elements once on a page.`,
    );
  }
}
