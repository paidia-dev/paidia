// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A playground's view in plain DOM (docs/plan.md D10–D12, D69, D81, D106, D118):
 * `mountPlayground` draws the toolbar, the code, the output tabs and the live region that tells a
 * screen reader what happens, a face of the `PlaygroundModel` model. No framework: `createElement`,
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
  control as boundControl,
  controlNamed,
  failureText,
  isBuiltIn,
  isKept,
  loadControl,
  onAcknowledgement,
  playgroundActivity,
  playgroundFailure,
  playgroundNotice,
} from "../core/controls/index.ts";
import { type Expansion, offerExpansion } from "../core/controls/control.ts";
import { serverStarts } from "../core/controls/status.ts";
import type { EditorFactory } from "../core/editor.ts";
import type { Token } from "../core/highlight.ts";
import type { MessageOverrides } from "../core/i18n.ts";
import type { PlaygroundModel, PlaygroundSnapshot, StaticLines } from "../core/facade.ts";
import type { PlaygroundEventMap } from "../core/model/types.ts";
import { onTold, replaceSaid } from "../core/said.ts";
import { placesHelp, STOCK_TOOLBAR, TESTS_TOOLBAR, toolbarNames } from "../data/toolbar.ts";
import { settings } from "../kernel/index.ts";
import { codeLines } from "./code-lines.ts";
import { type DrawnControl, drawControl, type ExampleEntry, standsIn } from "./controls.ts";
import { buttonNames, type Entry, h, keyedList, set, setText } from "./dom.ts";
import { fixedBlock } from "./fixed.ts";
import { keepFocus, leaveFocus } from "./focus.ts";
import { createIndicator } from "./indicator.ts";
import { createViewMessages } from "./messages.ts";
import { createPane, holdsFrame, type Pane } from "./pane.ts";
import type { PaneToolbar } from "./pane-toolbar.ts";
import { type AskPlace, createRegions, type RegionPlace, regionContext } from "./regions.ts";
import {
  type CodeSlice,
  codeSlice,
  type FixedSlice,
  fixedSlice,
  paneSlice,
  statusSlice,
  tabsSlice,
  toolbarSlice,
} from "./slices.ts";
import { caption, panelRole, tabRow } from "./tab-row.ts";
import { type Disposer, watch } from "./watch.ts";

export type { ExampleEntry };

export interface PlaygroundViewOptions {
  /** `none`: the editor alone, without the toolbar, tabs and outputs (D65). */
  chrome?: "full" | "none";
  /**
   * What the tabs show (D40): all (default: each group in place of its outputs, D174), none, or
   * these names.
   */
  tabs?: "all" | "none" | readonly string[];
  /**
   * The words of `toolbar` (`data/toolbar.ts`), default the stock toolbar: `run stop reset`, with `check`
   * after `run` where the page has tests (D193). An exercise's Hint and Solution have a row of their own
   * below the code unless a word names one (D172).
   */
  toolbar?: readonly string[] | undefined;
  /** The colouring the page's `<pre>` came with, for the code it held: a view with no editor keeps it (D112). */
  coloured?: { code: string; tokens: readonly Token[] } | undefined;
  /** Texts for this view only, over the page's catalogues (D81). */
  messages?: MessageOverrides | undefined;
  /** Makes the editor in place of the built-in one (`attach()`'s `editor`); read when it is made. */
  editorFactory?: EditorFactory | undefined;
  /** The examples menu's entries (default: the package's own). */
  examples?: readonly ExampleEntry[] | undefined;
  /**
   * Called with the example chosen in the menu, the press, and what the menu does by itself: `replace`
   * puts the example in the place of the code.
   */
  onExample?: ((example: ExampleEntry, event: Event, replace: () => void) => void) | undefined;
  /** Called with the id of a cell this one builds on when its link is followed. */
  onUse?: ((id: string) => void) | undefined;
  /**
   * Called with each word of `tabs` that the package does not have, which gets no tab, and of
   * `toolbar` that nothing can define, which is left out. Without it the console is told of the
   * toolbar's, once a page.
   */
  onUnknown?: ((option: "tabs" | "toolbar", word: string) => void) | undefined;
  /** Called with what the toolbar's indicator draws (after its delay), for a host's own states (D106). */
  onIndicator?: ((activity: Activity) => void) | undefined;
  /** Called when the playground fills the window, and when it has left it, for a host's own states (D173). */
  onExpanded?: ((expanded: boolean) => void) | undefined;
  /** What the page calls this playground: drawn in the bar before the language's name (D230). */
  caption?: string | undefined;
  /** What Download names its file after (D91); default: `caption`. */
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
  /** Leaves the window if the playground fills it (D173): its element left the page, or moved. */
  collapse(): void;
  destroy(): void;
}

/**
 * What reads the names of parts and groups and draws their pane: a chunk of its own, loaded for a
 * package with groups or a tab that names a part (D174).
 */
const ARRANGED = { load: () => import("./arranged.ts") };
let arranged: Awaited<ReturnType<typeof ARRANGED.load>> | undefined;

/** The toolbar of a pane whose output Run does not produce: a chunk of its own (D157). */
const PANE_TOOLBAR = { load: () => import("./pane-toolbar.ts").then((m) => m.createPaneToolbar) };

/** What fills the window (D173): its code comes at the first press. */
const FULL_WINDOW = { load: () => import("./full-window.ts").then((m) => m.fillWindow) };

/** The toolbar's names that no control can have, each warned of once per page. */
const unknownNames = new Set<string>();
/** What is wrong with one, for the page's developer. */
export const NO_CONTROL =
  "is no built-in control and no site control's name (a site's has a dot: acme.submit), and is left out";

/** The places of the regions the playground draws; the pane draws those of its start. */
const PLACES: readonly RegionPlace[] = ["toolbar-end", "above-code", "below-code", "below-output"];

let nextId = 0;

/** Draws `pg` into `container`, which the view owns. */
export function mountPlayground(
  container: HTMLElement,
  pg: PlaygroundModel,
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
  let packageExamples: readonly (ExampleEntry & { label: string })[] = [];
  let askedExamples = false;
  let destroyed = false;

  const t = () => messages.translator();
  /** Draws a part: what it takes the focus from gives it on (`focus.ts`). */
  const kept = (draw: () => void) => keepFocus(root, pg, draw);
  const bare = () => options.chrome === "none";

  // ---- the nodes

  const sr = h("span", { class: "pg-sr", role: "status" });
  // Its empty `title` keeps the element's own, which the bar says, from being a tooltip over all of it.
  const root = h("div", { class: "pg", part: "root", title: "" }, sr);

  // The toolbar.
  const name = h("bdi");
  const captionText = h("bdi", { class: "pg-title", part: "title" });
  const language = h("span", { class: "pg-language", part: "language" }, name);
  const uses = h("span", { class: "pg-uses", part: "uses" });
  const indicator = createIndicator((activity) => options.onIndicator?.(activity));
  const toolbarSlot = h("slot", { name: "toolbar" });
  toolbarSlot.addEventListener("slotchange", () => parts.toolbar.draw());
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
    examples: examples().length,
    readOnly: pg.readOnly,
    title: options.title ?? options.caption,
    notice: settings().sandbox.consent === "notice",
  });
  const draw = (name: string): DrawnControl =>
    drawControl(name, {
      pg,
      translator: t,
      facts,
      disabled: () => options.disabled === true,
      before: (which) => {
        if (which === "run") showTabOf(runOutputs());
        else if (which === "check") showTabOf(pg.outputs.filter((o) => o.tests));
      },
      examples: {
        list: examples,
        choose: (example, event) => {
          const replace = () => replaceSaid(pg, () => replaceCode(example));
          if (options.onExample) options.onExample(example, event, replace);
          else replace();
        },
      },
    });
  function control(name: string): DrawnControl {
    const found = drawn.get(name) ?? draw(name);
    drawn.set(name, found);
    return found;
  }

  /** A word of the toolbar that nothing can define: the host hears of it, else the console, once. */
  function unknownControl(word: string): void {
    if (options.onUnknown) options.onUnknown("toolbar", word);
    else if (!unknownNames.has(word)) {
      unknownNames.add(word);
      console.warn(`paidia: toolbar: ${JSON.stringify(word)} ${NO_CONTROL}`);
    }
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
        } else unknownControl(name);
      },
      () => {},
    );
    return false;
  }

  // The code.
  const editor = h("div", { class: "pg-editor", part: "editor" });
  const staticCode = h("pre", { class: "pg-static" });
  // The editor that takes its place takes the reader's focus.
  leaveFocus(staticCode, () => {
    pg.focus();
    return true;
  });
  // The code the page fixes before and after it (D197), where the view and not the editor draws it.
  const fixedBefore = fixedBlock("prelude");
  const fixedAfter = fixedBlock("after");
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
  // Said at once when it comes: the reader may leave with work that nothing keeps.
  const notice = h("p", {
    class: "pg-status pg-status-failed pg-notice",
    part: "status",
    role: "alert",
  });
  // The place of the tabs and the pane until the package says which outputs it has. They have the parts of
  // what comes there, so a site's rules for those give it the same size.
  const copyName = caption(undefined, " ");
  const copyTab = h("span", buttonNames("tab"), " ");
  const copyTabs = h("div", { class: "pg-tabs", part: "tabs", "aria-hidden": "true" });
  const copySlot = h("slot");
  // The place of the line above it that says an output may be out of date (D185).
  const copyLine = h("p", { class: "pg-dated", part: "outdated" });
  const copyPane = h("div", { class: "pg-output", part: "output" }, copyLine, copySlot);
  /** A tab, by its name: an output's, a part's or a group's (D174). */
  interface Tab {
    id: string;
    title: string;
    /** The outputs of one that is no output's own. */
    outputs?: readonly string[];
  }
  const tabs = tabRow<Tab>({
    key: (tab) => tab.id,
    title: (tab) => tab.title,
    tabId,
    panelId: () => panelId,
    selected: () => current()?.id,
    select,
  });

  /** How often a question came here from a `<paidia-output>` or went to one: what the regions watch. */
  let moves = 0;
  /** This view as a place that asks the reader (D174). */
  const asks: AskPlace = {
    pg,
    // Between two tabs there is no pane, and the question stays here all the same.
    shown: () =>
      destroyed || (shown.tabs.length === 0 && !hasNoOutput(pg.snapshot))
        ? undefined
        : (pane?.view.root ?? root),
    draw() {
      moves++;
      if (pane) kept(pane.view.update);
      parts.regions.draw();
      parts.question.draw();
    },
  };
  /** The package only checks: no pane will come that asks the reader (D125). */
  const hasNoOutput = (s: PlaygroundSnapshot) => !bare() && s.language?.outputs.length === 0;
  const question = createRegions(["output-start"], regionContext(pg, t), () => kept(layout));

  // The regions (D140): the input fields of the selected output (D91), and what later rows add.
  const regions = createRegions(PLACES, regionContext(pg, t, draw), () => kept(layout));

  /** A pane, and what it watches. */
  type OpenPane = {
    readonly id: string;
    readonly view: Pane;
    readonly off: Disposer;
    /** Its toolbar (D157): the outputs it is for, its place, and the toolbar once its chunk is in. */
    bar?: { readonly names: string; place: HTMLElement; loading: boolean; drawn?: PaneToolbar };
  };
  /** The panes in place, in the order they came: the selected output's, and hidden ones (`leavePane`). */
  const panes: OpenPane[] = [];
  /** The selected output's pane. */
  let pane: OpenPane | undefined;

  /** What the parts decided is shown below the code, for `layout()`. */
  const shown = {
    chain: false,
    failure: false,
    notice: false,
    tabs: [] as readonly Tab[],
    held: false,
    before: false,
    after: false,
  };

  // ---- the view's own state

  /** The tabs; undefined while the package loads, or what reads the names of its parts and groups. */
  function tabList(): readonly Tab[] | undefined {
    const wanted = bare() ? "none" : (options.tabs ?? "all");
    if (wanted === "none") return [];
    const declared = tabsSlice(pg.snapshot);
    if (!declared) return undefined;
    const { groups, tested } = declared;
    // Without tests the outputs that answer them have nothing to show (D193): named, they have a tab.
    const outputs = declared.outputs.filter((o) => wanted !== "all" || tested || !o.tests);
    // A name is looked up among what the package declares, and any other is no tab.
    const known = (name: string) => outputs.some((o) => o.id === name);
    if (wanted === "all" ? groups.length === 0 : wanted.every(known))
      return outputs.filter((o) => wanted === "all" || wanted.includes(o.id));
    if (!arranged)
      void ARRANGED.load().then(
        (loaded) => {
          arranged = loaded;
          drawAll();
        },
        () => {},
      );
    const tabs = arranged?.tabsFor({ outputs, groups }, wanted);
    if (tabs && wanted !== "all")
      for (const name of wanted)
        if (!tabs.some((tab) => tab.id === name)) options.onUnknown?.("tabs", name);
    return tabs;
  }
  const current = (): Tab | undefined =>
    shown.tabs.find((tab) => tab.id === selected) ?? shown.tabs[0];
  /** The outputs a tab shows. */
  const shownIn = (tab = current()): readonly string[] => tab?.outputs ?? (tab ? [tab.id] : []);
  const runOutputs = () => pg.outputs.filter((o) => o.triggers.includes("run") && !o.tests);
  const loading = () => pg.state.waiting === true || pg.state.awaitsEngine === true;
  const stock = () => (pg.tests ? TESTS_TOOLBAR : STOCK_TOOLBAR);
  /** The toolbar's names; while the playground fills the window, always the button that leaves it. */
  const toolbarItems = (): readonly string[] => {
    const names = toolbarNames(options.toolbar, stock());
    return leave && !names.includes("expand") ? [...names, "expand"] : names;
  };
  /**
   * What the site's controls among them say now: the toolbar draws again when one says something
   * else. None where no toolbar is drawn.
   */
  const siteStates = () =>
    bare()
      ? []
      : toolbarItems()
          .filter((name) => !isBuiltIn(name) && controlNamed(name))
          .map((name) => boundControl(pg, name, facts).state(t()));
  function examples(): readonly ExampleEntry[] {
    // The package's names follow the language of the playground (D205).
    const names = pg.language?.examples ?? [];
    const shown = stdinFields().length > 0;
    return (
      options.examples ??
      packageExamples
        .map((e, i) => ({ ...e, label: names[i] ?? e.label }))
        // Nothing goes to a run that the page does not show (D220), so its input needs a field (D236).
        .filter((e) => shown || e.stdin === undefined)
    );
  }
  /** The fields for standard input that the page shows (`inputs`): the output of each and its text. */
  function stdinFields(): { output: string; stdin: string }[] {
    const { input } = pg.snapshot;
    return pg.outputs.flatMap(({ id, takes }) => {
      const values = input[id];
      return values?.kinds.includes("stdin") && takes?.includes("stdin")
        ? [{ output: id, stdin: values.stdin }]
        : [];
    });
  }
  /** The code and the text of each field for standard input. */
  const program = () => ({ code: pg.code, fields: stdinFields() });
  type Program = ReturnType<typeof program>;
  const sameInput = (a: Program, b: Program) =>
    JSON.stringify(a.fields) === JSON.stringify(b.fields);
  /** An example that was chosen, a step of the editor's history: what was there before it and after it. */
  interface Chosen {
    readonly before: Program;
    after: Program;
    undone: boolean;
  }
  let chosen: Chosen[] = [];
  let replacing = false;
  /**
   * The editor's Undo took an example back, or Redo brought it again: its input too. Such a change puts
   * all of one code in the place of all of the other. An Undo leaves something to Redo, and Redo needs a
   * step undone, so another edit that ends in the same code leaves the input as it is.
   */
  function inputFollows({ detail }: PlaygroundEventMap["playground-change"]): void {
    if (replacing || chosen.length === 0) return;
    const [change, ...more] = detail.changes;
    void pg.feature("input").then(
      (input) => {
        const now = program();
        // Not where the reader has typed another input since.
        const went = (from: Program, to: Program) =>
          more.length === 0 &&
          change?.from === 0 &&
          change.to === from.code.length &&
          change.insert === to.code &&
          sameInput(from, now);
        // An editor that does not tell its history is taken at its change.
        const back =
          pg.snapshot.history?.redo === false
            ? undefined
            : chosen.findLast((step) => !step.undone && went(step.after, step.before));
        const step = back ?? chosen.find((step) => step.undone && went(step.before, step.after));
        if (!step) return;
        step.undone = step === back;
        for (const { output, stdin } of (back ? step.before : step.after).fields)
          input.set(output, { stdin });
      },
      () => {},
    );
  }
  const following = new AbortController();
  pg.addEventListener("playground-change", inputFollows, { signal: following.signal });
  /**
   * Puts an example in the place of the code, and its input in the fields. One that reads none takes
   * away the input that another example brought, and leaves what the reader typed.
   */
  function replaceCode({ code, stdin }: ExampleEntry): void {
    const before = program();
    replacing = true;
    try {
      pg.applyChanges([{ from: 0, to: pg.code.length, insert: code }], { provenance: "reader" });
    } finally {
      replacing = false;
    }
    if (before.fields.length === 0) return;
    const step: Chosen = { before, after: program(), undone: false };
    // What was undone is not to Redo after another edit.
    chosen = [...chosen.filter(({ undone }) => !undone), step];
    const fields = stdinFields().filter(
      (field) => stdin !== undefined || packageExamples.some((e) => e.stdin === field.stdin),
    );
    if (fields.length === 0) return;
    void pg.feature("input").then(
      (input) => {
        for (const { output } of fields) input.set(output, { stdin });
        step.after = program();
      },
      () => {},
    );
  }
  /** The output the regions speak of: of a group, the first that has input fields (D91). */
  function fieldsOf(s: PlaygroundSnapshot): string | undefined {
    const ids = shownIn();
    return ids.find((id) => s.input[id]) ?? ids[0];
  }
  /** Shows a tab a press fills: the selected one if the press produces it, else the first. */
  function showTabOf(outputs: readonly { id: string }[]): void {
    const fills = (tab?: Tab) => shownIn(tab).some((id) => outputs.some((o) => o.id === id));
    const first = shown.tabs.find(fills);
    if (first && !fills()) select(first.id);
  }
  /**
   * The outputs the last press ran: Run's, or those that answer the page's tests (D193). One that ran
   * again because the reader typed is not among them, so nothing is said into the typing.
   */
  function pressed() {
    const runs = pg.outputs
      .filter((o) => o.triggers.includes("run"))
      .map((o) => ({ ...pg.progressOf(o.id), tests: o.tests === true, output: pg.output(o.id) }))
      // Nor is what a build computed a run of this page.
      .filter((o) => o.by !== "auto" && (o.since !== undefined || o.output.status === "failed"));
    const last = Math.max(...runs.map((o) => o.since ?? 0));
    const tests = last > 0 && !runs.some((o) => !o.tests && o.since === last);
    return { tests, outputs: runs.filter((o) => o.tests === tests).map((o) => o.output) };
  }
  function select(id: string): void {
    selected = id;
    parts.tabs.draw();
    parts.regions.draw();
    parts.status.draw();
  }

  /** Leaves the window, while the playground fills it (D173); its code loads at the first press. */
  let leave: (() => void) | undefined;
  let turnedAt = Number.NEGATIVE_INFINITY;
  /** Offered while there is a toolbar to leave by, in a browser with a top layer. */
  const expansion: Expansion = {
    get expanded() {
      return destroyed || bare() || !("popover" in root) ? undefined : leave !== undefined;
    },
    get since() {
      return turnedAt;
    },
    async toggle() {
      if (leave) return leave();
      const fill = await FULL_WINDOW.load();
      if (expansion.expanded !== false || !root.isConnected) return;
      fill(root, {
        editor,
        escapes: () => pg.snapshot.keymap === "vim",
        turned(to) {
          leave = to;
          turnedAt = performance.now();
          parts.toolbar.draw();
          layout();
          offerExpansion(pg, expansion);
          options.onExpanded?.(to !== undefined);
        },
        button: () => drawn.get("expand")?.node,
      });
    },
  };

  /** What a screen reader hears of the playground's state: loading, running, how a run ended (D61). */
  function said(): string {
    const tr = t();
    const name = pg.language?.name;
    if (loading()) return name ? tr("loadingLanguage", { name }) : tr("loadingLanguageUnnamed");
    // Said where a run waits for it: any other keeps its last word, which is not said again (D180).
    if (pg.state.engine === "restarting" && pg.state.running.length > 0)
      return name ? tr("restarting", { name }) : tr("restartingUnnamed");
    const { outputs, tests } = pressed();
    const statuses = outputs.map((o) => o.status);
    const { running, stale, stuck } = pg.state;
    // That a check was stopped is no news once a run of the same code says how that went (D208).
    const ran = stale.length === 0 && statuses.some((status) => status !== "idle");
    const failed = stuck && (running.length > 0 || ran) ? undefined : playgroundFailure(pg, tr);
    if (failed) return failed;
    // Without the percentage, which would be said at every step.
    if (serverStarts(pg))
      return pg.state.download && name ? tr("loadingLanguage", { name }) : tr("serverStarting");
    // A program asks for a line, and the playground draws it (D97).
    if (pg.snapshot.asking?.line) return tr("inputWaiting");
    if (statuses.includes("running")) return tr("srRunning");
    if (statuses.includes("timeout")) return tr("srTimedOut");
    if (outputs.some((o) => o.error?.code === "output-too-long")) return tr("outputTooLong");
    if (outputs.some((o) => o.error?.code === "engine-restarted")) return tr("engineRestarted");
    // What the reader can do about it, as the pane says it; a program's own words are read there (D226).
    const broken = outputs.find((o) => o.status === "failed");
    if (broken)
      return (
        failureText(
          { status: "failed", error: { ...broken.error, message: "" } },
          tr,
          isKept(pg),
        ) ?? ""
      );
    if (tests && pg.tests) {
      const { checks } = pg.snapshot;
      // No answer is known after an edit or a Stop. A program that did not compile has no count to say.
      if (!checks) return "";
      // Nor has one that ran no test: all were skipped, or it ended before them.
      if (checks.total > 0) return tr("srTests", { passed: checks.passed, total: checks.total });
    }
    if (statuses.includes("error")) return tr("srError");
    // Of several outputs the ones done before a Stop are no program that finished.
    if (statuses.includes("ok") && !statuses.includes("cancelled")) return tr("srFinished");
    return "";
  }

  /** The status the live region last said, and the acknowledgement it says now (D143). */
  let spoken = "";
  let acknowledged = "";
  let undoable = false;

  /**
   * Says the status when it changed: a polite region says each change of its text. A Reset that can
   * be undone is said once, and no longer once it cannot (D171).
   */
  function sayStatus(): void {
    const text = said();
    if (pg.snapshot.canUndoReset !== undoable) {
      undoable = !undoable;
      acknowledged = "";
      if (undoable) setText(sr, t()("srReset"));
      else if (text !== spoken) setText(sr, text);
      // What an undo said meanwhile stays.
      else if (sr.textContent === t()("srReset")) setText(sr, "");
      spoken = text;
      return;
    }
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

  /** Says what a press did (`core/said.ts`). As new text each time: the same words twice are said twice. */
  let saidHint = "";
  const offTold = onTold(pg, (key, params) => {
    acknowledged = "";
    const text = t()(key, params);
    if (key === "srHint") saidHint = text;
    sr.replaceChildren(text);
  });
  /** A hint that closed is not left to be read; one that comes back by itself is not said (D172). */
  let hinted = pg.snapshot.hints?.shown.length ?? 0;
  function drawHinted(open = 0): void {
    if (open < hinted && sr.textContent === saidHint) setText(sr, "");
    hinted = open;
  }

  // ---- the parts: each draws its slice

  /** The toolbar: the package's name, the cells it uses, the controls, the fallback note. */
  function drawToolbar(): void {
    if (bare()) return;
    const tr = t();
    setText(name, pg.language?.name ?? "");
    if (options.caption) {
      setText(captionText, options.caption);
      if (!captionText.parentNode) language.prepend(captionText, " ");
    } else if (captionText.parentNode) language.replaceChildren(name);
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
            packageExamples = list.map(({ name, ...e }, i) => ({ id: `${i}`, label: name, ...e }));
            if (!destroyed) parts.toolbar.draw();
          },
          (error: unknown) => {
            // The menu stays away; the site's author hears why.
            if (!destroyed && (error as { code?: unknown } | null)?.code !== "cancelled")
              console.warn(`paidia: no menu of examples for ${pg.language?.name}: ${error}`);
          },
        );
    }
    // A word that leaves out what no control is called (`-rest` for `-reset`) is told, as a name is.
    for (const word of options.toolbar ?? [])
      if (word.startsWith("-") && !word.includes(".") && !isBuiltIn(word.slice(1)))
        unknownControl(word);
    // A control that does not apply now is not in the DOM. The toolbar's line is kept while one
    // loads (the base sheet), so the code does not move when it comes.
    const names = toolbarItems().filter((name, _, all) => !standsIn(name, all) && ready(name));
    for (const [name, drawnControl] of drawn)
      if (!names.includes(name)) {
        drawnControl.destroy();
        drawnControl.node.remove();
        drawn.delete(name);
      }
    for (const name of names) control(name).update();
    controls.set(names.filter((name) => !control(name).hidden));
    // The default controls keep one row and cut their labels (D106). Not beside what the page put
    // there, and not while Run names the remote's host: a press may agree to it, so it is read whole,
    // on more lines where it is wider than the column.
    const namesHost = facts().notice && pg.snapshot.state.remote?.namesHost;
    toolbar.classList.toggle(
      "pg-one-row",
      toolbarNames(options.toolbar, stock()).join(" ") === stock().join(" ") &&
        toolbarSlot.assignedNodes().length === 0 &&
        !namesHost,
    );
    // What runs is the running variant's own word: a second one can be WebAssembly too, and then
    // there is only what the browser lacks to say (D8). Why a variant did not start is the
    // developer's to read: the console has it (D226). One that the site left out is no news to anybody:
    // the page chose the variant that runs.
    const { fallback: f, runtime } = pg.state;
    const lacks =
      f?.kind === "missing" ? tr("missingFeatures", { features: tr.list(f.probes) }) : null;
    const said = f && f.kind !== "excluded" && runtime === "js" ? tr("jsFallback") : lacks;
    if (said) {
      setText(note, said);
      set(note, "title", said === lacks ? null : lacks);
      if (!note.parentNode) toolbar.append(note);
    } else note.remove();
  }

  /** The code before the editor is there, highlighted; nothing once the editor is (D112). */
  function drawCode(slice: CodeSlice | undefined): void {
    if (!slice) {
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
    staticCode.classList.toggle("pg-filed", slice.files > 0);
    staticCode.style.setProperty("--_files", String(slice.files));
    staticCode.classList.toggle("pg-wraps", slice.wrap);
    staticCode.classList.toggle("pg-numbered", slice.numbered);
    staticCode.classList.toggle("pg-gutterless", slice.gutterless);
    staticCode.classList.toggle("pg-edited", slice.edited);
    staticCode.replaceChildren(...codeLines(slice.code, slice.tokens));
    for (const listener of [...linesDrawn]) listener();
  }

  /**
   * The code the page fixes before and after the reader's, while the editor does not draw it
   * (D197).
   */
  function drawFixed(slice: FixedSlice | undefined): void {
    const before = slice?.prelude;
    const after = slice?.after;
    if (slice && before) fixedBefore.draw(before, slice, t());
    if (slice && after) fixedAfter.draw(after, slice, t());
    if (shown.before === (before !== undefined) && shown.after === (after !== undefined)) return;
    shown.before = before !== undefined;
    shown.after = after !== undefined;
    layout();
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
    const says = shownIn().some((id) => ["failed", "timeout"].includes(pg.output(id).status));
    // The output says why it has no result, not that the code is no longer checked (D208).
    const words = !bare() && (!says || pg.state.stuck) ? playgroundFailure(pg, tr) : undefined;
    shown.failure = words !== undefined;
    if (words) setText(failure, words);
    const kept = playgroundNotice(pg, tr);
    shown.notice = kept !== undefined;
    if (kept) setText(notice, kept);
    layout();
  }

  /** The tabs, their place and the page's copy of an output while there are none, and the selected output's pane. */
  function drawTabs(): void {
    const known = tabList();
    const list = known ?? [];
    shown.tabs = list;
    tabs.set(list);
    set(tabs.node, "aria-label", list.length > 1 && t()("outputsLabel"));
    // While the package loads, the tabs and the pane keep the place the static view gave them
    // (D80), the page's copy of an output in it. With `tabs="none"` there is no place to keep.
    shown.held = known === undefined;
    const copy = shown.held
      ? options.host?.querySelector(':scope > [slot^="output-"]')?.getAttribute("slot")
      : undefined;
    // Always a name: the unnamed slot would show the page's `<pre>`.
    set(copySlot, "name", copy ?? "output-");
    set(copyLine, "hidden", !copy);
    // One that the page names is alone there, and has no tab.
    const alone = Array.isArray(options.tabs) && options.tabs.length === 1;
    if (shown.held) copyTabs.replaceChildren(alone ? copyName : copyTab);
    drawPane();
  }

  /** The selected output's pane, made when its tab changes; it watches its own slice. */
  function drawPane(): void {
    const tab = current();
    if (!tab) {
      dropPanes();
      layout();
      return;
    }
    const { id } = tab;
    if (pane?.id !== id) leavePane();
    pane ??= panes.find((its) => its.id === id);
    if (pane) {
      pane.view.root.hidden = false;
      set(pane.view.root, "id", panelId);
      pane.view.update();
    } else {
      const common = {
        pg,
        translator: t,
        id: panelId,
        labelledBy: tabId(id),
        asks,
        chrome: options.chrome ?? "full",
        ...(options.host instanceof HTMLElement ? { owner: options.host } : {}),
      } as const;
      const view =
        arranged && tab.outputs
          ? arranged.createArranged({ ...common, names: id })
          : createPane({ ...common, output: id });
      // The pane drew itself when made: the watch draws it again at each change of its slice.
      let made = false;
      let its: OpenPane | undefined;
      const redraw = () => {
        if (made) view.update();
        made = true;
        if (its) drawPaneToolbar(its);
        // A newer run took the picture that a hidden pane was kept for.
        if (its && its !== pane && !holdsFrame(view.root)) {
          dropPane(its);
          layout();
        }
      };
      const off = watch(pg, paneSlice(shownIn()), () => kept(redraw));
      its = { id, view, off };
      pane = its;
      panes.push(its);
    }
    set(pane.view.root, "role", panelRole(shown.tabs.length));
    drawPaneToolbar(pane);
    layout();
  }
  /**
   * An output that needs a place in the code is no answer to the playground's Run (D157): its pane has
   * a Run of its own, which says Refresh, for those of its outputs alone. One that follows the cursor
   * comes by itself, but on foreign code, where only a press lets it.
   */
  function drawPaneToolbar(its: OpenPane): void {
    const here = shownIn(shown.tabs.find((one) => one.id === its.id));
    const outputs =
      options.chrome === "none"
        ? []
        : pg.outputs
            .filter(
              (o) =>
                here.includes(o.id) &&
                o.needs !== undefined &&
                !o.triggers.includes("run") &&
                (o.follow === undefined || pg.foreign),
            )
            .map((o) => o.id);
    const names = outputs.join(" ");
    if (its.bar && its.bar.names !== names) dropPaneToolbar(its);
    if (!names) return;
    // The place is kept while the chunk loads (D106).
    its.bar ??= {
      names,
      place: h("div", { class: "pg-pane-toolbar", part: "pane-toolbar" }),
      loading: false,
    };
    const bar = its.bar;
    if (!bar.place.parentNode) its.view.root.prepend(bar.place);
    bar.drawn?.update();
    if (bar.drawn || bar.loading) return;
    bar.loading = true;
    // A chunk that did not come is asked for again at the next draw.
    void PANE_TOOLBAR.load().then(
      (create) => {
        bar.loading = false;
        if (its.bar !== bar || !panes.includes(its)) return;
        // The tab says the title.
        bar.drawn = create(pg, { names, outputs, part: "pane-toolbar" }, t);
        bar.place.replaceWith(bar.drawn.node);
        bar.place = bar.drawn.node;
      },
      () => {
        bar.loading = false;
      },
    );
  }
  function dropPaneToolbar(its: OpenPane): void {
    its.bar?.drawn?.destroy();
    its.bar?.place.remove();
    delete its.bar;
  }
  function dropPane(its: OpenPane): void {
    panes.splice(panes.indexOf(its), 1);
    dropPaneToolbar(its);
    its.off();
    its.view.destroy();
  }
  function dropPanes(): void {
    pane = undefined;
    for (const its of [...panes]) dropPane(its);
  }
  /** Another tab is selected: the pane goes, or is hidden while it has a program's canvas (D203). */
  function leavePane(): void {
    const its = pane;
    pane = undefined;
    if (!its) return;
    if (holdsFrame(its.view.root)) {
      its.view.root.hidden = true;
      set(its.view.root, "id", undefined);
    } else dropPane(its);
  }

  /**
   * Puts the parts' nodes under the root in order, moving only those out of place. What goes, goes
   * first: a pane that moves loses the frames in it.
   */
  function layout(): void {
    const below: (Node | undefined)[] = shown.held
      ? [copyTabs, copyPane]
      : shown.tabs.length > 0
        ? [tabs.node, ...panes.flatMap((its) => its.view.nodes)]
        : [...question.hosts("output-start")];
    const nodes = [
      sr,
      bare() ? undefined : toolbar,
      ...regions.hosts("above-code"),
      shown.before ? fixedBefore.node : undefined,
      editor,
      shown.after ? fixedAfter.node : undefined,
      shown.chain ? usesError : undefined,
      shown.failure ? failure : undefined,
      shown.notice ? notice : undefined,
      ...regions.hosts("below-code"),
      ...below,
      ...regions.hosts("below-output"),
    ].filter((n): n is Node => n !== undefined);
    for (const node of [...root.childNodes]) if (!nodes.includes(node)) node.remove();
    nodes.forEach((node, index) => {
      const at = root.childNodes[index];
      if (at !== node) root.insertBefore(node, at ?? null);
    });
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
              // The cell is in the page behind: the page comes back first, then goes to it.
              leave?.();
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
    messages.configure({ overrides: options.messages, source: pg.packages });
    set(root, "class", bare() ? "pg pg-bare" : "pg");
    const spoken = messages.attrs();
    set(root, "lang", spoken.lang);
    set(root, "dir", spoken.dir);
  }

  // ---- the editor's host, and what wakes it

  // The package's titles are in the page's language where the view is, as its labels are (D205).
  const factory = () => (options.editorFactory ? { editor: options.editorFactory } : {});
  void pg.attach(editor, { defer: true, lines: staticLines, page: container, ...factory() });
  const show = () => void pg.attach(editor, factory()).catch(() => {});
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
    off: watch(pg, pick, (value) => kept(() => apply(value))),
    draw: () => kept(() => apply(pick(pg.snapshot))),
  });
  // Before the toolbar draws its button.
  offerExpansion(pg, expansion);
  // In this order: the tabs decide which output the regions and the status speak of.
  const parts = {
    toolbar: part(toolbarSlice(pg, facts, siteStates), drawToolbar),
    code: part(
      codeSlice(
        pg,
        () => options.coloured,
        () =>
          (options.host?.getAttribute("notes") ?? "false") === "false"
            ? 0
            : (options.host?.querySelectorAll(":scope > template[data-file]").length ?? 0),
      ),
      drawCode,
    ),
    fixed: part(
      fixedSlice(() => pg.dependsOn.length > 0),
      drawFixed,
    ),
    tabs: part(tabsSlice, drawTabs),
    regions: part(
      (s) => [
        ...regions.pick(
          s,
          bare()
            ? undefined
            : {
                output: fieldsOf(s),
                page: options.host,
                asks,
                placesHelp: placesHelp(options.toolbar),
                disabled: options.disabled,
              },
        ),
        moves,
      ],
      (values) => regions.draw(values),
    ),
    question: part(
      (s) => question.pick(s, hasNoOutput(s) ? { asks } : undefined),
      (values) => question.draw(values),
    ),
    status: part(statusSlice, drawStatus),
    hints: part((s) => s.hints?.shown.length, drawHinted),
  };
  /** Every part again: the options or the words changed. */
  const drawAll = () => {
    if (destroyed) return;
    drawRoot();
    for (const p of Object.values(parts)) p.draw();
  };
  const offMessages = messages.subscribe(drawAll);
  const offSaid = onAcknowledgement(pg, () => {
    sayAcknowledgement();
    // A press that failed is said below the code, and no longer once the next one begins (D247).
    parts.status.draw();
  });

  return {
    update(next) {
      options = next;
      // Neither has a button to leave by.
      if (bare() || options.disabled) leave?.();
      drawAll();
      offerExpansion(pg, expansion);
    },
    collapse: () => leave?.(),
    destroy() {
      leave?.();
      destroyed = true;
      for (const p of Object.values(parts)) p.off();
      offMessages();
      offSaid();
      offTold();
      following.abort();
      seen?.disconnect();
      if (clock) clearInterval(clock);
      indicator.destroy();
      controls.destroy();
      regions.destroy();
      question.destroy();
      dropPanes();
      messages.destroy();
      container.replaceChildren();
    },
  };
}
