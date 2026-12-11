// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A playground's view in plain DOM (docs/plan.md D10–D12, D69, D81, D106, D118):
 * `mountPlayground` draws the toolbar, the code, the output tabs and the live region that tells a
 * screen reader what happens, a face of the `Playground` model. No framework: `createElement`,
 * `setAttribute` and `textContent` (`dom.ts`), and the one HTML sink stays the kernel's.
 *
 * The view subscribes to the model once and, at each change, reads the parts it draws and sets
 * only what differs from what is there; lists keep their nodes. Before the editor is there the
 * code shows highlighted at once, and the editor replaces it when the playground is first
 * visible, focused or typed into (or when the model needs it: `activate()`); nothing large
 * downloads until the reader presses Run, whose label says how much (D12). Classes are `pg-*`,
 * themed by the page's custom properties (`playground.css`); `part` names the pieces for
 * `::part()`.
 */
import {
  type Activity,
  controlNamed,
  isBuiltIn,
  loadControl,
  playgroundActivity,
  playgroundFailure,
} from "../core/controls/index.ts";
import type { Token } from "../core/highlight.ts";
import type { Keymap } from "../core/editor.ts";
import type { MessageOverrides } from "../core/i18n.ts";
import type { Playground } from "../core/facade.ts";
import { settings } from "../kernel/index.ts";
import { type DrawnControl, drawControl, type ExampleEntry } from "./controls.ts";
import { type Entry, h, keyedList, set, setText } from "./dom.ts";
import { createIndicator } from "./indicator.ts";
import { createViewMessages } from "./messages.ts";
import { createPane, type Pane } from "./pane.ts";

export type { ExampleEntry };

export interface PlaygroundViewOptions {
  /** `none`: the editor alone, without the toolbar, tabs and outputs (D65). */
  chrome?: "full" | "none";
  /** The outputs the tabs show: all (default), none, or these ids (D40). */
  tabs?: "all" | "none" | readonly string[];
  /** The built-in controls, in order (default `run stop reset`). */
  toolbar?: readonly string[] | undefined;
  /** The colouring the page's `<pre>` came with, for the code it held: a view with no editor keeps it (D112). */
  coloured?: { code: string; tokens: readonly Token[] } | undefined;
  /** The `keymap` the view was given. */
  keymap?: Keymap | undefined;
  /** Texts for this view only, over the page's catalogues (D81). */
  messages?: MessageOverrides | undefined;
  /** The examples menu's entries (default: the package's own). */
  examples?: readonly ExampleEntry[] | undefined;
  /** Called with the example chosen in the menu, instead of replacing the code. */
  onExample?: ((example: ExampleEntry) => void) | undefined;
  /** Called with the id of a cell this one builds on when its link is followed. */
  onUse?: ((id: string) => void) | undefined;
  /** Called with what the toolbar's indicator draws (after its delay), for a host's own states (D106). */
  onIndicator?: ((activity: Activity) => void) | undefined;
  /** The playground's title: what Download names its file after (D91). */
  title?: string | undefined;
  /** The controls are unavailable, as a disabled form control's are (D118). */
  disabled?: boolean | undefined;
  /** The element whose light DOM may hold a copy of an output the page wrote beside its code (D86). */
  host?: Element | undefined;
}

export interface PlaygroundView {
  /** Replaces the options: only what changed is redrawn. */
  update(options: PlaygroundViewOptions): void;
  destroy(): void;
}

const DEFAULT_TOOLBAR = ["run", "stop", "reset"] as const;

let nextId = 0;

/** Draws `pg` into `container`, which the view owns. */
export function mountPlayground(
  container: HTMLElement,
  pg: Playground,
  initial: PlaygroundViewOptions,
): PlaygroundView {
  let options = initial;
  const uid = `pg${++nextId}`;
  const tabId = (output: string) => `${uid}-tab-${output}`;
  const panelId = `${uid}-panel`;
  const messages = createViewMessages();
  let selected: string | undefined;
  let now = Date.now();
  let clock: ReturnType<typeof setInterval> | undefined;
  let packageExamples: readonly ExampleEntry[] = [];
  let askedExamples = false;
  let destroyed = false;

  const t = () => messages.translator();

  // ---- the parts

  const sr = h("span", { class: "pg-sr", role: "status" });
  const root = h("div", { class: "pg", part: "root" }, sr);

  // The toolbar.
  const language = h("span", { class: "pg-language", part: "language" });
  const uses = h("span", { class: "pg-uses", part: "uses" });
  const indicator = createIndicator((activity) => options.onIndicator?.(activity));
  const toolbarSlot = h("slot", { name: "toolbar" });
  const note = h("span", { class: "pg-note", part: "note" });
  const toolbar = h(
    "div",
    { class: "pg-toolbar", part: "toolbar" },
    language,
    indicator.node,
    toolbarSlot,
  );
  /** Each control the toolbar names, drawn once and kept: a hidden one is only out of the DOM. */
  const drawn = new Map<string, DrawnControl>();
  const controls = keyedList<string>(
    toolbar,
    toolbarSlot,
    (name) => name,
    (name): Entry<string> => ({ node: (drawn.get(name) as DrawnControl).node, update() {} }),
  );
  function control(name: string): DrawnControl {
    let found = drawn.get(name);
    if (!found) {
      found = drawControl(name, {
        pg,
        translator: t,
        facts: () => ({
          keymap: options.keymap,
          examples: examples().length,
          readOnly: pg.readOnly,
          title: options.title,
          notice: settings().sandbox.consent === "notice",
        }),
        before: (which) => {
          if (which === "run") showRunTab();
        },
        examples: {
          list: examples,
          choose: (example) =>
            options.onExample ? options.onExample(example) : replaceCode(example),
        },
      });
      drawn.set(name, found);
    }
    return found;
  }

  /** A control that loads on demand is drawn once its chunk is in (D91). */
  function ready(name: string): boolean {
    if (controlNamed(name)) return true;
    void loadControl(name).then(update, () => {});
    return false;
  }

  // The code.
  const editor = h("div", { class: "pg-editor", part: "editor" });
  const staticCode = h("pre", { class: "pg-static" });
  let staticKey = "";

  // The lines below the code.
  const usesError = h("p", { class: "pg-status pg-status-failed", part: "status", role: "alert" });
  const failure = h("p", { class: "pg-status pg-status-failed", part: "status" });
  const copyTabs = h(
    "div",
    { class: "pg-tabs", "aria-hidden": "true" },
    h("button", { type: "button", class: "pg-tab", tabindex: -1, disabled: true }, " "),
  );
  const copySlot = h("slot");
  const copyPane = h("div", { class: "pg-output" }, copySlot);
  const tablist = h("div", { class: "pg-tabs", role: "tablist", part: "tabs" });
  // The tab buttons, keyed by output.
  interface Tab {
    id: string;
    title: string;
  }
  const tabs = keyedList<Tab>(
    tablist,
    null,
    (tab) => tab.id,
    (first): Entry<Tab> => {
      const button = h("button", {
        type: "button",
        role: "tab",
        id: tabId(first.id),
        class: "pg-tab",
        part: "tab",
        "aria-controls": panelId,
        onclick: () => select(first.id),
        onkeydown: (event: KeyboardEvent) => moveTab(event, first.id),
      });
      return {
        node: button,
        update(tab) {
          setText(button, tab.title);
          const on = current() === tab.id;
          set(button, "aria-selected", on ? "true" : "false");
          set(button, "tabindex", on ? 0 : -1);
        },
      };
    },
  );

  // The fields of the selected output, when it asks the reader for input (D91): a lazy chunk,
  // fetched once an output asks.
  let fields: ReturnType<typeof import("./input-fields.ts").mount> | undefined;

  // The selected output's pane.
  let pane: { id: string; view: Pane } | undefined;

  // ---- reading the model

  function tabList(): Tab[] {
    const all = pg.outputs;
    const wanted = options.chrome === "none" ? "none" : (options.tabs ?? "all");
    const list =
      wanted === "all" ? all : wanted === "none" ? [] : all.filter((o) => wanted.includes(o.id));
    return list.map((o) => ({ id: o.id, title: o.title }));
  }
  function current(): string | undefined {
    const list = tabList();
    return selected !== undefined && list.some((o) => o.id === selected) ? selected : list[0]?.id;
  }
  const runOutputs = () => pg.outputs.filter((o) => o.triggers.includes("run"));
  const loading = () => ["loading", "starting"].includes(pg.state.engine);
  /** An inert button the size of a control, in the toolbar until the first control has loaded: the code does not move (D106). */
  const hold = h("button", {
    type: "button",
    class: "pg-reset pg-hold",
    disabled: "",
    tabindex: "-1",
    "aria-hidden": "true",
  });
  hold.textContent = "\u00a0";
  const toolbarItems = (): readonly string[] => options.toolbar ?? DEFAULT_TOOLBAR;
  function examples(): readonly ExampleEntry[] {
    return options.examples ?? packageExamples;
  }
  function replaceCode(example: ExampleEntry): void {
    pg.applyChanges([{ from: 0, to: pg.code.length, insert: example.code }], { as: "reader" });
  }
  /** Shows a tab Run fills: the selected one if Run produces it, else the first. */
  function showRunTab(): void {
    const first = runOutputs()[0]?.id;
    if (first !== undefined && !runOutputs().some((o) => o.id === current())) select(first);
  }
  function select(id: string): void {
    selected = id;
    update();
  }

  /** What a screen reader hears of the playground's state: loading, running, how a run ended (D61). */
  function said(): string {
    const tr = t();
    const name = pg.language?.name ?? "";
    if (loading()) return tr("loadingLanguage", { name });
    if (pg.state.engine === "restarting") return tr("restarting", { name });
    const failed = playgroundFailure(pg, tr);
    if (failed) return failed;
    if (pg.state.engine === "ready" && pg.state.server === "starting") return tr("serverStarting");
    const statuses = runOutputs().map((o) => pg.output(o.id).status);
    if (statuses.includes("running")) return tr("srRunning");
    if (statuses.includes("timeout")) return tr("srTimedOut");
    if (statuses.includes("failed")) return tr("couldNotRun");
    if (statuses.includes("error")) return tr("srError");
    if (statuses.includes("ok")) return tr("srFinished");
    return "";
  }

  /** Arrow keys, Home and End move between the tabs, as the tabs pattern asks. */
  function moveTab(event: KeyboardEvent, from: string): void {
    const ids = tabList().map((o) => o.id);
    const at = ids.indexOf(from);
    const to = {
      ArrowRight: ids[(at + 1) % ids.length],
      ArrowLeft: ids[(at - 1 + ids.length) % ids.length],
      Home: ids[0],
      End: ids[ids.length - 1],
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    select(to);
    tablist.querySelector<HTMLElement>(`[id="${tabId(to)}"]`)?.focus();
  }

  // ---- drawing

  function drawStatic(): void {
    if (pg.state.editor !== "none") {
      staticCode.remove();
      staticKey = "";
      return;
    }
    if (!staticCode.parentNode) editor.append(staticCode);
    set(staticCode, "class", pg.dependsOn.length > 0 ? "pg-static pg-reserve" : "pg-static");
    const code = pg.code;
    const kept = options.coloured;
    // The page's own colouring while it holds; else the highlighter's, which loads then (D112).
    const tokens: readonly Token[] =
      kept !== undefined && kept.code === code ? kept.tokens : pg.tokens();
    const key = `${code}\0${tokens.length}`;
    if (key === staticKey) return;
    staticKey = key;
    const nodes: Node[] = [];
    let at = 0;
    for (const token of tokens) {
      if (token.from < at) continue;
      if (token.from > at) nodes.push(document.createTextNode(code.slice(at, token.from)));
      nodes.push(h("span", { class: token.classes }, code.slice(token.from, token.to)));
      at = token.to;
    }
    // A line feed after the code, which a `pre-wrap` box does not draw as a line: code ending in
    // one keeps its last, empty line, as the editor shows it.
    nodes.push(document.createTextNode(`${code.slice(at)}\n`));
    staticCode.replaceChildren(...nodes);
  }

  /** The selected output's pane, made when its tab changes. */
  function panel(list: readonly Tab[]): readonly Node[] {
    const id = current();
    if (list.length === 0 || id === undefined) {
      pane?.view.destroy();
      pane = undefined;
      return [];
    }
    if (pane?.id !== id) {
      pane?.view.destroy();
      pane = {
        id,
        view: createPane({
          pg,
          output: id,
          translator: t,
          role: "tabpanel",
          id: panelId,
          labelledBy: tabId(id),
          notice: true,
          chrome: options.chrome ?? "full",
          ...(options.host instanceof HTMLElement ? { owner: options.host } : {}),
        }),
      };
    } else pane.view.update();
    return pane.view.nodes;
  }

  function update(): void {
    if (destroyed) return;
    messages.configure({ overrides: options.messages, source: pg.catalog });
    const tr = t();
    const bare = options.chrome === "none";
    set(root, "class", bare ? "pg pg-bare" : "pg");
    set(root, "data-language", pg.language?.id);
    const spoken = messages.attrs();
    set(root, "lang", spoken.lang);
    set(root, "dir", spoken.dir);
    setText(sr, said());

    // The toolbar.
    if (!bare) {
      setText(language, pg.language?.name ?? "");
      const used = pg.snapshot.uses;
      if (used.length === 0) uses.remove();
      else {
        if (!uses.parentNode) toolbar.insertBefore(uses, language.nextSibling);
        drawUses(used);
      }
      if (toolbarItems().includes("examples") && options.examples === undefined && !askedExamples) {
        askedExamples = true;
        void pg.examples().then(
          (list) => {
            packageExamples = list.map((e, i) => ({ id: `${i}`, label: e.name, code: e.code }));
            update();
          },
          () => {},
        );
      }
      // A control that does not apply now is not in the DOM.
      let pending = false;
      const names = toolbarItems().filter((name) => {
        if (!isBuiltIn(name)) return false;
        const here = ready(name);
        pending ||= !here;
        return here;
      });
      for (const [name, drawnControl] of drawn)
        if (!names.includes(name)) {
          drawnControl.destroy();
          drawnControl.node.remove();
          drawn.delete(name);
        }
      for (const name of names) control(name).update();
      if (pending && names.every((name) => control(name).hidden))
        toolbar.insertBefore(hold, toolbarSlot);
      else hold.remove();
      for (const name of names) {
        const node = control(name).node;
        const inputs = [node, ...node.querySelectorAll("button, select, input")].filter((el) =>
          el.matches("button, select, input"),
        );
        for (const el of inputs)
          if (options.disabled) el.setAttribute("disabled", "");
          else if (el.localName !== "button") el.removeAttribute("disabled");
      }
      controls.set(names.filter((name) => !control(name).hidden));
      const f = pg.state.variant?.fallback;
      const fallback =
        f?.kind === "missing"
          ? tr("missingFeatures", { features: tr.list(f.probes) })
          : f?.kind === "refused"
            ? f.error.message
            : undefined;
      if (fallback) {
        setText(note, tr("jsFallback"));
        set(note, "title", fallback);
        if (!note.parentNode) toolbar.append(note);
      } else note.remove();
    }
    indicator.set(playgroundActivity(pg, now, tr));
    const running = pg.state.running.length > 0;
    if (running && !clock) {
      clock = setInterval(() => {
        now = Date.now();
        indicator.set(playgroundActivity(pg, now, t()));
      }, 1000);
      now = Date.now();
    } else if (!running && clock) {
      clearInterval(clock);
      clock = undefined;
    }

    drawStatic();

    // The lines below the code.
    const chain = pg.snapshot.usesError;
    if (chain) setText(usesError, chain.message);
    const id = current();
    const asks = !bare && id !== undefined && pg.snapshot.input[id] !== undefined;
    if (asks && !fields)
      void import("./input-fields.ts").then((m) => {
        fields = m.mount(pg, t, root);
        update();
      });
    const status = id === undefined ? undefined : pg.output(id).status;
    const says = status === "failed" || status === "timeout";
    const words = !bare && !says ? playgroundFailure(pg, tr) : undefined;
    if (words) setText(failure, words);

    const list = tabList();
    tabs.set(list);
    set(tablist, "aria-label", tr("outputsLabel"));
    // The page's copy of an output keeps its place while the package that declares them loads.
    const copyName =
      list.length === 0
        ? (options.host?.querySelector(':scope > [slot^="output-"]')?.getAttribute("slot") ??
          undefined)
        : undefined;
    if (copyName) set(copySlot, "name", copyName);
    const shown = panel(list);
    arrange([
      sr,
      bare ? undefined : toolbar,
      editor,
      chain ? usesError : undefined,
      words ? failure : undefined,
      fields?.(asks ? id : undefined),
      ...(copyName ? [copyTabs, copyPane] : list.length > 0 ? [tablist, ...shown] : []),
    ]);
  }

  /** Puts the nodes of `wanted` under the root in order, moving only those out of place. */
  function arrange(wanted: readonly (Node | undefined)[]): void {
    const nodes = wanted.filter((n): n is Node => n !== undefined);
    nodes.forEach((node, index) => {
      const at = root.childNodes[index];
      if (at !== node) root.insertBefore(node, at ?? null);
    });
    while (root.childNodes.length > nodes.length) root.lastChild?.remove();
  }

  // The cell links ("Uses: Area, Setup").
  let usesKey = "";
  function drawUses(used: readonly { id: string; label: string }[]): void {
    const key = JSON.stringify([t()("uses"), used]);
    if (usesKey === key) return;
    usesKey = key;
    const nodes: Node[] = [document.createTextNode(`${t()("uses")} `)];
    used.forEach((use, index) => {
      if (index > 0) nodes.push(document.createTextNode(", "));
      nodes.push(
        h(
          "a",
          {
            class: "pg-uses-link",
            part: "uses-link",
            href: `#${use.id}`,
            onclick: (event: MouseEvent) => {
              if (!options.onUse) return;
              event.preventDefault();
              options.onUse(use.id);
            },
          },
          use.label,
        ),
      );
    });
    uses.replaceChildren(...nodes);
  }

  // ---- the editor's host, and what wakes it

  void pg.attach(editor, { defer: true });
  const show = () => void pg.attach(editor).catch(() => {});
  let seen: IntersectionObserver | undefined;
  // The editor loads when first seen, focused or typed into.
  if ("IntersectionObserver" in globalThis) {
    seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        seen?.disconnect();
        show();
      }
    });
    seen.observe(editor);
  } else show();
  for (const type of ["focusin", "pointerdown", "keydown"] as const)
    editor.addEventListener(type, show, { once: true });

  container.replaceChildren(root);
  messages.watch(root);
  const off = pg.subscribe(update);
  const offMessages = messages.subscribe(update);
  update();

  return {
    update(next) {
      options = next;
      update();
    },
    destroy() {
      destroyed = true;
      off();
      offMessages();
      seen?.disconnect();
      if (clock) clearInterval(clock);
      indicator.destroy();
      controls.destroy();
      tabs.destroy();
      pane?.view.destroy();
      pane = undefined;
      messages.destroy();
      container.replaceChildren();
    },
  };
}
