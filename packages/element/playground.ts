/**
 * `<paidia-playground>`'s implementation (docs/plan.md D69): a `PlaygroundModel`
 * model made from the element's attributes and children, the plain-DOM view
 * (`packages/view`, D118) in a shadow root, and the model's events and state on
 * the element. Loaded by the shell when its `load` attribute says (shell.ts).
 *
 * Every attribute is a row of `ATTRIBUTES` (D139) and is read one way: by its row's type, through
 * the row's function here. The model's options are what the `update` and `remake` rows give; a
 * change of an `update` row goes to the model's `update()`, of a `remake` row makes a new model
 * with the code as it is, of a `view` row draws the view again.
 */
import { cellOf, cellsOf } from "../core/cells.ts";
import { controlNamed, isBuiltIn, pressControl } from "../core/controls/index.ts";
import { lineFeeds } from "../core/dedent.ts";
import { warnUnknownKeys } from "../core/message-keys.ts";
import {
  createPlayground,
  type PlaygroundModel,
  type PlaygroundOptions,
  type PlaygroundUpdate,
} from "../core/facade.ts";
import { exampleParts } from "../core/examples.ts";
import { foreignTexts } from "../core/foreign-texts.ts";
import { forwarded, type PlaygroundEvents } from "../core/model/events.ts";
import { notCome } from "../core/not-come.ts";
import { refreshStyles } from "../core/styles.ts";
import { PRESS_MS } from "../kernel/index.ts";
import { wrongSettings } from "../protocol/outputs.ts";
import {
  ATTRIBUTES,
  type AttributeValue,
  type OptionOf,
  optionOf,
  type PlaygroundAttribute,
  SESSION_NAME,
} from "../data/attributes.ts";
import { type Note, readNotes } from "../data/notes.ts";
import { argsFault } from "../data/page-args.ts";
import type { StatesSource } from "../data/states.ts";
import { keepsStop } from "../data/toolbar.ts";
import { parseVariant } from "../data/variant.ts";
import {
  type ExampleEntry,
  mountPlayground,
  NO_CONTROL,
  type PlaygroundView,
  type PlaygroundViewOptions,
} from "../view/playground.ts";
import { fieldsOf, keepFields } from "../core/fields.ts";
import { isOwn, type Opened, openedOf, reopen, sayWork, workIn } from "../core/opened.ts";
import { type Beside, besideOf, pressFor } from "../core/pressed-for.ts";
import { tellReader } from "../core/said.ts";
import { sharedPart } from "../core/share-address.ts";
import { announce, modelOf } from "./bind.ts";
import { bringShared } from "./bring.ts";
import { adoptElementStyles, fire, setStates } from "./common.ts";
import {
  codeAs,
  codeOf,
  parsedOf,
  colouredOf,
  languageClass,
  notesOn,
  shownOf,
  preOf,
  templateContent,
  type TEMPLATES,
  programIn,
  programOf,
  takenBy,
  type Seen,
  trackSends,
} from "./early.ts";
import type { Held } from "./held.ts";
import { attributeValue, tell } from "./read.ts";
import {
  type AttributeHandlers,
  type Factory,
  type Implementation,
  onceTurned,
  wake,
} from "./shell.ts";
import type { PlaygroundHeld, PlaygroundMembers, TabsMembers } from "./specs.ts";

type Table = typeof ATTRIBUTES;

/**
 * The notes of the page's `<template data-notes>` (D96): its JSON, checked by the notes' schema;
 * anything else is none.
 */
function notesOf(host: Element): readonly Note[] {
  const template = host.querySelector(":scope > template[data-notes]");
  return template instanceof HTMLTemplateElement ? readNotes(templateContent(template)) : [];
}

/** The text of the page's first `<template data-role>` child, as it is (JSON, for the build's own). */
function rawTemplate(host: Element, role: string): string | undefined {
  const template = host.querySelector(`:scope > template[data-${role}]`);
  return template instanceof HTMLTemplateElement ? templateContent(template) : undefined;
}

/**
 * What the element reads beside its code: the templates that are properties too, and those that are
 * not (D225). It reads each at the start and again when it changes.
 */
type Content = keyof typeof TEMPLATES | "notes" | "shown" | "outputs" | "states";

/** The rows that the attributes `notes` and `shown` have a say in. */
const GATED: readonly Content[] = ["afterCode", "files", "notes", "shown"];

/** What a `diff` host needs (D90): a chunk of its own, loaded with the first. */
const DIFF_HOST = { load: () => import("./diff-host.ts") };
type DiffHost = Awaited<ReturnType<typeof DIFF_HOST.load>>;
/** An attribute's option: the model's, or the view's for a `view` row. */
type Option = { [K in PlaygroundAttribute]: OptionOf<Table, K> }[PlaygroundAttribute];
/** The attribute whose option is `O`. */
type NameOf<O extends Option> = {
  [K in PlaygroundAttribute]: OptionOf<Table, K> extends O ? K : never;
}[PlaygroundAttribute];
/** The value of the attribute whose option is `O`, read by its row's type. */
type Given<O extends Option> = AttributeValue<Table[NameOf<O>]>;

/**
 * What each attribute gives, by its option: an `update` or `remake` row, the model's option of
 * that name (nothing where the model has none: `diff` acts on the element); a `view`
 * row, nothing: what it does is done when it is called, and the view is drawn again.
 */
type Rows = {
  readonly [O in Option]: (
    value: Given<O>,
  ) => Table[NameOf<O>]["live"] extends "view"
    ? void
    : O extends keyof PlaygroundOptions
      ? PlaygroundOptions[O] | undefined
      : void;
};

/** Each option's attribute. */
const NAMES = Object.fromEntries(
  Object.entries(ATTRIBUTES).map(([name, row]) => [optionOf(name, row), name]),
) as Record<Option, PlaygroundAttribute>;

/** The rows a change of which makes a new model. */
const REMAKE = Object.entries(ATTRIBUTES).flatMap(([name, row]) =>
  row.live === "remake" ? [name] : [],
);

/** How long a disconnected element keeps its model, for a move in the DOM done by removing and inserting. */
const GRACE_MS = 30_000;

/** What the model of `cell` sends beside its code, once it has one. */
const besideOfCell = (cell: Element | undefined): Beside | undefined => {
  const model = (cell as Partial<PlaygroundMembers> | undefined)?.playground;
  return model && besideOf(model);
};

/** `tabs`: the outputs' ids, `all` (also empty, and `tabs`) or `none`. */
function tabsOf(list: readonly string[] = []): "all" | "none" | string[] {
  if (list.length === 0 || (list.length === 1 && (list[0] === "all" || list[0] === "tabs")))
    return "all";
  if (list.length === 1 && list[0] === "none") return "none";
  return [...list];
}

/**
 * A model's event on the host, as `model.onEvent` heard it (D137): its name, its detail and
 * whether it may be cancelled, bubbling and composed. A listener of the page that cancels it
 * cancels it for the feature that emitted it. A name that is neither the
 * framework's (`playground-…`) nor a site feature's (with a dot) is never dispatched: no platform
 * event (`click`, `submit`, `command`) comes from a model.
 */
export function forward(host: EventTarget, event: CustomEvent): void {
  const { type, detail, cancelable } = event;
  if (!forwarded(type)) return;
  const own = new CustomEvent(type, { detail, bubbles: true, composed: true, cancelable });
  if (!host.dispatchEvent(own)) event.preventDefault();
}

/**
 * The words of `toolbar`. Where `configure({ defaults })` alone starts the playground by itself, the
 * attribute keeps Stop (D228): it may be a page's content's, and the build that wrote it did not know.
 * With `autorun` in the markup it is taken as it is: the site's own, or one that the build has seen to.
 */
export function toolbarOf(host: Element): readonly string[] {
  const words = attributeValue(host, ATTRIBUTES, "toolbar") ?? [];
  const byDefault =
    host.getAttribute("autorun") === null && attributeValue(host, ATTRIBUTES, "autorun");
  return byDefault && host.getAttribute("toolbar") !== null ? keepsStop(words) : words;
}

/**
 * The control a `commandfor` button's `command="--<name>"` presses (D137): any built-in one, and a
 * site's only if its definition says `command: true`, since markup a stranger wrote may name it.
 * Undefined for anything else, which is ignored.
 */
export function commandControl(command: unknown): string | undefined {
  const name = typeof command === "string" ? /^--(.+)$/.exec(command)?.[1] : undefined;
  if (name === undefined) return undefined;
  return isBuiltIn(name) || controlNamed(name)?.command === true ? name : undefined;
}

/** How many texts the element reported a site may still write into its light DOM: an echo of one is ignored (D118). */
const ECHO_WINDOW = 32;

class PaidiaPlaygroundImpl implements Implementation<Table, PlaygroundHeld>, PlaygroundMembers {
  readonly #host: HTMLElement;
  readonly #states: Set<string> | undefined;
  readonly #internals: ElementInternals | undefined;
  /** What the page set as the element's own properties, which the shell holds (D225). */
  readonly #held: Held<PlaygroundHeld>;
  /** What the toolbar's indicator draws now (D106): the states `busy` and `problem`. */
  #indicator: "none" | "busy" | "failed" = "none";
  /** The view fills the window (D173). */
  #expanded = false;
  #model: PlaygroundModel | undefined;
  /** The model `playground-bind` last named. */
  #told: PlaygroundModel | undefined;
  /** The `remake` rows' attributes the model was made with. */
  #made = "";
  #view: PlaygroundView | undefined;
  #offModel: (() => void) | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The code a page set, or the element kept when its model went, until the next model holds it. */
  #code: string | undefined;
  /** The kept code was foreign (a share link's, D105): the next model holds it as foreign too. */
  #foreign = false;
  /** What it was, the playground's own program or an example (D263), and in which language. */
  #opened: Opened = {};
  /** What the reader gave its fields (D91). */
  #fields: ReturnType<typeof fieldsOf> | undefined;
  /** Whether the kept code or the fields are work of the reader's (D270); nothing where the site wrote the code. */
  #work: boolean | undefined;
  #language: string | undefined;
  /** What each row of `#content` gave when the model last took it, as JSON. */
  readonly #applied = new Map<string, string | undefined>();
  /** The package against whose outputs `live` was last read. */
  #liveRead: unknown;
  /** The same of `args`. */
  #argsRead: unknown;
  #waiting: { resolve: (model: PlaygroundModel) => void; reject: (error: unknown) => void }[] = [];
  #queued: ((model: PlaygroundModel) => void)[] = [];
  /** A disconnection waits for the end of the task: a removal and reinsertion in one keeps everything. */
  #leaving = false;
  /**
   * What the light DOM's code was when the element last read it (`codeOf()`, a `diff` host's signs included):
   * a change of it is the page's write, and another way to read the same text is none.
   */
  #seen: string | undefined;
  /**
   * The page's own text, which Reset and `value = null` bring back: the light DOM's at the start, then each
   * text the page wrote there that was neither an echo of the element's reports (D118) nor one of the page's
   * foreign texts (D115). As `#seen` is; `#page()` reads it. It outlives the models.
   */
  #own: string | undefined;
  /** What the page's own text was for the last model, which reads it as it then was with `diff` or without. */
  #given: string | undefined;
  /** Takes the page's computed outputs back from the model, but those that a run has replaced. */
  #unseed: (() => void) | undefined;
  #watcher: MutationObserver | undefined;
  /** The texts reported since the site last wrote, by this model and those before it: an echo of one is ignored. */
  #reported: string[] = [];
  /** What the form was last given (`#setForm`). */
  #form: { value: string; state: string | null } | undefined;
  /** The reader changed the code since the element last fired `change`. */
  #dirty = false;
  #disabled = false;
  /** A model of this element took the `autorun` mark (D123): no later one does. */
  #autoran = false;
  /** What a `diff` host needs, once it is loaded (D90); the model waits for it. */
  #diff: DiffHost | undefined;
  /** What each attribute gives (D139). */
  readonly #rows: Rows = {
    dependsOn: (list) => (list && list.length > 0 ? list : undefined),
    argv: (value) => value || undefined,
    label: (value) => value || undefined,
    tabs: () => {},
    editor: (value) => value,
    // The fields the page asked for (D91): none listed is every one the output declares, a list
    // names the kinds.
    inputs: (list) => (list?.length === 0 ? true : list),
    readOnly: (on) => on || this.#disabled,
    // The page's mark, or the site's default for every playground (D123); only one model of an
    // element carries it, so that a remade or reconnected playground never runs again.
    autorun: (on) =>
      this.#autoran || !on
        ? undefined
        : {
            near: this.#host,
            // The text when the element was first seen, not what the children are now (D123).
            code: this.#pageCode(parsedOf(this.#host) ?? codeOf(this.#host)),
          },
    diff: () => {},
    bands: (on) => on,
    precompute: () => {},
    markers: (value) => {
      const given = this.#held.has("markers") ? this.#held.get("markers") : value;
      const diff = this.#differ()?.withDiff(given, codeOf(this.#host));
      return diff ? diff.markers : given;
    },
    toolbar: () => {},
    keymap: (value) => (value === "vim" ? value : undefined),
    live: () => {
      this.#liveRead = undefined;
      return this.#held.get("live");
    },
    start: (value) => value,
    disable: (list) => list,
    // The attribute's words and the flags of the page's templates (D197): the hidden parts that
    // stand fixed.
    shown: () => {
      const shown = shownOf(this.#host);
      return shown.length > 0 ? shown : undefined;
    },
    // A name the model does not take is dropped, with one warning: markup never stops the
    // element (the property set from script and `createPlayground` throw, D98).
    session: (value) => {
      if (!value || SESSION_NAME.test(value)) return value || undefined;
      return this.#dropped(
        "session",
        value,
        'takes a name of letters, digits, ".", "_" and "-", at most 64, starting with a letter or digit; it runs without a session.',
      );
    },
    // As `session`: a word it does not take is dropped, with one warning.
    variant: (value) =>
      !value
        ? undefined
        : (parseVariant(value) ??
          this.#dropped(
            "variant",
            value,
            'takes "auto", "single", "threads", or indices of variants in the manifest\'s order; it is ignored.',
          )),
    // With no attribute the site's default holds, which the model reads itself (D175).
    preload: (value) => value,
    // What a build answered of the notes (D96), as the page's `<template data-notes>` holds them:
    // the feature checks them. With the attribute, the text after the code and the files count
    // (`TEMPLATES`).
    notes: (on) =>
      this.#held.has("noteList")
        ? this.#held.get("noteList")
        : on
          ? notesOf(this.#host)
          : undefined,
    // The form submits under the attribute's name as it is: the platform reads it.
    name: () => {},
    language: (value) => value ?? languageClass(preOf(this.#host)) ?? "",
    base: (value) => value || undefined,
    scope: (value) => value || undefined,
    remote: (value) => value || undefined,
    chrome: () => {},
    wrap: (on) => on,
    share: (on) => on,
    storage: () => {
      const storage = this.#held.get("storage");
      return storage === "none" ? undefined : storage;
    },
    storageKey: (value) => value || undefined,
    runTimeoutMs: (ms) => ms,
    followDelayMs: (ms) => ms,
    unstyled: () => refreshStyles(),
    // When the chunk loads, which is done once it is here (the shell waits for it, D110).
    load: () => {},
  };

  /** What a change of each attribute does, by its row's `live` (D139). */
  readonly attributes = Object.fromEntries(
    Object.entries(ATTRIBUTES).map(([name, row]) => {
      const option = optionOf(name, row) as Option;
      const give = this.#rows[option] as (value: unknown) => unknown;
      const change =
        row.live === "update"
          ? (value: unknown) => this.#update(option, give(value))
          : row.live === "remake"
            ? () => void this.#remakeIfChanged()
            : (value: unknown) => {
                give(value);
                this.#redraw();
              };
      return [option, change];
    }),
  ) as AttributeHandlers<Table>;

  /**
   * What the element reads beside its code, each row once (D225): `read` gives it now, `apply` gives
   * it to the model, by default as `update()`'s option of that name. One read at the start and after
   * every change: a page that swaps an exercise in place swaps all of it.
   */
  readonly #content: Readonly<
    Record<Content, { read: () => unknown; apply?: (model: PlaygroundModel, value: never) => void }>
  > = {
    setup: { read: () => this.#held.get("setup") },
    prelude: { read: () => this.#held.get("prelude") },
    tests: { read: () => this.#held.get("tests") },
    // A part fence's `stdin` (D152): the input's first text, the reader's from there.
    stdin: { read: () => this.#held.get("stdin") },
    args: {
      read: () => {
        this.#argsRead = undefined;
        return this.#held.get("args");
      },
    },
    // An exercise's (D172).
    hints: { read: () => this.#held.get("hints") },
    solution: { read: () => this.#held.get("solution") },
    // With the attribute `notes` (D96); the text after the code also while it is shown (D197).
    afterCode: { read: () => this.#held.get("afterCode") },
    files: { read: () => this.#held.get("files") },
    notes: { read: () => this.#give("notes") },
    shown: { read: () => this.#give("shown") },
    examples: { read: () => this.#held.get("examples"), apply: () => this.#redraw() },
    outputs: {
      read: () => rawTemplate(this.#host, "outputs"),
      apply: (model, text: string | undefined) => this.#seedStored(model, text),
    },
    states: {
      read: () => rawTemplate(this.#host, "states"),
      apply: (model, text: string | undefined) => this.#publishStates(model, text),
    },
  };

  readonly #contentRows = Object.keys(this.#content) as Content[];

  /** What a set of each property the shell holds does (D225): the model and the view take it. */
  readonly properties: Implementation<Table, PlaygroundHeld>["properties"] = {
    setup: () => this.#set("setup"),
    prelude: () => this.#set("prelude"),
    tests: () => this.#set("tests"),
    stdin: () => this.#set("stdin"),
    args: () => this.#set("args"),
    hints: () => this.#set("hints"),
    solution: () => this.#set("solution"),
    afterCode: () => this.#set("afterCode"),
    files: () => this.#set("files"),
    noteList: () => this.#set("notes"),
    examples: () => this.#set("examples"),
    live: () => this.#model?.update({ live: this.#give("live") }),
    storage: () => this.#model?.update({ storage: this.#give("storage") }),
    messages: () => {
      this.#warnMessages();
      this.#redraw();
    },
    markers: () => this.#model?.update(this.#marks()),
    // Read when the next model is made, and when the next editor is.
    editorExtensions: () => {},
    editorFactory: () => this.#redraw(),
  };

  constructor(
    host: HTMLElement,
    states: Set<string> | undefined,
    internals: ElementInternals | undefined,
    held: Held<PlaygroundHeld>,
    diff: DiffHost | undefined,
  ) {
    this.#host = host;
    this.#diff = diff;
    this.#states = states;
    this.#internals = internals;
    this.#held = held;
    this.#warnMessages();
    trackSends(host, () => besideOfCell(host)?.now());
    host.addEventListener("command", (event) => this.press(event));
    // A label of the element focuses its editor, as a label focuses a `<textarea>`: the click a
    // label sends to the element has the element itself as its first target.
    host.addEventListener("click", (event) => {
      if (event.composedPath()[0] === host && this.#host.isConnected) this.#model?.focus();
    });
    // The reader's `change`: they left the editor with a change made.
    host.addEventListener("focusout", (event) => {
      const next = (event as FocusEvent).relatedTarget;
      if (next instanceof Node && (host.contains(next) || host.shadowRoot?.contains(next))) return;
      this.#fireChange();
    });
  }

  // ---- the attributes

  /** The attribute whose option is `option`, read by its row's type. */
  #value<O extends Option>(option: O): Given<O> {
    return attributeValue(this.#host, ATTRIBUTES, NAMES[option]) as Given<O>;
  }

  /** What the attribute whose option is `option` gives now. */
  #give<O extends Option>(option: O): ReturnType<Rows[O]> {
    const row = this.#rows[option] as unknown as (value: Given<O>) => ReturnType<Rows[O]>;
    return row(this.#value(option));
  }

  /** What an attribute says, as the console shows it: its text, else the site's default for all. */
  #said(name: "tabs" | "toolbar"): string {
    return this.#host.getAttribute(name) ?? (this.#value(name) ?? []).join(" ");
  }

  /**
   * Says once which names of `live` are no output of the package, when the package is known (D228);
   * the model runs the others.
   */
  #readLive(model: PlaygroundModel): void {
    const language = model.language;
    if (!language || language === this.#liveRead) return;
    this.#liveRead = language;
    const live = this.#held.get("live");
    const names = typeof live === "string" ? [] : live;
    const has = language.outputs.map((output) => output.id);
    const strange = names.filter((name) => !has.includes(name));
    if (strange.length > 0)
      this.#dropped(
        "live",
        names.join(" "),
        `the package "${language.id}" has no output ${strange.map((name) => JSON.stringify(name)).join(", ")}; it has ${has.map((name) => JSON.stringify(name)).join(", ")}`,
      );
  }

  /**
   * Says once what of the page's `args` no output takes, when the package is known (D264). A name that an output
   * does not declare goes to its worker, which may know it.
   */
  #readArgs(model: PlaygroundModel): void {
    const language = model.language;
    if (!language || language === this.#argsRead) return;
    this.#argsRead = language;
    const args = this.#held.get("args");
    const text = this.#held.has("args") ? undefined : rawTemplate(this.#host, "args");
    if (!args && text) this.#dropped("data-args", text, argsFault(text));
    for (const [output, given] of Object.entries(args ?? {})) {
      const decl = language.outputs.find(({ id }) => id === output);
      const wrong = decl
        ? wrongSettings(decl, given)
        : `the package "${language.id}" has no output ${JSON.stringify(output)}`;
      if (wrong !== undefined) this.#dropped("args", JSON.stringify({ [output]: given }), wrong);
    }
  }

  /** An attribute's value the model does not take: none, and one warning that says what fits. */
  #dropped(attribute: string, value: string, fits: string): undefined {
    tell(this.#host, attribute, value, fits);
  }

  /** An `update` row changed: the model takes its option (D139). */
  #update(option: Option, value: unknown): void {
    const model = this.#model;
    if (!model) return;
    // They decide which templates count (D96, D197).
    if (option === "notes" || option === "shown") this.#refresh(GATED);
    else model.update({ [option]: value } as PlaygroundUpdate);
    this.#redraw();
  }

  /** The page set the property of this row: the model takes it in any case. */
  #set(name: Content): void {
    this.#applied.delete(name);
    this.#refresh([name]);
  }

  /**
   * The model takes what changed of these rows of `#content` since it last did, in one update. All of
   * them only once the page's code is taken (`#readPage`): the states are of that code.
   */
  #refresh(rows: readonly Content[]): void {
    const model = this.#model;
    if (!model) return;
    const update: Record<string, unknown> = {};
    const applies: (() => void)[] = [];
    for (const [name, value] of this.#changedContent(rows)) {
      const { apply } = this.#content[name];
      if (apply) applies.push(() => apply(model, value as never));
      else update[name] = value;
    }
    if (Object.keys(update).length > 0) model.update(update as PlaygroundUpdate);
    if ("files" in update) for (const element of takenBy(this.#host)) wake(element);
    for (const apply of applies) apply();
  }

  /** Those of `rows` that say something else than the last time this was asked of them. */
  #changedContent(rows: readonly Content[]): [Content, unknown][] {
    this.#warnGated();
    return rows.flatMap((name): [Content, unknown][] => {
      const value = this.#content[name].read();
      const now = JSON.stringify(value);
      const known = this.#applied.has(name) && this.#applied.get(name) === now;
      this.#applied.set(name, now);
      return known ? [] : [[name, value]];
    });
  }

  /**
   * The text after the code and the files hide code that a run evaluates, so they count only with the
   * attribute `notes` (D96), or, the text, while it is shown (D197): a template without it is said once. So is an
   * output of no playground (D262).
   */
  #warnGated(): void {
    const has = (role: string) => this.#host.querySelector(`:scope > template[data-${role}]`);
    if (notesOn(this.#host)) {
      if (this.#host.querySelector(":scope > template[data-output]:not([data-from])"))
        this.#dropped(
          "template",
          "data-output",
          "counts with `data-from`, the playground it is of",
        );
      return;
    }
    if (has("after") && !this.#held.has("afterCode") && !shownOf(this.#host).includes("after"))
      this.#dropped(
        "template",
        "data-after",
        'counts with the attribute `notes`, or shown="after"',
      );
    if (has("file") && !this.#held.has("files"))
      this.#dropped("template", "data-file", "counts with the attribute `notes`");
  }

  #warnMessages(): void {
    warnUnknownKeys(this.#held.get("messages") ?? {});
  }

  /** A `remake` row changed: a new model, if what the model was made with changed. */
  #remakeIfChanged(): Promise<void> | undefined {
    return this.#model && this.#identity() !== this.#made ? this.#remake() : undefined;
  }

  #identity(): string {
    return JSON.stringify(REMAKE.map((name) => this.#host.getAttribute(name)));
  }

  // ---- the model

  /** The model's options: what the `update` and `remake` rows give, and the element's children. */
  #options(): PlaygroundOptions {
    const host = this.#host;
    const given: Record<string, unknown> = {};
    for (const [name, row] of Object.entries(ATTRIBUTES)) {
      if (row.live === "view") continue;
      const option = optionOf(name, row) as Option;
      const value = this.#give(option);
      if (value !== undefined) given[option] = value;
    }
    const removed = this.#removed();
    const extensions = this.#held.get("editorExtensions");
    const beside: Record<string, unknown> = {};
    for (const name of [
      ...(["setup", "prelude", "tests", "stdin", "args"] as const),
      ...(["afterCode", "files", "hints", "solution"] as const),
    ]) {
      const value = this.#held.get(name);
      if (value !== undefined) beside[name] = value;
    }
    return {
      ...(given as Pick<PlaygroundOptions, "language">),
      // The model's original, which Reset brings back, is always the page's own text; the code the
      // element kept is loaded once the model is made (`#make`).
      code: this.#page(),
      ...(beside as Pick<PlaygroundOptions, keyof typeof TEMPLATES & keyof PlaygroundOptions>),
      ...(host.id ? { id: host.id } : {}),
      // The cells of this root: `id`s and `depends-on` look in the root the element is in (D92).
      cells: cellsOf(host.getRootNode()),
      ...(extensions ? { editorExtensions: extensions } : {}),
      element: host,
      ...(removed ? { removed } : {}),
    };
  }

  /** The `diff` module, while the element has `diff` (D90). */
  #differ(): DiffHost | undefined {
    return this.#value("diff") ? this.#diff : undefined;
  }

  /** A `diff` fence's deleted lines (D90). */
  #removed(): PlaygroundOptions["removed"] {
    return this.#differ()?.withDiff(undefined, codeOf(this.#host)).removed;
  }

  /** What the page marks (D90): `markers`, `bands`, and a `diff` fence's deleted lines. */
  #marks(): Pick<PlaygroundOptions, "markers" | "bands" | "removed"> {
    return { markers: this.#give("markers"), bands: this.#give("bands"), removed: this.#removed() };
  }

  /** The page's code: with `diff`, the "after" text of its `+` and `-` lines (D90). */
  #pageCode(text: string = codeOf(this.#host)): string {
    const diff = this.#differ();
    return diff ? diff.afterText(text) : text;
  }

  /**
   * Loads what a host needs that got its `diff` after its implementation was there; `then` runs once it is
   * there (at once when it is, or without `diff`), and `lost` where it did not come.
   */
  #withDiff(then: () => void, lost: (error: unknown) => void): Promise<void> | undefined {
    if (this.#diff || !this.#value("diff")) {
      then();
      return undefined;
    }
    return DIFF_HOST.load().then((module) => {
      this.#diff = module;
      then();
    }, lost);
  }

  #make(): PlaygroundModel {
    const wrote = this.#look();
    const options = this.#options();
    // Nobody had changed the page's own text: the next model has it as it is read now, with `diff` say.
    if (!this.#foreign && this.#code === this.#given) this.#code = undefined;
    this.#given = options.code;
    const model = createPlayground(options);
    // Whatever the page wrote since: a new text leaves the fields of a model that is there alone too.
    if (this.#fields) keepFields(model, this.#fields);
    if (wrote !== undefined) {
      // The page gave another text since the last model read it: a swap of the code beside the language,
      // say. It takes the place of the kept one, and of a stored or shared one, as it does in a model.
      model.loadText(wrote);
    } else if (this.#code !== undefined && (this.#foreign || this.#code !== options.code)) {
      // The kept code comes back as it was: a share link's text stays foreign, never the page's
      // (D105); any other text is the site's, as a write of `value` is.
      model.loadText(this.#code, this.#foreign ? { provenance: "foreign" } : {});
      if (this.#work !== undefined) sayWork(model, this.#work);
    }
    // It is the program that it was, not only its text: the example's, under its key (D263). Another package has not that one.
    const its = wrote === undefined && options.language === this.#language;
    if (its && !isOwn(this.#opened)) {
      void exampleParts(model, this.#opened.example);
      reopen(model, this.#opened);
    }
    this.#code = undefined;
    this.#foreign = false;
    this.#opened = {};
    this.#fields = undefined;
    this.#language = options.language;
    this.#model = model;
    if (options.autorun) this.#autoran = true;
    this.#made = this.#identity();
    // Every event the model makes, the framework's and a site feature's, reaches the page
    // from the element (D137). The change of the code is the form control's first (D118).
    const offEvents = model.onEvent((event) => {
      if (event.type === "playground-change") this.#changed(event.detail);
      else forward(this.#host, event);
    });
    const offState = model.subscribe(() => this.#sync(model));
    this.#offModel = () => {
      offEvents();
      offState();
    };
    // The model was made with the rest of it.
    this.#applied.clear();
    this.#changedContent(this.#contentRows);
    this.#seedStored(model, rawTemplate(this.#host, "outputs"));
    this.#publishStates(model, rawTemplate(this.#host, "states"));
    this.#setForm(model.code);
    this.#watchLight();
    for (const { resolve } of this.#waiting.splice(0)) resolve(model);
    for (const run of this.#queued.splice(0)) run(model);
    this.#sync(model);
    return model;
  }

  /**
   * The code changed here (`playground-change`): the form has the text before the page hears of
   * it, as `{ changes, code, by }`, and `input` follows the reader's edit.
   */
  #changed({ changes, code, by }: PlaygroundEvents["playground-change"]): void {
    this.#reported.push(code);
    if (this.#reported.length > ECHO_WINDOW) this.#reported.shift();
    this.#setForm(code);
    // The page gets its own copy: the model's detail is frozen (D137).
    fire(this.#host, "playground-change", {
      changes: changes.map((c) => ({ ...c })),
      code,
      by,
    });
    if (by === "reader") {
      this.#dirty = true;
      this.#host.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    }
  }

  /**
   * The code is what the form submits under the element's `name`. The store brings the reader's edits back, so
   * the browser gets a state to restore (`formRestore`) only of an edit that the store has not (`notKept`): any
   * other would put an older text over what another tab, another computer or the page's author wrote since
   * (D246). Three texts never are one: a foreign one, which a restore would make the reader's (D105), an
   * exercise's solution that nobody edited (D172), and an example, which would come back as the playground's
   * own program (D263).
   */
  #setForm(value: string): void {
    const model = this.#model;
    const lost = model?.state.notKept !== undefined && value !== this.#page();
    const theirs = model?.provenance === "foreign" || model?.snapshot.hints?.solution?.used;
    const state = model && lost && !theirs && isOwn(openedOf(model)) ? value : null;
    if (this.#form && this.#form.value === value && this.#form.state === state) return;
    this.#form = { value, state };
    this.#internals?.setFormValue(value, state);
  }

  /** `change`: the reader left the editor with a change made, after `value` holds the text. */
  #fireChange(): void {
    if (!this.#dirty) return;
    this.#dirty = false;
    this.#host.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /**
   * The page's text is live (D118): after start, a change of the code in the light DOM is the
   * site's new text, as a write of `value`, and so is a change of every other template the element
   * reads (`#content`, D225). An observer on the element's own subtree, never the document. A template's
   * content is a fragment of its own, outside the element's subtree: each template's is observed
   * too, so a template edited in place (`innerHTML`, `content`) counts as one replaced.
   */
  #watchLight(): void {
    this.#watcher?.disconnect();
    const init = { childList: true, subtree: true, characterData: true } as const;
    // Observing a node again only renews its options: each call takes in a template added since.
    const templates = () => {
      for (const template of this.#host.querySelectorAll("template"))
        watcher.observe(template.content, init);
    };
    const watcher = new MutationObserver((records) => {
      if (records.some((r) => r.type === "attributes" && r.target === this.#host)) this.#redraw();
      templates();
      this.#readPage();
    });
    // The caption too, HTML's own attribute, which is no row of the table.
    watcher.observe(this.#host, { ...init, attributeFilter: ["title"] });
    templates();
    this.#watcher = watcher;
  }

  /** Reads the page again after a change: its code first, then what is of that code. */
  #readPage(): void {
    this.#readCode();
    this.#refresh(this.#contentRows);
  }

  /**
   * Reads the page's code. Gives it if the page wrote another since the element last read it, one that is no
   * echo of a text the element reported (D118): a write of the site's, which starts the window again. That text
   * is the page's own from then on, unless it is one of the page's foreign texts: a site that writes a
   * stranger's program into its page does not make it its own (D115). Nothing while a `diff` host waits for
   * the module that reads its text.
   */
  #look(): string | undefined {
    if (this.#value("diff") && !this.#diff) return undefined;
    const written = codeOf(this.#host);
    if (written === this.#seen) return undefined;
    const first = this.#seen === undefined;
    this.#seen = written;
    if (!first && this.#echoes(written)) return undefined;
    this.#reported = [];
    const text = this.#pageCode(written);
    if (!this.#isForeign(written, text)) {
      this.#own = written;
      return first ? undefined : text;
    }
    // What a `diff` host reads in a stranger's program is the stranger's.
    if (text !== written) foreignTexts.add(text);
    if (!first) return text;
    // Written before this playground had loaded: its own text is the one the page was parsed with.
    this.#own = parsedOf(this.#host) ?? written;
    return this.#own === written ? undefined : text;
  }

  /**
   * Whether the light DOM's code is a text that the element reported (D118), as it is read back from there: a
   * last line break or the indentation may be gone.
   */
  #echoes(written: string): boolean {
    return this.#reported.some((text) => text === written || codeAs(this.#host, text) === written);
  }

  /** Whether what the page wrote is one of its foreign texts: as it stands there, or as a `diff` host reads it. */
  #isForeign(written: string, text: string): boolean {
    return foreignTexts.has(written) || (text !== written && foreignTexts.has(text));
  }

  /** The page's own text: what Reset brings back. */
  #page(): string {
    return this.#pageCode(this.#own);
  }

  /**
   * Takes the code that the page wrote into its light DOM since the element last read it: the code is it, and
   * Reset brings it back. Before a write of `value` and a form's reset too, which come before the observer
   * tells: of two writes the later one holds.
   */
  #readCode(): void {
    const text = this.#look();
    if (text === undefined) return;
    const model = this.#model;
    if (!model) {
      this.#keep(text);
      return;
    }
    model.update({ code: text });
    this.#given = this.#page();
    // Its marked lines, and a `diff` fence's inserted and deleted ones, are of the same text.
    const marks = this.#marks();
    if (this.#differ() || marks.markers?.length) model.update(marks);
    // The states count for the page's code as it was when they were given: they are given again.
    this.#applied.delete("states");
    this.#setForm(model.code);
  }

  /** What the next model holds. A foreign text that is written back stays foreign, as in `loadText` (D115). */
  #keep(text: string): void {
    if (text === this.#code) return;
    this.#code = text;
    this.#foreign = foreignTexts.has(text);
    this.#opened = {};
    this.#work = undefined;
  }

  /**
   * The site wrote `value`, after what it wrote into its light DOM before (`#readCode`): it replaces what is
   * there, as a write of a field's `value` does, and starts the window of echoes again. A text that a
   * framework gives back late is the wrapper's to tell apart (D219).
   */
  #siteWrote(text: string): void {
    this.#readCode();
    // The text that is there changes nothing, the window neither.
    if (text === this.value) return;
    this.#reported = [];
    const model = this.#model;
    if (!model) {
      this.#keep(text);
      return;
    }
    model.code = text;
    this.#setForm(model.code);
  }

  /**
   * The states of a proof a build wrote (D199): `<template data-states>` names the file, which the
   * `steps` feature fetches at the first press.
   */
  #publishStates(model: PlaygroundModel, text: string | undefined): void {
    if (text === undefined) return;
    try {
      const given = JSON.parse(text) as StatesSource;
      // The `steps` feature checks it, and fetches only from the page's own origin.
      model.publish({ ...given, src: new URL(given.src, document.baseURI).href });
    } catch {
      // Not JSON, or no address: no published states.
    }
  }

  /**
   * Outputs computed at build time: a list of snapshots, each checked by the model. They take the place of
   * the ones the page gave before, or go with them.
   */
  #seedStored(model: PlaygroundModel, text: string | undefined): void {
    this.#unseed?.();
    this.#unseed = undefined;
    if (text === undefined) return;
    try {
      const data: unknown = JSON.parse(text);
      if (Array.isArray(data)) this.#unseed = model.seed(data);
    } catch {
      // Not JSON: no stored outputs.
    }
  }

  /**
   * The element's states for CSS (`:state()`): the model's and its features' (`snapshot.states`,
   * D137), and the element's own: `mounted` or `static`, the indicator's `busy` and `problem`,
   * `edited`.
   */
  #sync(model: PlaygroundModel): void {
    // `mounted`: the shadow root draws; until then the page's own `<pre>` is the view (static.css).
    const wanted: string[] = [this.#view ? "mounted" : "static", ...model.snapshot.states];
    if (this.#indicator === "busy") wanted.push("busy");
    if (this.#indicator === "failed") wanted.push("problem");
    if (this.#expanded) wanted.push("expanded");
    if (model.code !== this.#page()) wanted.push("edited");
    setStates(this.#states, wanted);
    // The provenance (D115) and what the store keeps may change without the text: the form's state follows them.
    this.#setForm(model.code);
    this.#readLive(model);
    this.#readArgs(model);
  }

  #whenModel(): Promise<PlaygroundModel> {
    return this.#model
      ? Promise.resolve(this.#model)
      : new Promise((resolve, reject) => this.#waiting.push({ resolve, reject }));
  }

  #later(run: (model: PlaygroundModel) => void): void {
    if (this.#model) run(this.#model);
    else this.#queued.push(run);
  }

  /** A new model with the code as it is: a `remake` row changed (D139). */
  #remake(): Promise<void> | undefined {
    // A `diff` host's model needs the "after" text, so it waits for the module that makes it.
    return this.#withDiff(
      () => {
        if (!this.#model) return;
        const mounted = this.#view !== undefined;
        this.#drop();
        this.#make();
        if (!this.#host.isConnected) return;
        this.#tell(this.#model);
        if (mounted) this.#mount();
        else this.#show();
      },
      // The model that is there stays until then (D247).
      (error) => {
        if (this.#model)
          notCome(this.#model, async () => this.#remakeIfChanged(), "what `diff` needs", error);
      },
    );
  }

  /** `playground-bind`, when the model the page can use is another than the one last named. */
  #tell(model: PlaygroundModel | undefined): void {
    if (model === this.#told) return;
    this.#told = model;
    fire(this.#host, "playground-bind", { playground: model });
  }

  #drop(): void {
    const model = this.#model;
    if (!model) return;
    this.#unmount();
    announce(this.#host, undefined);
    this.#offModel?.();
    this.#offModel = undefined;
    this.#watcher?.disconnect();
    this.#watcher = undefined;
    this.#code = model.code;
    this.#foreign = model.provenance === "foreign";
    this.#opened = openedOf(model);
    this.#fields = fieldsOf(model);
    this.#work = workIn(model);
    this.#unseed = undefined;
    model.dispose();
    this.#model = undefined;
    this.#indicator = "none";
    setStates(this.#states, []);
  }

  #unmount(): void {
    this.#view?.destroy();
    this.#view = undefined;
  }

  /** What Download names its file after: the element's `title`, else its `label`. */
  #title(): string | undefined {
    return this.#host.getAttribute("title") || this.#value("label") || undefined;
  }

  /** What the view draws from the element's attributes and properties. */
  #viewOptions(): PlaygroundViewOptions {
    const host = this.#host;
    const coloured = colouredOf(host);
    const list = this.#held.get("examples");
    const model = this.#model as PlaygroundModel;
    // Built-in names and a site's, drawn once defined (D124); the view warns of any other.
    const toolbar = toolbarOf(host);
    return {
      chrome: this.#value("chrome") ?? "full",
      tabs: tabsOf(this.#value("tabs")),
      toolbar: toolbar.length > 0 ? toolbar : undefined,
      caption: host.getAttribute("title") || undefined,
      title: this.#title(),
      messages: this.#held.get("messages"),
      editorFactory: this.#held.get("editorFactory"),
      host,
      disabled: this.#disabled,
      ...(coloured ? { coloured } : {}),
      examples: list.length > 0 ? list : undefined,
      onExample: (example, event, replace) => this.#chosen(model, example, event, replace),
      onIndicator: (activity) => {
        this.#indicator = activity.kind;
        this.#sync(model);
      },
      onExpanded: (expanded) => {
        this.#expanded = expanded;
        this.#sync(model);
      },
      onUse: (id) => this.#goTo(id),
      onUnknown: (option, word) => {
        const { outputs = [], groups = [], id } = model.language ?? {};
        const has = [...outputs, ...groups].map((one) => JSON.stringify(one.id)).join(", ");
        const said = JSON.stringify(word);
        this.#dropped(
          option,
          this.#said(option),
          option === "tabs"
            ? `the package "${id}" has no output, part or group ${said}; it has ${has}`
            : `${said} ${NO_CONTROL}`,
        );
      },
    };
  }

  #redraw(): void {
    if (this.#view && this.#model) this.#view.update(this.#viewOptions());
  }

  /**
   * Draws the view in place of the page's own `<pre>`. With notes or marks, once the feature that draws
   * them is in: the page's code has them until then, as the view does from its first frame (D182,
   * D188). A feature that does not load holds nothing up.
   */
  #show(): void {
    const model = this.#model;
    if (this.#view || !model) return;
    const { markers, removed } = this.#marks();
    // On `plain` no marks are drawn: nothing to wait for.
    const marked = this.#value("editor") !== "plain" && (markers?.length || removed?.length);
    const drawn = [
      ...(this.#give("notes")?.length ? (["notes"] as const) : []),
      ...(marked ? (["marks"] as const) : []),
    ];
    if (drawn.length === 0) {
      this.#mount();
      return;
    }
    void Promise.allSettled(drawn.map((name) => model.feature(name))).then(() => {
      if (this.#model === model && !this.#view && this.#host.isConnected) this.#mount();
    });
  }

  #makeRoot(): ShadowRoot {
    const root = this.#host.attachShadow({ mode: "open" });
    // The editor's own `input` and `beforeinput` stop at the shadow root: the element's are the
    // ones the page hears, after `value` holds the text (D118).
    for (const type of ["input", "beforeinput"])
      root.addEventListener(type, (event) => event.stopPropagation());
    return root;
  }

  #mount(): void {
    const model = this.#model as PlaygroundModel;
    // The still picture goes, and the focus on its Run with it, unless the drawn one takes it (D230).
    const focused = this.#host.querySelector(":scope > .pg-static-run:focus") !== null;
    const root = this.#host.shadowRoot ?? this.#makeRoot();
    adoptElementStyles(root, this.#host);
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    this.#view = mountPlayground(mount, model, this.#viewOptions());
    if (focused) mount.querySelector<HTMLElement>(".pg-run")?.focus({ preventScroll: true });
    announce(this.#host, model);
    this.#sync(model);
  }

  /** A link to a cell this one builds on was followed: bring that cell into view and focus its editor. */
  #goTo(id: string): void {
    const root = this.#host.getRootNode();
    const target =
      root instanceof Document || root instanceof ShadowRoot ? root.getElementById(id) : null;
    if (!target) return;
    const go = () => {
      target.scrollIntoView({ block: "center" });
      modelOf(target)?.focus();
    };
    // In a tab that is not shown (D196) there is nothing to scroll to yet.
    const group = target.closest<HTMLElement & TabsMembers>("paidia-tabs");
    if (group) void group.show(target).then(go);
    else go();
  }

  /**
   * An example chosen in the menu. One of the page's own list is kept under its own key where edits are kept, as
   * the package's are by themselves (`feature("examples").open()`).
   */
  #chosen(model: PlaygroundModel, example: ExampleEntry, by: Event, replace: () => void): void {
    if (this.#give("storage") === undefined || this.#held.get("examples").length === 0) {
      replace();
      return;
    }
    const { id, code, stdin } = example;
    void model
      .feature("storage")
      .then(async (storage) => {
        const before = model.code;
        await storage.openKey(`${storage.key}:${id}`, code, { by, stdin });
        // The editor's Undo does not lead back to the program before, which is kept under its own key.
        if (model.code !== before) tellReader(model, "srCodeReplaced");
      })
      .catch(() => {});
  }

  // ---- Implementation

  /**
   * A command, also the one the shell kept from before this was there (D61, D110): pressed once the
   * model is made, unless it is older than a press may be by then (D115). The control presses with
   * the event and decides nothing here: whether it is the reader's act is the kernel's, which
   * judged it as it was dispatched (D153). With `saw`, a press of the still picture's Run, which is for that
   * program alone, and for a playground that is not disabled since.
   */
  press(event: Event, saw?: readonly Seen[]): void {
    const name = saw ? "run" : commandControl((event as Event & { command?: unknown }).command);
    if (name === undefined) return;
    this.#later((model) => {
      if (saw) pressFor(model, event, () => !this.#disabled && this.#stands(saw));
      if (performance.now() - event.timeStamp < PRESS_MS)
        void pressControl(model, name, event, { title: this.#title() }).catch(() => {});
    });
  }

  /**
   * Whether a run would still take what the reader saw in the still picture (D230). Not what the page wrote
   * since, nor a stored edit, a shared program or a `value` that the picture did not show: the reader sees
   * that one now, with a Run of its own.
   */
  #stands(saw: readonly Seen[]): boolean {
    const cells = cellsOf(this.#host.getRootNode());
    return (
      programOf(this.#host).every(({ cell }, i) => cell === saw[i]?.cell) &&
      saw.every(({ cell, drawn, said, beside: was }) => {
        if (!cell || programIn(cell, drawn) !== said) return false;
        const page = cell as Element & PlaygroundMembers;
        const { playground } = page;
        // Another playground may have taken its name.
        if (cell !== this.#host && cells.get(cell.id) !== (playground && cellOf(playground)))
          return false;
        const beside = besideOfCell(cell);
        // Of one that was drawn, as the press began; of any other, what the page says.
        if (beside && beside.now() !== (was ?? beside.first())) return false;
        // The model holds what the page says, which the text above is of.
        return drawn || !playground || playground.code === page.defaultValue;
      })
    );
  }

  connected(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#leaving = false;
    if (!this.#model && this.#value("diff") && !this.#diff) {
      // The model needs the "after" text, so it waits for the module that makes it.
      const again = () => {
        if (this.#host.isConnected) this.connected();
      };
      void this.#withDiff(again, (error) => {
        console.error(
          `<paidia-playground>: what \`diff\` needs did not load, and is asked for again when the reader turns to it: ${String(error)}`,
        );
        // What was asked for meanwhile is over: what comes late runs nothing (D247).
        this.#queued = [];
        for (const { reject } of this.#waiting.splice(0)) reject(error);
        const stop = onceTurned(this.#host, () => {
          stop();
          again();
        });
      });
      return;
    }
    const model = this.#model ?? this.#make();
    this.#tell(this.#model);
    this.#show();
    // A read-only playground does not open a link's program (D105).
    if (!model.readOnly && this.#value("share") && sharedPart(this.#host.id) !== undefined)
      void bringShared(this.#host);
  }

  disconnected(): void {
    const model = this.#model;
    if (!model) return;
    // The browser closed a full window with the element (D173): the page behind comes back.
    this.#view?.collapse();
    // A removal and reinsertion in one task keeps the editor, its selection and its undo: the
    // view goes after the task, its microtasks included, if the element is still out of the page.
    this.#leaving = true;
    setTimeout(() => {
      if (!this.#leaving) return;
      this.#leaving = false;
      if (this.#host.isConnected) return;
      this.#leave(model);
    }, 0);
  }

  #leave(model: PlaygroundModel): void {
    this.#unmount();
    model.detach();
    announce(this.#host, undefined);
    this.#host.shadowRoot?.replaceChildren();
    this.#sync(model);
    this.#tell(undefined);
    this.#timer = setTimeout(() => {
      if (!this.#host.isConnected) this.#drop();
    }, GRACE_MS);
  }

  moved(): void {
    // The page behind was made inert around the place it had (D173).
    this.#view?.collapse();
  }

  formReset(): void {
    this.#readCode();
    this.#reported = [];
    this.#dirty = false;
    const model = this.#model;
    if (!model) {
      this.#restore();
      return;
    }
    this.#setForm(this.#page());
    void model
      .reset()
      .catch(() => {})
      .then(() => this.#setForm(model.code));
  }

  /** With no model, the next one starts with the page's own text: nothing is kept for it. */
  #restore(): void {
    this.#code = undefined;
    this.#foreign = false;
    this.#opened = {};
    this.#fields = undefined;
    this.#setForm(this.#page());
  }

  formDisabled(disabled: boolean): void {
    this.#disabled = disabled;
    this.#model?.update({ readOnly: this.#give("readOnly") });
    this.#redraw();
  }

  formRestore(state: string, mode: "restore" | "autocomplete"): void {
    // An edit that the store did not take (`#setForm`), and only where the page still keeps the reader's edits
    // and lets them edit; never run (D118). It comes before the store answers, which holds it to what it has.
    if (mode !== "restore" || this.#give("readOnly")) return;
    if (this.#give("storage") === undefined) return;
    this.#later((model) => {
      if (model.readOnly || state === model.code) return;
      model.applyChanges([{ from: 0, to: model.code.length, insert: state }], {
        provenance: "reader",
      });
    });
  }

  // ---- the element's members (`PlaygroundMembers`)

  get value(): string {
    return this.#model?.code ?? this.#code ?? this.#page();
  }

  /**
   * Checked by the shell: a text; nothing gives the page's own back, whatever was reported since. That is the
   * text Reset brings back, never an echo that the page wrote into its light DOM: the echo of a stranger's
   * program would become the site's (D115).
   */
  set value(value: unknown) {
    if (typeof value === "string") {
      this.#siteWrote(lineFeeds(value));
      return;
    }
    this.#readCode();
    this.#reported = [];
    const model = this.#model;
    if (!model) {
      this.#restore();
      return;
    }
    // Said to be the site's, as Reset does: a link may have held the same text.
    const page = this.#page();
    if (model.code !== page || model.provenance === "foreign")
      model.loadText(page, { provenance: "site" });
    this.#setForm(model.code);
  }

  get defaultValue(): string {
    // What the page wrote a moment ago, which the observer has not told yet.
    const written = codeOf(this.#host);
    if (written === this.#seen || this.#echoes(written)) return this.#page();
    const text = this.#pageCode(written);
    return this.#isForeign(written, text) ? this.#page() : text;
  }

  get playground(): PlaygroundModel | undefined {
    return this.#model;
  }

  /** The model, once the element has made it: the one of the moment, which a `remake` row replaces. */
  get ready(): Promise<PlaygroundModel> {
    return this.#whenModel();
  }

  run(
    ...args: Parameters<PlaygroundModel["run"]>
  ): Promise<Awaited<ReturnType<PlaygroundModel["run"]>>> {
    const [output, options] = args;
    return this.#whenModel().then((m) => m.run(output, options ?? {}));
  }

  activate(
    ...args: Parameters<PlaygroundModel["activate"]>
  ): ReturnType<PlaygroundModel["activate"]> {
    return this.#whenModel().then((m) => m.activate(...args));
  }

  reset(): ReturnType<PlaygroundModel["reset"]> {
    return this.#whenModel().then((m) => m.reset());
  }

  stop(output?: string): void {
    this.#later((m) => m.stop(output));
  }

  release(): void {
    this.#later((m) => m.release());
  }

  focus(options?: Parameters<PlaygroundModel["focus"]>[0]): void {
    this.#later((m) => m.focus(options));
  }
}

export const create: Factory<PlaygroundMembers, Table, PlaygroundHeld> = async (
  host,
  states,
  internals,
  held,
) => {
  const diff = attributeValue(host, ATTRIBUTES, "diff") ? await DIFF_HOST.load() : undefined;
  return new PaidiaPlaygroundImpl(host, states, internals, held, diff);
};
