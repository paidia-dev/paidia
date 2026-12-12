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
import { freeze } from "../../protocol/freeze.ts";
import type { Keymap } from "../editor.ts";
import type { MessageKey, Translator } from "../i18n.ts";
import type { Playground, PlaygroundSnapshot } from "../facade.ts";
import { CONTROLS, type ControlRow, type LazyControl } from "./builtin.ts";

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
  readonly outputs: readonly { readonly id: string; readonly triggers: readonly string[] }[];
}

/**
 * What a control's `state` and `press` read: the model's snapshot (D117: the package, the
 * read-only flag, the keymap and the example count are keys of it), and the one output a
 * control acts on, which only the view that draws it knows (a `<paidia-output>`'s Run,
 * Refresh, Stop); else the playground's own. All plain data, so a test builds one by hand.
 */
export type ControlSnapshot = Pick<
  PlaygroundSnapshot,
  | "phase"
  | "state"
  | "outputs"
  | "progress"
  | "usesError"
  | "readOnly"
  | "keymap"
  | "examples"
  | "capabilities"
> & {
  readonly language: ControlLanguage | undefined;
  /** The outputs a reader pinned (D90). */
  readonly pinned?: readonly string[] | undefined;
  readonly output?: string | undefined;
  /** The playground's title: what Download names its file after (D91). */
  readonly title?: string | undefined;
  /**
   * The view draws Run itself and names the site's remote in it (`configure({ sandbox: {
   * consent: "notice" } })`, the default): its label reads "Run on {host}" until the reader agrees.
   */
  readonly notice?: boolean | undefined;
};

export interface Control {
  /** Built-in names never contain a dot; a third party's do (`acme.submit`). */
  readonly name: string;
  /** The catalogue keys its state says: a test checks that each exists. */
  readonly messages?: readonly MessageKey[];
  /** The modules (rows of `modules.ts`) its press needs; the view loads them before it draws the control. */
  readonly needs?: readonly string[];
  /**
   * The key that presses it on every rung of the editor, in CodeMirror's notation (`Mod-Enter`,
   * `Shift-Alt-f`); its button says it in `aria-keyshortcuts`. A key is a way to press it, not
   * the reader's act: admission judges the event itself (D115).
   */
  readonly key?: string;
  /**
   * A button of the page presses it with `command="--<name>"`. Every built-in control is a
   * command; a site's is one only if it says so, since markup a stranger wrote may name it.
   */
  readonly command?: true;
  /** Pure: what to show for this snapshot. */
  state(snapshot: ControlSnapshot, t: Translator): ControlState;
  /**
   * The press, with the reader's event. Presses never reject: a run's failure is the
   * output's status, not the press's.
   */
  press?(pg: Playground, event: Event | undefined, snapshot: ControlSnapshot): void | Promise<void>;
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
  /** Tells the listener when the playground changed, so `state` may have; returns the way to stop. */
  subscribe(listener: () => void): () => void;
}

/**
 * What a view knows that the model does not, or knows better: the output it stands for, and
 * a `readOnly`, `keymap` or `examples` count of its own (the page's examples, for one), which
 * replace the model's.
 */
export interface ViewFacts {
  readonly output?: string | undefined;
  /** The playground's title (the element's `title`, else its `label`). */
  readonly title?: string | undefined;
  readonly readOnly?: boolean | undefined;
  readonly keymap?: Keymap | undefined;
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

/** The definition by name, loading a lazy built-in one first; undefined for a name nothing defines. */
export async function loadControl(name: string): Promise<Control | undefined> {
  const known = registry.get(name);
  const row = rows.get(name);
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
}

/** Every control with a key: the table's rows, then the site's in the order they were defined. */
let keys: readonly KeyedControl[] = freeze(
  CONTROLS.flatMap((row) => (row.key === undefined ? [] : [{ name: row.name, key: row.key }])),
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

/**
 * Registers a control by its name, for the toolbar, `<paidia-control>` and `control()`.
 * A built-in name is taken; a third party's name has a dot (`acme.submit`) and is defined once.
 */
export function defineControl(control: Control): void {
  const { name } = control;
  if (!/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(name))
    throw new TypeError(`A control's name has a dot, like "acme.submit": "${name}"`);
  if (isBuiltIn(name) || registry.has(name))
    throw new TypeError(`A control named "${name}" exists`);
  registry.set(name, control);
  if (control.key === undefined) return;
  keys = freeze([...keys, { name, key: control.key }]);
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

/** The snapshot a control reads: the model's, with what the view adds. */
export function controlSnapshot(pg: Playground, view: ViewFacts = {}): ControlSnapshot {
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
  } = pg.snapshot;
  return {
    phase,
    state,
    outputs,
    progress,
    usesError,
    capabilities,
    language: language && {
      name: language.name,
      download: language.download,
      foreign: language.foreign,
      outputs: language.outputs,
    },
    pinned: Object.keys(pg.snapshot.pinned),
    readOnly: view.readOnly ?? readOnly,
    keymap: view.keymap ?? keymap,
    examples: view.examples ?? examples,
    ...(view.output === undefined ? {} : { output: view.output }),
    ...(view.title === undefined ? {} : { title: view.title }),
    ...(view.notice === undefined ? {} : { notice: view.notice }),
  };
}

/**
 * A control by name, bound to a playground. `view` gives what only the view knows (the
 * `keymap` it was given, how many `examples`, `readOnly`, the `output` it stands for), read at
 * every call so a changing prop is followed. Reads go through the playground passed in, so a
 * tracked playground (`paidia/solid`) makes a read in a reactive scope follow the model.
 */
export function control(
  pg: Playground,
  name: string,
  view: () => ViewFacts = () => ({}),
): BoundControl {
  const definition = registry.get(name);
  if (!definition) throw new RangeError(`No control is named "${name}"`);
  return {
    name,
    state: (t) => definition.state(controlSnapshot(pg, view()), t),
    async press(event) {
      try {
        await definition.press?.(pg, event, controlSnapshot(pg, view()));
      } catch {
        // A refused or failed run is the output's status; a press has nothing more to say.
      }
    },
    subscribe: (listener) => pg.subscribe(listener),
  };
}

/** A `commandfor` button's press of a built-in control (D91): loads it if it is lazy, then presses it. */
export async function pressControl(
  pg: Playground,
  name: string,
  event: Event,
  facts: ViewFacts = {},
): Promise<void> {
  await loadControl(name);
  await control(pg, name, () => facts).press(event);
}
