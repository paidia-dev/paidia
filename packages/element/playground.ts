/**
 * `<paidia-playground>`'s implementation (docs/plan.md D69): a `Playground`
 * model made from the element's attributes and children, the Solid UI in a
 * shadow root, and the model's events and state on the element. Loaded by the
 * shell when its `load` attribute says (shell.ts).
 */
import type { EditorFeature, Keymap } from "../core/editor.ts";
import { cellsOf } from "../core/cells.ts";
import { pressControl } from "../core/controls/index.ts";
import { createTranslator, type MessageOverrides, resolveLanguage } from "../core/i18n.ts";
import {
  createPlayground,
  type EditorRung,
  type Live,
  type Playground as Model,
  type PlaygroundOptions,
  type StorageOption,
} from "../core/facade.ts";
import type { InputKind } from "../core/model/types.ts";
import type { Storage as PgStorage } from "../core/storage.ts";
import { refreshStyles } from "../core/styles.ts";
import { settings } from "../kernel/index.ts";
import { documentHash, type Marker } from "../protocol/index.ts";
import { DRAWN } from "../view/controls.ts";
import {
  mountPlayground,
  type PlaygroundView,
  type PlaygroundViewOptions,
} from "../view/playground.ts";
import { announce, modelOf } from "./bind.ts";
import { adoptElementStyles, fire, messagesOf, setStates, words } from "./common.ts";
import {
  codeOf,
  parsedOf,
  colouredOf,
  exampleTemplates,
  idleSnapshot,
  initialState,
  languageOf,
  preOf,
  templateText,
} from "./early.ts";
import type { Factory, Implementation } from "./shell.ts";

/** How long a disconnected element keeps its model, for a move in the DOM done by removing and inserting. */
const GRACE_MS = 30_000;
const FEATURES: readonly EditorFeature[] = [
  "semantic-tokens",
  "signature-help",
  "inlay-hints",
  "completion",
  "hover",
];

function tabsOf(value: string | null): "all" | "none" | string[] {
  const list = words(value);
  if (list.length === 0 || (list.length === 1 && (list[0] === "all" || list[0] === "tabs")))
    return "all";
  if (list.length === 1 && list[0] === "none") return "none";
  return list;
}

/** The `editor` attribute: the rungs of D114; anything else is the default, `full`. */
function rungOf(value: string | null): EditorRung {
  if (value === null) return settings().defaults.editor ?? "full";
  return value === "none" || value === "plain" || value === "basic" ? value : "full";
}

function liveOf(value: string | null): Live {
  const list = words(value);
  if (list.length === 0) return "shown";
  if (list.length === 1 && ["shown", "all", "none"].includes(list[0] as string))
    return list[0] as Live;
  return list;
}

/** How many texts the element reported a site may still send back: an echo of one is ignored (D118). */
const ECHO_WINDOW = 32;

/** What the toolbar draws when the page names no item. */
const TOOLBAR_NAMES: readonly string[] = DRAWN;

class PaidiaPlaygroundImpl implements Implementation {
  readonly #host: HTMLElement;
  readonly #states: Set<string> | undefined;
  readonly #internals: ElementInternals | undefined;
  /** What the toolbar's indicator draws now (D106): the states `busy` and `problem`. */
  #indicator: "none" | "busy" | "failed" = "none";
  #model: Model | undefined;
  #made = "";
  #view: PlaygroundView | undefined;
  #offModel: (() => void) | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The code a page set or the element kept when its model went. */
  #code: string | undefined;
  #parts: { setup?: string | undefined; prelude?: string | undefined; tests?: string | undefined } =
    {};
  #storage: PgStorage | undefined;
  #waiting: ((model: Model) => void)[] = [];
  #queued: ((model: Model) => void)[] = [];
  #tabs: "all" | "none" | string[] = "all";
  #chrome: "full" | "none" = "full";
  #toolbar: readonly string[] | undefined;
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
  /** The reader changed the code since the element last fired `change`. */
  #dirty = false;
  #disabled = false;
  /** The first model took the `autorun` mark (D123). */
  #autoran = false;
  /** What a `diff` host needs, once it is loaded (D90); the model waits for it. */
  #diff: typeof import("./diff-host.ts") | undefined;
  /** `markers` as a property: it replaces the attribute (D90). */
  #markers: string | readonly Marker[] | undefined;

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
      else if (command === "--format") void model.format().catch(() => {});
      else if (command === "--rename") void model.command("rename").catch(() => {});
      else if (command === "--code-actions") void model.command("code-actions").catch(() => {});
      else if (command === "--copy" || command === "--download")
        // The reader's press (the event) copies or saves (D91).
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

  // ---- the model

  #attr(name: string): string | undefined {
    return this.#host.getAttribute(name) ?? undefined;
  }

  #storageKinds(): "none" | "local" | "session" | "indexeddb" {
    const kind = this.#attr("storage");
    return kind === "local" || kind === "session" || kind === "indexeddb" ? kind : "none";
  }

  #key(): string | undefined {
    const given = this.#attr("storage-key");
    if (given) return given;
    const name = this.#attr("share") ?? (this.#host.id || undefined);
    return `${location.pathname}${location.search}${name ? `#${name}` : ""}`;
  }

  /** The program a page may keep under another key, for each example. */
  #options(): PlaygroundOptions {
    const host = this.#host;
    const share = this.#attr("share");
    const kind = this.#storageKinds();
    const storage: StorageOption | undefined =
      this.#storage ?? (kind === "none" ? undefined : kind);
    const key = this.#key();
    const disable = words(this.#attr("disable")).filter((w): w is EditorFeature =>
      (FEATURES as readonly string[]).includes(w),
    );
    const start = this.#attr("start");
    const timeout = Number(this.#attr("run-timeout"));
    const parts = this.#parts;
    const setup = "setup" in parts ? parts.setup : templateText(host, "setup");
    const prelude = "prelude" in parts ? parts.prelude : templateText(host, "prelude");
    const tests = "tests" in parts ? parts.tests : templateText(host, "tests");
    const rung = this.#attr("editor")
      ? rungOf(this.#attr("editor") ?? null)
      : settings().defaults.editor;
    return {
      language: languageOf(host) ?? "",
      locale: resolveLanguage(host),
      code: this.#code ?? this.#pageCode(),
      ...(setup ? { setup } : {}),
      ...(prelude ? { prelude } : {}),
      ...(tests ? { tests } : {}),
      ...(host.id ? { id: host.id } : {}),
      // The cells of this root: `id`s and `depends-on` look in the root the element is in (D92).
      cells: cellsOf(host.getRootNode()),
      ...(words(this.#attr("depends-on")).length > 0
        ? { dependsOn: words(this.#attr("depends-on")) }
        : {}),
      ...(this.#attr("base") ? { base: this.#attr("base") as string } : {}),
      ...(this.#attr("scope") ? { scope: this.#attr("scope") as string } : {}),
      ...(this.#attr("remote") ? { remote: this.#attr("remote") as string } : {}),
      live: liveOf(this.#attr("live") ?? null),
      ...(share ? { share } : {}),
      ...(storage ? { storage } : {}),
      ...(key && storage ? { storageKey: key } : {}),
      ...(start === "edit" || start === "focus" || start === "run" ? { start } : {}),
      ...(host.hasAttribute("readonly") || this.#disabled ? { readOnly: true } : {}),
      ...(rung ? { editor: rung } : {}),
      ...(this.#attr("keymap") === "vim" ? { keymap: "vim" as Keymap } : {}),
      ...(this.#attr("label") ? { label: this.#attr("label") as string } : {}),
      ...(this.#attr("argv") ? { argv: this.#attr("argv") as string } : {}),
      ...(this.#inputs() ? { inputs: this.#inputs() as true | InputKind[] } : {}),
      ...(disable.length > 0 ? { disable } : {}),
      ...(this.#editorExtensions ? { editorExtensions: this.#editorExtensions } : {}),
      element: host,
      ...(Number.isFinite(timeout) && timeout > 0 ? { runTimeout: timeout } : {}),
      ...this.#marks(),
    };
  }

  /**
   * What the page marks (D90): `markers` (the property, else the attribute), and a `diff`
   * fence's inserted lines and deleted lines. A property's markers are kept as the site gave them.
   */
  #marks(): Pick<PlaygroundOptions, "markers" | "bands" | "removed"> {
    const given = this.#markers ?? this.#attr("markers") ?? undefined;
    const diff = this.#diff?.withDiff(given, codeOf(this.#host));
    return {
      markers: diff ? diff.markers : given,
      bands: this.#host.hasAttribute("bands"),
      removed: diff?.removed,
    };
  }

  /** The page's code: with `diff`, the "after" text of its `+` and `-` lines (D90). */
  #pageCode(text: string = codeOf(this.#host)): string {
    return this.#diff ? this.#diff.afterText(text) : text;
  }

  /** Loads what a `diff` host needs; `then` runs once it is there (at once when it is). */
  #withDiff(then: () => void): void {
    if (this.#diff) {
      then();
      return;
    }
    void import("./diff-host.ts").then((module) => {
      this.#diff = module;
      then();
    });
  }

  #identity(): string {
    return JSON.stringify([
      languageOf(this.#host),
      this.#attr("base"),
      this.#attr("scope"),
      this.#attr("remote"),
    ]);
  }

  /**
   * The mark of a playground the page said `autorun` for, or the site's default for every one
   * (D123): the element to watch, and the hash of the page's markup. Only the first model of an
   * element carries it, so that a remade or reconnected playground never runs again.
   */
  #autorun(): Pick<PlaygroundOptions, "autorun"> {
    const host = this.#host;
    if (this.#autoran || !(host.hasAttribute("autorun") || settings().defaults.autorun === true))
      return {};
    this.#autoran = true;
    return {
      autorun: {
        near: host.hasAttribute("attach") ? (preOf(host) ?? host) : host,
        // The text when the element was first seen, not what the children are now (D123).
        hash: documentHash(this.#pageCode(parsedOf(host) ?? codeOf(host))),
      },
    };
  }

  #make(): Model {
    const options = { ...this.#options(), ...this.#autorun() };
    const model = createPlayground(options);
    this.#model = model;
    this.#made = this.#identity();
    this.#pageText = this.#pageCode();
    this.#reported = [];
    const forward = (type: string) => {
      const listener = (event: Event) => {
        fire(this.#host, type, (event as CustomEvent<unknown>).detail);
      };
      model.addEventListener(type, listener);
      return () => model.removeEventListener(type, listener);
    };
    const offs = [
      "playground-items",
      "playground-state",
      "playground-diagnostics",
      "playground-link",
    ].map(forward);
    // `playground-change` is `{ changes, value, by }` (D118); the form has the text, `input` follows the reader.
    const onChange = (event: Event) => {
      const { changes, code, by } = (
        event as CustomEvent<{ changes: unknown; code: string; by: string }>
      ).detail;
      this.#reported.push(code);
      if (this.#reported.length > ECHO_WINDOW) this.#reported.shift();
      this.#setForm(code);
      fire(this.#host, "playground-change", { changes, value: code, by });
      if (by === "reader") {
        this.#dirty = true;
        this.#host.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      }
    };
    model.addEventListener("playground-change", onChange);
    offs.push(() => model.removeEventListener("playground-change", onChange));
    const offState = model.subscribe(() => this.#sync(model));
    this.#offModel = () => {
      for (const off of offs) off();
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

  /** The code is what the form submits under the element's `name`; the reader's edit restores with it. */
  #setForm(value: string): void {
    this.#internals?.setFormValue(value, value);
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
      if (this.#diff) this.#model?.update(this.#marks());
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
    } else this.#code = text;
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
    if (model.code !== (this.#code ?? this.#pageCode())) wanted.push("edited");
    setStates(this.#states, wanted);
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

  /** A new model with the code as it is: `language`, `base` or `scope` changed. */
  #remake(): void {
    const old = this.#model;
    if (!old) return;
    this.#code = old.code;
    const mounted = this.#view !== undefined;
    this.#drop();
    this.#make();
    if (mounted && this.#host.isConnected) this.#mount();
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
    model.dispose();
    this.#model = undefined;
    this.#indicator = "none";
    setStates(this.#states, []);
  }

  #unmount(): void {
    this.#view?.destroy();
    this.#view = undefined;
  }

  /**
   * The fields the page asked for (D91): `inputs` empty is every one the output declares, a list
   * names the kinds (`stdin`, `argv`, `options`); the feature takes the ones it knows.
   */
  #inputs(): true | InputKind[] | undefined {
    const raw = this.#attr("inputs");
    if (raw === null || raw === undefined) return undefined;
    return raw.trim() ? (raw.trim().split(/[\s,]+/) as InputKind[]) : true;
  }

  /** What Download names its file after: the element's `title`, else its `label`. */
  #title(): string | undefined {
    return this.#attr("title") || this.#attr("label") || undefined;
  }

  /** What the view draws from the element's attributes and properties. */
  #viewOptions(): PlaygroundViewOptions {
    const host = this.#host;
    const coloured = colouredOf(host);
    const list = this.#exampleList ?? exampleTemplates(host);
    const model = this.#model as Model;
    return {
      chrome: this.#chrome,
      tabs: this.#tabs,
      toolbar: this.#toolbar,
      keymap: this.#attr("keymap") === "vim" ? "vim" : undefined,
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
    const key = this.#key();
    if (this.#storageKinds() !== "none" || this.#storage) {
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
    if (!this.#model && this.#host.hasAttribute("diff") && !this.#diff) {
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
    this.#model?.update({ readOnly: disabled || this.#host.hasAttribute("readonly") });
    this.#redraw();
  }

  formRestore(state: string, mode: "restore" | "autocomplete"): void {
    // Only what the browser kept for this element, and only where the page keeps the reader's
    // edits and lets them edit; never run (D118).
    if (mode !== "restore" || this.#host.hasAttribute("readonly") || this.#disabled) return;
    if (this.#storageKinds() === "none" && !this.#storage) return;
    this.#later((model) => {
      if (model.readOnly || state === model.code) return;
      model.applyChanges([{ from: 0, to: model.code.length, insert: state }], { as: "reader" });
    });
  }

  attribute(name: string, value: string | null): void {
    const model = this.#model;
    switch (name) {
      case "unstyled":
        refreshStyles();
        return;
      case "chrome":
        this.#chrome = value === "none" ? "none" : "full";
        this.#redraw();
        return;
      case "tabs":
        this.#tabs = tabsOf(value);
        this.#redraw();
        return;
      case "toolbar": {
        const list = words(value).filter((w) => TOOLBAR_NAMES.includes(w));
        this.#toolbar = value === null || list.length === 0 ? undefined : list;
        this.#redraw();
        return;
      }
      case "language":
      case "base":
      case "scope":
      case "remote":
        if (model && this.#identity() !== this.#made) this.#remake();
        return;
      case "depends-on":
        if (model) model.dependsOn = words(value);
        return;
      case "keymap":
        this.#redraw();
        break;
      default:
    }
    if (!model) return;
    if (name === "live") model.update({ live: liveOf(value) });
    else if (name === "keymap") model.update({ keymap: value === "vim" ? "vim" : "default" });
    else if (name === "start" && (value === "edit" || value === "focus" || value === "run"))
      model.update({ start: value });
    else if (name === "start") model.update({ start: "run" });
    else if (name === "label") model.update(value ? { label: value } : { label: "" });
    else if (name === "readonly") model.update({ readOnly: value !== null || this.#disabled });
    else if (name === "editor") model.update({ editor: rungOf(value) });
    else if (name === "diff" && value !== null && !this.#diff) this.#withDiff(() => this.#remake());
    else if (name === "markers" || name === "bands") {
      if (name === "markers") this.#markers = undefined;
      model.update(this.#marks());
    } else if (name === "share") model.update(value ? { share: value } : {});
    else if (name === "run-timeout") {
      const ms = Number(value);
      if (Number.isFinite(ms) && ms > 0) model.update({ runTimeout: ms });
    } else if (name === "disable")
      model.update({
        disable: words(value).filter((w): w is EditorFeature =>
          (FEATURES as readonly string[]).includes(w),
        ),
      });
    else if (name === "storage") {
      const kind = this.#storageKinds();
      model.update({ storage: this.#storage ?? (kind === "none" ? "none" : kind) });
    } else if (name === "storage-key") {
      const key = this.#key();
      if (key) model.update({ storageKey: key });
    }
  }

  read(name: string): unknown {
    const model = this.#model;
    const host = this.#host;
    switch (name) {
      case "value":
        return model?.code ?? this.#code ?? this.#pageCode();
      case "defaultValue":
        return this.#pageCode();
      case "setup":
      case "prelude":
      case "tests":
        if (model) return model[name];
        return name in this.#parts ? this.#parts[name] : templateText(host, name);
      case "examples":
        return this.#exampleList ?? exampleTemplates(host);
      case "live":
        return model?.live ?? liveOf(this.#attr("live") ?? null);
      case "storage":
        return this.#storage ?? this.#attr("storage") ?? "none";
      case "playground":
        return model;
      case "messages":
        return this.#messages;
      case "editorExtensions":
        return this.#editorExtensions;
      case "state":
        return model?.state ?? initialState();
      case "outputs":
        return model?.outputs ?? [];
      case "diagnostics":
        return model?.diagnostics ?? [];
      case "selection":
        return model?.selection;
      case "marked":
        return model?.marked ?? [];
      case "linked":
        return model?.linked ?? [];
      case "markers":
        return this.#markers ?? this.#attr("markers") ?? "";
      case "ready":
        return this.#whenModel().then((m) => m.ready);
      default:
        return undefined;
    }
  }

  write(name: string, value: unknown): void {
    const model = this.#model;
    switch (name) {
      case "value":
        this.#siteWrote(String(value));
        return;
      case "setup":
      case "prelude":
      case "tests": {
        const text = value === undefined || value === null ? undefined : String(value);
        this.#parts = { ...this.#parts, [name]: text };
        if (model) model[name] = text;
        return;
      }
      case "markers":
        this.#markers = (value ?? undefined) as string | readonly Marker[] | undefined;
        this.#model?.update(this.#marks());
        return;
      case "messages":
        this.#messages = messagesOf(value);
        this.#redraw();
        return;
      case "editorExtensions":
        this.#editorExtensions = value as PlaygroundOptions["editorExtensions"];
        return;
      case "examples":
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
        return;
      case "live":
        if (model)
          model.update({ live: typeof value === "string" ? liveOf(value) : (value as Live) });
        else
          this.#host.setAttribute("live", Array.isArray(value) ? value.join(" ") : String(value));
        return;
      case "storage":
        if (typeof value === "object" && value !== null) {
          this.#storage = value as PgStorage;
          model?.update({ storage: this.#storage });
        } else {
          this.#storage = undefined;
          if (value === undefined || value === null) this.#host.removeAttribute("storage");
          else this.#host.setAttribute("storage", String(value));
        }
        return;
      default:
    }
  }

  call(name: string, args: readonly unknown[]): unknown {
    const model = this.#model;
    const a = args as never[];
    const waits = async <K extends keyof Model>(method: K): Promise<unknown> => {
      const m = await this.#whenModel();
      return (m[method] as unknown as (...rest: unknown[]) => unknown)(...a);
    };
    switch (name) {
      case "run": {
        const [output, options] = args;
        return this.#whenModel().then((m) => m.run(output as never, (options ?? {}) as never));
      }
      case "act":
      case "activate":
      case "insertText":
      case "hover":
      case "inlayHints":
      case "reset":
      case "shareLink":
      case "flush":
      case "clearStored":
      case "openKey":
        return waits(name as keyof Model);
      case "packageExamples":
        return this.#whenModel().then((m) => m.examples());
      case "mark":
      case "link":
      case "stop":
      case "cancel":
      case "applyChanges":
        this.#later((m) => (m[name] as (...rest: unknown[]) => void)(...a));
        return undefined;
      case "focus":
        this.#later((m) => m.focus(a[0] as never));
        return undefined;
      case "seed":
        this.#later((m) => m.seed(a[0] as never));
        return undefined;
      case "output":
        return model ? model.output(String(a[0])) : idleSnapshot(String(a[0]));
      case "isLive":
        return model ? model.isLive(a[0] as never) : false;
      case "isStale":
        return model ? model.isStale(a[0] as never) : false;
      case "tokens":
        return model ? model.tokens() : [];
      case "progressOf":
        return model ? model.progressOf(String(a[0])) : {};
      default:
        return undefined;
    }
  }
}

export const create: Factory = (host, states, internals) =>
  new PaidiaPlaygroundImpl(host, states, internals);
