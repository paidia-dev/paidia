// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * One output of a playground in plain DOM (docs/plan.md D40, D69, D118, D126): its status and its
 * items, as the tab view shows the selected one. The pane draws what every page has (text and
 * ANSI items, the failure's words, the placeholder and the page's own copy of the output through
 * a named slot); each other kind of item is a view of its own, loaded with the first item of its
 * kind (`item.ts`), and the regions of its start (the remote's consent question, D140) load when
 * they first show (`regions.ts`). Nothing of them is on a page whose outputs print text.
 *
 * Showing an output makes it live (`shown`): a `change` or `demand` output is produced once the
 * engine is ready and it is empty or stale. A `run` output shows "Press Run" until Run fills it. What
 * a run left empty says that there is nothing to show, until something comes.
 * Stale items stay until replaced, under words that say so, unless they are replaced by themselves
 * (D185); a run that goes on for 3 seconds says in the same place what it does (D188). A failure is
 * words in the pane. What an earlier run showed stays until a run has a result of its own, also under
 * the failure of one that has none, and the same line says that it is an earlier one (D229). The page's
 * own copy of the output (`<div slot="output-<id>">`, what a build writes beside the code, D86) shows in
 * the empty pane, so what a reader saw before the element mounted stays until items replace it, and the
 * views those items need have loaded: nothing moves. Once a run here gave a result, the copy shows no
 * more (D168) until a Reset.
 *
 * A pane has a greatest height (`--pg-output-max-height`, D224): a longer output scrolls in it, and it is
 * a stop of the Tab key while it does. As a program asks for a line, the end of what it put out last is in
 * view (`paneScroll`).
 *
 * Where the site asks (`configure({ showRunTime: true })`, D191), the last line of a pane says how
 * long the run took.
 *
 * Every pane says itself what became of its output's run: a failure, a timeout, a stop (D174). The
 * two things that must be on a page once, the consent question and a program's line, are drawn by
 * the pane that `asks` names. A pane of an output's parts, and a section of a pane that shows
 * several outputs, is this pane given the `items` it shows (`arranged.ts`, a chunk of its own).
 */
import { failureText, isKept, playgroundStatus, runningStatus } from "../core/controls/index.ts";
import type { Translator } from "../core/i18n.ts";
import type { PlaygroundModel } from "../core/facade.ts";
import type { Asking } from "../core/model/types.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { settings } from "../kernel/index.ts";
import type { Item, PartView } from "../protocol/index.ts";
import { h, keyedList, set, setText, stopWhileScrolling } from "./dom.ts";
import { createItemEntry, type ItemEnv } from "./item.ts";
import { drawItems } from "./item-actions.ts";
import { type Linker, linkerFor } from "./linker.ts";
import { type AskPlace, createRegions, regionContext } from "./regions.ts";

export interface PaneOptions {
  pg: PlaygroundModel;
  output: string;
  translator(): Translator;
  role?: string;
  id?: string;
  labelledBy?: string;
  /** Draws the regions of the pane's start: the questions that are this place's to ask (D93, D174). */
  asks?: AskPlace | undefined;
  chrome?: "full" | "none";
  /** The element that holds the pane: a view the site wrote gets its host in its light DOM (D124). */
  owner?: HTMLElement;
  /** What the slot of the page's own copy is named after (default: the output). */
  name?: string;
  /** The items it shows of the output's (default: all): a part's (D174). */
  items?(all: readonly Item[]): readonly Item[];
  /** How it draws them, if in another way than usual: a part's `view` (D174). */
  view?: PartView | undefined;
  /** Whether it says how long the run took, where the site asks (default: yes; a section leaves it to its pane). */
  timed?: boolean;
  /** What the pane shows changed without an update: an item's view is drawn, a run goes on. */
  redrawn?(): void;
}

export interface Pane {
  /** The pane's element. */
  readonly root: HTMLElement;
  /** The pane's nodes, in order. */
  readonly nodes: readonly Node[];
  /** The last run that ended left nothing here, no item and no words, and nothing came since. */
  readonly empty: boolean;
  update(): void;
  destroy(): void;
}

/**
 * The outputs that a run in the page gave a result, by playground: a pane is made anew each time its tab
 * is selected.
 */
const ranIn = new WeakMap<PlaygroundModel, Set<string>>();
export const hasRun = (pg: PlaygroundModel, output: string): boolean =>
  ranIn.get(pg)?.has(output) === true;

/** How long a run goes on before its pane says so in words, in ms (docs/plan.md D188). */
const LONG_RUN = 3000;

/** How long a run goes on before what an earlier one showed is said to be that, in ms (D229). */
const SOON = 1000;

/**
 * Whether it is to be said that what an output shows is an earlier run's: once the last run ended
 * without a result, and while one goes on. In its first second there are no words, which would only
 * flash, unless the engine is still to come; and none for a run that only follows the code.
 */
export function saysEarlier(pg: PlaygroundModel, output: string): boolean {
  const { status } = pg.output(output);
  if (status !== "running") return status !== "idle" && status !== "ok" && status !== "error";
  const { since = Number.POSITIVE_INFINITY, live } = pg.progressOf(output);
  return !live && (pg.state.engine !== "ready" || Date.now() - since >= SOON);
}

/** What a pane's line says: that the items may be out of date or are an earlier run's, or what a run does. */
export interface Said {
  readonly part: "outdated" | "running";
  readonly words: string;
}

/**
 * The line above a pane's items. It is there while there are items or a run goes on, empty until it
 * has something to say, so that its words move nothing (docs/plan.md D106, D185, D188).
 */
export function paneLine() {
  // Not for a live region to say: it would talk into the reader's typing, and each second of a run.
  const node = h("p", { class: "pg-dated", "aria-live": "off" });
  return {
    node,
    draw(said: Said | undefined): void {
      set(node, "part", said?.part ?? "outdated");
      setText(node, said?.words ?? "");
    },
  };
}

/** A run's time: "38 ms", "1.2 s", "1 min 5 s". */
function runTime(ms: number, t: Translator): string {
  if (ms < 1000) return t.number(ms, { style: "unit", unit: "millisecond" });
  // The words of `t.duration`, with a tenth.
  return ms < 59_950 ? t("durationSeconds", { s: Number((ms / 1000).toFixed(1)) }) : t.duration(ms);
}

/**
 * The last line of a pane, where the site asks for it (D191): how long the runs of `outputs` took,
 * together, once each ended well. Only of outputs that wait for Run: one that follows the code runs
 * at every key. The line comes with the first run, empty, so that its words move nothing (D106).
 */
export function timeLine(
  { pg, translator }: Pick<PaneOptions, "pg" | "translator">,
  outputs: readonly string[],
) {
  // Not for a live region to say: it says already that the run finished.
  const node = h("p", { class: "pg-took", part: "run-time", "aria-live": "off" });
  return {
    draw(root: HTMLElement): void {
      const timed = pg.outputs.filter(
        ({ id, triggers }) =>
          outputs.includes(id) &&
          triggers.includes("run") &&
          !triggers.includes("change") &&
          hasRun(pg, id),
      );
      if (!settings().showRunTime || timed.length === 0) {
        node.remove();
        return;
      }
      const took = timed.flatMap(({ id }) => {
        const { status, ms } = pg.output(id);
        return status === "ok" && ms !== undefined ? [ms] : [];
      });
      const ms = took.reduce((sum, its) => sum + its, 0);
      const t = translator();
      setText(node, took.length < timed.length ? "" : t("finishedIn", { time: runTime(ms, t) }));
      if (root.lastChild !== node) root.append(node);
    },
  };
}

/**
 * How a pane of `outputs` scrolls (D224): it is a stop of the Tab key while it does, and as a program asks
 * for a line, the end of what it put out last is in view, above the field: words, a table or a picture. It
 * stays so as the run puts out more, unless the reader has scrolled up since. `look()` goes with each drawing.
 */
export function paneScroll(
  root: HTMLElement,
  pg: PlaygroundModel,
  outputs: readonly string[],
): { look(): void; stop(): void } {
  let asked: Asking | undefined;
  /** When the run that asked began. */
  let begun: number | undefined;
  /** Where the end was last brought into view; `undefined`: nothing is followed. */
  let at: number | undefined;
  const toEnd = ({ output }: Asking) => {
    // The last item that is drawn (`item.ts`): one that waits for the page's copy to go has no box.
    const last = [
      ...root.querySelectorAll<HTMLElement>(`[data-output="${CSS.escape(output)}"] .pg-item-frame`),
    ].findLast((item) => item.getClientRects().length > 0);
    const around = last?.closest(".pg-output");
    root.scrollTop +=
      last && around
        ? last.getBoundingClientRect().bottom +
          Number.parseFloat(getComputedStyle(around).paddingBottom) -
          root.getBoundingClientRect().bottom
        : root.scrollHeight;
    at = root.scrollTop;
  };
  const stops = stopWhileScrolling(root, () => {
    if (asked && at !== undefined && root.scrollTop >= at - 1) toEnd(asked);
  });
  return {
    look() {
      stops.look();
      const since = asked && pg.progressOf(asked.output).since;
      // Another run: what it prints is read from its start.
      if (since !== undefined && since !== begun) at = undefined;
      const { asking } = pg.snapshot;
      if (!asking || asking === asked || !outputs.includes(asking.output)) return;
      asked = asking;
      begun = pg.progressOf(asking.output).since;
      toEnd(asking);
    },
    stop: stops.stop,
  };
}

/** Whether an item under `root` waits for its view (`item.ts`). */
export const viewsWait = (root: HTMLElement): boolean => !!root.querySelector("[data-pg-waits]");

/** Whether an item under `root` has a frame that cannot be made again (`items/view-canvas.ts`, D203). */
export const holdsFrame = (root: HTMLElement): boolean => !!root.querySelector("[data-pg-holds]");

/** The regions of a pane's start (D140), first in `root`; none without a place that asks. */
export function startRegions(
  root: HTMLElement,
  { pg, translator, asks }: Pick<PaneOptions, "pg" | "translator" | "asks">,
): { draw(): void; destroy(): void } {
  let placed: readonly HTMLElement[] = [];
  const regions = createRegions(asks ? ["output-start"] : [], regionContext(pg, translator), () => {
    const hosts = regions.hosts("output-start");
    for (const host of placed) if (!hosts.includes(host)) host.remove();
    root.prepend(...hosts);
    placed = hosts;
  });
  return {
    draw: () => regions.draw(regions.pick(pg.snapshot, { asks })),
    destroy: () => regions.destroy(),
  };
}

export function createPane(options: PaneOptions): Pane {
  const { pg, output } = options;
  const ran = ranIn.get(pg) ?? new Set<string>();
  ranIn.set(pg, ran);
  const release = pg.showing(output);
  const linker: Linker = linkerFor(pg, () => pg.output(output).firstLine);
  let destroyed = false;

  const srRunning = h("span", { class: "pg-sr" });
  const status = h("p", { part: "status" });
  const slot = h("slot", { name: `output-${options.name ?? output}` });
  const degraded = h("p", { class: "pg-note-line", part: "degraded" });
  const line = paneLine();
  const lead = h("span");
  const list = h("ul");
  const lacking = h("div", { class: "pg-note-line", part: "lacks" }, lead, list);
  /** Each word as its own item, kept while it stays: the live region says a word once. */
  const lacked = keyedList<string>(
    list,
    null,
    (word) => word,
    (word) => ({ node: h("li", {}, word), update: () => {} }),
  );
  const placeholder = h("p", { class: "pg-placeholder", part: "placeholder" });
  let slotted = false;
  /** Whether items took the place of the page's copy. */
  let replaced = false;
  slot.addEventListener("slotchange", () => {
    // The copy of an output that a build could not compute is empty: it keeps the place until here.
    slotted = slot.assignedElements().some((copy) => !copy.matches(".pg-static-output:empty"));
    update();
  });

  const root = h("div", {
    part: "output",
    "data-output": output,
    id: options.id,
    role: options.role,
    "aria-labelledby": options.labelledBy,
    "aria-live": "polite",
  });
  // Items go after this marker; the status, the page's copy and the placeholder before it.
  const itemsStart = document.createComment("");
  // What follows the items goes after this one.
  const itemsEnd = document.createComment("");
  /** The snapshot the pane draws. */
  let drawn: OutputSnapshot | undefined;
  /** Of its items, those the pane shows: kept, so what a view counts over them is counted once. */
  let its: readonly Item[] = [];
  // An old output stays foreign after the site gave the playground other code (D115).
  const foreign = () => pg.foreign || drawn?.foreign === true;
  const env: ItemEnv = {
    packages: () => pg.packages,
    language: () => pg.language?.id,
    foreign,
    translator: options.translator,
    linker: () => linker,
    stale: () => pg.state.stale.includes(output),
    stopped: () => pg.output(output).status === "cancelled",
    live: (item) => pg.isCurrent(output) && !!item.id,
    act: (item, action, args, event) =>
      void pg
        .act({ output, item: item.id ?? "", action, args, by: event ?? "site" })
        .catch(() => {}),
    siteOwner: () => (foreign() ? undefined : options.owner),
    output: () => output,
    title: () => pg.outputs.find((o) => o.id === output)?.title,
    items: () => its,
    view: options.view,
    playground: () => pg,
    viewDrawn: () => {
      showItems();
      options.redrawn?.();
    },
  };
  /**
   * How often a run that somebody asked for took the place of an earlier one here: its items get views of
   * their own, as after an empty pane, so a page the program made starts anew. One that follows the
   * code or a control of the page is drawn into the views that are there.
   */
  let round = 0;
  let renew = false;
  const items = keyedList<Item>(
    root,
    itemsEnd,
    // A stranger's item never goes to the view that was made for the page's own (D115), nor the other way.
    (item, index) => `${round} ${foreign()} ${item.id ?? `#${index}`}`,
    (item) => createItemEntry(env, item),
  );
  root.append(slot, itemsStart, itemsEnd);
  const time = options.timed === false ? undefined : timeLine(options, [output]);
  const scrolling = paneScroll(root, pg, [output]);

  // The regions of the pane's start, before everything else in it.
  const regions = startRegions(root, options);

  let empty = false;

  /** Shows the items, or, before a run's result, the page's copy: in an empty pane, and until the items can be drawn whole. */
  function showItems(): void {
    const none = pg.output(output).items.length === 0;
    if (ran.has(output) || (!none && !viewsWait(root))) replaced = true;
    const held = slotted && !none && !replaced;
    slot.hidden = none ? ran.has(output) : !held;
    for (let node = itemsStart.nextSibling; node !== itemsEnd; node = (node as Node).nextSibling)
      set(node as HTMLElement, "hidden", held);
  }

  /** Tells the time of a run that goes on. */
  let clock: ReturnType<typeof setInterval> | undefined;
  /** The items may be out of date, and no run is about to replace them. */
  let old = false;
  /** What shows, the items or the page's copy, is not the last run's. */
  let earlier = false;
  /** Draws the line above the items. */
  function say(): void {
    const t = options.translator();
    const { since = Number.POSITIVE_INFINITY } = pg.progressOf(output);
    const now = Date.now();
    const before = earlier && saysEarlier(pg, output) ? t("earlier") : "";
    if (clock && now - since >= LONG_RUN) {
      // While the engine comes, what it does; the words of the toolbar's indicator (D106).
      const comes = pg.state.engine === "ready" ? "" : playgroundStatus(pg, t);
      const does = comes || runningStatus(pg, output, now, t);
      line.draw({ part: "running", words: before ? `${before} ${does}` : does });
    } else if (before) line.draw({ part: "outdated", words: before });
    else line.draw(old ? { part: "outdated", words: t("outdated") } : undefined);
  }

  function update(): void {
    if (destroyed) return;
    const t = options.translator();
    const snapshot: OutputSnapshot = pg.output(output);
    drawn = snapshot;
    const decl = pg.outputs.find((o) => o.id === output);
    const running = snapshot.status === "running";
    const stale = pg.state.stale.includes(output);
    its = options.items?.(snapshot.items) ?? snapshot.items;
    const none = snapshot.items.length === 0;
    const idle = snapshot.status === "idle";
    const triggers = decl?.triggers ?? [];
    // What only the reader's typing or a control of the page ran again is not read out: a press says what
    // came of it (D193, D274).
    const itself = pg.progressOf(output).live === true;
    const typed = triggers.join() === "run" && itself;
    set(root, "aria-live", typed ? "off" : "polite");
    // Whether a run gave what there is, nothing too; an idle output with nothing had none, or a Reset since.
    const { status: now, earlier: before } = snapshot;
    const gave = none
      ? now === "ok" || now === "error"
      : (running && !before) || pg.isCurrent(output);
    if (gave) ran.add(output);
    else if (none && idle) ran.delete(output);
    regions.draw();
    set(
      root,
      "class",
      `pg-output${stale ? " pg-stale" : ""}${options.chrome === "none" ? " pg-bare" : ""}`,
    );
    set(root, "data-status", snapshot.status);
    if (running) {
      setText(srRunning, t("srRunning"));
      if (!srRunning.parentNode) root.insertBefore(srRunning, status.parentNode ? status : slot);
    } else srRunning.remove();
    // It runs again by itself once the reader pauses: a run of the text before is no news (D193).
    const due = pg.state.due?.includes(output) === true;
    const message = due ? undefined : failureText(snapshot, t, isKept(pg));
    if (message) {
      set(status, "class", `pg-status pg-status-${snapshot.status}`);
      setText(status, message);
      // What an earlier run showed stays under the failure, with the line that says what it is (D229).
      if (!status.parentNode) root.insertBefore(status, line.node.parentNode ? line.node : slot);
    } else status.remove();
    // This browser runs a variant that lacks features the package declares: said here, with the
    // output the run fills, and below the code (D94).
    const lacks = pg.snapshot.degraded;
    // Only a loaded package has variants, so its language has a name.
    const language = pg.language;
    if (lacks.length > 0 && triggers.includes("run") && language) {
      setText(degraded, t("degraded", { name: language.name, features: t.list(lacks) }));
      if (!degraded.parentNode) root.insertBefore(degraded, slot);
    } else degraded.remove();
    // What the variant that runs lacks, in the package's own words: a list after a sentence of the
    // catalogue, each word as the package wrote it, never one within that sentence (D160). The
    // variant is known when the engine is ready, a move of the state this pane follows.
    const words = pg.snapshot.variant?.lacks ?? [];
    if (words.length > 0 && triggers.includes("run") && language) {
      setText(lead, t("variantLacks", { name: language.name }));
      lacked.set(words);
      if (!lacking.parentNode) root.insertBefore(lacking, slot);
    } else lacking.remove();
    if (running)
      clock ??= setInterval(() => {
        say();
        options.redrawn?.();
      }, 1000);
    else {
      clearInterval(clock);
      clock = undefined;
    }
    // An output that follows the code is produced again by itself while the engine is there.
    const changes = triggers.includes("change") && pg.live !== "none";
    const follows = due || (running && itself) || (changes && pg.state.engine === "ready");
    old = stale && its.length > 0 && !follows;
    const copied = slotted && !ran.has(output);
    earlier = none ? copied : before === true && its.length > 0;
    if (before) renew ||= !itself;
    else if (renew) {
      renew = false;
      round++;
    }
    // A bare pane that the last run left empty has no place for the line: a run would move what follows.
    const place = running && !(empty && options.chrome === "none");
    if (its.length > 0 || copied || place) {
      say();
      if (!line.node.parentNode) root.insertBefore(line.node, slot);
    } else line.node.remove();
    // What the last run left empty stays so while the next one runs: nothing moves at a press.
    empty = its.length === 0 && (running ? empty : !idle && !message);
    const waits =
      none && (!slotted || ran.has(output)) && idle && triggers.includes("run") && !changes;
    if (waits || empty) {
      setText(placeholder, t(empty ? "nothingToShow" : decl?.tests ? "pressCheck" : "pressRun"));
      // Not for a live region to say: it is what is missing, not what came.
      set(placeholder, "aria-live", empty ? "off" : undefined);
      if (!placeholder.parentNode) root.insertBefore(placeholder, itemsStart);
    } else placeholder.remove();
    drawItems(root, pg, () => items.set(its));
    showItems();
    time?.draw(root);
    scrolling.look();
  }

  update();
  return {
    root,
    nodes: [root],
    get empty() {
      return empty;
    },
    update,
    destroy() {
      destroyed = true;
      clearInterval(clock);
      scrolling.stop();
      release();
      items.destroy();
      regions.destroy();
    },
  };
}
