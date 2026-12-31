// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Regions (docs/plan.md D140): the parts of a playground's view that only some pages draw, one
 * row each of `REGIONS`. A row says where its region goes, when it shows (a pick of the snapshot)
 * and how its chunk loads; the chunk loads the first time the region shows. A row whose region the
 * page's markup announces (`holds`) keeps its place from the view's first paint, and its chunk loads then
 * (D106). The views run one loop over the rows of their places (`createRegions`); nothing else imports a
 * region's module. One whose chunk did not come is asked for again as what the playground itself misses is
 * (D247).
 *
 * A region's view has an item view's contract (D126): `view(host, ctx)` draws into `host`, an
 * element whose inside it owns, and returns `{ update(value), destroy() }`. Its `ctx` is an item
 * view's (`ViewContext`): the words, the package's id, the package index, a press of a control
 * with the reader's event, and a feature's API. No model, no connection, no setting.
 */
import { loadControl, pressControl } from "../core/controls/index.ts";
import type { PlaygroundModel, PlaygroundSnapshot } from "../core/facade.ts";
import type { MessageKey, Translator } from "../core/i18n.ts";
import type { FeatureApis } from "../core/model/feature.ts";
import { type AskAgain, notCome } from "../core/not-come.ts";
import type { Asking, InputValues, SessionState } from "../core/model/types.ts";
import { askedBy } from "../core/runs.ts";
import { tellReader } from "../core/said.ts";
import { share } from "../core/store.ts";
import { type PackageIndex, wentOn } from "../kernel/index.ts";
import type { SiblingFile } from "../data/notes.ts";
import { hasFields, type OutputDecl } from "../protocol/index.ts";
import type { DrawnControl } from "./controls.ts";
import { h, set } from "./dom.ts";
import { drawnByView, foldedCode } from "./slices.ts";
import { askFocus, keepFocus, shownWith } from "./focus.ts";

/**
 * Where a region goes: at the end of the toolbar, above the code, below the code, at the start of
 * an output's pane, below the output.
 */
export type RegionPlace =
  | "toolbar-end"
  | "above-code"
  | "below-code"
  | "output-start"
  | "below-output";

/** What the place knows that the snapshot does not: the output it shows, and the page's element. */
export interface RegionAt {
  readonly output?: string | undefined;
  /** Which outputs are shown here is not known before the package is: their place is held (D80). */
  readonly awaited?: boolean | undefined;
  /** The element whose light DOM holds what the page wrote with its code; none in an output's pane. */
  readonly page?: Element | undefined;
  /** Where a question for the reader would be asked here (D174). */
  readonly asks?: AskPlace | undefined;
  /** The page's `toolbar` says where Hint and Solution stand: no row of them (D172). */
  readonly placesHelp?: boolean | undefined;
  /** The controls are unavailable, as a disabled form control's are (D118). */
  readonly disabled?: boolean | undefined;
}

/** What only one place on the page asks (D174): whether to send the code, and a program's line. */
export type Question = RemoteQuestion | Asking;

/** A place that may ask the reader something: a playground's own view, or a `<paidia-output>`. */
export interface AskPlace {
  readonly pg: PlaygroundModel;
  /** The element the reader sees there; undefined while it shows no output. */
  shown(): Element | undefined;
  /** Draws its questions again. */
  draw(): void;
}

/**
 * Whether a question is this place's to ask (D174). A playground's own view asks unless a
 * `<paidia-output>` is on the page, whose chunk (`asks.ts`) says which of them does.
 */
export const asker = { asks: (_question: Question, _place: AskPlace | undefined) => true };

/** What a region's view reads of where it is drawn. Read at each `update`, never kept: they change. */
export interface ViewContext {
  readonly packages: PackageIndex;
  /** The id of the package. */
  readonly language: string | undefined;
  /** The words of the view's language now. */
  readonly translator: Translator;
  /**
   * Presses a control of `@paidia/core/controls` (`run`), or starts the workers (`activate`), with the
   * reader's event, which is the press's `by` (D115).
   */
  press(control: string, event: Event): void;
  /**
   * Whether the reader typed or pressed anything since the press that a question is about, or has the focus outside
   * the playground that `place` is in (D158): the question then takes no focus.
   */
  wentOn(place: Element): boolean;
  /** Gives the focus to the button that answers a question: a key presses it once the reader had time to read (`focus.ts`). */
  askFocus(button: HTMLElement): void;
  /** Draws a control that is loaded, as the toolbar draws its own; none in an output's pane. */
  readonly draw?: ((control: string) => DrawnControl) | undefined;
  /**
   * The same object wherever this playground is shown: what a view keeps by it (a `WeakMap`)
   * outlives its place. It is empty, and leads to nothing.
   */
  readonly key: object;
  /** `what` did not load: `ask` is called at the reader's next turn, or once the browser is online (D247). */
  notCome(ask: AskAgain, what: string, error: unknown): void;
  /** Moves the focus to the code. */
  focusCode(): void;
  /** Has the playground's live region say `key` (`core/said.ts`). */
  tell(key: MessageKey): void;
  /** Draws in `root` outside an `update`: what the drawing takes the focus from gives it on (`focus.ts`). */
  keepFocus(root: Element, draw: () => void): void;
  /** A feature's API (D117). */
  feature<N extends keyof FeatureApis>(name: N): Promise<FeatureApis[N]>;
}

/**
 * A region's view, made the first time its region shows. `update` gets what the row's `when`
 * gives, `undefined` when the region shows nothing now: the view keeps what it learnt (the
 * presses its question saw) for as long as its place lives.
 */
export type RegionView<T> = (
  host: HTMLElement,
  ctx: ViewContext,
) => { update(value: T | undefined): void; destroy(): void };

export interface RegionRow<T> {
  readonly name: string;
  readonly place: RegionPlace;
  /** What the region draws now, or `undefined`: nothing, and its chunk is not fetched. */
  readonly when: (s: PlaygroundSnapshot, at: RegionAt) => T | undefined;
  /** What a region that shows `last` goes on to show once `when` gives nothing; absent, it goes. */
  stays?(s: PlaygroundSnapshot, at: RegionAt, last: T): T | undefined;
  readonly load: () => Promise<RegionView<T>>;
  /**
   * The region will show, as the page's markup says before the snapshot can (D106): while `when`
   * gives nothing yet and `holds` is true, the place keeps the region's host, empty and marked
   * `data-held`, and the base sheet gives it the view's size. Once `when` gives a value it stays
   * held until the view is there, also where the first drawing has that value (D182); once both give
   * nothing, it goes. The chunk loads as soon as the place is held.
   */
  readonly holds?: (s: PlaygroundSnapshot, at: RegionAt) => boolean;
  /**
   * The part of the view's own element. A held place has it until the view is there, so a site that
   * places or hides the region by it does so from the first paint.
   */
  readonly part?: string;
}

/** The fields of an output that asks the reader for input up front (D91). */
export interface InputFields {
  readonly decl: OutputDecl;
  readonly values: InputValues;
  /** Another output of the package takes input too: the fields are named after theirs. */
  readonly several: boolean;
  /** This browser runs a variant that cannot pause a program to ask for input (D94, D97). */
  readonly cannotPause: boolean;
}

/** A program's line (D97), and the title of the output that asks, where the package has more than one. */
export interface AskedLine {
  readonly asking: Asking;
  readonly title: string | undefined;
  /** When the run that asks began: the line stays until that run is over. */
  readonly since: number | undefined;
  /** The program waits for a line now; else `asking` is its last request, which was answered. */
  readonly waits: boolean;
}

/** The consent question for the site's remote (D93, D125), once a press was held back or a check is offered. */
export interface RemoteQuestion {
  readonly host: string;
  /** It asks whether the code may be checked there, not whether to run it. */
  readonly check: boolean;
  /** How many presses the remote held back. */
  readonly asks: number;
}

/** An exercise's help (D172): its two controls, and what the reader opened. */
export interface ExerciseHelp {
  /** The row of Hint and Solution, by what the two read; none where the page's toolbar names one. */
  readonly controls?:
    | {
        readonly left: number;
        /** The solution is open; none where the page wrote no solution. */
        readonly pressed: boolean | undefined;
        readonly disabled: boolean;
      }
    | undefined;
  readonly hints: readonly string[];
  /**
   * The solution while it is open, with the code it is compared to. `usable`: the code may change.
   * `used`: the solution is the code, and what it replaced can be put back.
   */
  readonly solution?:
    | {
        readonly text: string;
        readonly code: string;
        readonly usable: boolean;
        readonly used: boolean;
      }
    | undefined;
}

/** The two buttons of the question which of two versions to keep (D246); its words are the view's own. */
export interface TwoVersions {
  readonly disabled: boolean;
}

const twoVersions: RegionRow<TwoVersions> = {
  name: "two-versions",
  place: "below-code",
  when: (s, at) =>
    s.state.notKept === "conflict" ? { disabled: at.disabled === true } : undefined,
  load: () => import("./two-versions.ts").then((m) => m.view),
};

const files: RegionRow<readonly Readonly<SiblingFile>[]> = {
  name: "files",
  place: "above-code",
  when: (s) => {
    return drawnByView(s) && s.files?.length ? s.files : undefined;
  },
  // The page wrote files with its code (the element reads them while `notes` is on), and the
  // feature has not read them yet: their row comes. The static view holds it the same way.
  holds: (s, at) =>
    drawnByView(s) &&
    s.files === undefined &&
    (at.page?.getAttribute("notes") ?? "false") !== "false" &&
    at.page?.querySelector(":scope > template[data-file]") !== null,
  part: "files",
  load: () => import("./files-region.ts").then((m) => m.view),
};

/** What the line above the code says and unfolds on `plain` and `none` (D242). */
export interface HiddenCode {
  /** The setup, then the prelude if it is not shown, a line break between. */
  readonly text: string;
  /** There is a setup in it: the line says that hidden code runs first. */
  readonly setup: boolean;
}

const hiddenCode: RegionRow<HiddenCode> = {
  name: "hidden-code",
  place: "above-code",
  when(s) {
    const { setup, prelude } = foldedCode(s);
    const parts = [setup, prelude].filter((text) => text !== undefined);
    return drawnByView(s) && parts.length > 0
      ? {
          text: parts.map((text) => text.replace(/\n$/, "")).join("\n"),
          setup: setup !== undefined,
        }
      : undefined;
  },
  // Its place is there with the first drawing, as the static view keeps it, until its view is loaded.
  holds: () => false,
  load: () => import("./hidden-region.ts").then((m) => m.view),
};

/** Whether the page wrote a text: not an empty one, and not something else that a script set. */
const written = (text: unknown): boolean => typeof text === "string" && text.trim() !== "";

/** The view of an exercise's help, and its two controls, which it draws: the row comes whole. */
const HINTS = {
  load: () => import("./hints-region.ts"),
  controls: () => Promise.all([loadControl("hint"), loadControl("solution")]),
};

const hints: RegionRow<ExerciseHelp> = {
  name: "hints",
  place: "below-code",
  when(s, at) {
    if (!s.hints) return undefined;
    const { shown, left, solution } = s.hints;
    if (at.placesHelp && shown.length === 0 && !solution?.shown) return undefined;
    return {
      controls: at.placesHelp
        ? undefined
        : { left, pressed: solution?.shown, disabled: at.disabled === true },
      hints: shown,
      solution: solution?.shown
        ? { text: solution.text, code: s.code, usable: !s.readOnly, used: solution.used }
        : undefined,
    };
  },
  // The page wrote hints or a solution, in its templates or by a script, and the feature has not
  // read them yet: the row of their controls comes. The static view holds it the same way.
  holds(s, at) {
    if (s.hints || at.placesHelp || !at.page) return false;
    const page = at.page as { hints?: readonly unknown[]; solution?: unknown };
    return written(page.solution) || page.hints?.some(written) === true;
  },
  part: "hints",
  load: () => Promise.all([HINTS.load(), HINTS.controls()]).then(([m]) => m.view),
};

const inputFields: RegionRow<InputFields> = {
  name: "input-fields",
  place: "below-code",
  when(s, at) {
    const values = at.output === undefined ? undefined : s.input[at.output];
    const outputs = s.language?.outputs ?? [];
    const decl = outputs.find((o) => o.id === at.output);
    if (!values || !decl) return undefined;
    return {
      decl,
      values,
      several: outputs.filter(hasFields).length > 1,
      cannotPause: s.degraded.includes("input"),
    };
  },
  // The page asks for fields, and the package that says whether the output has some is not in yet, or the
  // feature that has their values. How high they will be only the site can say (`--pg-input-min-height`).
  holds(s, at) {
    if (!(at.page as { inputs?: unknown } | undefined)?.inputs) return false;
    const decl = s.language?.outputs.find((o) => o.id === at.output);
    return decl ? hasFields(decl) : at.awaited === true;
  },
  part: "input",
  load: () => import("./input-fields.ts").then((m) => m.view),
};

const remoteNotice: RegionRow<RemoteQuestion> = {
  name: "remote-notice",
  place: "output-start",
  when(s, at) {
    const remote = s.state.remote;
    if (remote?.status !== "consent" || remote.declined) return undefined;
    if (!remote.check && !remote.asks) return undefined;
    const question = { host: remote.host, check: remote.check === true, asks: remote.asks ?? 0 };
    return asker.asks(question, at.asks) ? question : undefined;
  },
  load: () => import("./remote-notice.ts").then((m) => m.view),
};

const inputLine: RegionRow<AskedLine> = {
  name: "input-line",
  place: "below-output",
  // A running program asks the reader for a line, and no listener of `playground-ask` cancelled it (D97).
  when(s, at) {
    const { asking } = s;
    if (!asking?.line || !asker.asks(asking, at.asks)) return undefined;
    const outputs = s.language?.outputs ?? [];
    const title = outputs.find((o) => o.id === asking.output)?.title;
    const since = s.progress[asking.output]?.since;
    return { asking, title: outputs.length > 1 ? title : undefined, since, waits: true };
  },
  // Between two requests the reader's field stays, and what they type waits, as in a terminal. A
  // listener that takes the next request draws its own.
  stays(s, at, last) {
    const { asking, since } = last;
    const runs = since !== undefined && s.progress[asking.output]?.since === since;
    return runs && !s.asking && asker.asks(asking, at.asks) ? { ...last, waits: false } : undefined;
  },
  load: () => import("./input-line.ts").then((m) => m.view),
};

const sessionChip: RegionRow<SessionState> = {
  name: "session-chip",
  place: "toolbar-end",
  // The playground is in a session (D98). The base sheet holds the chip's place from the first
  // paint on the element's `session` attribute: the host adds no box.
  when: (s) => s.session,
  load: () => import("./session-chip.ts").then((m) => m.view),
};

export const REGIONS = [
  files,
  hiddenCode,
  twoVersions,
  hints,
  inputFields,
  inputLine,
  remoteNotice,
  sessionChip,
] as const;

/** `ViewContext.key` of each playground. */
const keys = new WeakMap<PlaygroundModel, object>();

/** The context of a region of `pg`, speaking with `translator`; `draw`: see `ViewContext`. */
export function regionContext(
  pg: PlaygroundModel,
  translator: () => Translator,
  draw?: (control: string) => DrawnControl,
): ViewContext {
  const key = keys.get(pg) ?? {};
  keys.set(pg, key);
  return {
    get packages() {
      return pg.packages;
    },
    get language() {
      return pg.language?.id;
    },
    get translator() {
      return translator();
    },
    press(control, event) {
      // The question's Send does what the press that was held back was for (D174); a later one that was not is no part of it.
      const asked = askedBy.get(pg);
      const again = asked?.held && (control === "run" || control === "activate") && asked.again;
      if (again) void again(event).catch(() => {});
      // An act and no control (D191): the question whether to check the code there, which no press raised.
      else if (control === "activate") void pg.activate({ by: event }).catch(() => {});
      else void pressControl(pg, control, event);
    },
    wentOn: (place) => wentOn(askedBy.get(pg)?.by, (focus) => shownWith(place, focus)),
    askFocus: (button) => askFocus(button, pg),
    draw,
    key,
    notCome: (ask, what, error) => notCome(pg, ask, what, error),
    focusCode: () => pg.focus(),
    tell: (key) => tellReader(pg, key),
    keepFocus: (root, draw) => keepFocus(root, pg, draw),
    feature: (name) => pg.feature(name),
  };
}

/** What `pick` gives for a row whose place is held: nothing to draw yet. */
const HELD: unique symbol = Symbol("held");

/** The regions of some places: what their rows give now, and their hosts drawn from it. */
export interface Regions {
  /** What each row's `when` gives: the slice the place watches. Nothing without `at`. */
  pick(s: PlaygroundSnapshot, at: RegionAt | undefined): readonly unknown[];
  /** Draws each region from what `pick` gave; the first value of one loads its chunk. */
  draw(values: readonly unknown[]): void;
  /** The hosts that show now, in the order of the rows. */
  hosts(place: RegionPlace): readonly HTMLElement[];
  destroy(): void;
}

/**
 * The loop over the rows of `places` (`REGIONS`, or the rows a test gives). `placed` is told when
 * a host comes or goes, so the place puts `hosts()` where they go.
 */
export function createRegions(
  places: readonly RegionPlace[],
  ctx: ViewContext,
  placed: () => void,
  table: readonly RegionRow<unknown>[] = REGIONS,
): Regions {
  const rows = table.filter((row) => places.includes(row.place));
  interface Drawn {
    readonly host: HTMLElement;
    value: unknown;
    /** The place is kept for the view (`holds`), until it is there or nothing shows. */
    held: boolean;
    /** The words the view last drew with: in others it draws the same value again. */
    words?: Translator;
    view?: ReturnType<RegionView<unknown>>;
    loading?: boolean;
    /** The chunk on its way or there, asked for as soon as the place is held; none after it did not come. */
    chunk?: Promise<RegionView<unknown>> | undefined;
  }
  const drawn = new Map<RegionRow<unknown>, Drawn>();
  let destroyed = false;
  /** Nothing was drawn yet: a value there now was not awaited, and its place is held too. */
  let first = true;

  /** Shown: its view with a value, or its place held. */
  const shown = (d: Drawn): boolean => (d.view ? d.value !== undefined : d.held);
  /** Marks the host held or not. */
  const hold = (row: RegionRow<unknown>, d: Drawn, held: boolean): void => {
    if (d.held === held) return;
    d.held = held;
    set(d.host, "data-held", held);
    set(d.host, "part", held ? row.part : undefined);
  };

  /** The chunk of a region, asked for once unless it does not come. */
  const chunk = (row: RegionRow<unknown>, d: Drawn): Promise<RegionView<unknown>> => {
    d.chunk ??= row.load().catch((error) => {
      d.chunk = undefined;
      throw error;
    });
    return d.chunk;
  };

  /** Loads the view of a region that shows; one that does not come is asked for again while it still shows. */
  const load = async (row: RegionRow<unknown>, at: Drawn): Promise<void> => {
    if (destroyed || at.view || at.loading || at.value === undefined) return;
    at.loading = true;
    let view: RegionView<unknown>;
    try {
      view = await chunk(row, at);
    } catch (error) {
      at.loading = false;
      if (!destroyed) ctx.notCome(() => load(row, at), `the region "${row.name}"`, error);
      return;
    }
    at.loading = false;
    if (destroyed) return;
    hold(row, at, false);
    at.words = ctx.translator;
    at.view = view(at.host, ctx);
    at.view.update(at.value);
    placed();
  };

  return {
    pick: (s, at) =>
      rows.map((row) => {
        if (!at) return undefined;
        const last = drawn.get(row)?.value;
        const value = row.when(s, at) ?? (last === undefined ? last : row.stays?.(s, at, last));
        return value === undefined && row.holds?.(s, at) ? HELD : value;
      }),
    draw(values) {
      let moved = false;
      rows.forEach((row, index) => {
        const given = values[index];
        let d = drawn.get(row);
        if (!d) {
          if (given === undefined) return;
          d = {
            host: h("div", { class: "pg-region", "data-region": row.name }),
            value: undefined,
            held: false,
          };
          drawn.set(row, d);
        }
        const value = given === HELD ? undefined : given;
        const before = shown(d);
        // Held while the page says so, and from then on until the view is there.
        const kept = d.held || (first && row.holds !== undefined);
        hold(row, d, !d.view && (given === HELD || (value !== undefined && kept)));
        // One that does not come is asked for again, and told of, once the region shows.
        if (given === HELD && !d.view) chunk(row, d).catch(() => {});
        const was = d.value;
        const next = share(was, value, true);
        const said = next === undefined || d.words === ctx.translator;
        if (next === was && (d.loading || (d.view && said))) {
          moved ||= before !== shown(d);
          return;
        }
        d.value = next;
        moved ||= before !== shown(d);
        d.words = ctx.translator;
        if (d.view) d.view.update(next);
        else void load(row, d);
      });
      first = false;
      if (moved) placed();
    },
    // A region shows once its view is there; a held one before.
    hosts: (place) =>
      rows
        .filter((row) => row.place === place)
        .flatMap((row) => {
          const d = drawn.get(row);
          return d && shown(d) ? [d.host] : [];
        }),
    destroy() {
      destroyed = true;
      for (const d of drawn.values()) {
        d.view?.destroy();
        d.host.remove();
      }
      drawn.clear();
    },
  };
}
