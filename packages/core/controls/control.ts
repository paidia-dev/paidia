/**
 * Controls as data (docs/plan.md D116): what a button, a menu or a toggle shows and does,
 * written once without a DOM. The toolbar, a `<paidia-control>` and a component a site writes
 * over `control(pg, name)` all read the same definition, so Run's label, its download size,
 * when it is disabled and what a press does cannot differ between them.
 *
 * `state` is pure: the same snapshot and translator give the same answer. A press is the
 * reader's: a control passes the event on to the model (`run()` takes the reader's press as
 * its `by`, D115), never one it made up.
 */
import { freeze, own } from "../../protocol/freeze.ts";
import type { Shown } from "../../protocol/parts.ts";
import {
  array,
  formatIssues,
  type Issue,
  literal,
  object,
  optional,
  refine,
  string,
  unknown,
} from "../../protocol/schema.ts";
import { isMessageKey, type MessageKey, type RegisteredKey, type Translator } from "../i18n.ts";
import type { Playground, PlaygroundCore, PlaygroundSnapshot } from "../facade.ts";
import { CONTROLS, type ControlRow, type LazyControl } from "./builtin.ts";
import { shownBy } from "./names.ts";

/** What a control shows now. Every field but `label` may be left out. */
export interface ControlState {
  /** The visible words. */
  label: string;
  /** What follows the label, in a part of its own: Run's download size. */
  detail?: string;
  /** The name and tooltip when they say more than the label and detail. */
  words?: string;
  /** The control applies but cannot be pressed now. */
  disabled?: boolean;
  /** Something the control started is going on: `aria-busy`. */
  busy?: boolean;
  /** A toggle that is on. */
  pressed?: boolean;
  /** The control does not apply here: not drawn at all. */
  hidden?: boolean;
  /**
   * The act the control names (D115): a view draws it as `data-pg-act`, and a foreign document
   * runs only on a trusted press of a control that names the act.
   */
  act?: "run" | "activate";
}

/** The package a control draws from: its name, what Run downloads and the outputs it declares. */
export interface ControlLanguage {
  readonly name: string;
  readonly download: number;
  /** The package is from outside the site's sources: no Download (D91, D109 row 9). */
  readonly foreign: boolean;
  readonly outputs: readonly {
    readonly id: string;
    readonly triggers: readonly string[];
    /** It answers the page's tests: Check's, and not Run's (D193). */
    readonly tests?: true | undefined;
  }[];
}

/**
 * What a control's `state` and `press` read: the model's snapshot (D117: the package, the
 * read-only flag, the keymap and the example count are keys of it), and the one output a
 * control acts on, which only the view that draws it knows (a `<paidia-output>`'s Run and
 * Stop); else the playground's own. All plain data, so a test builds one by hand.
 */
export type ControlSnapshot = Pick<
  PlaygroundSnapshot,
  "phase" | "state" | "outputs" | "progress" | "usesError" | "readOnly" | "keymap" | "examples"
> & {
  /** Long lines of the code wrap (`wrap`, D191). */
  readonly wrap?: boolean | undefined;
  /** The editor's undo history, and how much editor there is: what Undo and Redo are drawn by (D171). */
  readonly history?: PlaygroundSnapshot["history"];
  readonly editorRung?: PlaygroundSnapshot["editorRung"] | undefined;
  /** What the language server answers; none on a model without the `lsp` feature. */
  readonly capabilities?: PlaygroundSnapshot["capabilities"] | undefined;
  /** A link may carry the code (`share`, D191). */
  readonly share?: boolean | undefined;
  /** There is a Reset to take back (D171). */
  readonly canUndoReset?: boolean | undefined;
  /** The exercise's hints and solution (D172); none where the page wrote none. */
  readonly hints?: PlaygroundSnapshot["hints"];
  /** The page's tests of an exercise (D193). */
  readonly tests?: PlaygroundSnapshot["tests"];
  /** What `disable` turned off: a server control it names is not drawn. */
  readonly disable?: PlaygroundSnapshot["disable"] | undefined;
  readonly language: ControlLanguage | undefined;
  /** The outputs a reader pinned (D90). */
  readonly pinned?: readonly string[] | undefined;
  /** The package steps, as its manifest says (`LanguageInfo.steps`, D95); unknown while it loads. */
  readonly steps?: boolean | undefined;
  /** The session the playground is in, and why its environment ended (D98). */
  readonly session?: PlaygroundSnapshot["session"];
  /** The name it stands for: an output's id, a part's (`run.figures`) or a group's, or several (D174). */
  readonly output?: string | undefined;
  /** What that name shows, where it is not an output's id: nothing until the package's names are read. */
  readonly shown?: readonly Shown[] | undefined;
  /** The playground's title: what Download names its file after (D91). */
  readonly title?: string | undefined;
  /**
   * What this control's last press said ("Copied"), for `ACKNOWLEDGED_MS` after it; undefined
   * before, after, and once another control's press said something (D143).
   */
  readonly acknowledged?: MessageKey | RegisteredKey | undefined;
  /**
   * The view draws Run itself and names the site's remote in it (`configure({ sandbox: {
   * consent: "notice" } })`, the default): its label reads "Run on {host}" until the reader agrees.
   */
  readonly notice?: boolean | undefined;
  /** The playground fills the window (D173); undefined where no view offers it. */
  readonly expanded?: boolean | undefined;
};

export interface Control {
  /** Built-in names never contain a dot; a third party's do (`acme.submit`). */
  readonly name: string;
  /** The catalogue keys its state says: a test checks that each exists. */
  readonly messages?: readonly MessageKey[];
  /**
   * The keys its press may say (`{ said }`, D143). The view sizes the button for its label and each
   * of these texts at once, so it keeps its width when it says one. A press that says a key not
   * listed here says nothing.
   */
  readonly says?: readonly (MessageKey | RegisteredKey)[];
  /** The modules (rows of `modules.ts`) its press needs; the view loads them before it draws the control. */
  readonly needs?: readonly string[];
  /**
   * The key that presses it on every rung of the editor: one stroke in CodeMirror's notation
   * (`Mod-Enter`, `Shift-Alt-f`; `strokeOf`) that no other control has. Its button says it in
   * `aria-keyshortcuts`. A key is a way to press it, not the reader's act: admission judges the
   * event itself (D115). A site's control's key is no Enter with Ctrl or Meta: the kernel reads
   * that as the reader's chord to run.
   */
  readonly key?: string;
  /**
   * A button of the page presses it with `command="--<name>"`. Every built-in control is a
   * command; a site's is one only if it says so, since markup a stranger wrote may name it.
   */
  readonly command?: true;
  /**
   * Its press starts the package's workers (Run): when the pointer or the focus
   * comes to the control, the engine's code may be fetched before the press (D141). Nothing else
   * loads then: no package file, frame or connection.
   */
  readonly starts?: true;
  /** Pure: what to show for this snapshot. */
  state(snapshot: ControlSnapshot, t: Translator): ControlState;
  /**
   * The press, with the reader's event. Presses never reject: a run's failure is the
   * output's status, not the press's. A press that did what it names may say so (`{ said:
   * "copied" }`, a key of `says`): the control's `state` then reads it as `acknowledged`, and the
   * playground's live region says it once (D143). A press that failed or did nothing says nothing,
   * or why, where the reader can change it (Share's "Link too long").
   */
  press?(
    pg: PlaygroundCore,
    event: Event | undefined,
    snapshot: ControlSnapshot,
  ): void | PressResult | Promise<void> | Promise<PressResult | undefined>;
  /**
   * A view of its own instead of a button (D108's host-mount contract): the view gets an element
   * whose inside it owns, in the light DOM when the control is not built in so that the site's
   * stylesheet reaches it. `update` is called when the playground changed, `destroy` when the
   * control goes.
   */
  readonly view?: (
    host: HTMLElement,
    control: BoundControl,
    context: ControlViewContext,
  ) => ControlViewHandle;
}

/**
 * What a press says when it is over: one key of the catalogue, or of the site's words
 * (`registerMessages`), never a text of its own.
 */
export interface PressResult {
  readonly said: MessageKey | RegisteredKey;
}

/** How long a press's acknowledgement lasts, in milliseconds (D143). */
export const ACKNOWLEDGED_MS: number = 2000;

/** What a playground's controls say now: the last press that said something, and which control's. */
export interface Acknowledgement {
  /** The control's name. */
  readonly control: string;
  /** The output it stood for; undefined for the playground's own. */
  readonly output: string | undefined;
  readonly said: MessageKey | RegisteredKey;
}

/** What a control's view reads besides its control. */
export interface ControlViewContext {
  readonly pg: Playground;
  /** The translator now (the language can change): read it at each draw. */
  translator(): Translator;
}

/** What a control's view gives back. */
export interface ControlViewHandle {
  update(): void;
  destroy(): void;
}

/** A control bound to a playground. */
export interface BoundControl {
  readonly name: string;
  /** What it shows now, in the translator's language. */
  state(t: Translator): ControlState;
  /** Presses it with the reader's event; a control with no press does nothing. */
  press(event?: Event): Promise<void>;
  /**
   * Tells the listener when the playground changed or an acknowledgement began or ended, so
   * `state` may have; returns the way to stop.
   */
  subscribe(listener: () => void): () => void;
}

/**
 * What a view knows that the model does not, or knows better: the output it stands for, and
 * a `readOnly` or an `examples` count of its own (the page's examples, for one), which replace the
 * model's.
 */
export interface ViewFacts {
  readonly output?: string | undefined;
  /** The playground's title (the element's `title`, else its `label`). */
  readonly title?: string | undefined;
  readonly readOnly?: boolean | undefined;
  readonly examples?: number | undefined;
  /** The view names the site's remote in Run until the reader agrees (`ControlSnapshot.notice`). */
  readonly notice?: boolean | undefined;
}

/** The rows of the built-in controls by name (`builtin.ts`). */
const rows = new Map<string, ControlRow>(CONTROLS.map((row) => [row.name, row]));

/** Whether a row loads its control: its own `load`, never one it inherits. */
const isLazy = (row: ControlRow): row is LazyControl => Object.hasOwn(row, "load");

/**
 * Every definition there is now: the built-in ones that are not lazy, a lazy one once
 * `loadControl` has fetched it (D91), and the site's.
 */
const registry = new Map<string, Control>(
  CONTROLS.flatMap((row) => (isLazy(row) ? [] : [[row.name, row] as const])),
);

/** Whether a built-in control has the name, loaded or not: the names a view draws itself, and the names a site cannot take. */
export const isBuiltIn = (name: string): boolean => rows.has(name);

/** What waits for a site's control that is not defined yet, by its name. */
const awaited = new Map<string, { promise: Promise<Control>; resolve: (c: Control) => void }>();

/**
 * The definition by name: a lazy built-in one loaded first; a site's name (with a dot) once the
 * site defines it, which may be after the call; undefined for any other name nothing defines.
 */
export async function loadControl(name: string): Promise<Control | undefined> {
  const known = registry.get(name);
  const row = rows.get(name);
  if (!known && !row && NAME.test(name)) {
    let wait = awaited.get(name);
    if (!wait) {
      let resolve: (c: Control) => void = () => {};
      const promise = new Promise<Control>((r) => {
        resolve = r;
      });
      wait = { promise, resolve };
      awaited.set(name, wait);
    }
    return wait.promise;
  }
  if (known || !row || !isLazy(row)) return known;
  const loaded = await row.load();
  const definition = freeze(row.key === undefined ? loaded : { ...loaded, key: row.key });
  registry.set(name, definition);
  return definition;
}

/** A control that has a key, as `keyed()` lists it. */
export interface KeyedControl {
  readonly name: string;
  /** In CodeMirror's notation: `Mod-Enter`. */
  readonly key: string;
  /** Whether the key presses it in this playground (`LazyControl.keyWhen`); absent: in every one. */
  readonly when?: (pg: PlaygroundCore) => boolean;
}

/** Every control with a key: the table's rows, then the site's in the order they were defined. */
let keys: readonly KeyedControl[] = freeze(
  CONTROLS.flatMap((row) =>
    row.key === undefined
      ? []
      : [{ name: row.name, key: row.key, ...("keyWhen" in row && { when: row.keyWhen }) }],
  ),
);
const keyListeners = new Set<() => void>();

/**
 * The key that presses the control `name`, in CodeMirror's notation (`Control.key`); undefined
 * if it has none, or no control has the name. A lazy built-in control's is its row's, known
 * before its chunk is.
 */
export function keyOf(name: string): string | undefined {
  return (rows.get(name) ?? registry.get(name))?.key;
}

/**
 * Every control that has a key: the built-in ones, loaded or not, and the site's defined so far.
 * The same frozen list until a control with a key is defined; `onKeyed` tells when.
 */
export function keyed(): readonly KeyedControl[] {
  return keys;
}

/**
 * Calls `listener` after each control with a key is defined; returns the way to stop. A listener
 * that throws is reported, and the others still hear.
 */
export function onKeyed(listener: () => void): () => void {
  keyListeners.add(listener);
  return () => keyListeners.delete(listener);
}

/** A site's control's name: lower-case words, a dot between two (`acme.submit`); no built-in name has a dot. */
const NAME = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;

/** CodeMirror's modifiers, by the words it reads in any case; `mod` is the platform's. */
const MODIFIERS = new Map([
  ["shift", "Shift"],
  ["s", "Shift"],
  ["alt", "Alt"],
  ["a", "Alt"],
  ["ctrl", "Ctrl"],
  ["control", "Ctrl"],
  ["c", "Ctrl"],
  ["meta", "Meta"],
  ["cmd", "Meta"],
  ["m", "Meta"],
]);

/**
 * A key in CodeMirror's notation as one platform reads it, as CodeMirror does (`Mod` is `Meta` on
 * a Mac, `Ctrl` elsewhere): the modifiers held, in the order `Alt`, `Ctrl`, `Meta`, `Shift`, then
 * the key's name, `Space` as `" "` (`Shift-Mod-k` is `Ctrl-Shift-k` off a Mac). Undefined unless it
 * is one stroke: modifiers, each followed by a hyphen, then a key's name, one character or a word
 * such as `Enter` or `F9` (`Mod-Enter`, `Shift-Alt-f`, `Mod--`). A sequence of strokes is no
 * control's key: the `plain` editor and `aria-keyshortcuts` know one. Two keys press the same
 * control where this gives the same text.
 *
 * A matcher of keyboard events builds an event's text in this form and tries what CodeMirror
 * tries, in its order: `event.key` with the modifiers held, `Shift` left out for a key of one
 * character (a shifted letter arrives as `K`); for one character with `Alt`, `Ctrl` or `Meta`, the
 * unshifted key of its `keyCode` (`w3c-keyname`'s `base`) with every modifier, `Shift` too (so
 * `Shift-Mod-k` matches `K` with Ctrl and Shift); for one character with `Shift`, `event.key`
 * with `Shift`. CodeMirror skips the second try for Ctrl with Alt on Windows (AltGr) and for Alt
 * alone on a Mac.
 */
export function strokeOf(key: string, mac: boolean): string | undefined {
  const parts = key.split(/-(?!$)/);
  const name = parts.pop() ?? "";
  if (!/^(?:\S|[A-Z][A-Za-z0-9]+)$/u.test(name)) return undefined;
  const held = new Set<string | undefined>(
    parts.map((part) =>
      part.toLowerCase() === "mod" ? (mac ? "Meta" : "Ctrl") : MODIFIERS.get(part.toLowerCase()),
    ),
  );
  if (held.has(undefined)) return undefined;
  const order = ["Alt", "Ctrl", "Meta", "Shift"].filter((m) => held.has(m));
  return [...order, name === "Space" ? " " : name].join("-");
}

/** F1 to F24: keys that neither type nor move. */
const FUNCTION_KEY = /^F([1-9]|1[0-9]|2[0-4])$/;

/**
 * Whether a stroke (`strokeOf`'s form) types or moves in an editor: no Ctrl, Alt or Meta held,
 * and no F1 to F24 (a letter, `Shift-x`, Enter, Tab, Escape, the arrows). Such a key is the
 * editor's: `defineControl` refuses it, and the editor presses no control on it (D138). Why:
 * a bare key as a control's would stop typing, and Escape then Tab must still leave the editor.
 */
export function typesOrMoves(stroke: string): boolean {
  const parts = stroke.split(/-(?!$)/);
  const name = parts.pop() ?? "";
  return (
    !parts.some((held) => held === "Alt" || held === "Ctrl" || held === "Meta") &&
    !FUNCTION_KEY.test(name)
  );
}

/**
 * The names of keys, as `KeyboardEvent.key` gives them (UI Events), that a control's key may name
 * besides a character and F1 to F24. CodeMirror matches a key by that name, so any other (`ENTER`,
 * `Return`) is a key no press ever gives.
 */
const NAMED_KEYS = new Set([
  "Enter",
  "Tab",
  "Escape",
  "Backspace",
  "Delete",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

/**
 * What is wrong with a site's control's key: not one stroke, a name no key has, a key that types
 * or moves, a key a control has on either platform, or the reader's chord.
 */
function keyProblem(key: string): string | undefined {
  const stroke = strokeOf(key, false);
  if (stroke === undefined)
    return `${JSON.stringify(key)} is no key in CodeMirror's notation, like "Mod-Shift-k"`;
  const name = stroke.split(/-(?!$)/).at(-1) ?? "";
  if (name.length > 1 && !NAMED_KEYS.has(name) && !FUNCTION_KEY.test(name))
    return `${JSON.stringify(key)} names no key: a character, F1 to F24, or a key's name as the browser gives it, like "Enter" or "ArrowUp"`;
  if (typesOrMoves(stroke))
    return `${JSON.stringify(key)} types or moves in the editor: a control's key holds Ctrl, Alt or Meta (Mod), or is F1 to F24`;
  const taken = keys.find((other) =>
    [true, false].some((mac) => strokeOf(other.key, mac) === strokeOf(key, mac)),
  );
  if (taken) return `${JSON.stringify(key)} presses the control "${taken.name}"`;
  // The kernel reads any Enter with Ctrl or Meta, whatever else is held, as the reader's chord
  // to run (D115); `Mod` is one of the two on either platform.
  const held = stroke.split("-");
  return held.at(-1) === "Enter" && (held.includes("Ctrl") || held.includes("Meta"))
    ? `${JSON.stringify(key)} is the reader's chord to run, Enter with Ctrl or Meta`
    : undefined;
}

/** A function, under any member. */
const func = refine(unknown(), (value) =>
  typeof value === "function" ? undefined : "expected a function",
);

/** A site's definition: the members of `Control`, no other. */
const definitionSchema = object(
  {
    name: refine(string(), (name) =>
      !NAME.test(name)
        ? `${JSON.stringify(name)} is no name of a site's control: lower-case words with a dot between, like "acme.submit"`
        : registry.has(name)
          ? `a control named ${JSON.stringify(name)} exists`
          : undefined,
    ),
    key: optional(refine(string(), keyProblem)),
    command: optional(literal(true)),
    starts: optional(literal(true)),
    messages: optional(array(string())),
    says: optional(array(string())),
    needs: optional(array(string())),
    state: func,
    press: optional(func),
    view: optional(func),
  },
  { strict: true },
);

/**
 * Registers a site's control by its name, for the toolbar, `<paidia-control>` and `control()`.
 * The definition is a plain object; its own members and its lists are read once, checked and
 * kept in a frozen copy. A wrong member throws a `TypeError` that names it. A name has a dot
 * (`acme.submit`) and is defined once; a key is one stroke that no other control has, holds Ctrl,
 * Alt or Meta or is a function key, and is no Enter with Ctrl or Meta.
 */
export function defineControl(control: Control): void {
  const prototype: unknown =
    typeof control === "object" && control !== null ? Object.getPrototypeOf(control) : undefined;
  if (prototype !== Object.prototype && prototype !== null)
    throw new TypeError("defineControl(): expected a plain object, { name, state, … }");
  const definition = own(control);
  // The lists too are copied before the check: what is checked is what is kept, and no code of
  // the site runs between the check and the registry.
  const lists = definition as { messages?: unknown; says?: unknown; needs?: unknown };
  if (Array.isArray(lists.messages)) lists.messages = Array.from(lists.messages);
  if (Array.isArray(lists.says)) lists.says = Array.from(lists.says);
  if (Array.isArray(lists.needs)) lists.needs = Array.from(lists.needs);
  const issues: Issue[] = [];
  if (!definitionSchema.check(definition, "", issues))
    throw new TypeError(`defineControl(): ${formatIssues(issues)}`);
  const { name, key } = definition;
  const frozen = freeze(definition);
  registry.set(name, frozen);
  awaited.get(name)?.resolve(frozen);
  awaited.delete(name);
  if (key === undefined) return;
  keys = freeze([...keys, { name, key }]);
  for (const listener of [...keyListeners]) {
    try {
      listener();
    } catch (error) {
      // As a DOM listener's: reported, and the control stays defined.
      globalThis.reportError?.(error);
    }
  }
}

/** The definition by name, or undefined. */
export function controlNamed(name: string): Control | undefined {
  return registry.get(name);
}

/** The names of every control defined now, built-in ones first. */
export function controlNames(): string[] {
  const names = [...registry.keys()];
  return [...names.filter(isBuiltIn), ...names.filter((name) => !isBuiltIn(name))];
}

/** A playground's acknowledgement and who hears of it. */
interface Said {
  now: Acknowledgement | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
  readonly listeners: Set<() => void>;
}

const saids = new WeakMap<PlaygroundCore, Said>();

function saidOf(pg: PlaygroundCore): Said {
  let said = saids.get(pg);
  if (!said) {
    said = { now: undefined, timer: undefined, listeners: new Set() };
    saids.set(pg, said);
  }
  return said;
}

function tell(listeners: ReadonlySet<() => void>): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (error) {
      globalThis.reportError?.(error);
    }
  }
}

/** The controls already warned about a key their `says` leaves out: one warning each. */
const warnedSays = new Set<string>();

/**
 * Records what a press said for `ACKNOWLEDGED_MS`: a second press starts the time again, another
 * control's replaces it. Anything but `{ said: <key> }` with a key the translator has
 * (`isMessageKey`) and the control lists in `says` says nothing; a key `says` leaves out is
 * warned about once per control.
 */
function acknowledge(
  pg: PlaygroundCore,
  definition: Control,
  output: string | undefined,
  result: unknown,
) {
  const said: unknown =
    typeof result === "object" && result !== null && Object.hasOwn(result, "said")
      ? (result as { said: unknown }).said
      : undefined;
  if (!isMessageKey(said)) return;
  const name = definition.name;
  if (!definition.says?.includes(said)) {
    if (!warnedSays.has(name)) {
      warnedSays.add(name);
      console.warn(
        `The control "${name}" said ${JSON.stringify(said)}, which its \`says\` does not list: it says nothing.`,
      );
    }
    return;
  }
  const s = saidOf(pg);
  clearTimeout(s.timer);
  s.now = Object.freeze({ control: name, output, said });
  s.timer = setTimeout(() => {
    s.now = undefined;
    s.timer = undefined;
    tell(s.listeners);
  }, ACKNOWLEDGED_MS);
  tell(s.listeners);
}

/**
 * What the playground's controls say now (D143): the last press that said something, for
 * `ACKNOWLEDGED_MS` after it, whichever view drew the control. A live region says
 * `t(acknowledgement(pg).said)` when it begins, and nothing when it ends.
 */
export function acknowledgement(pg: PlaygroundCore): Acknowledgement | undefined {
  return saids.get(pg)?.now;
}

/**
 * Calls `listener` when an acknowledgement begins, starts again or ends; returns the way to stop.
 * The listener gets no argument: `acknowledgement(pg)` is undefined once it ended, and a new
 * object each time it began again. It is also called once the names of parts and groups can be read
 * (D174), for a control that stands for one. A listener that throws is reported, and the others
 * still hear.
 */
export function onAcknowledgement(pg: PlaygroundCore, listener: () => void): () => void {
  const s = saidOf(pg);
  s.listeners.add(listener);
  return () => s.listeners.delete(listener);
}

/**
 * What a playground's view offers the `expand` control (D173): only a view can fill the window, and
 * the control may stand anywhere (the toolbar, a `<paidia-control>`, a page's command button).
 */
export interface Expansion {
  /** Whether the playground fills the window; undefined while the view cannot make it. */
  readonly expanded: boolean | undefined;
  /** When it last filled the window or left it (`performance.now()`); `-Infinity`: never. */
  readonly since: number;
  /** Fills the window, or leaves it. */
  toggle(): Promise<void>;
}

const expansions = new WeakMap<PlaygroundCore, Expansion>();
const expansionListeners = new WeakMap<PlaygroundCore, Set<() => void>>();

/** The view of `pg` offers its expansion, or says that `expanded` changed: every control reads it again. */
export function offerExpansion(pg: PlaygroundCore, expansion: Expansion): void {
  expansions.set(pg, expansion);
  tell(expansionListeners.get(pg) ?? new Set());
}

/** What the view of `pg` offers, if one does. */
export const expansionOf = (pg: PlaygroundCore): Expansion | undefined => expansions.get(pg);

/** Calls `listener` at each `offerExpansion(pg)`; returns the way to stop. */
function onExpansion(pg: PlaygroundCore, listener: () => void): () => void {
  const listeners = expansionListeners.get(pg) ?? new Set();
  expansionListeners.set(pg, listeners.add(listener));
  return () => listeners.delete(listener);
}

/** The snapshot a control reads: the model's, with what the view adds. */
export function controlSnapshot(pg: PlaygroundCore, view: ViewFacts = {}): ControlSnapshot {
  const {
    phase,
    state,
    outputs,
    progress,
    usesError,
    language,
    readOnly,
    keymap,
    examples,
    capabilities,
    disable,
  } = pg.snapshot;
  // A name that is no output's is read by a chunk (D174): the controls draw again once it is in.
  const shown = shownBy(pg, language, view.output, () => tell(saidOf(pg).listeners));
  return {
    phase,
    state,
    outputs,
    progress,
    usesError,
    capabilities,
    disable,
    language: language && {
      name: language.name,
      download: language.download,
      foreign: language.foreign,
      outputs: language.outputs,
    },
    // A feature's keys are there once it is in: a model from `createModel()` has no `pinned`.
    pinned: Object.keys(pg.snapshot.pinned ?? {}),
    steps: language?.steps,
    session: pg.snapshot.session,
    share: pg.snapshot.share,
    canUndoReset: pg.snapshot.canUndoReset,
    history: pg.snapshot.history,
    editorRung: pg.snapshot.editorRung,
    hints: pg.snapshot.hints,
    tests: pg.snapshot.tests,
    expanded: expansionOf(pg)?.expanded,
    readOnly: view.readOnly ?? readOnly,
    keymap,
    wrap: pg.snapshot.wrap,
    examples: view.examples ?? examples,
    ...(view.output === undefined ? {} : { output: view.output }),
    ...(shown && { shown }),
    ...(view.title === undefined ? {} : { title: view.title }),
    ...(view.notice === undefined ? {} : { notice: view.notice }),
  };
}

/**
 * A control by name, bound to a playground. `view` gives what only the view knows (the
 * output it stands for, how many `examples`, `readOnly`), read at every call so a changing prop is
 * followed. Reads go through the playground passed in, so a
 * tracked playground (`@paidia/solid`) makes a read in a reactive scope follow the model.
 */
export function control(
  pg: PlaygroundCore,
  name: string,
  view: () => ViewFacts = () => ({}),
): BoundControl {
  const definition = registry.get(name);
  if (!definition) throw new RangeError(`No control is named "${name}"`);
  const builtIn = isBuiltIn(name);
  /** The snapshot with this control's acknowledgement, if the last one is its own. */
  const snapshot = (): ControlSnapshot => {
    const facts = view();
    const now = acknowledgement(pg);
    const mine = now?.control === name && now.output === facts.output;
    return { ...controlSnapshot(pg, facts), ...(mine ? { acknowledged: now.said } : {}) };
  };
  return {
    name,
    state(t) {
      // Its own members, each read once, inheriting nothing: what a view reads is what this
      // gave, whatever a getter, a proxy or `Object.prototype` says.
      const state = own(definition.state(snapshot(), t));
      // A site's control is never the reader's act (D115): only a built-in one names it.
      if (!builtIn) delete (state as { act?: unknown }).act;
      return state;
    },
    async press(event) {
      const s = snapshot();
      try {
        acknowledge(pg, definition, s.output, await definition.press?.(pg, event, s));
      } catch {
        // A refused or failed run is the output's status; a press has nothing more to say.
      }
    },
    subscribe(listener) {
      const offModel = pg.subscribe(listener);
      const offSaid = onAcknowledgement(pg, listener);
      const offExpansion = onExpansion(pg, listener);
      return () => {
        offModel();
        offSaid();
        offExpansion();
      };
    },
  };
}

/** A `commandfor` button's press of a built-in control (D91): loads it if it is lazy, then presses it. */
export async function pressControl(
  pg: PlaygroundCore,
  name: string,
  event: Event,
  facts: ViewFacts = {},
): Promise<void> {
  await loadControl(name);
  await control(pg, name, () => facts).press(event);
}
