/**
 * The cells of a session, run when the site is built (docs/plan.md D176). The playgrounds of a page
 * that name one session (`session`, D98), of one scope, choice of variants and package, run in one environment of the
 * package's worker, in document order, as a reader who presses Run on each in turn runs them:
 *
 * - the ones before a marked one run too, marked or not, but only their outputs that keep the
 *   session: nothing else of a run is there for the next. The ones after the last marked one do not. With
 *   the step `runs` (D195) all are asked for, but the `untested` ones, which run only if another
 *   builds on them;
 * - a cell of the session that one builds on (`depends-on`, D92) has run there, first if it comes
 *   later in the page, so the run's own text leaves it out (`textDocument.text`, D145);
 * - at the first that fails, and is not meant to, the session ends, and `hears` is told which and
 *   why. What would come after it is left out: a result that rests on a run that failed is no result;
 * - Run on the page runs only what `depends-on` names first, so `hears` is also told of each marked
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
import { variantsLeft } from "../data/variant.ts";
import { keepsSession, METHOD } from "../protocol/index.ts";
import {
  type Entry,
  type Hears,
  inOrder,
  NoWorkers,
  PageError,
  type Packages,
} from "./packages.ts";
import {
  asUsed,
  type Chain,
  type ElementParts,
  type PagePlayground,
  quoted,
  type Used,
} from "./page.ts";
import type { PageRunner, Ran } from "./precompute.ts";
import type { Want } from "./runs.ts";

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
   * any other playground as `Precomputer.run` takes it.
   */
  uses: readonly (number | Used)[];
  /** Why it cannot run (it names no language, what it builds on cannot be ordered): it fails when its turn comes. */
  failure?: string;
  /** What it runs for; undefined: for the cells after it. */
  want: Want | undefined;
  /** It is meant to fail (`data-build`): the session goes on after its error. */
  fails: boolean;
  /** It is not run, unless a cell builds on it. */
  untested: boolean;
}

/**
 * The run of each cell of a session, by its index in the list: none for one that is left out, and
 * `alone` for one whose package keeps no session.
 */
export type SessionRuns = (Ran | "alone" | undefined)[];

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
  /** It is meant to fail. */
  fails: boolean;
}

/** What the session's cells run through. */
export interface SessionHost {
  readonly packages: Packages;
  /** One playground's run on its package's workers. */
  run(
    pkg: PackageClient,
    parts: ElementParts,
    uses: readonly ElementParts[],
    want: Want,
    inSession: InSession,
  ): Promise<Ran>;
}

/** One run of a session: a cell of the list, and what for. */
interface Run {
  cell: number;
  want: Want | undefined;
}

/** What a session's runs gave: by cell, and the cell that ended it (`wrong`: it cannot run as written). */
interface Result {
  ran: ReadonlyMap<number, Ran>;
  failed?: { cell: number; why: string; wrong: boolean; trace?: string | undefined };
}

/** An item of a list by an index of the same list. */
const at = <T>(list: readonly T[], index: number): T => list[index] as T;

const named = (cells: readonly { name: string }[]): string => cells.map((c) => c.name).join(", ");

/**
 * The runs of the cells `members` of a session, in order, up to the last one wanted: each in its
 * turn, after the members it builds on that have not run yet. An `untested` one runs only so.
 */
function runsOf(cells: readonly SessionCell[], members: readonly number[]): Run[] {
  const last = members.findLast((i) => at(cells, i).want) ?? -1;
  const ran = new Set<number>();
  const runs: Run[] = [];
  for (const i of members) {
    if (i > last) break;
    const cell = at(cells, i);
    if (cell.untested) continue;
    for (const used of cell.uses)
      if (typeof used === "number" && !ran.has(used) && members.includes(used)) {
        ran.add(used);
        runs.push({ cell: used, want: undefined });
      }
    ran.add(i);
    runs.push({ cell: i, want: cell.want });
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
  ran: Result["ran"],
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
  for (const { cell: i, want } of runs) {
    if (want?.write && ran.has(i)) {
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

  /**
   * `PageRunner.session`: the cells may be of several packages, each with an environment of its own, and leave the
   * same variants of theirs (`variant`).
   */
  async compute(
    name: string,
    cells: readonly SessionCell[],
    hears: Partial<Hears>,
  ): Promise<SessionRuns> {
    const { packages } = this.#host;
    const all: SessionRuns = cells.map(() => undefined);
    // By package: an alias is its package, as the page counts the playgrounds of a session.
    const entries = await Promise.all(
      cells.map(({ language }) => (language === undefined ? undefined : packages.find(language))),
    );
    const groups = new Map<string, Entry>();
    for (const [i, { language, want }] of cells.entries()) {
      const entry = entries[i];
      if (entry) groups.set(entry.id, entry);
      // Its language has no package, or it names none and no other cell does: it says so alone.
      else if (want && (language !== undefined || !entries.some(Boolean))) all[i] = "alone";
    }
    await inOrder([...groups.values()], hears, async (entry, own): Promise<void> => {
      // A cell that names no language may be of any package: it ends every session it is in.
      const members = cells.flatMap((c, i) =>
        c.language === undefined || entries[i]?.id === entry.id ? [i] : [],
      );
      const wanted = members.filter((i) => at(cells, i).want);
      if (wanted.length === 0) return;
      const { outputs: declared } = await packages.manifest(entry);
      if (!declared.some((o) => o.triggers.includes("run") && keepsSession(o))) {
        own.warn(
          `session "${name}": no output of ${entry.id} that Run runs keeps a session, so each playground runs alone, here and on the page: ${named(wanted.map((i) => at(cells, i)))}`,
        );
        for (const i of wanted) all[i] = "alone";
        return;
      }
      const runs = runsOf(cells, members);
      let result: Result;
      try {
        result = await this.#once(entry, cells, runs);
      } catch (error) {
        const said = error instanceof PageError;
        if (!said && !(error instanceof NoWorkers)) throw error;
        for (const { name } of wanted.map((i) => at(cells, i)))
          if (said) own.fail(`${name}: ${error.message}`);
          else own.leave(name, error.message);
        return;
      }
      const { ran, failed } = result;
      for (const [i, one] of ran) all[i] = one;
      const add = unnamed(cells, runs, ran);
      if (add !== undefined)
        own.warn(
          `session "${name}": Run on the page runs only the cells that depends-on names, so a reader can get other results than the ones written here. Add all of these to depends-on: ${add}`,
        );
      if (!failed) return;
      const cell = at(cells, failed.cell).name;
      if (failed.wrong) return own.fail(`${cell}: ${failed.why}`);
      const left = wanted.filter((i) => !ran.has(i)).map((i) => at(cells, i));
      const checked = wanted.some((i) => at(cells, i).want?.check);
      const without = checked ? "not run" : "left without outputs";
      const trace = checked ? (failed.trace ?? "") : "";
      own[checked ? "fail" : "warn"](
        `${cell} failed in the session "${name}": ${failed.why}${left.length > 0 ? ` (${without}: ${named(left)})` : ""}${trace}`,
      );
    });
    return all;
  }

  /** The session's runs, or what the same runs gave before. */
  #once(entry: Entry, cells: readonly SessionCell[], runs: readonly Run[]): Promise<Result> {
    const key = JSON.stringify([
      entry.id,
      runs.map((run) => {
        const { parts, uses, failure, fails } = at(cells, run.cell);
        return [run, parts, uses, failure, fails];
      }),
    ]);
    let done = this.#done.get(key);
    if (!done) {
      const { packages } = this.#host;
      done = packages.turn(entry.id, async () =>
        this.#run(entry, await packages.start(entry, cells[0]?.parts.variant), cells, runs),
      );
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
    const all = new Map<number, Ran>();
    let spent = false;
    try {
      for (const { cell: i, want } of runs) {
        const cell = at(cells, i);
        const failed = (why: string, wrong = false, trace?: string): Result => ({
          ran: all,
          failed: { cell: i, why, wrong, trace },
        });
        if (cell.failure !== undefined) return failed(cell.failure);
        const uses = usedBy(cells, cell);
        const other = await packages.stranger(
          entry,
          uses.map((u) => u.language),
        );
        if (other !== undefined)
          return failed(`a ${quoted(other)} cell cannot be used by a ${cell.language} cell`);
        let ran: Ran;
        try {
          ran = await this.#host.run(
            pkg,
            cell.parts,
            uses.map((u) => u.parts),
            want ?? {},
            {
              session,
              left: cell.uses.flatMap((u) => (typeof u === "number" ? [] : [u.parts])),
              ran: cell.uses.some((u) => typeof u === "number"),
              only: !want,
              fails: cell.fails,
            },
          );
        } catch (error) {
          if (!(error instanceof PageError)) throw error;
          return failed(error.message, true);
        }
        if (ran.spent) {
          // The environment is gone with the workers.
          spent = true;
          packages.drop(entry.id, cells[0]?.parts.variant);
          return failed(String(ran.failed));
        }
        // The environment ended in this run or before it: what the run shows is not the session's.
        const ended = pkg.restarts !== restarts;
        if (want && !ended) all.set(i, ran.failed === undefined ? ran : { ...ran, told: true });
        const why = [
          ...(ran.failed === undefined ? [] : [ran.failed]),
          ...(ended ? ["the package's workers stopped and started again"] : []),
        ];
        if (why.length > 0) return failed(why.join("; "), false, ran.trace);
      }
      return { ran: all };
    } finally {
      // The worker forgets the session.
      if (!spent) pkg.notify(METHOD.release.name, { refs: [], sessions: [session] });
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

/** The name of the session a playground runs in, if its attribute is one: the element drops another. */
export function sessionOf({ attributes }: PagePlayground): string | undefined {
  const name = attributes.get("session");
  return name !== undefined && SESSION_NAME.test(name) ? name : undefined;
}

/**
 * The runs of the page's playgrounds that name a session: each session with one that is wanted runs
 * once, through `runner.session`, each playground with the parts that `partsOf` gives. One with no run was told of; `alone` is one that shares nothing.
 */
export async function pageSessions(
  page: readonly PagePlayground[],
  wants: ReadonlyMap<PagePlayground, Want>,
  chainOf: (playground: PagePlayground) => Chain,
  runner: Pick<PageRunner, "session" | "manifest">,
  hears: Partial<Hears>,
  partsOf: (playground: PagePlayground) => Promise<ElementParts>,
): Promise<Map<PagePlayground, Ran | "alone" | undefined>> {
  const all = new Map<PagePlayground, Ran | "alone" | undefined>();
  const sessions = new Map<string, { name: string; cells: PagePlayground[] }>();
  for (const playground of page) {
    const name = sessionOf(playground);
    if (name === undefined) {
      const given = playground.attributes.get("session");
      if (given && wants.has(playground))
        hears.warn?.(
          `${playground.name}: ${JSON.stringify(given)} is no name of a session (letters, digits, ".", "_" and "-", at most 64, a letter or digit first): it runs without one`,
        );
      all.set(playground, "alone");
      continue;
    }
    const { tree, attributes, language = "", parts } = playground;
    // As on the page, those share an engine whose choices leave the same variants (D160).
    const manifest = parts.variant && (await runner.manifest?.(language));
    const left = manifest && parts.variant ? variantsLeft(manifest, parts.variant) : parts.variant;
    const key = JSON.stringify([tree, attributes.get("scope") ?? "", name, left]);
    const session = sessions.get(key) ?? { name, cells: [] };
    sessions.set(key, session);
    session.cells.push(playground);
  }
  await inOrder([...sessions.values()], hears, async ({ name, cells }, own) => {
    if (!cells.some((cell) => wants.has(cell))) return;
    const given = await Promise.all(
      cells.map(async (cell): Promise<SessionCell> => {
        const { id, language, build } = cell;
        const chain = chainOf(cell);
        const as = {
          name: cell.name,
          ...(id === undefined ? {} : { id }),
          language,
          parts: cell.parts,
          want: wants.get(cell),
          fails: build.fails,
          untested: build.untested,
        };
        if ("failure" in chain) return { ...as, uses: [], failure: chain.failure };
        const uses = chain.uses.map((used, i) => {
          const index = cells.indexOf(at(chain.cells, i));
          return index < 0 ? used : index;
        });
        try {
          return { ...as, uses, parts: await partsOf(cell) };
        } catch (error) {
          if (!(error instanceof PageError || error instanceof NoWorkers)) throw error;
          return { ...as, uses, failure: error.message };
        }
      }),
    );
    const runs = await runner.session(name, given, own);
    for (const [i, cell] of cells.entries()) all.set(cell, runs[i]);
  });
  return all;
}
