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
import { type Expansion, offerExpansion } from "../core/controls/control.ts";
import type { Token } from "../core/highlight.ts";
import type { MessageOverrides } from "../core/i18n.ts";
import type { Playground, PlaygroundSnapshot, StaticLines } from "../core/facade.ts";
import { settings } from "../kernel/index.ts";
import {
  type DrawnControl,
  drawControl,
  type ExampleEntry,
  passFocus,
  standsIn,
} from "./controls.ts";
import { type Entry, h, keyedList, set, setText } from "./dom.ts";
import { createIndicator } from "./indicator.ts";
import { createViewMessages } from "./messages.ts";
import { createPane, type Pane } from "./pane.ts";
import { type AskPlace, createRegions, type RegionPlace, regionContext } from "./regions.ts";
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
  /**
   * What the tabs show (D40): all (default: each group in place of its outputs, D174), none, or
   * these names.
   */
  tabs?: "all" | "none" | readonly string[];
  /**
   * The controls, in order (default `run stop reset`, with `check` after `run` where the page has
   * tests, D193; an exercise's Hint and Solution then have a row of their own below the code, D172).
   */
  toolbar?: readonly string[] | undefined;
  /** The colouring the page's `<pre>` came with, for the code it held: a view with no editor keeps it (D112). */
  coloured?: { code: string; tokens: readonly Token[] } | undefined;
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
  /** Called when the playground fills the window, and when it has left it, for a host's own states (D173). */
  onExpanded?: ((expanded: boolean) => void) | undefined;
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
  /** Leaves the window if the playground fills it (D173): its element left the page, or moved. */
  collapse(): void;
  destroy(): void;
}

const DEFAULT_TOOLBAR = ["run", "stop", "reset"] as const;
/** On a playground with the page's tests (D193). */
const TESTS_TOOLBAR = ["run", "check", "stop", "reset"] as const;

/**
 * What reads the names of parts and groups and draws their pane: a chunk of its own, loaded for a
 * package with groups or a tab that names a part (D174).
 */
const ARRANGED = { load: () => import("./arranged.ts") };
let arranged: Awaited<ReturnType<typeof ARRANGED.load>> | undefined;

/** What fills the window (D173): its code comes at the first press. */
const FULL_WINDOW = { load: () => import("./full-window.ts").then((m) => m.fillWindow) };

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
    title: options.title,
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
        choose: (example) =>
          options.onExample ? options.onExample(example) : replaceCode(example),
      },
    });
  function control(name: string): DrawnControl {
    const found = drawn.get(name) ?? draw(name);
    drawn.set(name, found);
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
  // The place of the line above it that says an output may be out of date (D185).
  const copyLine = h("p", { class: "pg-dated" });
  const copyPane = h("div", { class: "pg-output" }, copyLine, copySlot);
  const tablist = h("div", { class: "pg-tabs", role: "tablist", part: "tabs" });
  /** A tab, by its name: an output's, a part's or a group's (D174). */
  interface Tab {
    id: string;
    title: string;
    /** The outputs of one that is no output's own. */
    outputs?: readonly string[];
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
          const on = current()?.id === tab.id;
          set(button, "aria-selected", on ? "true" : "false");
          set(button, "tabindex", on ? 0 : -1);
        },
      };
    },
  );

  /** How often a question came here from a `<paidia-output>` or went to one: what the regions watch. */
  let moves = 0;
  /** This view as a place that asks the reader (D174). */
  const asks: AskPlace = {
    pg,
    // Between two tabs there is no pane, and the question stays here all the same.
    shown: () => (destroyed || shown.tabs.length === 0 ? undefined : (pane?.view.root ?? root)),
    draw() {
      moves++;
      pane?.view.update();
      parts.regions.draw();
    },
  };

  // The regions (D140): the input fields of the selected output (D91), and what later rows add.
  const regions = createRegions(PLACES, regionContext(pg, t, draw), () => layout());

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
    return arranged?.tabsFor({ outputs, groups }, wanted);
  }
  const current = (): Tab | undefined =>
    shown.tabs.find((tab) => tab.id === selected) ?? shown.tabs[0];
  /** The outputs a tab shows. */
  const shownIn = (tab = current()): readonly string[] => tab?.outputs ?? (tab ? [tab.id] : []);
  const runOutputs = () => pg.outputs.filter((o) => o.triggers.includes("run") && !o.tests);
  const loading = () => ["loading", "starting"].includes(pg.state.engine);
  /** The toolbar's names; while the playground fills the window, always the button that leaves it. */
  const toolbarItems = (): readonly string[] => {
    const names = options.toolbar ?? (pg.tests ? TESTS_TOOLBAR : DEFAULT_TOOLBAR);
    return leave && !names.includes("expand") ? [...names, "expand"] : names;
  };
  function examples(): readonly ExampleEntry[] {
    return options.examples ?? packageExamples;
  }
  function replaceCode(example: ExampleEntry): void {
    pg.applyChanges([{ from: 0, to: pg.code.length, insert: example.code }], { as: "reader" });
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
      .filter((o) => o.by !== "auto");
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
    const failed = playgroundFailure(pg, tr);
    if (failed) return failed;
    // Without the percentage, which would be said at every step.
    if (pg.state.engine === "ready" && pg.state.server === "starting")
      return pg.state.progress && name ? tr("loadingLanguage", { name }) : tr("serverStarting");
    const { outputs, tests } = pressed();
    const statuses = outputs.map((o) => o.status);
    // A program asks for a line, and the playground draws it (D97).
    if (pg.snapshot.asking?.line) return tr("inputWaiting");
    if (statuses.includes("running")) return tr("srRunning");
    if (statuses.includes("timeout")) return tr("srTimedOut");
    if (outputs.some((o) => o.error?.code === "output-too-long")) return tr("outputTooLong");
    if (outputs.some((o) => o.error?.code === "engine-restarted")) return tr("engineRestarted");
    if (statuses.includes("failed")) return tr("couldNotRun");
    if (tests && pg.tests) {
      const { checks } = pg.snapshot;
      // No answer is known after an edit or a Stop. A program that did not compile has no count to say.
      if (!checks) return "";
      if (checks.total > 0 || !statuses.includes("error"))
        return tr("srTests", { passed: checks.passed, total: checks.total });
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
      setText(sr, undoable ? t()("srReset") : text === spoken ? "" : text);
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

  /** How many hints were open when last looked at: a new one is said once (D172). */
  let hinted = pg.snapshot.hints?.shown.length ?? 0;
  let saidHint = "";
  function sayHint(open: readonly string[] | undefined): void {
    const n = open?.length ?? 0;
    const text = open?.[n - 1];
    if (n === hinted + 1 && text !== undefined) {
      acknowledged = "";
      saidHint = t()("srHint", { n, text });
      setText(sr, saidHint);
      // Closed again: the same hint is said when it opens the next time.
    } else if (n < hinted && sr.textContent === saidHint) setText(sr, "");
    hinted = n;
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
    const names = toolbarItems().filter((name, _, all) => !standsIn(name, all) && ready(name));
    for (const [name, drawnControl] of drawn)
      if (!names.includes(name)) {
        drawnControl.destroy();
        drawnControl.node.remove();
        drawn.delete(name);
      }
    for (const name of names) control(name).update();
    passFocus(drawn);
    controls.set(names.filter((name) => !control(name).hidden));
    // The default controls keep one row and cut their labels (D106). Not beside what the page put
    // there, and not while Run names the remote's host: a press agrees to it, so it is read whole,
    // on more lines where it is wider than the column.
    const agrees = facts().notice && pg.snapshot.state.remote?.status === "consent";
    toolbar.classList.toggle(
      "pg-one-row",
      options.toolbar === undefined && toolbarSlot.assignedNodes().length === 0 && !agrees,
    );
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
    staticCode.classList.toggle("pg-numbered", slice.numbered);
    staticCode.classList.toggle("pg-edited", slice.edited);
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
    const says = shownIn().some((id) => ["failed", "timeout"].includes(pg.output(id).status));
    const words = !bare() && !says ? playgroundFailure(pg, tr) : undefined;
    shown.failure = words !== undefined;
    if (words) setText(failure, words);
    layout();
  }

  /** The tabs, their place and the page's copy of an output while there are none, and the selected output's pane. */
  function drawTabs(): void {
    const known = tabList();
    const list = known ?? [];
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
    set(copyLine, "hidden", !copy);
    shown.held = Boolean(copy) || known === undefined;
    drawPane();
  }

  /** The selected output's pane, made when its tab changes; it watches its own slice. */
  function drawPane(): void {
    const tab = current();
    if (!tab) {
      dropPane();
      layout();
      return;
    }
    const { id } = tab;
    if (pane?.id !== id) {
      dropPane();
      const common = {
        pg,
        translator: t,
        role: "tabpanel",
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
      const off = watch(pg, paneSlice(shownIn()), () => {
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
    // It scrolls by itself while the playground fills the window: reached with the keyboard.
    if (pane) set(pane.view.root, "tabindex", leave ? 0 : undefined);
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
  // Before the toolbar draws its button.
  offerExpansion(pg, expansion);
  // In this order: the tabs decide which output the regions and the status speak of.
  const parts = {
    toolbar: part(toolbarSlice(pg, facts), drawToolbar),
    code: part(
      codeSlice(pg, () => options.coloured),
      drawCode,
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
                toolbar: options.toolbar !== undefined,
                disabled: options.disabled,
              },
        ),
        moves,
      ],
      (values) => regions.draw(values),
    ),
    status: part(statusSlice, drawStatus),
    hints: part((s) => s.hints?.shown, sayHint),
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
