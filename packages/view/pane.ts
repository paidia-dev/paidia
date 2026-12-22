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
 * engine is ready and it is empty or stale. A `run` output shows "Press Run" until Run fills it.
 * Stale items stay, marked, until replaced. A failure is words in the pane. The page's own copy of
 * the output (`<div slot="output-<id>">`, what a build writes beside the code, D86) shows in the
 * empty pane, so what a reader saw before the element mounted stays until items replace it, and the
 * views those items need have loaded: nothing moves. An output that ran in the page shows its copy
 * no more (D168).
 */
import { failureText } from "../core/controls/index.ts";
import type { Translator } from "../core/i18n.ts";
import type { Playground } from "../core/facade.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import type { Item } from "../protocol/index.ts";
import { h, keyedList, set, setText } from "./dom.ts";
import { createItemEntry, type ItemEnv } from "./item.ts";
import { type Linker, linkerFor } from "./linker.ts";
import { createRegions, regionContext } from "./regions.ts";

export interface PaneOptions {
  pg: Playground;
  output: string;
  translator(): Translator;
  role?: string;
  id?: string;
  labelledBy?: string;
  /** Draw the regions of the pane's start: the consent question, when a press of Run was held back (D93). */
  notice?: boolean;
  chrome?: "full" | "none";
  /** The element that holds the pane: a view the site wrote gets its host in its light DOM (D124). */
  owner?: HTMLElement;
}

export interface Pane {
  /** The pane's element. */
  readonly root: HTMLElement;
  /** The pane's nodes, in order. */
  readonly nodes: readonly Node[];
  update(): void;
  destroy(): void;
}

/** The outputs that ran in the page, by playground: a pane is made anew each time its tab is selected. */
const ranIn = new WeakMap<Playground, Set<string>>();

export function createPane(options: PaneOptions): Pane {
  const { pg, output } = options;
  const ran = ranIn.get(pg) ?? new Set<string>();
  ranIn.set(pg, ran);
  const release = pg.shown(output);
  const linker: Linker = linkerFor(pg, () => pg.output(output).firstLine);
  let destroyed = false;

  const srRunning = h("span", { class: "pg-sr" });
  const status = h("p", { part: "status" });
  const slot = h("slot", { name: `output-${output}` });
  const degraded = h("p", { class: "pg-note-line", part: "degraded" });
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
    slotted = slot.assignedNodes().length > 0;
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
  /** The snapshot the pane draws: kept, so what a view counts over its items is counted once. */
  let drawn: OutputSnapshot | undefined;
  // An old output stays foreign after the site gave the playground other code (D115).
  const foreign = () => pg.foreign || drawn?.foreign === true;
  const env: ItemEnv = {
    catalog: () => pg.catalog,
    language: () => pg.language?.id,
    foreign,
    translator: options.translator,
    linker: () => linker,
    live: (item) => pg.isLive(output) && !!item.id,
    act: (item, action, args, event) =>
      void pg.act(output, item.id ?? "", action, args, { by: event ?? "host" }).catch(() => {}),
    siteOwner: () => (foreign() ? undefined : options.owner),
    output: () => output,
    items: () => drawn?.items ?? [],
    playground: () => pg,
    viewDrawn: () => showItems(),
  };
  const items = keyedList<Item>(
    root,
    null,
    (item, index) => item.id ?? `#${index}`,
    (item) => createItemEntry(env, item),
  );
  root.append(slot, itemsStart);

  // The regions of the pane's start, before everything else in it.
  const regions = createRegions(
    options.notice ? ["output-start"] : [],
    regionContext(pg, options.translator),
    () => placeRegions(),
  );
  let placed: readonly HTMLElement[] = [];
  function placeRegions(): void {
    const hosts = regions.hosts("output-start");
    for (const host of placed) if (!hosts.includes(host)) host.remove();
    let at = root.firstChild;
    for (const host of hosts) {
      if (at !== host) root.insertBefore(host, at);
      at = host.nextSibling;
    }
    placed = hosts;
  }

  /** Shows the items, or, before a run, the page's copy: in an empty pane, and until the items can be drawn whole. */
  function showItems(): void {
    const { items: list, status } = pg.output(output);
    const running = status === "running";
    const empty = list.length === 0 && !running;
    if (ran.has(output) || (!empty && !root.querySelector("[data-pg-waits]"))) replaced = true;
    const held = slotted && !empty && !replaced;
    slot.hidden = empty ? ran.has(output) : !held;
    for (let node = itemsStart.nextSibling; node; node = node.nextSibling)
      set(node as HTMLElement, "hidden", held);
  }

  function update(): void {
    if (destroyed) return;
    const t = options.translator();
    const snapshot: OutputSnapshot = pg.output(output);
    drawn = snapshot;
    const decl = pg.outputs.find((o) => o.id === output);
    const running = snapshot.status === "running";
    const stale = pg.state.stale.includes(output);
    const empty = snapshot.items.length === 0 && !running;
    const triggers = decl?.triggers ?? [];
    // Seen running, or run while no pane showed it.
    if (running || (empty ? snapshot.status !== "idle" : pg.isLive(output))) ran.add(output);
    regions.draw(regions.pick(pg.snapshot, { output }));
    set(
      root,
      "class",
      `pg-output${stale ? " pg-stale" : ""}${options.chrome === "none" ? " pg-bare" : ""}`,
    );
    set(root, "data-status", snapshot.status);
    setText(srRunning, running ? t("srRunning") : "");
    srRunning.hidden = !running;
    if (!running) srRunning.remove();
    else if (!srRunning.parentNode) root.insertBefore(srRunning, status.parentNode ? status : slot);
    const message = failureText(snapshot, t);
    if (message) {
      set(status, "class", `pg-status pg-status-${snapshot.status}`);
      setText(status, message);
      if (!status.parentNode) root.insertBefore(status, slot);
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
    const showPlaceholder =
      empty &&
      (!slotted || ran.has(output)) &&
      snapshot.status === "idle" &&
      triggers.includes("run") &&
      !triggers.includes("change");
    if (showPlaceholder) {
      setText(placeholder, t("pressRun"));
      if (!placeholder.parentNode) root.insertBefore(placeholder, itemsStart);
    } else placeholder.remove();
    items.set(snapshot.items);
    showItems();
  }

  update();
  return {
    root,
    nodes: [root],
    update,
    destroy() {
      destroyed = true;
      release();
      items.destroy();
      regions.destroy();
    },
  };
}
