// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A playground's view in plain DOM (docs/plan.md D10–D12, D69, D81, D106, D118):
 * `mountPlayground` draws the toolbar, the code, the output tabs and the live region that tells a
 * screen reader what happens, a face of the `Playground` model. No framework: `createElement`,
 * `setAttribute` and `textContent` (`dom.ts`), and the one HTML sink stays the kernel's.
 *
 * The view is parts (D140): the toolbar, the code, the tabs, the selected output's pane, the
 * regions (`regions.ts`: what only some pages draw, each in its place) and the status (the live
 * region, the indicator, the lines below the code). Each watches its own slice of the model
 * (`slices.ts`, `watch.ts`) and draws only when that slice changed, setting only what differs from
 * what is there; lists keep their nodes. Before the editor is there the
 * code shows highlighted at once, and the editor replaces it when the playground is first
 * visible, focused or typed into (or when the model needs it: `activate()`); nothing large
 * downloads until the reader presses Run, whose label says how much (D12). Classes are `pg-*`,
 * themed by the page's custom properties (`playground.css`); `part` names the pieces for
 * `::part()`.
 */
import {
  acknowledgement,
  type Activity,
  controlNamed,
  loadControl,
  onAcknowledgement,
  playgroundActivity,
  playgroundFailure,
} from "../core/controls/index.ts";
import type { Token } from "../core/highlight.ts";
import type { Keymap } from "../core/editor.ts";
import type { MessageOverrides } from "../core/i18n.ts";
import type { Playground, PlaygroundSnapshot, StaticLines } from "../core/facade.ts";
import { settings } from "../kernel/index.ts";
import { type DrawnControl, drawControl, type ExampleEntry } from "./controls.ts";
import { type Entry, h, keyedList, set, setText } from "./dom.ts";
import { createIndicator } from "./indicator.ts";
import { createViewMessages } from "./messages.ts";
import { createPane, type Pane } from "./pane.ts";
import { createRegions, type RegionPlace, regionContext } from "./regions.ts";
import {
  type CodeSlice,
  codeSlice,
  paneSlice,
  statusSlice,
  tabsSlice,
  toolbarSlice,
} from "./slices.ts";
import { type Disposer, watch } from "./watch.ts";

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
  /**
   * The element whose light DOM may hold a copy of an output the page wrote beside its code (D86),
   * and what a region's `holds` reads of the page's markup (D140).
   */
  host?: Element | undefined;
}

export interface PlaygroundView {
  /** Replaces the options: only what changed is redrawn. */
  update(options: PlaygroundViewOptions): void;
  destroy(): void;
}

const DEFAULT_TOOLBAR = ["run", "stop", "reset"] as const;

/** The toolbar's names that no control can have, each warned of once per page. */
const unknownNames = new Set<string>();

/** The places of the regions the playground draws; the pane draws those of its start. */
const PLACES: readonly RegionPlace[] = ["toolbar-end", "above-code", "below-code", "below-output"];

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
  const bare = () => options.chrome === "none";

  // ---- the nodes

  const sr = h("span", { class: "pg-sr", role: "status" });
  const root = h("div", { class: "pg", part: "root" }, sr);

  // The toolbar.
  const language = h("span", { class: "pg-language", part: "language" });
  const uses = h("span", { class: "pg-uses", part: "uses" });
  const indicator = createIndicator((activity) => options.onIndicator?.(activity));
  const toolbarSlot = h("slot", { name: "toolbar" });
  const note = h("span", { class: "pg-toolbar-note", part: "note" });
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
  const facts = () => ({
    keymap: options.keymap,
    examples: examples().length,
    readOnly: pg.readOnly,
    title: options.title,
    notice: settings().sandbox.consent === "notice",
  });
  function control(name: string): DrawnControl {
    let found = drawn.get(name);
    if (!found) {
      found = drawControl(name, {
        pg,
        translator: t,
        facts,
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

  /**
   * A control that loads on demand is drawn once its chunk is in (D91), a site's once the site
   * defines it (D124); a name nothing can define is left out, with one warning per name.
   */
  function ready(name: string): boolean {
    if (controlNamed(name)) return true;
    void loadControl(name).then(
      (found) => {
        if (found) {
          if (!destroyed) parts.toolbar.draw();
        } else if (!unknownNames.has(name)) {
          unknownNames.add(name);
          console.warn(
            `paidia: toolbar names "${name}", which is no built-in control and no site control's name (a site's has a dot: acme.submit); it is left out.`,
          );
        }
      },
      () => {},
    );
    return false;
  }

  // The code.
  const editor = h("div", { class: "pg-editor", part: "editor" });
  const staticCode = h("pre", { class: "pg-static" });
  // Its lines, for the features' `lines` parts on `none` (D152): the core makes their `CodeLines`.
  const linesDrawn = new Set<() => void>();
  const staticLines: StaticLines = {
    elements: () => [...staticCode.querySelectorAll<HTMLElement>(":scope > .pg-line")],
    onDraw: (listener) => {
      linesDrawn.add(listener);
      return () => linesDrawn.delete(listener);
    },
  };

  // The lines below the code.
  const usesError = h("p", { class: "pg-status pg-status-failed", part: "status", role: "alert" });
  const failure = h("p", { class: "pg-status pg-status-failed", part: "status" });
  // The place of the tabs and the pane until the package says which outputs it has.
  const copyTabs = h(
    "div",
    { class: "pg-tabs", "aria-hidden": "true" },
    h("button", { type: "button", class: "pg-tab", tabindex: -1, disabled: true }, " "),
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

  // The regions (D140): the input fields of the selected output (D91), and what later rows add.
  const regions = createRegions(PLACES, regionContext(pg, t), () => layout());

  // The selected output's pane, and what it watches.
  let pane: { id: string; view: Pane; off: Disposer } | undefined;

  /** What the parts decided is shown below the code, for `layout()`. */
  const shown = {
    chain: false,
    failure: false,
    tabs: [] as readonly Tab[],
    held: false,
  };

  // ---- the view's own state

  function tabList(): Tab[] {
    const wanted = bare() ? "none" : (options.tabs ?? "all");
    const all = tabsSlice(pg.snapshot) ?? [];
    return wanted === "all"
      ? [...all]
      : wanted === "none"
        ? []
        : all.filter((o) => wanted.includes(o.id));
  }
  function current(): string | undefined {
    const list = shown.tabs;
    return selected !== undefined && list.some((o) => o.id === selected) ? selected : list[0]?.id;
  }
  const runOutputs = () => pg.outputs.filter((o) => o.triggers.includes("run"));
  const loading = () => ["loading", "starting"].includes(pg.state.engine);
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
    parts.tabs.draw();
    parts.regions.draw();
    parts.status.draw();
  }

  /** What a screen reader hears of the playground's state: loading, running, how a run ended (D61). */
  function said(): string {
    const tr = t();
    const name = pg.language?.name;
    if (loading()) return name ? tr("loadingLanguage", { name }) : tr("loadingLanguageUnnamed");
    if (pg.state.engine === "restarting")
      return name ? tr("restarting", { name }) : tr("restartingUnnamed");
    const failed = playgroundFailure(pg, tr);
    if (failed) return failed;
    if (pg.state.engine === "ready" && pg.state.server === "starting") return tr("serverStarting");
    const outputs = runOutputs().map((o) => pg.output(o.id));
    const statuses = outputs.map((o) => o.status);
    // A program asks for a line, and the playground draws it (D97).
    if (pg.snapshot.asking?.line) return tr("inputWaiting");
    if (statuses.includes("running")) return tr("srRunning");
    if (statuses.includes("timeout")) return tr("srTimedOut");
    if (outputs.some((o) => o.error?.code === "output-too-long")) return tr("outputTooLong");
    if (statuses.includes("failed")) return tr("couldNotRun");
    if (statuses.includes("error")) return tr("srError");
    if (statuses.includes("ok")) return tr("srFinished");
    return "";
  }

  /** The status the live region last said, and the acknowledgement it says now (D143). */
  let spoken = "";
  let acknowledged = "";

  /** Says the status when it changed: a polite region says each change of its text. */
  function sayStatus(): void {
    const text = said();
    if (text === spoken) return;
    spoken = text;
    acknowledged = "";
    setText(sr, text);
  }

  /**
   * Says a press's acknowledgement ("Copied", D143) once when it begins, whichever view drew the
   * control; when it ends the region empties, so the status it held before is not said again.
   */
  function sayAcknowledgement(): void {
    const now = acknowledgement(pg);
    if (now) {
      acknowledged = t()(now.said);
      setText(sr, acknowledged);
    } else if (acknowledged !== "") {
      acknowledged = "";
      setText(sr, "");
    }
  }

  /** Arrow keys, Home and End move between the tabs, as the tabs pattern asks. */
  function moveTab(event: KeyboardEvent, from: string): void {
    const ids = shown.tabs.map((o) => o.id);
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

  // ---- the parts: each draws its slice

  /** The toolbar: the package's name, the cells it uses, the controls, the fallback note. */
  function drawToolbar(): void {
    if (bare()) return;
    const tr = t();
    setText(language, pg.language?.name ?? "");
    const used = pg.snapshot.uses;
    if (used.length === 0) uses.remove();
    else {
      if (!uses.parentNode) toolbar.insertBefore(uses, language.nextSibling);
      drawUses(used);
    }
    if (toolbarItems().includes("examples") && options.examples === undefined && !askedExamples) {
      askedExamples = true;
      void pg
        .feature("examples")
        .then((examples) => examples.list())
        .then(
          (list) => {
            packageExamples = list.map((e, i) => ({ id: `${i}`, label: e.name, code: e.code }));
            if (!destroyed) parts.toolbar.draw();
          },
          () => {},
        );
    }
    // A control that does not apply now is not in the DOM. The toolbar's line is kept while one
    // loads (the base sheet), so the code does not move when it comes.
    const names = toolbarItems().filter((name) => ready(name));
    for (const [name, drawnControl] of drawn)
      if (!names.includes(name)) {
        drawnControl.destroy();
        drawnControl.node.remove();
        drawn.delete(name);
      }
    for (const name of names) control(name).update();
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

  /** The code before the editor is there, highlighted; nothing once the editor is (D112). */
  function drawCode(slice: CodeSlice | undefined): void {
    if (!slice) {
      // The editor takes the reader's focus before the code goes: it never leaves the playground.
      if ((staticCode.getRootNode() as Document | ShadowRoot).activeElement === staticCode)
        pg.focus();
      staticCode.remove();
      return;
    }
    if (!staticCode.parentNode) editor.append(staticCode);
    // Code that scrolls is reached with the keyboard: the tab stop and the name the editor will have.
    const name = t();
    const scrolls = !slice.wrap;
    set(staticCode, "tabindex", scrolls ? 0 : undefined);
    set(staticCode, "role", scrolls ? "group" : undefined);
    set(
      staticCode,
      "aria-label",
      scrolls
        ? (slice.label ??
            (slice.language
              ? name("editorLabelNamed", { name: slice.language })
              : name("editorLabel")))
        : undefined,
    );
    staticCode.classList.toggle("pg-reserve", slice.reserve);
    staticCode.classList.toggle("pg-wrap", slice.wrap);
    const { code, tokens } = slice;
    // One element per line, its line feed in it, so that a hidden line takes its feed with it.
    const lines: Node[][] = [[]];
    const add = (text: string, classes?: string) =>
      text.split("\n").forEach((piece, i) => {
        if (i > 0) lines.push([]);
        if (piece)
          (lines.at(-1) as Node[]).push(
            classes ? h("span", { class: classes }, piece) : document.createTextNode(piece),
          );
      });
    let at = 0;
    for (const token of tokens) {
      if (token.from < at) continue;
      add(code.slice(at, token.from));
      add(code.slice(token.from, token.to), token.classes);
      at = token.to;
    }
    add(code.slice(at));
    // The last line's feed, which a `<pre>` does not draw as a line, wrapping or not: code ending
    // in one keeps its last, empty line, as the editor shows it.
    staticCode.replaceChildren(
      ...lines.map((nodes) => h("span", { class: "pg-line" }, ...nodes, "\n")),
    );
    for (const listener of [...linesDrawn]) listener();
  }

  /** The live region, the indicator and the lines below the code. */
  function drawStatus(): void {
    const tr = t();
    set(root, "data-language", pg.language?.id);
    sayStatus();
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
    const chain = pg.snapshot.usesError;
    shown.chain = chain !== undefined;
    if (chain) setText(usesError, chain.message);
    const id = current();
    const status = id === undefined ? undefined : pg.output(id).status;
    const says = status === "failed" || status === "timeout";
    const words = !bare() && !says ? playgroundFailure(pg, tr) : undefined;
    shown.failure = words !== undefined;
    if (words) setText(failure, words);
    layout();
  }

  /** The tabs, their place and the page's copy of an output while there are none, and the selected output's pane. */
  function drawTabs(): void {
    const list = tabList();
    shown.tabs = list;
    tabs.set(list);
    set(tablist, "aria-label", t()("outputsLabel"));
    // While the package loads, the tabs and the pane keep the place the static view gave them
    // (D80), the page's copy of an output in it.
    const copy =
      list.length === 0
        ? options.host?.querySelector(':scope > [slot^="output-"]')?.getAttribute("slot")
        : undefined;
    // Always a name: the unnamed slot would show the page's `<pre>`.
    set(copySlot, "name", copy ?? "output-");
    const unknown = tabsSlice(pg.snapshot) === undefined;
    shown.held = Boolean(copy) || (unknown && !bare() && options.tabs !== "none");
    drawPane();
  }

  /** The selected output's pane, made when its tab changes; it watches its own slice. */
  function drawPane(): void {
    const id = current();
    if (shown.tabs.length === 0 || id === undefined) {
      dropPane();
      layout();
      return;
    }
    if (pane?.id !== id) {
      dropPane();
      const view = createPane({
        pg,
        output: id,
        translator: t,
        role: "tabpanel",
        id: panelId,
        labelledBy: tabId(id),
        notice: true,
        chrome: options.chrome ?? "full",
        ...(options.host instanceof HTMLElement ? { owner: options.host } : {}),
      });
      // The pane drew itself when made: the watch draws it again at each change of its slice.
      let made = false;
      const off = watch(pg, paneSlice(id), () => {
        if (made) view.update();
        made = true;
      });
      pane = { id, view, off };
    } else pane.view.update();
    layout();
  }
  function dropPane(): void {
    pane?.off();
    pane?.view.destroy();
    pane = undefined;
  }

  /** Puts the parts' nodes under the root in order, moving only those out of place. */
  function layout(): void {
    const below: (Node | undefined)[] = shown.held
      ? [copyTabs, copyPane]
      : shown.tabs.length > 0
        ? [tablist, ...(pane?.view.nodes ?? [])]
        : [];
    const nodes = [
      sr,
      bare() ? undefined : toolbar,
      ...regions.hosts("above-code"),
      editor,
      shown.chain ? usesError : undefined,
      shown.failure ? failure : undefined,
      ...regions.hosts("below-code"),
      ...below,
      ...regions.hosts("below-output"),
    ].filter((n): n is Node => n !== undefined);
    nodes.forEach((node, index) => {
      const at = root.childNodes[index];
      if (at !== node) root.insertBefore(node, at ?? null);
    });
    while (root.childNodes.length > nodes.length) root.lastChild?.remove();
    // The toolbar's own end: after its controls and the note.
    for (const host of regions.hosts("toolbar-end"))
      if (host !== toolbar.lastChild) toolbar.append(host);
    for (const host of toolbar.querySelectorAll(":scope > .pg-region"))
      if (!regions.hosts("toolbar-end").includes(host as HTMLElement)) host.remove();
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

  /** What the view's root says of itself: bare or not, and the language of its words. */
  function drawRoot(): void {
    messages.configure({ overrides: options.messages, source: pg.catalog });
    set(root, "class", bare() ? "pg pg-bare" : "pg");
    const spoken = messages.attrs();
    set(root, "lang", spoken.lang);
    set(root, "dir", spoken.dir);
  }

  // ---- the editor's host, and what wakes it

  void pg.attach(editor, { defer: true, lines: staticLines });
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
  drawRoot();

  /**
   * A part: drawn now and at each change of its slice (`watch`), and again when what the view
   * itself holds changes (its options, its words, the selected tab).
   */
  const part = <T>(pick: (s: PlaygroundSnapshot) => T, apply: (value: T) => void) => ({
    off: watch(pg, pick, apply),
    draw: () => apply(pick(pg.snapshot)),
  });
  // In this order: the tabs decide which output the regions and the status speak of.
  const parts = {
    toolbar: part(toolbarSlice(pg, facts), drawToolbar),
    code: part(
      codeSlice(pg, () => options.coloured),
      drawCode,
    ),
    tabs: part(tabsSlice, drawTabs),
    regions: part(
      (s) => regions.pick(s, bare() ? undefined : { output: current(), page: options.host }),
      (values) => regions.draw(values),
    ),
    status: part(statusSlice, drawStatus),
  };
  /** Every part again: the options or the words changed. */
  const drawAll = () => {
    if (destroyed) return;
    drawRoot();
    for (const p of Object.values(parts)) p.draw();
  };
  const offMessages = messages.subscribe(drawAll);
  const offSaid = onAcknowledgement(pg, sayAcknowledgement);

  return {
    update(next) {
      options = next;
      drawAll();
    },
    destroy() {
      destroyed = true;
      for (const p of Object.values(parts)) p.off();
      offMessages();
      offSaid();
      seen?.disconnect();
      if (clock) clearInterval(clock);
      indicator.destroy();
      controls.destroy();
      tabs.destroy();
      regions.destroy();
      dropPane();
      messages.destroy();
      container.replaceChildren();
    },
  };
}
