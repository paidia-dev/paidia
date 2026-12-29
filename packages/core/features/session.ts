/**
 * The `session` feature (docs/plan.md D98): the playgrounds that share an engine and have the same
 * `session` name run in one live environment of the worker, in the order they run. The model
 * names the session on the wire (`host.run.session()`: the option, with `:foreign` while the
 * composed document is foreign, D145) for an output that declares `session: true`, and the worker
 * keeps what the runs leave (a REPL's bindings, a notebook's variables) until the reader resets
 * the session, a timeout, a crash or a Stop restarts the worker, or the last playground of the session
 * goes. Foreign code is never in the page's environment: it runs in an engine of its own (D109), so in
 * another worker, and its name differs too. The playground leaves an environment while its engine
 * still hears it, so the worker that holds one is the one told to release it.
 *
 * The page is told what it needs to say, and nothing else: `snapshot.session` (the name, the
 * session's runs, this playground's own run and whether its code changed since, and why the
 * environment is gone). A restart ends the environment: its outputs turn stale, and the next run
 * starts a fresh one. With `depends-on` (D92), the cells of this run's environment that this one
 * builds on run first, those not run there since their last edit; in a foreign environment none
 * runs by itself, and those go whole in the run's text, which the reader's press admits (D157).
 * The `cells` feature asks `ran()` which of them the run's text leaves out
 * (`DocumentPart.inSession`).
 *
 * The cells of the environment that come earlier on the page are also in the language server's
 * document, as parts for reading (D201, `DocumentPart.reading`): a name an earlier cell defines is
 * known to the editor, whether or not that cell ran. No run sends them. Only a playground whose
 * package has an output that keeps a session reads or is read, and only within the environment,
 * which is the engine and the name with `:foreign`: foreign code is read by foreign code alone. A cell whose
 * text may not go to the site's remote yet is not read, for the document that reads it goes there (D249).
 *
 * A feature on `FeatureHost`: of the core's port it asks only which engine this is, when the
 * playground moves to another, whether its text may go to the site's remote, and before each cell it runs for a run
 * whether that run is still to be, a question the cell's own run takes with it (D230). The table loads it for a playground with `session`, so a page without
 * one downloads none of it, nor the chip (`view/session-chip.ts`).
 */
import type { ItemsDetail, RunResult } from "../../data/snapshot.ts";
import type { By } from "../../kernel/index.ts";
import { keepsSession, METHOD, PlaygroundError } from "../../protocol/index.ts";
import { type Cell, CELL, cellOf, cellsOf, chainOf } from "../cells.ts";
import { type CorePort, coreFeature } from "../model/core-port.ts";
import type { DocumentPart, FeatureHost } from "../model/feature.ts";
import type { Model } from "../facade.ts";
import type { SessionKeys, SessionLost, SessionState } from "../model/types.ts";
import { byOf } from "../given.ts";
import { runNeeded } from "./needed.ts";

/** What `feature("session")` gives. */
export interface SessionApi {
  /**
   * Forgets the session in the worker and here: the outputs of its playgrounds turn stale and the
   * next run starts a fresh environment. With `rerun`, the playgrounds that had run in it run
   * again, in the order they last ran: this one with `by` (the press that asked, D115), the
   * others as the site's call, so a foreign one waits for its own press. Where the reader said no here to
   * the site's remote, the press asks, and this one waits for the answer with those that build on it (D249).
   * Resolves once the others ran. Nothing without a session.
   */
  reset(options?: { readonly rerun?: boolean; readonly by?: By }): Promise<void>;
  /**
   * Whether `cell`'s latest run was in the environment this playground's next run names, with its
   * code as it is now and the environment alive: what a run in the session need not send again.
   */
  ran(cell: Cell): boolean;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    session: SessionApi;
  }
}

/** One playground in a session. */
interface Member {
  readonly model: Model;
  /** The session's run count at this playground's latest run; undefined before it ran. */
  run?: number | undefined;
  /** The composed document's hash at that run. */
  hash?: string | undefined;
  /** The composed document's hash now. */
  now(): string;
  /** Its snapshot follows the environment again. */
  touch(): void;
  /** Makes what its session outputs show stale. */
  stale(): void;
  /** A run of it now still names this environment: its session and provenance are as they were. */
  current(): boolean;
  /** The element it is for, which orders the cells by their place on the page. */
  readonly element: Node | undefined;
  /** Whether another cell's document may have its text: not while the site's remote may not. */
  mayGo(): boolean;
  /** Whether a run of it, for itself, goes where Run's worker is (`CorePort.turned`). */
  turned(): boolean;
  /** What it contributes to the language server's document is to be asked again. */
  rereads(): void;
  /** Whether a run of it takes `other` along: it is that cell, or builds on it. */
  takes(other: Cell): boolean;
  /** The question of a run of it by `by` (`CorePort.asks`). */
  asks(by: By): () => void;
  /** Runs it for a run that asks `check` (`CorePort.runFor`). */
  runFor(check: () => void, options?: Parameters<CorePort["runFor"]>[2]): Promise<RunResult>;
}

/** The environment the playgrounds of one session share. */
interface Environment {
  runs: number;
  lost?: SessionLost | undefined;
  /** What a restart of the engine is due to, if the last run ended at its limit. */
  late?: SessionLost | undefined;
  /** Whether a run has named it to a worker: only then does the worker hear of its release. */
  sent: boolean;
  readonly members: Map<Cell, Member>;
  /** The members in the order of their latest run, the oldest first. */
  ran: Member[];
}

/** The environments of the page, by engine and wire name: a worker keeps only its own. */
const environments = new Map<string, Environment>();

/** The element of a playground as a node, where it has one. */
const nodeOf = (element: object | undefined): Node | undefined =>
  typeof Node !== "undefined" && element instanceof Node ? element : undefined;

/** The outputs of a model that join its session: those that declare it and are not only `change`. */
function sessionOutputs(model: Model): string[] {
  const own = model.outputs.filter(
    (o) => keepsSession(o) && o.triggers.some((t) => t !== "change"),
  );
  const runs = own.filter((o) => o.triggers.includes("run"));
  return (runs.length > 0 ? runs : own).map((o) => o.id);
}

const touchAll = (env: Environment): void => {
  for (const member of env.members.values()) member.touch();
};

/** The environment is new: nothing ran in it. */
function forget(env: Environment): void {
  env.runs = 0;
  env.lost = env.late = undefined;
  env.ran = [];
  for (const member of env.members.values()) {
    member.run = undefined;
    member.hash = undefined;
  }
}

/** Forgotten, here: every member's results are stale. */
function forgotten(env: Environment): void {
  forget(env);
  for (const member of env.members.values()) member.stale();
  touchAll(env);
}

export const session = coreFeature<SessionApi>({
  name: "session",
  install: (host: FeatureHost, core: CorePort): SessionApi => {
    const model = host.model;
    const cell = cellOf(model);
    const registry = host.options().cells ?? cellsOf();
    let env: Environment | undefined;
    /** What `env` is the environment of: the key in the registry, and the name the worker knows. */
    let key: string | undefined;
    let wire: string | undefined;
    /** Whether `env` is an environment of foreign code. */
    let foreign = false;
    let gone = false;
    /** `ran()` is composing this document: the parts it asks about then count as not run. */
    let judging = false;
    /** The hash of the document each output's run in flight was sent with. */
    const pending = new Map<string, string>();

    /** The key of a wire name on the engine this playground is on. */
    const keyOf = (name: string | undefined): string | undefined =>
      name === undefined ? undefined : `${core.engineId() ?? ""} ${name}`;

    const me: Member = {
      model,
      now: () => host.document.composed().hash,
      touch: () => slice.set({}),
      stale: () => host.outputs.invalidate(sessionOutputs(model)),
      current: () => key !== undefined && key === keyOf(host.run.session()),
      element: nodeOf(host.options().element),
      // Of a stranger's text, the reader agrees to each document that holds it.
      mayGo: () => foreign || core.mayGo(),
      turned: () => core.turned(),
      rereads: () => reads.invalidate(),
      takes: (other) => chainOf(cell, registry).cells.includes(other),
      asks: (by) => core.asks(by),
      runFor: (check, options) => core.runFor(sessionOutputs(model), check, options),
    };

    const slice = host.slice<SessionKeys>({ session: undefined }, () => {
      const name = host.options().session;
      const own = me.current() ? env : undefined;
      return {
        session:
          name === undefined
            ? undefined
            : ({
                name,
                runs: own?.runs ?? 0,
                ...(me.run === undefined || !own ? {} : { run: me.run }),
                edited: me.run !== undefined && !!own && me.hash !== me.now(),
                ...(own?.lost ? { lost: own.lost } : {}),
              } satisfies SessionState),
      };
    });

    /** Whether this playground's package has an output that keeps a session (D201). */
    const keeping = (m: Model): boolean => sessionOutputs(m).length > 0;

    /**
     * The earlier cells of the environment as parts for reading (D201), in the order of the page,
     * each once: those this one builds on are in the document already.
     */
    const reads = host.document.contribute(() => {
      // Never `me.current()`: that asks the document's provenance, which asks this.
      if (!env || judging || !keeping(model)) return undefined;
      const all = [...env.members.values()];
      const placed = all.every((m) => m.element !== undefined);
      const ordered = placed
        ? all.toSorted((a, b) =>
            (a.element as Node).compareDocumentPosition(b.element as Node) &
            Node.DOCUMENT_POSITION_FOLLOWING
              ? -1
              : a === b
                ? 0
                : 1,
          )
        : all;
      const builds = new Set(chainOf(cell, registry).cells);
      const before: DocumentPart[] = [];
      for (const m of ordered.slice(0, ordered.indexOf(me))) {
        const c = cellOf(m.model);
        if (builds.has(c) || !keeping(m.model) || !m.mayGo()) continue;
        before.push({
          name: c.id ?? c.label ?? "cell",
          setup: c.setup,
          prelude: c.prelude,
          code: c.code,
          reading: true,
        });
      }
      return before.length > 0 ? { before } : undefined;
    });

    /** The members' texts, and whether they may go, change what the others read: this one's, as it was last told. */
    let told = "";
    const textOf = (): string => JSON.stringify([cell.setup, cell.prelude, cell.code, me.mayGo()]);
    const retold = (): void => {
      const now = textOf();
      if (now === told) return;
      told = now;
      if (env) for (const m of env.members.values()) if (m !== me) m.rereads();
    };

    /** Leaves the environment this playground is in: the last one out releases it in the worker. */
    const leave = (): void => {
      if (!env) return;
      env.members.delete(cell);
      env.ran = env.ran.filter((m) => m !== me);
      me.run = me.hash = undefined;
      pending.clear();
      const [left, itsKey, itsWire] = [env, key as string, wire as string];
      env = key = wire = undefined;
      if (left.members.size === 0) {
        environments.delete(itsKey);
        if (left.sent) host.engine.tell(METHOD.release, { refs: [], sessions: [itsWire] });
      } else touchAll(left);
      reads.invalidate();
      for (const m of left.members.values()) m.rereads();
    };

    /**
     * Joins the environment of the session a run names now: the option or the code's provenance
     * may have changed since (`update({ session })`, a link's code loaded).
     */
    const join = (): void => {
      const name = host.run.session();
      const next = keyOf(name);
      // The engine is known once the package is: only then is the key whole.
      if (core.engineId() === undefined || gone || next === key) return;
      leave();
      key = next;
      wire = name;
      foreign = name !== host.options().session;
      if (name === undefined || next === undefined) return;
      env = environments.get(next) ?? { runs: 0, sent: false, members: new Map(), ran: [] };
      environments.set(next, env);
      env.members.set(cell, me);
      for (const m of env.members.values()) m.rereads();
      touchAll(env);
    };

    /** The environment is gone, here and in the worker: every member's results are stale. */
    const lose = (lost: SessionLost): void => {
      if (!env) return;
      env.lost = lost;
      for (const member of env.members.values()) member.stale();
      touchAll(env);
    };

    // Left before the engine is (its worker holds the environment), and joined as soon as there is
    // one, so the chip counts the session's runs before this playground's first.
    const offMove = core.onMove(leave, join);

    const offItems = model.onEvent((event) => {
      if (event.type !== "playground-items") return;
      const done = event.detail as ItemsDetail;
      if (!done.final || !env) return;
      const hash = pending.get(done.output);
      pending.delete(done.output);
      // A worker that ends the run at its limit keeps the environment (D186); one that does not is
      // restarted, before this is told or, past the site's ceiling, a second later.
      if (done.status === "timeout") {
        const { ms } = done.error ?? {};
        env.late = { cause: "timeout", ...(ms === undefined ? {} : { ms }) };
        if (env.lost) lose(env.late);
        return;
      }
      if (hash === undefined || (done.status !== "ok" && done.status !== "error")) return;
      env.runs++;
      me.run = env.runs;
      me.hash = hash;
      env.ran = [...env.ran.filter((m) => m !== me), me];
      touchAll(env);
    });

    // The end of the workers ends the environment, whatever caused it.
    const ended = (): void => {
      if (env && !env.lost && (env.runs > 0 || pending.size > 0))
        lose(env.late ?? { cause: "crash" });
    };
    const offState = model.subscribe(() => {
      retold();
      const { engine } = model.snapshot.state;
      if (engine === "restarting" || engine === "failed") ended();
    });
    const offSlept = core.onSlept(ended);

    host.onDispose(() => {
      offMove();
      offItems();
      offState();
      offSlept();
      leave();
      gone = true;
    });

    // A run of an output that keeps a session names it (the model sends the name): this hook
    // only watches, at the send, that the environment is named to the worker.
    host.run.inputs((output, given, trigger) => {
      join();
      if (!env || !keepsSession(model.outputs.find((o) => o.id === output)) || trigger === "change")
        return given;
      // The worker restarted since: this run is the first of a new environment.
      if (env.lost) {
        forget(env);
        touchAll(env);
      }
      env.sent = true;
      env.late = undefined;
      pending.set(output, me.now());
      return given;
    });

    // The cells this one builds on that are in this run's environment run first, unless they ran
    // there since their last edit. An output that follows the code waits for the reader's run.
    // In a foreign environment none runs by itself: the site may not run foreign code, so what has
    // not run there goes whole in this run's text (`ran()` leaves it in), which the press that
    // runs this one admits with it. A press for one program (D230) is asked before each cell, since the one
    // before it took its time, and goes with the cell's own run, which waits for its editor before it is sent:
    // no cell runs for a program that is there no more, and the refusal ends this run too. One that the reader stopped
    // there gives this run nothing to build on.
    core.beforeRun(async (kind, check, signal) => {
      join();
      if (!env || kind === "auto" || host.document.composed().provenance === "foreign") return;
      for (const c of chainOf(cell, registry).cells) {
        const member = c === cell ? undefined : env.members.get(c);
        if (!member) continue;
        if (!env.lost && member.run !== undefined && member.hash === member.now()) continue;
        const outputs = sessionOutputs(member.model);
        await runNeeded(member.model, outputs, check, signal);
        for (const id of outputs) {
          const { status, error } = member.model.output(id);
          if (status !== "timeout" && status !== "failed" && status !== "cancelled") continue;
          throw new PlaygroundError(
            (error?.code ?? "dependency-failed") as PlaygroundError["code"],
            `the cell ${c.id ?? c.label ?? "it builds on"} did not finish: ${error?.message ?? "it was stopped"}`,
            error?.ms === undefined ? {} : { ms: error.ms },
          );
        }
      }
    });

    // The reader reset the playground: the model told the worker to forget the session a run
    // names now, which is this environment only while the name is as it was.
    host.onReset(() => {
      if (env && me.current()) forgotten(env);
    });

    /**
     * Runs `members` again in their order, once `before` is over, by the reader's press `by` here, which is a Run of each
     * (D249): what one builds on goes to the site's remote if that one's own text may. Where the press raises the question
     * for the remote, what a run of this playground is part of waits for the answer, whose button runs it; the rest runs at once.
     */
    const rerun = (members: readonly Member[], by: By, before?: Promise<void>): Promise<void> => {
      const mine = members.includes(me) && me.current() ? members.filter((m) => m.takes(cell)) : [];
      const waits = mine.length > 0 && core.held(by, (by) => rerun(mine, by, running)) ? mine : [];
      // Asked of all of them now, since those before it may take longer than a press counts.
      const asks = new Map(members.filter((m) => !waits.includes(m)).map((m) => [m, m.asks(by)]));
      const running = (async () => {
        await before;
        for (const [member, check] of asks) {
          if (!member.current()) continue;
          if (member === me) await member.runFor(check, { by }).catch(() => {});
          // One that ran there only with another's Run runs with that one again.
          else if (member.turned()) await member.runFor(check).catch(() => {});
        }
      })();
      return running;
    };

    return {
      async reset(options) {
        const by = byOf("reset", options, "rerun");
        join();
        const name = wire;
        if (name === undefined || !env) return;
        const order = [...env.ran];
        await host.engine.call(METHOD.reset, { session: name }).catch(() => {});
        if (!env) return;
        forgotten(env);
        // A playground that names another session now, or whose code turned foreign, runs there:
        // not again here.
        if (options?.rerun) await rerun(order, by);
      },
      ran(other) {
        const member = env?.members.get(other[CELL]);
        if (!env || env.lost || member === undefined || member === me || member.run === undefined)
          return false;
        // The run's name composes this document, whose parts ask again: inside that, no part ran.
        if (judging) return false;
        judging = true;
        try {
          return key === keyOf(host.run.session()) && member.hash === member.now();
        } finally {
          judging = false;
        }
      },
    };
  },
});
