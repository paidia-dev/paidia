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
import type { Keymap } from "../editor.ts";
import type { MessageKey, Translator } from "../i18n.ts";
import type { Playground, PlaygroundSnapshot } from "../playground.ts";
import { BUILT_IN } from "./builtin.ts";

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

/**
 * The facts of a playground a control's state reads that the model's snapshot does not carry:
 * the package's declared outputs and language (known once it loaded), and what the view that
 * draws the control knows of itself. All plain data, so a test builds one by hand.
 */
export interface ControlFacts {
  /** The outputs the package declares (`pg.outputs`). */
  readonly declared: readonly { readonly id: string; readonly triggers: readonly string[] }[];
  /** The language, once its package loaded. */
  readonly language?: { readonly name: string; readonly download: number } | undefined;
  /** The one output a control acts on (a `<paidia-output>`'s Run, Refresh, Stop); else the playground's own. */
  readonly output?: string | undefined;
  /** The editor refuses edits: the site's text is what the reader sees. */
  readonly readOnly?: boolean | undefined;
  /** The editor's key bindings. */
  readonly keymap?: Keymap | undefined;
  /** How many examples the page or the package offers. */
  readonly examples?: number | undefined;
  /**
   * The view draws Run itself and names the site's remote in it (`configure({ sandbox: {
   * consent: "notice" } })`, the default): its label reads "Run on {host}" until the reader agrees.
   */
  readonly notice?: boolean | undefined;
}

/** What a control's `state` and `press` read: the model's snapshot parts it draws from, and the facts. */
export type ControlSnapshot = Pick<
  PlaygroundSnapshot,
  "phase" | "state" | "outputs" | "progress" | "usesError"
> &
  ControlFacts;

export interface Control {
  /** Built-in names never contain a dot; a third party's do (`acme.submit`). */
  readonly name: string;
  /** The catalogue keys its state says: a test checks that each exists. */
  readonly messages?: readonly MessageKey[];
  /** The modules (rows of `modules.ts`) its press needs; the view loads them before it draws the control. */
  readonly needs?: readonly string[];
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

/** What a view adds to the facts it knows of itself (`ControlFacts` less what the model holds). */
export type ViewFacts = Partial<Omit<ControlFacts, "declared">>;

/** Built-in names are taken; the built-in definitions are data (`builtin.ts`). */
const registry = new Map<string, Control>(BUILT_IN.map((c) => [c.name, c]));
const reserved = new Set(registry.keys());

/**
 * Registers a control by its name, for the toolbar, `<paidia-control>` and `control()`.
 * A built-in name is taken; a third party's name has a dot (`acme.submit`) and is defined once.
 */
export function defineControl(control: Control): void {
  const { name } = control;
  if (!/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(name))
    throw new TypeError(`A control's name has a dot, like "acme.submit": "${name}"`);
  if (reserved.has(name) || registry.has(name))
    throw new TypeError(`A control named "${name}" exists`);
  registry.set(name, control);
}

/** The definition by name, or undefined. */
export function controlNamed(name: string): Control | undefined {
  return registry.get(name);
}

/** The names of every control defined now, built-in ones first. */
export function controlNames(): string[] {
  return [...registry.keys()];
}

/** The snapshot a control reads: the model's, with the facts the model and the view know. */
export function controlSnapshot(pg: Playground, view: ViewFacts = {}): ControlSnapshot {
  const { phase, state, outputs, progress, usesError } = pg.snapshot;
  const language = pg.language;
  return {
    phase,
    state,
    outputs,
    progress,
    usesError,
    declared: pg.outputs,
    language: language && { name: language.name, download: language.download },
    ...view,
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
