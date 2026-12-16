/**
 * `<paidia-playground>`'s implementation (docs/plan.md D69): a `Playground`
 * model made from the element's attributes and children, the plain-DOM view
 * (`packages/view`, D118) in a shadow root, and the model's events and state on
 * the element. Loaded by the shell when its `load` attribute says (shell.ts).
 *
 * Every attribute is a row of `ATTRIBUTES` (D139) and is read one way: by its row's type, through
 * the row's function here. The model's options are what the `update` and `remake` rows give; a
 * change of an `update` row goes to the model's `update()`, of a `remake` row makes a new model
 * with the code as it is, of a `view` row draws the view again.
 */
import type { EditorFeature } from "../core/editor.ts";
import { cellsOf } from "../core/cells.ts";
import { isBuiltIn, pressControl } from "../core/controls/index.ts";
import { createTranslator, type MessageOverrides, resolveLanguage } from "../core/i18n.ts";
import {
  createPlayground,
  type EditorRung,
  type Live,
  type Playground as Model,
  type PlaygroundOptions,
  type PlaygroundUpdate,
} from "../core/facade.ts";
import type { PlaygroundEvents } from "../core/model/events.ts";
import type { InputKind } from "../core/model/types.ts";
import type { Storage as PgStorage } from "../core/storage.ts";
import { refreshStyles } from "../core/styles.ts";
import { settings } from "../kernel/index.ts";
import {
  ATTRIBUTES,
  type AttributeValue,
  type OptionOf,
  optionOf,
  type PlaygroundAttribute,
  parseAttribute,
} from "../data/attributes.ts";
import type { Marker } from "../data/fence.ts";
import { documentHash } from "../data/prefix.ts";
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
  idleSnapshot,
  initialState,
  languageClass,
  languageOf,
  preOf,
  templateText,
} from "./early.ts";
import type { AttributeHandlers, Factory, Implementation } from "./shell.ts";
import type { PlaygroundMembers } from "./specs.ts";

type Table = typeof ATTRIBUTES;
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
 * that name (nothing where the model has none: `diff` and `attach` act on the element); a `view`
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

/** `live`: `shown` (also empty), `all`, `none`, or the outputs' ids. */
function liveOf(list: readonly string[] = []): Live {
  if (list.length === 0) return "shown";
  const [one] = list;
  if (list.length === 1 && (one === "shown" || one === "all" || one === "none")) return one;
  return [...list];
}

/**
 * A model's event on the host, as `model.onEvent` heard it (D137): its name, its detail and
 * whether it may be cancelled, bubbling and composed. Gives `false` when a listener of the page
 * cancelled it, which cancels it for the feature that emitted it. A name that is neither the
 * framework's (`playground-…`) nor a site feature's (with a dot) is never dispatched: no platform
 * event (`click`, `submit`, `command`) comes from a model.
 */
export function forward(
  host: EventTarget,
  name: string,
  detail: unknown,
  init: { readonly cancelable: boolean },
): boolean {
  if (!name.startsWith("playground-") && !name.includes(".")) return true;
  return host.dispatchEvent(
    new CustomEvent(name, { detail, bubbles: true, composed: true, cancelable: init.cancelable }),
  );
}

/** How many texts the element reported a site may still send back: an echo of one is ignored (D118). */
const ECHO_WINDOW = 32;

class PaidiaPlaygroundImpl implements Implementation<Table>, PlaygroundMembers {
  readonly #host: HTMLElement;
  readonly #states: Set<string> | undefined;
  readonly #internals: ElementInternals | undefined;
  /** What the toolbar's indicator draws now (D106): the states `busy` and `problem`. */
  #indicator: "none" | "busy" | "failed" = "none";
  #model: Model | undefined;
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
  #storage: PgStorage | undefined;
  #waiting: ((model: Model) => void)[] = [];
  #queued: ((model: Model) => void)[] = [];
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
            near: this.#value("attach") ? (preOf(this.#host) ?? this.#host) : this.#host,
            // The text when the element was first seen, not what the children are now (D123).
            hash: documentHash(this.#pageCode(parsedOf(this.#host) ?? codeOf(this.#host))),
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
      const known = (list ?? []).filter((w): w is EditorFeature => FEATURES.includes(w));
      return known.length > 0 ? known : undefined;
    },
    // The form submits under the attribute's name as it is: the platform reads it.
    name: () => {},
    language: (value) => value ?? languageClass(preOf(this.#host)) ?? "",
    base: (value) => value || undefined,
    scope: (value) => value || undefined,
    remote: (value) => value || undefined,
    chrome: () => {},
    share: (value) => value || undefined,
    storage: (value) =>
      this.#storage ??
      (value === "local" || value === "session" || value === "indexeddb" ? value : undefined),
    // The program a page may keep under another key, for each example.
    storageKey: (value) => {
      if (value) return value;
      const name = this.#value("share") || this.#host.id || undefined;
      return `${location.pathname}${location.search}${name ? `#${name}` : ""}`;
    },
    runTimeout: (ms) => ms,
    // The attached `<pre>`'s text is the page's; the next model watches it.
    attach: () => {},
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
      const command = (event as Event & { command?: string }).command;
      if (!model || typeof command !== "string") return;
      // A button press is the reader's action: the command event passes the kernel's check when
      // its source took a trusted click in this task (D115).
      if (command === "--run") void model.run(undefined, { by: event }).catch(() => {});
      else if (command === "--activate") void model.activate({ by: event }).catch(() => {});
      else if (command === "--stop") model.stop();
      else if (command === "--reset") void model.reset().catch(() => {});
      else if (command === "--edit") model.edit();
      else if (/^--(format|rename|code-actions|copy|download)$/.test(command))
        // The reader's press (the event) formats, asks the server, copies or saves (D91, D94).
        void pressControl(model, command.slice(2), event, { title: this.#title() });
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

  /** An `update` row changed: the model takes its option (D139). */
  #update(option: Option, value: unknown): void {
    const model = this.#model;
    if (!model) return;
    // The cells it builds on are the model's own member (D92), not an option of `update()`.
    if (option === "dependsOn") model.dependsOn = (value ?? []) as readonly string[];
    else model.update({ [option]: value } as PlaygroundUpdate);
    this.#redraw();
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
    const removed = this.#removed();
    return {
      ...(given as Pick<PlaygroundOptions, "language">),
      locale: resolveLanguage(host),
      // The model's original, which Reset brings back, is always the page's text; the code the
      // element kept is loaded once the model is made (`#make`).
      code: this.#pageCode(),
      ...(setup ? { setup } : {}),
      ...(prelude ? { prelude } : {}),
      ...(tests ? { tests } : {}),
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
    void import("./diff-host.ts").then((module) => {
      this.#diff = module;
      then();
    });
  }

  #make(): Model {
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
    // Every event the model dispatches, the framework's and a site feature's, reaches the page
    // from the element (D137). The change of the code is the form control's first (D118).
    const offEvents = model.onEvent((name, detail, init) =>
      name === "playground-change"
        ? this.#changed(detail)
        : forward(this.#host, name, detail, init),
    );
    const offState = model.subscribe(() => this.#sync(model));
    this.#offModel = () => {
      offEvents();
      offState();
    };
    const stored = this.#host.querySelector(":scope > template[data-outputs]");
    if (stored instanceof HTMLTemplateElement) this.#seedStored(model, stored);
    this.#setForm(model.code);
    this.#watchLight();
    for (const resolve of this.#waiting.splice(0)) resolve(model);
    for (const run of this.#queued.splice(0)) run(model);
    this.#sync(model);
    return model;
  }

  /**
   * The code changed here (`playground-change`): the form has the text before the page hears of
   * it, as `{ changes, value, by }` (D118), and `input` follows the reader's edit.
   */
  #changed({ changes, code, by }: PlaygroundEvents["playground-change"]): void {
    this.#reported.push(code);
    if (this.#reported.length > ECHO_WINDOW) this.#reported.shift();
    this.#setForm(code);
    fire(this.#host, "playground-change", { changes, value: code, by });
    if (by === "reader") {
      this.#dirty = true;
      this.#host.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    }
  }

  /**
   * The code is what the form submits under the element's `name`, and the state the browser
   * restores after Back as the reader's edit (`formRestore`). A foreign text keeps no state: a
   * restore would make a share link's text the reader's (D105).
   */
  #setForm(value: string): void {
    const state = this.#model?.provenance === "foreign" ? null : value;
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
   * `<pre><code>`, the `<template>` parts, the attached `<pre>`) is the site's new text, as a write
   * of `value`. An observer on the element's own subtree, and on the attached `<pre>`; never the
   * document.
   */
  #watchLight(): void {
    this.#watcher?.disconnect();
    const watcher = new MutationObserver(() => {
      const text = this.#pageCode();
      if (text === this.#pageText) return;
      this.#pageText = text;
      this.#siteWrote(text);
      // A `diff` fence's inserted and deleted lines come from the same text.
      if (this.#differ()) this.#model?.update(this.#marks());
    });
    const init = { childList: true, subtree: true, characterData: true } as const;
    watcher.observe(this.#host, init);
    const pre = preOf(this.#host);
    if (pre && !this.#host.contains(pre)) watcher.observe(pre, init);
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
      // Writing back the text it holds keeps a foreign text foreign, as `loadText` does (D115).
      this.#code = text;
      this.#foreign = false;
    }
  }

  /** Outputs computed at build time: snapshots, or the old `{ output: items }` record. */
  #seedStored(model: Model, template: HTMLTemplateElement): void {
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

  #sync(model: Model): void {
    const state = model.state;
    // `mounted`: the shadow root draws; until then the page's own `<pre>` is the view (static.css).
    const wanted: string[] = [this.#view ? "mounted" : "static"];
    if (state.package === "loading") wanted.push("loading");
    if (state.package === "failed" || state.engine === "failed") wanted.push("failed");
    if (state.engine === "idle" && state.package === "loaded") wanted.push("idle");
    if (state.engine === "loading" || state.engine === "starting") wanted.push("activating");
    if (state.engine === "ready") wanted.push("ready");
    if (state.engine === "restarting") wanted.push("restarting");
    if (state.running.length > 0) wanted.push("running");
    if (state.stale.length > 0) wanted.push("stale");
    if (state.server === "starting") wanted.push("server-starting");
    if (state.server === "ready") wanted.push("server-ready");
    if (state.variant?.fallback) wanted.push("fallback");
    if (this.#indicator === "busy") wanted.push("busy");
    if (this.#indicator === "failed") wanted.push("problem");
    if (model.code !== this.#pageCode()) wanted.push("edited");
    setStates(this.#states, wanted);
    // The provenance may change without the text (D115): the form's state follows it.
    this.#setForm(model.code);
  }

  #whenModel(): Promise<Model> {
    return this.#model
      ? Promise.resolve(this.#model)
      : new Promise((resolve) => this.#waiting.push(resolve));
  }

  #later(run: (model: Model) => void): void {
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
      if (mounted && this.#host.isConnected) this.#mount();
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
    const model = this.#model as Model;
    const toolbar = (this.#value("toolbar") ?? []).filter((w) => isBuiltIn(w));
    return {
      chrome: this.#value("chrome") === "none" ? "none" : "full",
      tabs: tabsOf(this.#value("tabs")),
      toolbar: toolbar.length > 0 ? toolbar : undefined,
      keymap: this.#give("keymap"),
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
      onUse: (id) => this.#goTo(id),
    };
  }

  #redraw(): void {
    if (this.#view && this.#model) this.#view.update(this.#viewOptions());
  }

  #mount(): void {
    const model = this.#model as Model;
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
    target.scrollIntoView({ block: "center" });
    modelOf(target)?.focus();
  }

  /** An example chosen in the menu: kept under its own key where edits are kept, else replacing the code. */
  #chosen(model: Model, example: { id: string; code: string }): void {
    if (this.#give("storage") !== undefined) {
      const key = this.#give("storageKey");
      void model.openKey(`${key}:${example.id}`, example.code).catch(() => {});
      return;
    }
    model.applyChanges([{ from: 0, to: model.code.length, insert: example.code }], {
      as: "reader",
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
    if (!this.#view) this.#mount();
  }

  disconnected(): void {
    const model = this.#model;
    if (!model) return;
    // A removal and reinsertion in one task keeps the editor, its selection and its undo: the
    // view goes at the end of the task, if the element is still out of the page.
    this.#leaving = true;
    queueMicrotask(() => {
      if (!this.#leaving) return;
      this.#leaving = false;
      if (this.#host.isConnected) return;
      this.#leave(model);
    });
  }

  #leave(model: Model): void {
    this.#unmount();
    model.detach();
    announce(this.#host, undefined);
    this.#host.shadowRoot?.replaceChildren();
    this.#sync(model);
    this.#timer = setTimeout(() => {
      if (!this.#host.isConnected) this.#drop();
    }, GRACE_MS);
  }

  moved(): void {}

  formReset(): void {
    this.#reported = [];
    this.#dirty = false;
    const text = this.#pageCode();
    this.#code = text;
    this.#foreign = false;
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
      model.applyChanges([{ from: 0, to: model.code.length, insert: state }], { as: "reader" });
    });
  }

  // ---- the element's members (`PlaygroundMembers`)

  get value(): string {
    return this.#model?.code ?? this.#code ?? this.#pageCode();
  }

  set value(value: unknown) {
    this.#siteWrote(String(value));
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

  #part(name: "setup" | "prelude" | "tests"): string | undefined {
    if (this.#model) return this.#model[name];
    return name in this.#parts ? this.#parts[name] : templateText(this.#host, name);
  }

  #setPart(name: "setup" | "prelude" | "tests", value: unknown): void {
    const text = value === undefined || value === null ? undefined : String(value);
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

  set live(value: unknown) {
    const model = this.#model;
    if (model)
      model.update({
        live:
          typeof value === "string"
            ? liveOf(parseAttribute("words", value))
            : (value as Live | undefined),
      });
    else this.#host.setAttribute("live", Array.isArray(value) ? value.join(" ") : String(value));
  }

  get storage(): PgStorage | string {
    return this.#storage ?? this.#value("storage") ?? "none";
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

  get playground(): Model | undefined {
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
    this.#editorExtensions = value as PlaygroundOptions["editorExtensions"];
  }

  get state(): Model["state"] | ReturnType<typeof initialState> {
    return this.#model?.state ?? initialState();
  }

  get outputs(): Model["outputs"] {
    return this.#model?.outputs ?? [];
  }

  get diagnostics(): Model["diagnostics"] {
    return this.#model?.diagnostics ?? [];
  }

  get selection(): Model["selection"] | undefined {
    return this.#model?.selection;
  }

  get marked(): Model["marked"] {
    return this.#model?.marked ?? [];
  }

  get linked(): Model["linked"] {
    return this.#model?.linked ?? [];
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
  get ready(): Promise<Model> {
    return this.#whenModel();
  }

  run(...args: Parameters<Model["run"]>): Promise<Awaited<ReturnType<Model["run"]>>> {
    const [output, options] = args;
    return this.#whenModel().then((m) => m.run(output, options ?? {}));
  }

  act(...args: Parameters<Model["act"]>): ReturnType<Model["act"]> {
    return this.#whenModel().then((m) => m.act(...args));
  }

  activate(...args: Parameters<Model["activate"]>): ReturnType<Model["activate"]> {
    return this.#whenModel().then((m) => m.activate(...args));
  }

  insertText(...args: Parameters<Model["insertText"]>): ReturnType<Model["insertText"]> {
    return this.#whenModel().then((m) => m.insertText(...args));
  }

  hover(...args: Parameters<Model["hover"]>): ReturnType<Model["hover"]> {
    return this.#whenModel().then((m) => m.hover(...args));
  }

  inlayHints(...args: Parameters<Model["inlayHints"]>): ReturnType<Model["inlayHints"]> {
    return this.#whenModel().then((m) => m.inlayHints(...args));
  }

  reset(): ReturnType<Model["reset"]> {
    return this.#whenModel().then((m) => m.reset());
  }

  shareLink(): ReturnType<Model["shareLink"]> {
    return this.#whenModel().then((m) => m.shareLink());
  }

  flush(): ReturnType<Model["flush"]> {
    return this.#whenModel().then((m) => m.flush());
  }

  clearStored(): ReturnType<Model["clearStored"]> {
    return this.#whenModel().then((m) => m.clearStored());
  }

  openKey(...args: Parameters<Model["openKey"]>): ReturnType<Model["openKey"]> {
    return this.#whenModel().then((m) => m.openKey(...args));
  }

  packageExamples(): ReturnType<Model["examples"]> {
    return this.#whenModel().then((m) => m.examples());
  }

  mark(...args: Parameters<Model["mark"]>): void {
    this.#later((m) => m.mark(...args));
  }

  link(...args: Parameters<Model["link"]>): void {
    this.#later((m) => m.link(...args));
  }

  seed(snapshots: Parameters<Model["seed"]>[0]): void {
    this.#later((m) => m.seed(snapshots));
  }

  stop(): void {
    this.#later((m) => m.stop());
  }

  cancel(output?: string): void {
    this.#later((m) => m.cancel(output));
  }

  applyChanges(...args: Parameters<Model["applyChanges"]>): void {
    this.#later((m) => m.applyChanges(...args));
  }

  focus(options?: Parameters<Model["focus"]>[0]): void {
    this.#later((m) => m.focus(options));
  }

  output(id: string): ReturnType<Model["output"]> {
    return this.#model ? this.#model.output(String(id)) : idleSnapshot(String(id));
  }

  isLive(...args: Parameters<Model["isLive"]>): boolean {
    return this.#model ? this.#model.isLive(...args) : false;
  }

  isStale(...args: Parameters<Model["isStale"]>): boolean {
    return this.#model ? this.#model.isStale(...args) : false;
  }

  tokens(): ReturnType<Model["tokens"]> {
    return this.#model ? this.#model.tokens() : [];
  }

  progressOf(output: string): ReturnType<Model["progressOf"]> {
    return this.#model ? this.#model.progressOf(String(output)) : {};
  }
}

export const create: Factory<PlaygroundMembers, Table> = (host, states, internals) =>
  new PaidiaPlaygroundImpl(host, states, internals);
