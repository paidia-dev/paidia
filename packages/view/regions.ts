// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Regions (docs/plan.md D140): the parts of a playground's view that only some pages draw, one
 * row each of `REGIONS`. A row says where its region goes, when it shows (a pick of the snapshot)
 * and how its chunk loads; the chunk loads the first time the region shows. The views run one
 * loop over the rows of their places (`createRegions`); nothing else imports a region's module.
 *
 * A region's view has an item view's contract (D126): `view(host, ctx)` draws into `host`, an
 * element whose inside it owns, and returns `{ update(value), destroy() }`. Its `ctx` is an item
 * view's (`ViewContext`): the words, the package's id, the catalogue, a press of a control with the
 * reader's event, and a feature's API. No model, no connection, no setting.
 */
import { pressControl } from "../core/controls/index.ts";
import type { Playground, PlaygroundSnapshot } from "../core/facade.ts";
import type { Translator } from "../core/i18n.ts";
import type { FeatureApis } from "../core/model/feature.ts";
import type { Asking, InputValues, SessionState } from "../core/model/types.ts";
import { share } from "../core/store.ts";
import type { CatalogView } from "../kernel/index.ts";
import type { OutputDecl } from "../protocol/index.ts";
import { h, set } from "./dom.ts";

/**
 * Where a region goes: at the end of the toolbar, above or below the code, at the start of an
 * output's pane, below the output.
 */
export type RegionPlace =
  | "toolbar-end"
  | "above-code"
  | "below-code"
  | "output-start"
  | "below-output";

/** What the place knows that the snapshot does not: the output it shows. */
export interface RegionAt {
  readonly output: string | undefined;
}

/** What a region's view reads of where it is drawn. Read at each `update`, never kept: they change. */
export interface ViewContext {
  readonly catalog: CatalogView;
  /** The id of the package. */
  readonly language: string | undefined;
  /** The words of the view's language now. */
  readonly translator: Translator;
  /**
   * Presses a control of `paidia/controls` (`run`, `activate`) with the reader's event, which is
   * the press's `by` (D115).
   */
  press(control: string, event: Event): void;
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
  readonly load: () => Promise<RegionView<T>>;
  /**
   * A class of the base sheet that holds the region's place from its first value until its view
   * is there, for a region whose size is known before it draws: nothing after it moves when the
   * chunk arrives.
   */
  readonly reserve?: string;
}

/** The fields of an output that asks the reader for input up front (D91). */
export interface InputFields {
  readonly decl: OutputDecl;
  readonly values: InputValues;
  /** This browser runs a variant that cannot pause a program to ask for input (D94, D97). */
  readonly cannotPause: boolean;
}

/** The consent question for the site's remote (D93, D125), once a press was held back or a check is offered. */
export interface RemoteQuestion {
  readonly host: string;
  /** It asks whether the language server may check the code there, not whether to run it. */
  readonly check: boolean;
  /** How many presses the remote held back. */
  readonly asks: number;
}

const inputFields: RegionRow<InputFields> = {
  name: "input-fields",
  place: "below-code",
  when(s, at) {
    const values = at.output === undefined ? undefined : s.input[at.output];
    const decl = s.language?.outputs.find((o) => o.id === at.output);
    return values && decl ? { decl, values, cannotPause: s.degraded.includes("input") } : undefined;
  },
  load: () => import("./input-fields.ts").then((m) => m.view),
};

const remoteNotice: RegionRow<RemoteQuestion> = {
  name: "remote-notice",
  place: "output-start",
  when(s) {
    const remote = s.state.remote;
    if (remote?.status !== "consent" || !(remote.check || (remote.asks ?? 0) > 0)) return undefined;
    return { host: remote.host, check: remote.check === true, asks: remote.asks ?? 0 };
  },
  load: () => import("./remote-notice.ts").then((m) => m.view),
};

const inputLine: RegionRow<Asking> = {
  name: "input-line",
  place: "below-output",
  // A running program asks the reader for a line, and no listener of `playground-ask` cancelled it (D97).
  when: (s) => (s.asking?.line ? s.asking : undefined),
  load: () => import("./input-line.ts").then((m) => m.view),
};

const sessionChip: RegionRow<SessionState> = {
  name: "session-chip",
  place: "toolbar-end",
  // The playground is in a session (D98). The base sheet holds the chip's place from the first
  // paint on the element's `session` attribute: the host adds no box, so it reserves none.
  when: (s) => s.session,
  load: () => import("./session-chip.ts").then((m) => m.view),
};

export const REGIONS = [inputFields, inputLine, remoteNotice, sessionChip] as const;

/** The context of a region of `pg`, speaking with `translator`. */
export function regionContext(pg: Playground, translator: () => Translator): ViewContext {
  return {
    get catalog() {
      return pg.catalog;
    },
    get language() {
      return pg.language?.id;
    },
    get translator() {
      return translator();
    },
    press: (control, event) => void pressControl(pg, control, event),
    feature: (name) => pg.feature(name),
  };
}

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
    view?: ReturnType<RegionView<unknown>>;
    loading?: boolean;
  }
  const drawn = new Map<RegionRow<unknown>, Drawn>();
  let destroyed = false;

  const showing = (d: Drawn | undefined): boolean => d?.value !== undefined;

  return {
    pick: (s, at) => rows.map((row) => (at ? row.when(s, at) : undefined)),
    draw(values) {
      let moved = false;
      rows.forEach((row, index) => {
        const value = values[index];
        let d = drawn.get(row);
        if (!d) {
          if (value === undefined) return;
          d = { host: h("div", { class: "pg-region", "data-region": row.name }), value: undefined };
          drawn.set(row, d);
        }
        const was = d.value;
        const next = share(was, value, true);
        if (next === was && (d.view || d.loading)) return;
        moved ||= (was === undefined) !== (next === undefined);
        d.value = next;
        if (d.view) d.view.update(next);
        else if (next !== undefined && !d.loading) {
          const at = d;
          at.loading = true;
          if (row.reserve) set(at.host, "class", `pg-region ${row.reserve}`);
          row.load().then(
            (view) => {
              at.loading = false;
              if (destroyed) return;
              set(at.host, "class", "pg-region");
              at.view = view(at.host, ctx);
              at.view.update(at.value);
              placed();
            },
            () => {
              at.loading = false;
            },
          );
        }
      });
      if (moved) placed();
    },
    // A region shows once its view is there; one that reserves its place, from its first value.
    hosts: (place) =>
      rows
        .filter((row) => row.place === place)
        .flatMap((row) => {
          const d = drawn.get(row);
          return d && showing(d) && (d.view || row.reserve) ? [d.host] : [];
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
