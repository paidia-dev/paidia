/**
 * `<paidia-playground>`'s implementation (docs/plan.md D69): a `Playground`
 * model made from the element's attributes and children, the Solid UI in a
 * shadow root, and the model's events and state on the element. Loaded by the
 * shell when its `load` attribute says (shell.ts).
 */
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import type { EditorFeature, Keymap } from "../core/editor.ts";
import { cellsOf } from "../core/cells.ts";
import { createTranslator, type MessageOverrides, resolveLanguage } from "../core/i18n.ts";
import {
  createPlayground,
  type EditorRung,
  type Live,
  type Playground as Model,
  type PlaygroundOptions,
  type StorageOption,
} from "../core/playground.ts";
import type { Storage as PgStorage } from "../core/storage.ts";
import { refreshStyles } from "../core/styles.ts";
import { Playground, type ToolbarItem } from "../solid/Playground.tsx";
import { announce, modelOf } from "./bind.ts";
import { adoptElementStyles, fire, messagesOf, setStates, words } from "./common.ts";
import {
  codeOf,
  colouredOf,
  exampleTemplates,
  idleSnapshot,
  initialState,
  languageOf,
  templateText,
} from "./early.ts";
import type { Factory, Implementation } from "./shell.ts";

/** How long a disconnected element keeps its model, for a move in the DOM done by removing and inserting. */
const GRACE_MS = 30_000;
const TOOLBAR: readonly ToolbarItem[] = ["run", "stop", "reset", "examples", "keymap"];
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
  return value === "none" || value === "basic" ? value : "full";
}

function liveOf(value: string | null): Live {
  const list = words(value);
  if (list.length === 0) return "shown";
  if (list.length === 1 && ["shown", "all", "none"].includes(list[0] as string))
    return list[0] as Live;
  return list;
}

class PaidiaPlaygroundImpl implements Implementation {
  readonly #host: HTMLElement;
  readonly #states: Set<string> | undefined;
  /** What the toolbar's indicator draws now (D106): the states `busy` and `problem`. */
  #indicator: "none" | "busy" | "failed" = "none";
  #model: Model | undefined;
  #made = "";
  #unmount: (() => void) | undefined;
  #offModel: (() => void) | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The code a page set or the element kept when its model went. */
  #code: string | undefined;
  #parts: { setup?: string | undefined; prelude?: string | undefined; tests?: string | undefined } =
    {};
  #storage: PgStorage | undefined;
  #examples: readonly { id: string; label: string; code: string }[] | undefined;
  #waiting: ((model: Model) => void)[] = [];
  #queued: ((model: Model) => void)[] = [];
  readonly #tabs = createSignal<"all" | "none" | string[]>("all");
  readonly #chrome = createSignal<"full" | "none">("full");
  readonly #toolbar = createSignal<readonly ToolbarItem[] | undefined>(undefined);
  readonly #messages = createSignal<MessageOverrides | undefined>(undefined);
  readonly #exampleList = createSignal<
    readonly { id: string; label: string; code: string }[] | undefined
  >(undefined);

  constructor(host: HTMLElement, states: Set<string> | undefined) {
    this.#host = host;
    this.#states = states;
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
    const storage: StorageOption | undefined = this.#storage ?? (kind === "none" ? undefined : kind);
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
    return {
      language: languageOf(host) ?? "",
      locale: resolveLanguage(host),
      code: this.#code ?? codeOf(host),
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
      ...(host.hasAttribute("readonly") ? { readOnly: true } : {}),
      ...(this.#attr("editor") ? { editor: rungOf(this.#attr("editor") ?? null) } : {}),
      ...(this.#attr("keymap") === "vim" ? { keymap: "vim" as Keymap } : {}),
      ...(this.#attr("label") ? { label: this.#attr("label") as string } : {}),
      ...(disable.length > 0 ? { disable } : {}),
      ...(Number.isFinite(timeout) && timeout > 0 ? { runTimeout: timeout } : {}),
    };
  }

  #identity(): string {
    return JSON.stringify([languageOf(this.#host), this.#attr("base"),
      this.#attr("scope"),
      this.#attr("remote"),
    ]);
  }

  #make(): Model {
    const options = this.#options();
    const model = createPlayground(options);
    this.#model = model;
    this.#made = this.#identity();
    const forward = (type: string) => {
      const listener = (event: Event) => {
        fire(this.#host, type, (event as CustomEvent<unknown>).detail);
      };
      model.addEventListener(type, listener);
      return () => model.removeEventListener(type, listener);
    };
    const offs = [
      "playground-change",
      "playground-items",
      "playground-state",
      "playground-diagnostics",
      "playground-link",
    ].map(forward);
    const offState = model.subscribe(() => this.#sync(model));
    this.#offModel = () => {
      for (const off of offs) off();
      offState();
    };
    const stored = this.#host.querySelector(":scope > template[data-outputs]");
    if (stored instanceof HTMLTemplateElement) this.#seedStored(model, stored);
    for (const resolve of this.#waiting.splice(0)) resolve(model);
    for (const run of this.#queued.splice(0)) run(model);
    this.#sync(model);
    return model;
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
    const wanted: string[] = [this.#unmount ? "mounted" : "static"];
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
    if (model.code !== (this.#code ?? codeOf(this.#host))) wanted.push("edited");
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
    const mounted = this.#unmount !== undefined;
    this.#drop();
    this.#make();
    if (mounted && this.#host.isConnected) this.#mount();
  }

  #drop(): void {
    const model = this.#model;
    if (!model) return;
    this.#unmount?.();
    this.#unmount = undefined;
    announce(this.#host, undefined);
    this.#offModel?.();
    this.#offModel = undefined;
    this.#code = model.code;
    model.dispose();
    this.#model = undefined;
    this.#indicator = "none";
    setStates(this.#states, []);
  }

  #mount(): void {
    const model = this.#model as Model;
    const root = this.#host.shadowRoot ?? this.#host.attachShadow({ mode: "open" });
    adoptElementStyles(root, this.#host);
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    const [tabs] = this.#tabs;
    const [chrome] = this.#chrome;
    const [toolbar] = this.#toolbar;
    const list = () => this.#exampleList[0]() ?? exampleTemplates(this.#host);
    const coloured = colouredOf(this.#host);
    this.#unmount = render(
      () => (
        <Playground
          playground={model}
          {...(coloured ? { coloured } : {})}
          chrome={chrome()}
          tabs={tabs()}
          messages={this.#messages[0]()}
          {...(toolbar() ? { toolbar: toolbar() as readonly ToolbarItem[] } : {})}
          {...(list().length > 0 ? { examples: list() } : {})}
          onExample={(example) => this.#chosen(model, example)}
          onIndicator={(activity) => {
            this.#indicator = activity.kind;
            this.#sync(model);
          }}
          onUse={(id) => this.#goTo(id)}
        />
      ),
      mount,
    );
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
    if (!this.#model) this.#make();
    if (!this.#unmount) this.#mount();
  }

  disconnected(): void {
    const model = this.#model;
    if (!model) return;
    this.#unmount?.();
    this.#unmount = undefined;
    model.detach();
    announce(this.#host, undefined);
    this.#host.shadowRoot?.replaceChildren();
    this.#sync(model);
    this.#timer = setTimeout(() => {
      if (!this.#host.isConnected) this.#drop();
    }, GRACE_MS);
  }

  moved(): void {}

  attribute(name: string, value: string | null): void {
    const model = this.#model;
    switch (name) {
      case "unstyled":
        refreshStyles();
        return;
      case "chrome":
        this.#chrome[1](value === "none" ? "none" : "full");
        return;
      case "tabs":
        this.#tabs[1](tabsOf(value));
        return;
      case "toolbar": {
        const list = words(value).filter((w): w is ToolbarItem =>
          (TOOLBAR as readonly string[]).includes(w),
        );
        this.#toolbar[1](value === null || list.length === 0 ? undefined : list);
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
      default:
    }
    if (!model) return;
    if (name === "live") model.update({ live: liveOf(value) });
    else if (name === "keymap") model.update({ keymap: value === "vim" ? "vim" : "default" });
    else if (name === "start" && (value === "edit" || value === "focus" || value === "run"))
      model.update({ start: value });
    else if (name === "start") model.update({ start: "run" });
    else if (name === "label") model.update(value ? { label: value } : { label: "" });
    else if (name === "readonly") model.update({ readOnly: value !== null });
    else if (name === "editor") model.update({ editor: rungOf(value) });
    else if (name === "share") model.update(value ? { share: value } : {});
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
      case "code":
        return model?.code ?? this.#code ?? codeOf(host);
      case "setup":
      case "prelude":
      case "tests":
        if (model) return model[name];
        return name in this.#parts
          ? this.#parts[name]
          : templateText(host, name);
      case "examples":
        return this.#exampleList[0]() ?? exampleTemplates(host);
      case "live":
        return model?.live ?? liveOf(this.#attr("live") ?? null);
      case "storage":
        return this.#storage ?? this.#attr("storage") ?? "none";
      case "playground":
        return model;
      case "messages":
        return this.#messages[0]();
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
      case "ready":
        return this.#whenModel().then((m) => m.ready);
      default:
        return undefined;
    }
  }

  write(name: string, value: unknown): void {
    const model = this.#model;
    switch (name) {
      case "code":
        if (model) model.code = String(value);
        else this.#code = String(value);
        return;
      case "setup":
      case "prelude":
      case "tests": {
        const text = value === undefined || value === null ? undefined : String(value);
        this.#parts = { ...this.#parts, [name]: text };
        if (model) model[name] = text;
        return;
      }
      case "messages":
        this.#messages[1](messagesOf(value));
        return;
      case "examples":
        this.#exampleList[1](
          Array.isArray(value)
            ? value.map((e, i) => ({
                id: String(e.id ?? i),
                label: String(
                  e.label ?? e.name ?? createTranslator(resolveLanguage(this.#host))("exampleN", { n: i + 1 }),
                ),
                code: String(e.code ?? ""),
              }))
            : undefined,
        );
        return;
      case "live":
        if (model) model.update({ live: typeof value === "string" ? liveOf(value) : (value as Live) });
        else this.#host.setAttribute("live", Array.isArray(value) ? value.join(" ") : String(value));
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

export const create: Factory = (host, states) => new PaidiaPlaygroundImpl(host, states);
