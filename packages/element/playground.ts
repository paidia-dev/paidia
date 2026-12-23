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
import type { EditorAid } from "../core/editor.ts";
import { cellsOf } from "../core/cells.ts";
import { controlNamed, isBuiltIn, pressControl } from "../core/controls/index.ts";
import { lineFeeds } from "../core/dedent.ts";
import { createTranslator, type MessageOverrides, resolveLanguage } from "../core/i18n.ts";
import {
  createPlayground,
  type EditorRung,
  type Live,
  type PlaygroundModel,
  type PlaygroundOptions,
  type PlaygroundUpdate,
  type StorageOption,
} from "../core/facade.ts";
import { foreignTexts } from "../core/foreign-texts.ts";
import { forwarded, type PlaygroundEvents } from "../core/model/events.ts";
import type { InputKind } from "../core/model/types.ts";
import type { ProgramStorage as PgStorage } from "../core/storage.ts";
import { refreshStyles } from "../core/styles.ts";
import { settings } from "../kernel/index.ts";
import {
  ATTRIBUTES,
  type AttributeValue,
  type OptionOf,
  optionOf,
  type PlaygroundAttribute,
  parseAttribute,
  SESSION_NAME,
} from "../data/attributes.ts";
import type { Marker } from "../data/fence.ts";
import { type Note, readNotes, type SiblingFile } from "../data/notes.ts";
import { parsePreload } from "../data/preload.ts";
import type { StatesSource } from "../data/states.ts";
import { parseVariant } from "../data/variant.ts";
import {
  mountPlayground,
  type PlaygroundView,
  type PlaygroundViewOptions,
} from "../view/playground.ts";
import { announce, modelOf } from "./bind.ts";
import { adoptElementStyles, fire, messagesOf, setStates } from "./common.ts";
import {
  codeOf,
  parsedOf,
  colouredOf,
  exampleTemplates,
  hintsOf,
  languageClass,
  languageOf,
  liveOf,
  notePartsOf,
  shownOf,
  preOf,
  storageOf,
  templateContent,
  templateText,
} from "./early.ts";
import type { AttributeHandlers, Factory, Implementation } from "./shell.ts";
import type { PlaygroundMembers, TabsMembers } from "./specs.ts";

type Table = typeof ATTRIBUTES;

/**
 * The notes of the page's `<template data-notes>` (D96): its JSON, checked by the notes' schema;
 * anything else is none.
 */
function notesOf(host: Element): readonly Note[] {
  const template = host.querySelector(":scope > template[data-notes]");
  return template instanceof HTMLTemplateElement ? readNotes(templateContent(template)) : [];
}

/** A text property's value: `undefined` and `null` unset it. */
const textOf = (value: unknown): string | undefined =>
  value === undefined || value === null ? undefined : String(value);

/**
 * JSON data as a plain, deeply frozen copy. `structuredClone` refuses a Proxy, which is what a
 * framework's state is (Vue's `reactive`, Svelte's `$state`, a Solid store); JSON reads through it.
 * Frozen, so that a caller who reads the value back cannot change the element's state unseen.
 */
const plainCopy = <T>(value: T): T => {
  const freeze = (v: unknown): void => {
    if (typeof v !== "object" || v === null) return;
    for (const inner of Object.values(v)) freeze(inner);
    Object.freeze(v);
  };
  const copy = JSON.parse(JSON.stringify(value)) as T;
  freeze(copy);
  return copy;
};

/** What a `diff` host needs (D90): a chunk of its own, loaded with the first. */
const DIFF_HOST = { load: () => import("./diff-host.ts") };
/** An attribute's option: the model's, or the view's for a `view` row. */
type Option = { [K in PlaygroundAttribute]: OptionOf<Table, K> }[PlaygroundAttribute];
/** The attribute whose option is `O`. */
type NameOf<O extends Option> = {
  [K in PlaygroundAttribute]: OptionOf<Table, K> extends O ? K : never;
}[PlaygroundAttribute];
/** The value of the attribute whose option is `O`, read by its row's type. */
type Given<O extends Option> = AttributeValue<Table[NameOf<O>]["type"]>;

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
const FEATURES: readonly string[] = ATTRIBUTES.disable.values;

/** `tabs`: the outputs' ids, `all` (also empty, and `tabs`) or `none`. */
function tabsOf(list: readonly string[] = []): "all" | "none" | string[] {
  if (list.length === 0 || (list.length === 1 && (list[0] === "all" || list[0] === "tabs")))
    return "all";
  if (list.length === 1 && list[0] === "none") return "none";
  return [...list];
}

/** The `editor` attribute: the rungs of D114; anything else is the default, `full`. */
function rungOf(value: string | undefined): EditorRung {
  if (value === undefined) return settings().defaults.editor ?? "full";
  return value === "none" || value === "plain" || value === "basic" ? value : "full";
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
 * The control a `commandfor` button's `command="--<name>"` presses (D137): any built-in one, and a
 * site's only if its definition says `command: true`, since markup a stranger wrote may name it.
 * Undefined for anything else, which is ignored.
 */
export function commandControl(command: unknown): string | undefined {
  const name = typeof command === "string" ? /^--(.+)$/.exec(command)?.[1] : undefined;
  if (name === undefined) return undefined;
  return isBuiltIn(name) || controlNamed(name)?.command === true ? name : undefined;
}

/** How many texts the element reported a site may still send back: an echo of one is ignored (D118). */
const ECHO_WINDOW = 32;

class PaidiaPlaygroundImpl implements Implementation<Table>, PlaygroundMembers {
  readonly #host: HTMLElement;
  readonly #states: Set<string> | undefined;
  readonly #internals: ElementInternals | undefined;
  /** What the toolbar's indicator draws now (D106): the states `busy` and `problem`. */
  #indicator: "none" | "busy" | "failed" = "none";
  /** The view fills the window (D173). */
  #expanded = false;
  #model: PlaygroundModel | undefined;
  /** The `remake` rows' attributes the model was made with. */
  #made = "";
  #view: PlaygroundView | undefined;
  #offModel: (() => void) | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The code a page set, or the element kept when its model went, until the next model holds it. */
  #code: string | undefined;
  /** The kept code was foreign (a share link's, D105): the next model holds it as foreign too. */
  #foreign = false;
  #parts: { setup?: string | undefined; prelude?: string | undefined; tests?: string | undefined } =
    {};
  /**
   * What the page set as `stdin`, `afterCode`, `files`, `noteList` (D152), `hints` and `solution`
   * (D172): each, while it is set, wins over its template.
   */
  #own: {
    stdin?: string | undefined;
    afterCode?: string | undefined;
    files?: readonly SiblingFile[] | undefined;
    notes?: readonly Note[] | undefined;
    hints?: readonly string[] | undefined;
    solution?: string | undefined;
  } = {};
  #storage: PgStorage | undefined;
  /** The last value of each attribute that was dropped, warned of once. */
  readonly #warned = new Map<string, string>();
  #waiting: ((model: PlaygroundModel) => void)[] = [];
  #queued: ((model: PlaygroundModel) => void)[] = [];
  #messages: MessageOverrides | undefined;
  #editorExtensions: PlaygroundOptions["editorExtensions"];
  #exampleList: readonly { id: string; label: string; code: string }[] | undefined;
  /** A disconnection waits for the end of the task: a removal and reinsertion in one keeps everything. */
  #leaving = false;
  /** The page's text as the light DOM last said it: a change of it is the site's new text. */
  #pageText = "";
  #watcher: MutationObserver | undefined;
  /** The texts reported since the site last wrote: an echo of one is ignored. */
  #reported: string[] = [];
  /** What the form was last given (`#setForm`). */
  #form: { value: string; state: string | null } | undefined;
  /** The reader changed the code since the element last fired `change`. */
  #dirty = false;
  #disabled = false;
  /** A model of this element took the `autorun` mark (D123): no later one does. */
  #autoran = false;
  /** What a `diff` host needs, once it is loaded (D90); the model waits for it. */
  #diff: typeof import("./diff-host.ts") | undefined;
  /**
   * `markers` as a property (D90): it replaces the attribute's until the attribute changes from
   * what it was (`over`) when the property was set; the property is dropped then.
   */
  #markers: { value: string | readonly Marker[]; over: string | null } | undefined;

  /** What each attribute gives (D139). */
  readonly #rows: Rows = {
    dependsOn: (list) => (list && list.length > 0 ? list : undefined),
    argv: (value) => value || undefined,
    label: (value) => value || undefined,
    tabs: () => {},
    editor: (value) => (value === undefined ? settings().defaults.editor : rungOf(value)),
    // The fields the page asked for (D91): none listed is every one the output declares, a list
    // names the kinds (`stdin`, `argv`, `options`, also separated by commas); the feature takes
    // the ones it knows.
    inputs: (list) =>
      list === undefined
        ? undefined
        : list.length === 0
          ? true
          : (list.flatMap((w) => w.split(",")).filter(Boolean) as InputKind[]),
    readOnly: (on) => on || this.#disabled,
    // The page's mark, or the site's default for every playground (D123); only one model of an
    // element carries it, so that a remade or reconnected playground never runs again.
    autorun: (on) =>
      this.#autoran || !(on || settings().defaults.autorun === true)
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
      const given = this.#ownMarkers() ?? value;
      const diff = this.#differ()?.withDiff(given, codeOf(this.#host));
      return diff ? diff.markers : given;
    },
    toolbar: () => {},
    keymap: (value) => (value === "vim" ? "vim" : undefined),
    live: (list) => liveOf(list),
    start: (value) =>
      value === "edit" || value === "focus" || value === "run" ? value : undefined,
    disable: (list) => {
      const known = (list ?? []).filter((w): w is EditorAid => FEATURES.includes(w));
      return known.length > 0 ? known : undefined;
    },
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
        'a name of letters, digits, ".", "_" and "-", at most 64, starting with a letter or digit; it runs without a session.',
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
            '"auto", "single", "threads", or indices of variants in the manifest\'s order; it is ignored.',
          )),
    // With no attribute the site's default holds, which the model reads itself (D175).
    preload: (value) => {
      const preload = parsePreload(value);
      if (value && preload === "none" && value !== "none" && value !== "false")
        this.#dropped("preload", value, '"files", "engine" or "none"; nothing is made ready.');
      return preload;
    },
    // What a build answered of the notes (D96), as the page's `<template data-notes>` holds them:
    // the feature checks them. With the attribute, the text after the code and the files count
    // (`#update`).
    notes: (on) => ("notes" in this.#own ? this.#own.notes : on ? notesOf(this.#host) : undefined),
    // The form submits under the attribute's name as it is: the platform reads it.
    name: () => {},
    language: (value) => value ?? languageClass(preOf(this.#host)) ?? "",
    base: (value) => value || undefined,
    scope: (value) => value || undefined,
    remote: (value) => value || undefined,
    chrome: () => {},
    wrap: (on) => on,
    share: (on) => on,
    storage: (value) =>
      this.#storage ??
      (value === "local" || value === "session" || value === "indexeddb" ? value : undefined),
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
            ? () => this.#remakeIfChanged()
            : (value: unknown) => {
                give(value);
                this.#redraw();
              };
      return [option, change];
    }),
  ) as AttributeHandlers<Table>;

  constructor(
    host: HTMLElement,
    states: Set<string> | undefined,
    internals: ElementInternals | undefined,
  ) {
    this.#host = host;
    this.#states = states;
    this.#internals = internals;
    host.addEventListener("command", (event) => {
      const model = this.#model;
      const name = commandControl((event as Event & { command?: unknown }).command);
      // The control presses with the event and decides nothing here: whether it is the reader's
      // act is the kernel's (D115), and only Run and Activate name one.
      if (model && name !== undefined)
        void pressControl(model, name, event, { title: this.#title() }).catch(() => {});
    });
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
    const name = NAMES[option];
    return parseAttribute(ATTRIBUTES[name].type, this.#host.getAttribute(name)) as Given<O>;
  }

  /** What the attribute whose option is `option` gives now. */
  #give<O extends Option>(option: O): ReturnType<Rows[O]> {
    const row = this.#rows[option] as unknown as (value: Given<O>) => ReturnType<Rows[O]>;
    return row(this.#value(option));
  }

  /** An attribute's value the model does not take: none, and one warning that says what fits. */
  #dropped(attribute: string, value: string, fits: string): undefined {
    if (this.#warned.get(attribute) === value) return;
    this.#warned.set(attribute, value);
    console.warn(`<paidia-playground> ${attribute}=${JSON.stringify(value)}: ${fits}`);
  }

  /** An `update` row changed: the model takes its option (D139). */
  #update(option: Option, value: unknown): void {
    const model = this.#model;
    if (!model) return;
    // The cells it builds on are the model's own member (D92), not an option of `update()`.
    if (option === "dependsOn") model.dependsOn = (value ?? []) as readonly string[];
    else if (option === "notes")
      model.update({
        notes: value as readonly Note[] | undefined,
        ...this.#noteParts(this.#value("notes")),
      });
    // The text after the code is read while `after` is shown (D197).
    else if (option === "shown")
      model.update({
        shown: value as PlaygroundUpdate["shown"],
        ...this.#noteParts(this.#value("notes")),
      });
    else model.update({ [option]: value } as PlaygroundUpdate);
    this.#redraw();
  }

  /**
   * The text after the code and the files as the attribute `notes` gives them now, for an update
   * of `notes`: nothing to say when the page has no such template (D96).
   */
  #noteParts(on: boolean): Pick<PlaygroundUpdate, "afterCode" | "files"> {
    const page = notePartsOf(this.#host, true);
    const own = "afterCode" in this.#own || "files" in this.#own;
    if (!own && page.after === undefined && page.files === undefined) return {};
    return this.#beside(on);
  }

  /**
   * The text after the code and the files beside it (D96): what the page set as `afterCode` and
   * `files`, else the templates while the attribute `notes` is on (`on`).
   */
  #beside(on: boolean): {
    afterCode: string | undefined;
    files: readonly SiblingFile[] | undefined;
  } {
    const own = this.#own;
    const page = notePartsOf(this.#host, on);
    return {
      afterCode: "afterCode" in own ? own.afterCode : page.after,
      files: "files" in own ? own.files : page.files,
    };
  }

  /** The input text (D152): what the page set as `stdin`, else its `<template data-stdin>`. */
  #stdin(): string | undefined {
    return "stdin" in this.#own ? this.#own.stdin : templateText(this.#host, "stdin");
  }

  /** An exercise's hints and solution (D172): what the page set, else its templates. */
  #help(): { hints: readonly string[] | undefined; solution: string | undefined } {
    const own = this.#own;
    return {
      hints: "hints" in own ? own.hints : hintsOf(this.#host),
      solution: "solution" in own ? own.solution : templateText(this.#host, "solution"),
    };
  }

  /** A `remake` row changed: a new model, if what the model was made with changed. */
  #remakeIfChanged(): void {
    if (this.#model && this.#identity() !== this.#made) this.#remake();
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
    const parts = this.#parts;
    const setup = "setup" in parts ? parts.setup : templateText(host, "setup");
    const prelude = "prelude" in parts ? parts.prelude : templateText(host, "prelude");
    const tests = "tests" in parts ? parts.tests : templateText(host, "tests");
    // A part fence's `stdin` (D152): the input's first text, the reader's from there.
    const stdin = this.#stdin();
    const removed = this.#removed();
    // The text after the code and the files beside it (D96), with the attribute `notes`.
    const { afterCode, files } = this.#beside(this.#value("notes"));
    const { hints, solution } = this.#help();
    return {
      ...(given as Pick<PlaygroundOptions, "language">),
      // The model's original, which Reset brings back, is always the page's text; the code the
      // element kept is loaded once the model is made (`#make`).
      code: this.#pageCode(),
      ...(setup ? { setup } : {}),
      ...(prelude ? { prelude } : {}),
      ...(tests ? { tests } : {}),
      ...(stdin ? { stdin } : {}),
      ...(afterCode !== undefined ? { afterCode } : {}),
      ...(files !== undefined ? { files } : {}),
      ...(hints !== undefined ? { hints } : {}),
      ...(solution !== undefined ? { solution } : {}),
      ...(host.id ? { id: host.id } : {}),
      // The cells of this root: `id`s and `depends-on` look in the root the element is in (D92).
      cells: cellsOf(host.getRootNode()),
      ...(this.#editorExtensions ? { editorExtensions: this.#editorExtensions } : {}),
      element: host,
      ...(removed ? { removed } : {}),
    };
  }

  /** The `diff` module, while the element has `diff` (D90). */
  #differ(): typeof import("./diff-host.ts") | undefined {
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

  /** Loads what a `diff` host needs; `then` runs once it is there (at once when it is, or without `diff`). */
  #withDiff(then: () => void): void {
    if (this.#diff || !this.#value("diff")) {
      then();
      return;
    }
    void DIFF_HOST.load().then((module) => {
      this.#diff = module;
      then();
    });
  }

  #make(): PlaygroundModel {
    const options = this.#options();
    const model = createPlayground(options);
    // The kept code comes back as it was: a share link's text stays foreign, never the page's
    // (D105); any other text is the site's, as a write of `value` is.
    const kept = this.#code;
    if (kept !== undefined && (this.#foreign || kept !== options.code))
      model.loadText(kept, this.#foreign ? { provenance: "foreign" } : {});
    this.#code = undefined;
    this.#foreign = false;
    this.#model = model;
    if (options.autorun) this.#autoran = true;
    this.#made = this.#identity();
    this.#pageText = this.#pageCode();
    this.#reported = [];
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
    const stored = this.#host.querySelector(":scope > template[data-outputs]");
    if (stored instanceof HTMLTemplateElement) this.#seedStored(model, stored);
    this.#publishStates(model);
    this.#setForm(model.code);
    this.#watchLight();
    for (const resolve of this.#waiting.splice(0)) resolve(model);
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
   * The code is what the form submits under the element's `name`, and the state the browser
   * restores after Back as the reader's edit (`formRestore`). A foreign text keeps no state: a
   * restore would make a share link's text the reader's (D105). Nor does an exercise's solution
   * that nobody edited (D172): a reload then finds what the reader wrote before, in the store.
   */
  #setForm(value: string): void {
    const model = this.#model;
    const theirs = model?.provenance === "foreign" || model?.snapshot.hints?.solution?.used;
    const state = theirs ? null : value;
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
   * The page's text is live (D118): after start, a change of the code in the light DOM (the
   * `<pre><code>`, the `<template>` parts) is the site's new text, as a write of `value`. An
   * observer on the element's own subtree, never the document. A changed `<template data-stdin>` is the page's new input (D152), a changed
   * `<template data-notes>`, `data-after` or `data-file` the page's new notes (D96), and a changed
   * `<template data-hint>` or `data-solution` its new hints or solution (D172). A template's
   * content is a fragment of its own, outside the element's subtree: each template's is observed
   * too, so a template edited in place (`innerHTML`, `content`) counts as one replaced.
   */
  #watchLight(): void {
    this.#watcher?.disconnect();
    let stdin = this.#stdin();
    const on = () => this.#value("notes");
    const noted = () => JSON.stringify([this.#give("notes"), this.#beside(on())]);
    let shown = JSON.stringify(shownOf(this.#host));
    let notes = noted();
    const helps = () => JSON.stringify(this.#help());
    let help = helps();
    const init = { childList: true, subtree: true, characterData: true } as const;
    // Observing a node again only renews its options: each call takes in a template added since.
    const templates = () => {
      for (const template of this.#host.querySelectorAll("template"))
        watcher.observe(template.content, init);
    };
    const watcher = new MutationObserver(() => {
      templates();
      const input = this.#stdin();
      if (input !== stdin) {
        stdin = input;
        this.#model?.update({ stdin: input });
      }
      const fixed = JSON.stringify(shownOf(this.#host));
      if (fixed !== shown) {
        shown = fixed;
        this.#model?.update({ shown: this.#give("shown"), ...this.#beside(on()) });
      }
      const now = noted();
      if (now !== notes) {
        notes = now;
        this.#model?.update({ notes: this.#give("notes"), ...this.#beside(on()) });
      }
      const helped = helps();
      if (helped !== help) {
        help = helped;
        this.#model?.update(this.#help());
      }
      const text = this.#pageCode();
      if (text === this.#pageText) return;
      this.#pageText = text;
      this.#siteWrote(text);
      // A `diff` fence's inserted and deleted lines come from the same text.
      if (this.#differ()) this.#model?.update(this.#marks());
    });
    watcher.observe(this.#host, init);
    templates();
    this.#watcher = watcher;
  }

  /**
   * The site wrote the code (`value`, or its light DOM changed). A text the element reported since
   * the site's last write is an echo, also a late one, and is ignored; any other text replaces the
   * code as the site's own and starts the window again. The window holds the last
   * `ECHO_WINDOW` reports: a site that echoes a text older than that replaces what the reader has
   * typed since, and an echo that arrives while the reader typed the same text again is kept.
   */
  #siteWrote(text: string): void {
    if (this.#reported.includes(text)) return;
    this.#reported = [];
    const model = this.#model;
    if (model) {
      if (model.code !== text) model.code = text;
      this.#setForm(model.code);
    } else if (text !== this.#code) {
      // Writing back the text it holds, or another foreign one, keeps it foreign, as `loadText`
      // does (D115).
      this.#code = text;
      this.#foreign = foreignTexts.has(text);
    }
  }

  /**
   * The states of a proof a build wrote (D199): `<template data-states>` names the file, which the
   * `steps` feature fetches at the first press.
   */
  #publishStates(model: PlaygroundModel): void {
    const template = this.#host.querySelector(":scope > template[data-states]");
    if (!(template instanceof HTMLTemplateElement)) return;
    try {
      const given = JSON.parse(templateContent(template)) as StatesSource;
      // The `steps` feature checks it, and fetches only from the page's own origin.
      model.publish({ ...given, src: new URL(given.src, document.baseURI).href });
    } catch {
      // Not JSON, or no address: no published states.
    }
  }

  /** Outputs computed at build time: snapshots, or the old `{ output: items }` record. */
  #seedStored(model: PlaygroundModel, template: HTMLTemplateElement): void {
    try {
      const data: unknown = JSON.parse(template.content.textContent ?? "");
      const language = languageOf(this.#host) ?? "";
      if (Array.isArray(data)) model.seed(data);
      else if (data && typeof data === "object") {
        if ("snapshot" in data) model.seed(data as never);
        else
          model.seed(
            Object.entries(data).flatMap(([output, items]) =>
              Array.isArray(items)
                ? [{ snapshot: 1 as const, output, language, items, status: "ok" as const }]
                : [],
            ),
          );
      }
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
    if (model.code !== this.#pageCode()) wanted.push("edited");
    setStates(this.#states, wanted);
    // The provenance may change without the text (D115): the form's state follows it.
    this.#setForm(model.code);
  }

  #whenModel(): Promise<PlaygroundModel> {
    return this.#model
      ? Promise.resolve(this.#model)
      : new Promise((resolve) => this.#waiting.push(resolve));
  }

  #later(run: (model: PlaygroundModel) => void): void {
    if (this.#model) run(this.#model);
    else this.#queued.push(run);
  }

  /** A new model with the code as it is: a `remake` row changed (D139). */
  #remake(): void {
    // A `diff` host's model needs the "after" text, so it waits for the module that makes it.
    this.#withDiff(() => {
      if (!this.#model) return;
      const mounted = this.#view !== undefined;
      this.#drop();
      this.#make();
      if (!this.#host.isConnected) return;
      if (mounted) this.#mount();
      else this.#show();
    });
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
    const list = this.#exampleList ?? exampleTemplates(host);
    const model = this.#model as PlaygroundModel;
    // Built-in names and a site's, drawn once defined (D124); the view warns of any other.
    const toolbar = this.#value("toolbar") ?? [];
    return {
      chrome: this.#value("chrome") === "none" ? "none" : "full",
      tabs: tabsOf(this.#value("tabs")),
      toolbar: toolbar.length > 0 ? toolbar : undefined,
      title: this.#title(),
      messages: this.#messages,
      host,
      disabled: this.#disabled,
      ...(coloured ? { coloured } : {}),
      examples: list.length > 0 ? list : undefined,
      onExample: (example) => this.#chosen(model, example),
      onIndicator: (activity) => {
        this.#indicator = activity.kind;
        this.#sync(model);
      },
      onExpanded: (expanded) => {
        this.#expanded = expanded;
        this.#sync(model);
      },
      onUse: (id) => this.#goTo(id),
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

  #mount(): void {
    const model = this.#model as PlaygroundModel;
    const root = this.#host.shadowRoot ?? this.#host.attachShadow({ mode: "open" });
    adoptElementStyles(root, this.#host);
    // The editor's own `input` and `beforeinput` stop at the shadow root: the element's are the
    // ones the page hears, after `value` holds the text (D118).
    root.addEventListener("input", (event) => event.stopPropagation());
    root.addEventListener("beforeinput", (event) => event.stopPropagation());
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    this.#view = mountPlayground(mount, model, this.#viewOptions());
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

  /** An example chosen in the menu: kept under its own key where edits are kept, else replacing the code. */
  #chosen(model: PlaygroundModel, example: { id: string; code: string }): void {
    if (this.#give("storage") !== undefined) {
      void model
        .feature("storage")
        .then((storage) => storage.openKey(`${storage.key}:${example.id}`, example.code))
        .catch(() => {});
      return;
    }
    model.applyChanges([{ from: 0, to: model.code.length, insert: example.code }], {
      provenance: "reader",
    });
  }

  // ---- Implementation

  connected(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#leaving = false;
    if (!this.#model && this.#value("diff") && !this.#diff) {
      // The model needs the "after" text, so it waits for the module that makes it.
      this.#withDiff(() => {
        if (this.#host.isConnected) this.connected();
      });
      return;
    }
    if (!this.#model) this.#make();
    this.#show();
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
    this.#timer = setTimeout(() => {
      if (!this.#host.isConnected) this.#drop();
    }, GRACE_MS);
  }

  moved(): void {
    // The page behind was made inert around the place it had (D173).
    this.#view?.collapse();
  }

  formReset(): void {
    this.#reported = [];
    this.#dirty = false;
    const text = this.#pageCode();
    this.#code = text;
    this.#foreign = foreignTexts.has(text);
    this.#setForm(text);
    const model = this.#model;
    if (model)
      void model
        .reset()
        .catch(() => {})
        .then(() => {
          // The page's text as it is now, which a write of `value` may have changed since the start.
          if (model.code !== text) model.code = text;
          this.#setForm(model.code);
        });
  }

  formDisabled(disabled: boolean): void {
    this.#disabled = disabled;
    this.#model?.update({ readOnly: this.#give("readOnly") });
    this.#redraw();
  }

  formRestore(state: string, mode: "restore" | "autocomplete"): void {
    // Only what the browser kept for this element, and only where the page keeps the reader's
    // edits and lets them edit; never run (D118).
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
    return this.#model?.code ?? this.#code ?? this.#pageCode();
  }

  set value(value: unknown) {
    this.#siteWrote(lineFeeds(String(value)));
  }

  get defaultValue(): string {
    return this.#pageCode();
  }

  get setup(): string | undefined {
    return this.#part("setup");
  }

  set setup(value: unknown) {
    this.#setPart("setup", value);
  }

  get prelude(): string | undefined {
    return this.#part("prelude");
  }

  set prelude(value: unknown) {
    this.#setPart("prelude", value);
  }

  get tests(): string | undefined {
    return this.#part("tests");
  }

  set tests(value: unknown) {
    this.#setPart("tests", value);
  }

  get stdin(): string | undefined {
    return this.#stdin();
  }

  set stdin(value: unknown) {
    const stdin = textOf(value);
    this.#own = { ...this.#own, stdin };
    this.#model?.update({ stdin });
  }

  get hints(): readonly string[] | undefined {
    return this.#help().hints;
  }

  /** Checked by the shell: a list of texts, kept as a frozen copy. */
  set hints(value: unknown) {
    const hints =
      value === undefined || value === null ? undefined : plainCopy(value as readonly string[]);
    this.#own = { ...this.#own, hints };
    this.#model?.update({ hints });
  }

  get solution(): string | undefined {
    return this.#help().solution;
  }

  set solution(value: unknown) {
    const solution = textOf(value);
    this.#own = { ...this.#own, solution };
    this.#model?.update({ solution });
  }

  get afterCode(): string | undefined {
    return this.#beside(this.#value("notes")).afterCode;
  }

  set afterCode(value: unknown) {
    const afterCode = textOf(value);
    this.#own = { ...this.#own, afterCode };
    this.#model?.update({ afterCode });
  }

  get files(): readonly SiblingFile[] | undefined {
    return this.#beside(this.#value("notes")).files;
  }

  /** Checked by the shell: a list of `{ name, text }`, kept as a frozen copy; the `notes` feature checks each file. */
  set files(value: unknown) {
    const files =
      value === undefined || value === null
        ? undefined
        : plainCopy(value as readonly SiblingFile[]);
    this.#own = { ...this.#own, files };
    this.#model?.update({ files });
  }

  /** The page's own list: the template's notes are read for the model, not back here. */
  get noteList(): readonly Note[] | undefined {
    return this.#own.notes;
  }

  /** Checked by the shell for its shape, kept as a frozen copy; the `notes` feature checks each note. */
  set noteList(value: unknown) {
    const notes =
      value === undefined || value === null ? undefined : plainCopy(value as readonly Note[]);
    this.#own = { ...this.#own, notes };
    this.#model?.update({ notes });
  }

  #part(name: "setup" | "prelude" | "tests"): string | undefined {
    if (this.#model) return this.#model[name];
    return name in this.#parts ? this.#parts[name] : templateText(this.#host, name);
  }

  #setPart(name: "setup" | "prelude" | "tests", value: unknown): void {
    const text = textOf(value);
    this.#parts = { ...this.#parts, [name]: text };
    if (this.#model) this.#model[name] = text;
  }

  get examples(): readonly { id: string; label: string; code: string }[] {
    return this.#exampleList ?? exampleTemplates(this.#host);
  }

  set examples(value: unknown) {
    this.#exampleList = Array.isArray(value)
      ? value.map((e, i) => ({
          id: String(e.id ?? i),
          label: String(
            e.label ??
              e.name ??
              createTranslator(resolveLanguage(this.#host))("exampleN", { n: i + 1 }),
          ),
          code: String(e.code ?? ""),
        }))
      : undefined;
    this.#redraw();
  }

  get live(): Live {
    return this.#model?.live ?? this.#give("live") ?? "shown";
  }

  /** Checked by the shell: the attribute's words as one text, the outputs' ids, or nothing. */
  set live(value: unknown) {
    const model = this.#model;
    if (!model) {
      if (value === undefined || value === null) this.#host.removeAttribute("live");
      else this.#host.setAttribute("live", Array.isArray(value) ? value.join(" ") : String(value));
      return;
    }
    model.update({
      live:
        value === undefined || value === null
          ? (this.#give("live") ?? "shown")
          : liveOf(
              typeof value === "string"
                ? parseAttribute("words", value)
                : (value as readonly string[]),
            ),
    });
  }

  get storage(): StorageOption {
    return this.#storage ?? storageOf(this.#host.getAttribute("storage"));
  }

  set storage(value: unknown) {
    if (typeof value === "object" && value !== null) {
      this.#storage = value as PgStorage;
      this.#model?.update({ storage: this.#storage });
    } else {
      this.#storage = undefined;
      if (value === undefined || value === null) this.#host.removeAttribute("storage");
      else this.#host.setAttribute("storage", String(value));
    }
  }

  get playground(): PlaygroundModel | undefined {
    return this.#model;
  }

  get messages(): MessageOverrides | undefined {
    return this.#messages;
  }

  set messages(value: unknown) {
    this.#messages = messagesOf(value);
    this.#redraw();
  }

  get editorExtensions(): PlaygroundOptions["editorExtensions"] {
    return this.#editorExtensions;
  }

  set editorExtensions(value: unknown) {
    // Checked by the shell: an array, a function, or nothing.
    this.#editorExtensions = (value ?? undefined) as PlaygroundOptions["editorExtensions"];
  }

  /** The `markers` property's value, until the attribute changes; then the property is gone. */
  #ownMarkers(): string | readonly Marker[] | undefined {
    if (this.#markers && this.#markers.over !== this.#host.getAttribute("markers"))
      this.#markers = undefined;
    return this.#markers?.value;
  }

  get markers(): string | readonly Marker[] {
    return this.#ownMarkers() ?? this.#host.getAttribute("markers") ?? "";
  }

  set markers(value: unknown) {
    this.#markers =
      value === undefined || value === null
        ? undefined
        : {
            value: value as string | readonly Marker[],
            over: this.#host.getAttribute("markers"),
          };
    this.#model?.update(this.#marks());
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

export const create: Factory<PlaygroundMembers, Table> = (host, states, internals) =>
  new PaidiaPlaygroundImpl(host, states, internals);
