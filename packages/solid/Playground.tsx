/**
 * A playground: toolbar, editor and output tabs (docs/plan.md D10–D12, D69),
 * a face of the `Playground` model.
 *
 * On the server it renders a static shell: the code as text, readable and
 * indexable. In the browser the code shows highlighted at once, and the editor
 * replaces it when the playground is first visible, focused or typed into
 * (or when the model needs it: `activate()`); nothing large downloads until
 * the reader presses Run, whose label says how much (D12). Classes are
 * `pg-*`, themed by the page's custom properties (`playground.css`); `class`
 * adds the site's own, and `part` names the pieces for `::part()`.
 *
 * With `playground`, the component shows that model and does not own it. Without,
 * it makes one from the other props, read once (the editor keeps the reader's
 * text, and a new language is a new playground), and disposes it with its
 * owner; `live`, `keymap`, `chrome`, `tabs`, `toolbar` and `class` follow
 * their props.
 */
import type { Token } from "../core/highlight.ts";
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  onSettled,
  Show,
  untrack,
} from "solid-js";
import { isServer } from "@solidjs/web";
import type { TextChange } from "../core/changes.ts";
import { escapeHtml } from "../core/escape.ts";
import type { EditorFeature, Keymap } from "../core/editor.ts";
import type { MessageOverrides } from "../core/i18n.ts";
import {
  createPlayground as createModel,
  type Diagnostic,
  type Live,
  type Playground as PlaygroundModel,
  type PlaygroundOptions,
  type PlaygroundState,
  type StorageOption,
} from "../core/facade.ts";
import type { CodeRange, ItemsDetail } from "../protocol/index.ts";
import { trackPlayground, untracked } from "./create-playground.ts";
import { createMessages, MessagesContext, useMessages } from "./messages.ts";
import { createPane } from "../view/pane.ts";
import {
  type Activity,
  formatBytes,
  playgroundActivity,
  playgroundFailure,
} from "../core/controls/index.ts";
import {
  type ExampleEntry,
  Toolbar,
  type ToolbarContext,
  type ToolbarItem,
} from "./toolbar/index.tsx";

export type { ExampleEntry, ToolbarItem };

export interface PlaygroundProps {
  /** The colouring the page's `<pre>` came with, for the code it held: a view with no editor keeps it (D112). */
  coloured?: { code: string; tokens: readonly Token[] };
  /** A model to show (made by `createPlayground`, or the element's). Without it, one is made from the options. */
  playground?: PlaygroundModel;
  language?: string;
  code?: string;
  setup?: string;
  prelude?: string;
  tests?: string;
  base?: string;
  scope?: string;
  /** `off` or the name of a remote the site set (D93). */
  remote?: string;
  live?: Live;
  share?: string;
  storage?: StorageOption;
  storageKey?: string;
  start?: "run" | "edit" | "focus";
  readOnly?: boolean;
  /** Key bindings: CodeMirror's (default) or Vim's; changing it switches them. */
  keymap?: Keymap;
  label?: string;
  /** The language of the controls and messages (default: the page's, from `lang`). */
  lang?: string;
  /** Texts for this view only, over the page's catalogues (D81). */
  messages?: MessageOverrides | undefined;
  disable?: readonly EditorFeature[];
  runTimeout?: number;
  class?: string;
  /** `none`: the editor alone, without the toolbar, tabs and outputs (D65). */
  chrome?: "full" | "none";
  /** The outputs the tabs show: all (default), none, or these ids (D40). */
  tabs?: "all" | "none" | readonly string[];
  /** The built-in controls, in order (default `run stop reset`). */
  toolbar?: readonly ToolbarItem[];
  /** The examples menu's entries (default: the package's own). */
  examples?: readonly ExampleEntry[];
  /** Called with the example chosen in the menu, instead of replacing the code. */
  onExample?: (example: ExampleEntry) => void;
  /** Called with the id of a cell this one builds on when its link is followed (default: the link's `#id`). */
  onUse?: (id: string) => void;
  onChange?: (detail: { changes: TextChange[]; code: string; by: "reader" | "host" }) => void;
  onItems?: (detail: ItemsDetail) => void;
  onState?: (state: PlaygroundState) => void;
  /** Called with what the toolbar's indicator draws (after its delay), for a host's own states (D106). */
  onIndicator?: (activity: Activity) => void;
  onDiagnostics?: (detail: { diagnostics: Diagnostic[] }) => void;
  onLink?: (detail: { ranges: CodeRange[] | null; origin: "hover" | "mark" }) => void;
  /** Receives the model once, as it is made. */
  ref?: (playground: PlaygroundModel) => void;
}

export { formatBytes };

/** Code as highlighted text, before the editor is there. */
function staticHtml(code: string, tokens: readonly { from: number; to: number; classes: string }[]) {
  let html = "";
  let at = 0;
  for (const t of tokens) {
    if (t.from < at) continue;
    html += escapeHtml(code.slice(at, t.from));
    html += `<span class="${escapeHtml(t.classes)}">${escapeHtml(code.slice(t.from, t.to))}</span>`;
    at = t.to;
  }
  return html + escapeHtml(code.slice(at));
}

export function Playground(props: PlaygroundProps) {
  const owned = !props.playground;
  const model: PlaygroundModel = untrack(
    () =>
      props.playground ??
      createModel({
        language: props.language ?? "",
        ...(props.code === undefined ? {} : { code: props.code }),
        ...(props.setup ? { setup: props.setup } : {}),
        ...(props.prelude ? { prelude: props.prelude } : {}),
        ...(props.tests ? { tests: props.tests } : {}),
        ...(props.base ? { base: props.base } : {}),
        ...(props.scope ? { scope: props.scope } : {}),
        ...(props.remote ? { remote: props.remote } : {}),
        ...(props.live ? { live: props.live } : {}),
        ...(props.share ? { share: props.share } : {}),
        ...(props.storage ? { storage: props.storage } : {}),
        ...(props.storageKey ? { storageKey: props.storageKey } : {}),
        ...(props.start ? { start: props.start } : {}),
        ...(props.readOnly ? { readOnly: true } : {}),
        ...(props.keymap ? { keymap: props.keymap } : {}),
        ...(props.label ? { label: props.label } : {}),
        ...(props.disable ? { disable: props.disable } : {}),
        ...(props.runTimeout === undefined ? {} : { runTimeout: props.runTimeout }),
      }),
  );
  if (owned && !isServer) onCleanup(() => model.dispose());
  const pg = trackPlayground(model);
  untrack(() => props.ref?.(model));

  // Events become `on…` props.
  const listen = <T,>(type: string, handler: () => ((detail: T) => void) | undefined) => {
    const listener = (event: Event) => handler()?.((event as CustomEvent<T>).detail);
    model.addEventListener(type, listener);
    onCleanup(() => model.removeEventListener(type, listener));
  };
  listen("playground-change", () => props.onChange);
  listen("playground-items", () => props.onItems);
  listen("playground-state", () => props.onState);
  listen("playground-diagnostics", () => props.onDiagnostics);
  listen("playground-link", () => props.onLink);

  createEffect(
    () => props.live,
    (live) => {
      if (owned && live !== undefined) model.live = live;
    },
  );

  const [selected, setSelected] = createSignal<string | undefined>();
  const uid = createUniqueId();
  const tabId = (output: string) => `${uid}-tab-${output}`;
  const panelId = `${uid}-panel`;
  /** The outputs the tabs show. */
  const tabs = () => {
    const all = pg.outputs;
    const wanted = props.chrome === "none" ? "none" : (props.tabs ?? "all");
    if (wanted === "all") return all;
    if (wanted === "none") return [];
    return all.filter((o) => wanted.includes(o.id));
  };
  const current = () => {
    const s = selected();
    return s !== undefined && tabs().some((o) => o.id === s) ? s : tabs()[0]?.id;
  };
  /** The outputs Run produces (D56). */
  const runOutputs = () => pg.outputs.filter((o) => o.triggers.includes("run"));
  /** Whether the package can run code; a check-only one just activates its server. */
  const runs = () => runOutputs().length > 0;
  const loading = () => ["loading", "starting"].includes(pg.state.engine);
  const toolbar = () => props.toolbar ?? (["run", "stop", "reset"] as const);
  const { t, watch, attrs } = createMessages({
    lang: () => props.lang,
    overrides: () => props.messages,
    source: () => pg.catalog,
  });
  /** What a screen reader hears of the playground's state: loading, running, how a run ended (D61). */
  const said = () => {
    const name = pg.language?.name ?? props.language ?? "";
    if (loading()) return t("loadingLanguage", { name });
    if (pg.state.engine === "restarting") return t("restarting", { name });
    const failure = playgroundFailure(pg, t);
    if (failure) return failure;
    if (pg.state.engine === "ready" && pg.state.server === "starting") return t("serverStarting");
    const statuses = runOutputs().map((o) => pg.output(o.id).status);
    if (statuses.includes("running")) return t("srRunning");
    if (statuses.includes("timeout")) return t("srTimedOut");
    if (statuses.includes("failed")) return t("couldNotRun");
    if (statuses.includes("error")) return t("srError");
    if (statuses.includes("ok")) return t("srFinished");
    return "";
  };
  /** Whether the selected output already says why a run failed: then no line below the code repeats it (D106). */
  const outputSaysFailure = () => {
    const id = current();
    const status = id === undefined ? undefined : pg.output(id).status;
    return status === "failed" || status === "timeout";
  };
  const running = () => pg.state.running.length > 0;
  // The time a run has taken shows in the indicator's tooltip: a clock, only while one runs.
  const [now, setNow] = createSignal(Date.now());
  createEffect(running, (on) => {
    if (!on || isServer) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  });
  const activity = () => playgroundActivity(pg, now(), t);
  let host!: HTMLDivElement;
  let root!: HTMLDivElement;
  /**
   * The slot of a copy of an output the page wrote beside its code (D86), while the
   * package that declares the outputs is still loading: the copy keeps its place.
   */
  const [pendingCopy, setPendingCopy] = createSignal<string | undefined>(undefined);

  onSettled(() => {
    if (isServer) return;
    const element = (host.getRootNode() as ShadowRoot).host;
    setPendingCopy(element?.querySelector(':scope > [slot^="output-"]')?.getAttribute("slot") ?? undefined);
    watch(root);
    void pg.attach(host, { defer: true });
    const show = () => void pg.attach(host).catch(() => {});
    // The editor loads when first seen, focused or typed into.
    if ("IntersectionObserver" in globalThis) {
      const seen = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          seen.disconnect();
          show();
        }
      });
      seen.observe(host);
      onCleanup(() => seen.disconnect());
    } else show();
    const wake = () => {
      show();
    };
    host.addEventListener("focusin", wake, { once: true });
    host.addEventListener("pointerdown", wake, { once: true });
    host.addEventListener("keydown", wake, { once: true });
    onCleanup(() => {
      if (owned) pg.detach();
    });
    // A Run pressed before the island hydrated, kept on the island (packages/astro, D61).
    const island = host.closest("astro-island");
    if (island?.hasAttribute("data-pg-pressed")) {
      island.removeAttribute("data-pg-pressed");
      // The click the page script kept, if it is still the reader's action (D115).
      const kept = (island as { paidiaPress?: Event }).paidiaPress;
      void pg.run(undefined, { by: kept ?? "host" }).catch(() => {});
    }
  });
  createEffect(
    () => props.keymap ?? "default",
    (keymap) => {
      if (owned) model.setKeymap(keymap);
    },
  );

  // The examples menu: the page's, else the package's.
  const [packageExamples, setPackageExamples] = createSignal<readonly ExampleEntry[]>([]);
  createEffect(
    () => toolbar().includes("examples") && props.examples === undefined,
    (wanted) => {
      if (wanted)
        void pg.examples().then(
          (list) => setPackageExamples(list.map((e, i) => ({ id: `${i}`, label: e.name, code: e.code }))),
          () => {},
        );
    },
  );
  const examples = () => props.examples ?? packageExamples();

  const staticCode = createMemo(() => {
    const kept = props.coloured;
    return staticHtml(pg.code, kept && kept.code === pg.code ? kept.tokens : pg.tokens());
  });

  /** What the toolbar's items share of this view. */
  const ctx: ToolbarContext = {
    pg,
    model,
    language: () => props.language,
    keymap: () => props.keymap,
    host: () => host,
    activity,
    ...(props.onIndicator ? { onIndicator: props.onIndicator } : {}),
    runOutputs,
    runs,
    running,
    loading,
    showRunTab: () => {
      // Show a tab Run fills: the selected one if Run produces it, else the first.
      const first = runOutputs()[0]?.id;
      if (first !== undefined && !runOutputs().some((o) => o.id === current())) setSelected(first);
    },
    examples,
    onExample: () => props.onExample,
  };

  return (
    <MessagesContext value={t}>
    <div
      ref={root}
      class={["pg", { "pg-bare": props.chrome === "none" }, props.class]}
      part="root"
      data-language={props.language ?? pg.language?.id}
      lang={attrs().lang}
      dir={attrs().dir}
    >
      <span class="pg-sr" role="status">
        {said()}
      </span>
      <Show when={props.chrome !== "none"}>
        <Toolbar ctx={ctx} items={toolbar()} onUse={props.onUse} />
      </Show>
      <div class="pg-editor" part="editor" ref={host}>
        <Show when={pg.state.editor === "none"}>
          <pre class={["pg-static", { "pg-reserve": pg.dependsOn.length > 0 }]} innerHTML={staticCode()} />
        </Show>
      </div>
      {/* A failure of the chain goes where the output goes, below the code (D92). */}
      <Show when={pg.snapshot.usesError}>
        {(error) => (
          <p class="pg-status pg-status-failed" part="status" role="alert">
            {error().message}
          </p>
        )}
      </Show>
      <Show when={props.chrome !== "none" && !outputSaysFailure() && playgroundFailure(pg, t)}>
        {(words) => (
          <p class="pg-status pg-status-failed" part="status">
            {words()}
          </p>
        )}
      </Show>
      <Show when={tabs().length === 0 && pendingCopy()}>
        {(name) => (
          <>
            <div class="pg-tabs" aria-hidden="true">
              <button type="button" class="pg-tab" tabindex={-1} disabled>
                {"\u00a0"}
              </button>
            </div>
            <div class="pg-output">
              <slot name={name()} />
            </div>
          </>
        )}
      </Show>
      <Show when={tabs().length > 0}>
        <div class="pg-tabs" role="tablist" part="tabs" aria-label={t("outputsLabel")}>
          <For each={tabs()}>
            {(o) => (
              <button
                type="button"
                role="tab"
                id={tabId(o.id)}
                class="pg-tab"
                part="tab"
                aria-selected={current() === o.id ? "true" : "false"}
                aria-controls={panelId}
                tabindex={current() === o.id ? 0 : -1}
                onClick={() => setSelected(o.id)}
                onKeyDown={(event) => moveTab(event, o.id)}
              >
                {o.title}
              </button>
            )}
          </For>
        </div>
        <Show when={current()} keyed>
          {(id) => (
            <PanePlain pg={pg} output={id} id={panelId} labelledBy={tabId(id)} />
          )}
        </Show>
      </Show>
    </div>
    </MessagesContext>
  );

  /** Arrow keys, Home and End move between the tabs, as the tabs pattern asks. */
  function moveTab(event: KeyboardEvent, from: string): void {
    const ids = tabs().map((o) => o.id);
    const at = ids.indexOf(from);
    const to = {
      ArrowRight: ids[(at + 1) % ids.length],
      ArrowLeft: ids[(at - 1 + ids.length) % ids.length],
      Home: ids[0],
      End: ids[ids.length - 1],
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setSelected(to);
    (event.currentTarget as HTMLElement).parentElement
      ?.querySelector<HTMLElement>(`[id="${tabId(to)}"]`)
      ?.focus();
  }
}

/** The selected output's pane: the plain-DOM pane of `paidia/element`, drawn into a box that adds none. */
function PanePlain(props: { pg: PlaygroundModel; output: string; id: string; labelledBy: string }) {
  const t = useMessages();
  let host!: HTMLDivElement;
  let pane: ReturnType<typeof createPane> | undefined;
  createEffect(
    () => t.lang,
    () => pane?.update(),
  );
  onSettled(() => {
    const model = untracked(props.pg);
    pane = createPane({
      pg: model,
      output: props.output,
      translator: () => t,
      role: "tabpanel",
      id: props.id,
      labelledBy: props.labelledBy,
      notice: true,
    });
    host.replaceChildren(...pane.nodes);
    const off = model.subscribe(() => pane?.update());
    return () => {
      off();
      pane?.destroy();
      pane = undefined;
    };
  });
  return <div class="pg-rich" ref={host} />;
}

export type { PlaygroundOptions };
