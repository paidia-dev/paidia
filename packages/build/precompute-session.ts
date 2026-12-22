/**
 * The cells of a session, run when the site is built (docs/plan.md D176). The playgrounds of a page
 * that name one session (`session`, D98), of one scope and package, run in one environment of the
 * package's worker, in document order, as a reader who presses Run on each in turn runs them:
 *
 * - the ones before a marked one run too, marked or not, but only their outputs that keep the
 *   session: nothing else of a run is there for the next. The ones after the last marked one do not;
 * - a cell of the session that one builds on (`depends-on`, D92) has run there, first if it comes
 *   later in the page, so the run's own text leaves it out (the context role `document`, D145);
 * - at the first that fails the session ends, and `problem` hears which and why. What would come
 *   after it is left out: a result that rests on a run that failed is no result;
 * - Run on the page runs only what `depends-on` names first, so `problem` also hears of each marked
 *   cell that others ran before which it does not name, and what to add.
 *
 * Each session has a name of its own in the worker, which forgets it at the end, so no two of a
 * site meet. A result is kept by the cells it came from, all of them up to the last marked one: the
 * same notebook on two pages runs once, and a change of its first cell runs it again.
 *
 * `page.ts` reads the page, and `precompute.ts` writes the outputs into it.
 */
import type { PackageClient } from "../conformance/index.ts";
import { SESSION_NAME } from "../data/attributes.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { itemsToText } from "../protocol/items-text.ts";
import { type Item, keepsSession, METHODS, PlaygroundError } from "../protocol/index.ts";
import { type Entry, type Packages, PrecomputeError } from "./packages.ts";
import { asUsed, type Chain, type ElementParts, type PagePlayground, type Used } from "./page.ts";

/** A playground of a page that names a session, for `Precomputer.session`. */
export interface SessionCell {
  /** What a message calls it: `playground "b"`, or `playground #2`, the second of its page. */
  name: string;
  /** Its `id`, by which `depends-on` names it. */
  id?: string;
  /** Its language, as written; undefined only with `failure`. */
  language: string | undefined;
  parts: ElementParts;
  /**
   * What its `depends-on` names, in dependency order (D92): a cell of the same list by its index,
   * any other playground as `Precomputer.compute` takes it.
   */
  uses: readonly (number | Used)[];
  /** Why it cannot run (it cannot be read, what it builds on cannot be ordered): it fails when its turn comes. */
  failure?: string;
  /** Its outputs are wanted. The others run for the cells after them. */
  wanted: boolean;
}

/** What each cell of a session shows, by its index in the list; none for one that is left out. */
export type SessionOutputs = (readonly OutputSnapshot[] | undefined)[];

/** Computes the cells of one page that name the session `name`, in document order. */
type ComputeSession = (
  name: string,
  cells: readonly SessionCell[],
  problem: (message: string) => void,
) => Promise<SessionOutputs>;

/** How a playground's outputs that keep a session run in it. */
export interface InSession {
  /** The session, as the worker hears it. */
  session: string;
  /** What it builds on that has not run there: its run's text has these before its own. */
  left: readonly ElementParts[];
  /** Whether something it builds on has run there, and so is not in the run's text. */
  ran: boolean;
  /** Only the outputs that keep the session: nobody wants this playground's own. */
  only: boolean;
}

/** One playground's outputs, and why one that keeps the session it ran in failed. */
export interface Ran {
  outputs: OutputSnapshot[];
  failed?: string;
}

/** What the session's cells run through. */
export interface SessionHost {
  readonly packages: Packages;
  /** One playground's run on its package's workers. */
  run(
    pkg: PackageClient,
    parts: ElementParts,
    uses: readonly ElementParts[],
    inSession: InSession,
  ): Promise<Ran>;
  /** The outputs of a playground that shares nothing. */
  alone(
    language: string,
    parts: ElementParts,
    uses: readonly Used[],
  ): Promise<readonly OutputSnapshot[] | undefined>;
  warn(message: string): void;
}

/** One run of a session: a cell of the list, and whether its outputs are written. */
interface Run {
  cell: number;
  write: boolean;
}

/** What a session's runs gave: by cell, and the cell that ended it. */
interface Result {
  outputs: ReadonlyMap<number, readonly OutputSnapshot[]>;
  failed?: { cell: number; why: string };
}

/** An item of a list by an index of the same list. */
const at = <T>(list: readonly T[], index: number): T => list[index] as T;

const named = (cells: readonly { name: string }[]): string => cells.map((c) => c.name).join(", ");

/** Why a run ended with an error: the last line of what it shows, where most languages say it. */
export function errorOf(output: string, items: Item[]): string {
  const line = itemsToText(items).trimEnd().split("\n").at(-1)?.trim() ?? "";
  const said = line.length > 200 ? `${line.slice(0, 200)}…` : line;
  return `${output} ended with an error${said ? `: ${said}` : ""}`;
}

/** Why a run did not finish, with the output whose limit it passed. */
function reasonOf(error: unknown): string {
  const output = error instanceof PlaygroundError ? error.output : undefined;
  return `${output === undefined ? "" : `${output}: `}${error instanceof Error ? error.message : String(error)}`;
}

/** What `work` gives; an error of the page itself, which fails the build, names the playground. */
async function naming<T>(cell: SessionCell, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw error instanceof PrecomputeError
      ? new PrecomputeError(`${cell.name}: ${error.message}`)
      : error;
  }
}

/**
 * The runs of the cells `members` of a session, in order, up to the last one wanted: each in its
 * turn, after the members it builds on that have not run yet.
 */
function runsOf(cells: readonly SessionCell[], members: readonly number[]): Run[] {
  const last = members.findLast((i) => at(cells, i).wanted) ?? -1;
  const ran = new Set<number>();
  const runs: Run[] = [];
  for (const i of members) {
    if (i > last) break;
    const cell = at(cells, i);
    for (const used of cell.uses)
      if (typeof used === "number" && !ran.has(used) && members.includes(used)) {
        ran.add(used);
        runs.push({ cell: used, write: false });
      }
    ran.add(i);
    runs.push({ cell: i, write: cell.wanted });
  }
  return runs;
}

/**
 * What to add to `depends-on` so that a reader's Run runs what ran here; undefined for nothing. For
 * each playground whose outputs are written, the cells that ran before it and that it does not
 * reach: `depends-on` reaches through the cells it names, with what is added to theirs here, so the
 * written one before it and the others since are enough. A cell that reaches the playground itself
 * is left out: named, it would close a cycle, and nothing would run.
 */
function unnamed(
  cells: readonly SessionCell[],
  runs: readonly Run[],
  outputs: Result["outputs"],
): string | undefined {
  const names = cells.map(({ uses }) => uses.filter((used) => typeof used === "number"));
  const reach = (i: number, reached = new Set<number>()): Set<number> => {
    if (!reached.has(i)) {
      reached.add(i);
      for (const j of at(names, i)) reach(j, reached);
    }
    return reached;
  };
  const before = new Set<number>();
  const found: string[] = [];
  for (const { cell: i, write } of runs) {
    if (write && outputs.has(i)) {
      const reached = reach(i);
      const added: number[] = [];
      for (const j of [...before].reverse())
        if (!reached.has(j) && !reach(j).has(i)) {
          added.unshift(j);
          reach(j, reached);
        }
      at(names, i).push(...added);
      const others = added.map((j) => at(cells, j));
      if (others.length > 0)
        found.push(
          `${at(cells, i).name}: ${others.map((c) => c.id ?? `${c.name} (give it an id)`).join(", ")}`,
        );
    }
    before.add(i);
  }
  return found.length > 0 ? found.join("; ") : undefined;
}

/** Computes sessions, each once: by the package and all that ran in them. */
export class Sessions {
  readonly #host: SessionHost;
  readonly #done = new Map<string, Promise<Result>>();
  #opened = 0;

  constructor(host: SessionHost) {
    this.#host = host;
  }

  /** `ComputeSession`: the cells may be of several packages, each with an environment of its own. */
  async compute(
    name: string,
    cells: readonly SessionCell[],
    problem: (message: string) => void,
  ): Promise<SessionOutputs> {
    const { packages, warn } = this.#host;
    const shown: SessionOutputs = cells.map(() => undefined);
    // By package: an alias is its package, as the page counts the playgrounds of a session.
    const entries = await Promise.all(
      cells.map(({ language }) => (language === undefined ? undefined : packages.entry(language))),
    );
    const groups = new Map<string, Entry>();
    const missing = new Set<string>();
    for (const [i, { name: cell, language, failure, wanted }] of cells.entries()) {
      const entry = entries[i];
      if (entry) groups.set(entry.id, entry);
      else if (wanted && language !== undefined) missing.add(language);
      else if (wanted && !entries.some(Boolean)) problem(`${cell}: ${failure}`);
    }
    for (const language of missing) warn(`precompute: no package for ${language}`);
    for (const entry of groups.values()) {
      // A cell that names no language may be of any package: it ends every session it is in.
      const members = cells.flatMap((c, i) =>
        c.language === undefined || entries[i]?.id === entry.id ? [i] : [],
      );
      const wanted = members.filter((i) => at(cells, i).wanted);
      if (wanted.length === 0) continue;
      let pkg: PackageClient;
      try {
        pkg = await packages.start(entry);
      } catch (error) {
        warn(`precompute: ${entry.id}: ${String(error)}`);
        packages.drop(entry.id);
        continue;
      }
      if (!pkg.manifest.outputs.some((o) => o.triggers.includes("run") && keepsSession(o))) {
        problem(
          `session "${name}": no output of ${entry.id} that Run runs keeps a session, so each playground runs alone, here and on the page: ${named(wanted.map((i) => at(cells, i)))}`,
        );
        for (const i of wanted) {
          const cell = at(cells, i);
          const { language, parts, failure } = cell;
          if (failure !== undefined || language === undefined) problem(`${cell.name}: ${failure}`);
          else
            shown[i] = await naming(cell, () =>
              this.#host.alone(language, parts, usedBy(cells, cell)),
            );
        }
        continue;
      }
      const runs = runsOf(cells, members);
      const { outputs, failed } = await this.#once(entry, pkg, cells, runs);
      for (const [i, snapshots] of outputs) shown[i] = snapshots;
      const add = unnamed(cells, runs, outputs);
      if (add !== undefined)
        problem(
          `session "${name}": Run on the page runs only the cells that depends-on names, so a reader can get other results than the ones written here. Add all of these to depends-on: ${add}`,
        );
      if (!failed) continue;
      const left = wanted.filter((i) => !outputs.has(i)).map((i) => at(cells, i));
      problem(
        `${at(cells, failed.cell).name} failed in the session "${name}": ${failed.why}${left.length > 0 ? ` (left without outputs: ${named(left)})` : ""}`,
      );
    }
    return shown;
  }

  /** The session's runs, or what the same runs gave before. */
  #once(
    entry: Entry,
    pkg: PackageClient,
    cells: readonly SessionCell[],
    runs: readonly Run[],
  ): Promise<Result> {
    const key = JSON.stringify([
      entry.id,
      runs.map((run) => {
        const { parts, uses, failure } = at(cells, run.cell);
        return [run, parts, uses, failure];
      }),
    ]);
    let done = this.#done.get(key);
    if (!done) {
      done = this.#run(entry, pkg, cells, runs);
      this.#done.set(key, done);
    }
    return done;
  }

  async #run(
    entry: Entry,
    pkg: PackageClient,
    cells: readonly SessionCell[],
    runs: readonly Run[],
  ): Promise<Result> {
    const { packages } = this.#host;
    // The page's own names hold no colon (D145), and none of these ends in `:foreign`.
    const session = `build:${++this.#opened}`;
    // A restart between two runs ends the environment, and no run's error tells of it.
    const { restarts } = pkg;
    const outputs = new Map<number, readonly OutputSnapshot[]>();
    let spent = false;
    try {
      for (const { cell: i, write } of runs) {
        const cell = at(cells, i);
        const failed = (why: string): Result => ({ outputs, failed: { cell: i, why } });
        if (cell.failure !== undefined) return failed(cell.failure);
        const uses = usedBy(cells, cell);
        const other = await packages.stranger(
          entry,
          uses.map((u) => u.language),
        );
        if (other !== undefined)
          return failed(`a ${other} cell cannot be used by a ${cell.language} cell`);
        let ran: Ran;
        try {
          ran = await naming(cell, () =>
            this.#host.run(
              pkg,
              cell.parts,
              uses.map((u) => u.parts),
              {
                session,
                left: cell.uses.flatMap((u) => (typeof u === "number" ? [] : [u.parts])),
                ran: cell.uses.some((u) => typeof u === "number"),
                only: !write,
              },
            ),
          );
        } catch (error) {
          if (error instanceof PrecomputeError) throw error;
          // The workers are spent, and the environment with them.
          spent = true;
          packages.drop(entry.id);
          return failed(reasonOf(error));
        }
        // The environment ended in this run or before it: what the run shows is not the session's.
        const ended = pkg.restarts !== restarts;
        if (write && !ended) outputs.set(i, ran.outputs);
        const why = [
          ...(ran.failed === undefined ? [] : [ran.failed]),
          ...(ended ? ["the package's workers stopped and started again"] : []),
        ];
        if (why.length > 0) return failed(why.join("; "));
      }
      return { outputs };
    } finally {
      // The worker forgets the session.
      if (!spent) pkg.notify(METHODS.release, { refs: [], sessions: [session] });
    }
  }
}

/** What a cell builds on, in order, wherever it is on the page. */
const usedBy = (cells: readonly SessionCell[], cell: SessionCell): Used[] =>
  cell.uses.map((u) => {
    if (typeof u !== "number") return u;
    const { language = "", parts } = at(cells, u);
    return asUsed(language, parts);
  });

/** Whether a playground's outputs are to be written: it is marked and has none yet. */
export const isWanted = ({ attributes, template }: PagePlayground): boolean =>
  attributes.has("precompute") && template("outputs") === undefined;

/** The name of the session a playground runs in, if its attribute is one: the element drops another. */
export function sessionOf({ attributes }: PagePlayground): string | undefined {
  const name = attributes.get("session");
  return name !== undefined && SESSION_NAME.test(name) ? name : undefined;
}

/**
 * The outputs of the page's playgrounds that run in a session: each session with one whose outputs
 * are wanted is computed once, through `compute`. One that is left out has none.
 */
export async function pageSessions(
  page: readonly PagePlayground[],
  chainOf: (playground: PagePlayground) => Chain,
  compute: ComputeSession,
  problem: (message: string) => void,
): Promise<Map<PagePlayground, readonly OutputSnapshot[]>> {
  const shown = new Map<PagePlayground, readonly OutputSnapshot[]>();
  const sessions = new Map<string, { name: string; cells: PagePlayground[] }>();
  for (const playground of page) {
    const name = sessionOf(playground);
    if (name === undefined) {
      const given = playground.attributes.get("session");
      if (given && isWanted(playground))
        problem(
          `${playground.name}: ${JSON.stringify(given)} is no name of a session (letters, digits, ".", "_" and "-", at most 64, a letter or digit first): it runs without one`,
        );
      continue;
    }
    const key = [playground.tree, playground.attributes.get("scope") ?? "", name].join("\0");
    const session = sessions.get(key) ?? { name, cells: [] };
    sessions.set(key, session);
    session.cells.push(playground);
  }
  for (const { name, cells } of sessions.values()) {
    if (!cells.some(isWanted)) continue;
    const given = cells.map((cell): SessionCell => {
      const { id, language, parts } = cell;
      const chain = chainOf(cell);
      return {
        name: cell.name,
        ...(id === undefined ? {} : { id }),
        language,
        parts,
        wanted: isWanted(cell),
        ...("failure" in chain
          ? { uses: [], failure: chain.failure }
          : {
              uses: chain.uses.map((used, i) => {
                const index = cells.indexOf(at(chain.cells, i));
                return index < 0 ? used : index;
              }),
            }),
      };
    });
    const outputs = await compute(name, given, problem);
    for (const [i, cell] of cells.entries()) {
      const snapshots = outputs[i];
      if (snapshots && snapshots.length > 0) shown.set(cell, snapshots);
    }
  }
  return shown;
}
