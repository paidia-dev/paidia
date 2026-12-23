// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A pane of a part of an output, or of several outputs one below the other (docs/plan.md D174):
 * what `<paidia-output>` and a tab show for `run.figures`, for a group of the package and for a
 * list of names, and what those names stand for. A chunk of its own: a page whose packages have no
 * groups and that names whole outputs never loads it.
 *
 * One output's parts are the output's own pane (`pane.ts`), narrowed to their items. Several
 * outputs are a section each, with its title over that same pane. What more than one section says
 * is said once, above them: one press that fails is one failure. "Press Run" is there once too, and
 * a section with nothing yet takes no room.
 */
import type { PlaygroundModel } from "../core/facade.ts";
import type { Translator } from "../core/i18n.ts";
import { addDefaultSheet } from "../core/styles.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import {
  arrange,
  defaultTabs,
  nameOf,
  namesIn,
  type OutputTab,
  type Shown,
  type Titled,
  tabsOf,
  titlesOf,
} from "../protocol/parts.ts";
import css from "./arranged.css?raw";
import { h, keyedList, set, setText } from "./dom.ts";
import type { Side } from "./compare.ts";
import {
  createPane,
  hasRun,
  type Pane,
  paneLine,
  type PaneOptions,
  type Said,
  startRegions,
  timeLine,
  viewsWait,
} from "./pane.ts";
import type { PaneSubject } from "./pane-toolbar.ts";

/**
 * The tabs of a playground, in the package's order: those `wanted` that it declares, or with `all`
 * the ones it shows first. One that is no output's own has the outputs it shows.
 */
export function tabsFor(
  declared: Titled,
  wanted: "all" | readonly string[],
): (OutputTab & { outputs?: readonly string[] })[] {
  const names = wanted === "all" ? defaultTabs(declared) : wanted;
  return tabsOf(declared, names).map((tab) => ({
    ...tab,
    ...(declared.outputs.some((o) => o.id === tab.id)
      ? {}
      : { outputs: arrange(declared, [tab.id]).shown.map((one) => one.output) }),
  }));
}

/** A pane, and what the element or the tab that holds it says of it. */
export interface ArrangedPane extends Pane, PaneSubject {
  /** The status of all it shows, as one. */
  status(): OutputSnapshot["status"];
}

export interface ArrangedOptions extends Omit<PaneOptions, "output" | "name" | "items"> {
  /** The names the page gave, separated by spaces; none: what the package shows first. */
  readonly names: string;
}

/** The status of several outputs as one: what goes on, then what went wrong. */
const STATUSES = ["running", "failed", "timeout", "error", "cancelled", "ok", "idle"] as const;

/** What was already said of the page's names, once each. */
const warned = new Set<string>();
function warnOnce(text: string): void {
  if (warned.has(text)) return;
  warned.add(text);
  console.warn(`<paidia-output>: ${text}`);
}

/** What names stand for, and its name; what the package does not declare is told to the console. */
interface Named extends PaneSubject {
  readonly shown: readonly Shown[];
}

/** Reads `names` in `pg`'s package; none: what it shows first. */
function read(pg: PlaygroundModel, given: string, translator: () => Translator): Named {
  const declared = () => pg.language ?? { outputs: [] };
  const names = given || (defaultTabs(declared())[0] ?? "");
  const { shown, unknown } = arrange(declared(), namesIn(names));
  for (const name of unknown)
    warnOnce(
      `the package "${pg.language?.id}" has no output, part or group ${JSON.stringify(name)}, so nothing is shown for it`,
    );
  return {
    names,
    shown,
    outputs: shown.map((one) => one.output),
    title: () => translator().list(titlesOf(declared(), namesIn(names))),
  };
}

/** The two sides of a pane that compares (D90), and what it shows. */
export interface Sides {
  readonly shown: Side;
  readonly against: Side | "pinned";
  readonly subject: PaneSubject;
}

/**
 * What a pane compares: one output, or parts of one, with the same of the pinned result or with
 * what `compare` names. Undefined, and told to the console, where there is no one text on each side.
 */
export function sidesOf(
  { pg, names, translator }: Pick<ArrangedOptions, "pg" | "names" | "translator">,
  compare: string,
): Sides | undefined {
  const subject = read(pg, names, translator);
  const [shown, ...more] = subject.shown;
  const [against, ...others] =
    compare === "pinned" ? (["pinned"] as const) : read(pg, compare, translator).shown;
  if (shown && against && more.length === 0 && others.length === 0)
    return { shown, against, subject };
  warnOnce(
    `\`compare\` takes one output, or parts of one, on each side: ${JSON.stringify(subject.names)} and ${JSON.stringify(compare)} are shown without comparing`,
  );
  return undefined;
}

/** The pane of one output or of its parts, which says so when a run left it nothing. */
function narrowed(options: Omit<PaneOptions, "output" | "items">, one: Shown): Pane {
  const { translator } = options;
  const its = createPane({
    ...options,
    output: one.output,
    name: options.name ?? nameOf(one),
    items: one.items,
    timed: false,
  });
  const time = options.timed === false ? undefined : timeLine(options, [one.output]);
  set(its.root, "data-parts", one.parts?.map((part) => part.id).join(" "));
  // Not for a live region to say: it is what is missing, not what came.
  const hint = h("p", { class: "pg-placeholder", part: "placeholder", "aria-live": "off" });
  const say = () => {
    setText(hint, translator()("nothingToShow"));
    if (!its.empty) hint.remove();
    else if (!hint.parentNode) its.root.append(hint);
    time?.draw(its.root);
  };
  const update = () => {
    its.update();
    say();
  };
  // The page's own copy came or went: the pane drew itself again.
  its.root.addEventListener("slotchange", say);
  say();
  return {
    root: its.root,
    nodes: its.nodes,
    get empty() {
      return its.empty;
    },
    update,
    destroy: () => its.destroy(),
  };
}

let nextId = 0;

/** The outputs of `shown`, a section each. */
function sectioned(options: ArrangedOptions, shown: readonly Shown[]): Pane {
  const { pg, names, translator } = options;
  const slot = h("slot", { name: `output-${names}` });
  const head = h("div", { class: "pg-sections-head", "aria-live": "polite" });
  const root = h(
    "div",
    {
      class: options.chrome === "none" ? "pg-sections pg-bare" : "pg-sections",
      part: "sections",
      "data-output": names,
      id: options.id,
      role: options.role,
      "aria-labelledby": options.labelledBy,
    },
    head,
    slot,
  );
  const line = paneLine();
  const time = timeLine(
    options,
    shown.map((one) => one.output),
  );
  const regions = startRegions(root, options);
  /** The lines said once for all: copies, for a section draws its own again. */
  const lines = keyedList<HTMLElement>(
    head,
    null,
    (line) => `${line.className} ${line.textContent}`,
    (line) => {
      const node = line.cloneNode(true) as HTMLElement;
      node.hidden = false;
      return { node, update: () => {} };
    },
  );
  const sections = shown.map((one) => {
    const id = `pg-section-${++nextId}`;
    const title = h("div", { class: "pg-section-title", part: "section-title", id });
    const { chrome, owner } = options;
    const its = narrowed(
      {
        pg,
        translator,
        timed: false,
        redrawn: () => draw(),
        ...(chrome && { chrome }),
        ...(owner && { owner }),
      },
      one,
    );
    const node = h(
      "div",
      { class: "pg-section", part: "section", role: "group", "aria-labelledby": id },
      title,
      its.root,
    );
    root.append(node);
    return { node, title, its, one };
  });

  /** Whether a section's items took the place of the page's copy. */
  let replaced = false;

  /** From what each section holds: which of them show, and what is said for all. */
  function draw(): void {
    regions.draw();
    const status = (one: Shown) => pg.output(one.output).status;
    const parts = <T extends HTMLElement>(selector: string) =>
      sections.flatMap(({ its }) => [...its.root.querySelectorAll<T>(`:scope > ${selector}`)]);
    const said = parts(":is(.pg-sr, .pg-status, .pg-note-line)");
    const theirs = parts(".pg-dated");
    for (const its of theirs) its.hidden = true;
    const shared = said.filter(
      (line) =>
        line.className === "pg-sr" ||
        said.some((other) => other !== line && other.textContent === line.textContent),
    );
    for (const line of said) line.hidden = shared.includes(line);
    lines.set(shared);
    // Each output that waits for Run says so: the first is enough.
    const waits = parts(".pg-placeholder:not([aria-live])");
    waits.forEach((line, index) => {
      line.hidden = index > 0;
    });
    const showing = sections.map(({ its }) =>
      [...its.root.children].filter((child) =>
        child instanceof HTMLSlotElement
          ? !child.hidden && child.assignedNodes().length > 0
          : !(child as HTMLElement).hidden,
      ),
    );
    const idle = sections.every(({ one }) => status(one) === "idle");
    const nothing = idle && showing.flat().every((child) => child === waits[0]);
    // The page's own copy of the whole, as a pane shows its own (`pane.ts`, D86): until an output
    // runs, or the sections' items can be drawn.
    const ran = shown.some((one) => hasRun(pg, one.output));
    if (ran || (!nothing && !viewsWait(root))) replaced = true;
    const before = !ran && (nothing || !replaced);
    const copied = before && slot.assignedNodes().length > 0;
    slot.hidden = !before;
    // One line and one place for all, which the page's copy has too.
    if (copied || theirs.length > 0) {
      // What goes on is said before what may be out of date.
      const says = (part: Said["part"]) =>
        theirs.find((its) => its.getAttribute("part") === part && its.textContent !== "");
      const [part, its] = says("running")
        ? (["running", says("running")] as const)
        : (["outdated", says("outdated")] as const);
      line.draw(its && { part, words: its.textContent });
      if (!line.node.parentNode) root.insertBefore(line.node, slot);
    } else line.node.remove();
    sections.forEach(({ node, title, one }, index) => {
      node.hidden = copied || !(showing[index]?.length || status(one) === "running");
      setText(title, translator().list(titlesOf(pg.language ?? { outputs: [] }, [nameOf(one)])));
      // "Press Run" alone needs no title: nothing else is there to tell it from.
      title.hidden = nothing;
    });
    time.draw(root);
  }
  // The page's copy of a section or of the whole came or went.
  root.addEventListener("slotchange", draw);
  draw();
  return {
    root,
    nodes: [root],
    get empty() {
      return sections.every(({ its }) => its.empty);
    },
    update() {
      for (const { its } of sections) its.update();
      draw();
    },
    destroy() {
      root.removeEventListener("slotchange", draw);
      for (const { its } of sections) its.destroy();
      regions.destroy();
    },
  };
}

/** The pane of `names` in the loaded package: of what it declares of them. */
export function createArranged(options: ArrangedOptions): ArrangedPane {
  addDefaultSheet(css);
  const { pg, translator } = options;
  const { shown, ...subject } = read(pg, options.names, translator);
  const { names, outputs } = subject;
  const common = { ...options, name: names };
  const [first, ...more] = shown;
  const pane =
    first && more.length > 0
      ? sectioned({ ...options, names }, shown)
      : first?.parts
        ? narrowed(common, first)
        : createPane({ ...common, output: first?.output ?? names });
  return {
    ...subject,
    root: pane.root,
    nodes: pane.nodes,
    get empty() {
      return pane.empty;
    },
    update: () => pane.update(),
    destroy: () => pane.destroy(),
    status: () =>
      STATUSES.find((status) => outputs.some((id) => pg.output(id).status === status)) ?? "idle",
  };
}
