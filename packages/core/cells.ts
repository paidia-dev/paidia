/**
 * Cells that build on earlier cells (docs/plan.md D92). A playground with an
 * `id` is a **cell** in its page's `Cells`, one per root (the document, or a
 * shadow root; `cellsOf`); `dependsOn` names the cells whose documents come
 * before its own. `chainOf` finds them in dependency order; the document
 * itself is `composeChain` in `packages/data`.
 *
 * Nothing here runs anything: a dependency's code is part of the document of
 * the cell that builds on it, and runs only when that cell runs.
 */
import { dependencyOrder } from "../data/chain.ts";
import { PlaygroundError } from "../protocol/index.ts";
import type { Model } from "./facade.ts";
import { tell } from "./tell.ts";

/** What a cell shows of the cells it builds on. */
export interface Use {
  /** The dependency's `id`. */
  id: string;
  /** Its `label` (the accessible name of its editor), else its id. */
  label: string;
}

/** The part of a playground another cell reads (the model implements it). */
export interface Cell {
  readonly id: string | undefined;
  readonly label: string | undefined;
  /** The language package's id once loaded; undefined before. */
  readonly languageId: string | undefined;
  readonly setup: string | undefined;
  readonly prelude: string | undefined;
  readonly code: string;
  /** The cells (or the ids of cells) this one builds on, as declared. */
  readonly dependsOn: readonly (Cell | string)[];
  /** The session its runs share (its `session` option, D145); none without one. */
  readonly session: string | undefined;
  /** The model itself, whatever wraps it (a tracked proxy): the identity of a cell. */
  readonly [CELL]: Cell;
}

/** The key under which a model gives itself, past a proxy. */
export const CELL: unique symbol = Symbol("paidia.cell");

/** The cell that a model of the core is, past a proxy. */
export const cellOf = (model: Model): Cell => (model as Model & Cell)[CELL];

/** The cells of one root: ids to cells. */
export class Cells {
  readonly #byId = new Map<string, Cell>();
  readonly #listeners = new Set<() => void>();

  /** Makes `cell` the one called `id`; returns what removes it (only if it is still the one). */
  register(id: string, cell: Cell): () => void {
    this.#byId.set(id, cell[CELL]);
    this.#changed();
    return () => {
      if (this.#byId.get(id) !== cell[CELL]) return;
      this.#byId.delete(id);
      this.#changed();
    };
  }

  get(id: string): Cell | undefined {
    return this.#byId.get(id);
  }

  /** `listener` hears of every cell that comes or goes. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #changed(): void {
    tell(this.#listeners);
  }
}

const roots = new WeakMap<object, Cells>();
const page: Cells = new Cells();

/**
 * The cells of `root`: a `Document` or a `ShadowRoot` (the root a view's `for`
 * looks in). With none, or the page's document, the page's own.
 */
export function cellsOf(root?: object): Cells {
  if (root === undefined || (typeof Document !== "undefined" && root instanceof Document))
    return page;
  let cells = roots.get(root);
  if (!cells) {
    cells = new Cells();
    roots.set(root, cells);
  }
  return cells;
}

/**
 * The cells `cell` builds on, then `cell`: dependencies first, each once. A
 * name that no cell has, a cycle, or a dependency in another language is the
 * `error` (and the chain is `cell` alone).
 */
export function chainOf(cell: Cell, cells: Cells): { cells: Cell[]; error?: PlaygroundError } {
  const root = cell[CELL];
  const name = (c: Cell) => c.id ?? c.label ?? "this cell";
  const result = dependencyOrder<Cell>(
    root,
    (c) => c.dependsOn.map((d) => (typeof d === "string" ? (cells.get(d) ?? d) : d[CELL])),
    {
      languageOf: (c) => c.languageId,
      name,
    },
  );
  if ("failure" in result)
    return {
      cells: [root],
      error: new PlaygroundError(result.failure.code, result.failure.message),
    };
  return { cells: result.order };
}

/** The cells that `names` say, as links: those found, each once, in the order named. */
export function usesOf(names: Cell["dependsOn"], cells: Cells): Use[] {
  const found = new Map<Cell, Use>();
  for (const name of names) {
    const cell = typeof name === "string" ? cells.get(name) : name[CELL];
    if (!cell || found.has(cell)) continue;
    const id = cell.id ?? (typeof name === "string" ? name : "");
    found.set(cell, { id, label: cell.label || id });
  }
  return [...found.values()];
}
