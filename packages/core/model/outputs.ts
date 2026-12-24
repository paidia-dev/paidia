/**
 * The model's outputs (docs/plan.md D84, D137): a run and its handle, what produces an output
 * and when (`live`, protocol section 5.1), each output's snapshot, staleness, actions.
 */

import { markForeign } from "../../data/foreign-items.ts";
import {
  type ItemsDetail,
  type OutputSnapshot,
  type OutputStatus,
  type RangeInput,
  type RunInfo,
  type RunResult,
  validateSnapshot,
} from "../../data/snapshot.ts";
import { logOnce } from "../../data/log-once.ts";
import { type By, type Connection, isAutorun, SUPERSEDED, serve } from "../../kernel/index.ts";
import { type AskedBy, askedBy, runOutputs } from "../runs.ts";
import {
  applyItems,
  type Id,
  type Item,
  type ItemIssue,
  keepsSession,
  METHOD,
  type OutputDecl,
  PlaygroundError,
  type PlaygroundErrorCode,
  type ProduceParams,
  type Range,
  releasedRefs,
} from "../../protocol/index.ts";
import { own } from "../../protocol/freeze.ts";
import { codeRangeOf, resolveRange, toDocumentRange } from "../code-range.ts";
import {
  composedDocument,
  contributed,
  documentLayout,
  makeWhy,
  prefixNow,
  resetStands,
  admittedWith,
  runDocument,
} from "./document.ts";
import { asError, disposedError } from "./errors.ts";
import type { CanvasServing } from "./core-port.ts";
import type { RunInputs, Trigger } from "./feature.ts";
import { begin, installed } from "./hosts.ts";
import type { Parts } from "./parts.ts";
import {
  admitBeside,
  askServerAgain,
  connect,
  engineReady,
  placed,
  reachesRemote,
  START_STEP_MS,
  syncHeadless,
} from "./session.ts";
import { fire, refresh, touched } from "./state.ts";
import type { Live, Run, RunOptions } from "./types.ts";

/** A model's outputs: each one's snapshot, the runs under way, what follows the code. */
export class OutputsState {
  readonly outs = new Map<string, OutState>();
  /** The outputs that changed since the snapshot was built last (`outputMoved`). */
  readonly moved = new Set<string>();
  readonly controllers = new Map<string, AbortController>();
  readonly follows = new Map<string, number>();
  /** The wait between a change of the code and the live outputs it brings up to date. */
  changeTimer: ReturnType<typeof setTimeout> | undefined;
  /** The outputs that run on Run and wait for the reader's pause (`followTyping`), and the wait. */
  readonly due = new Set<string>();
  typingTimer: ReturnType<typeof setTimeout> | undefined;
  running = new Set<string>();
  /** What each run in progress has still to come to. */
  readonly coming = new Set<ReadonlySet<string>>();
  serial = 0;
  /** How often `stop()` was called for an output, or for all (undefined): a run skips what was cancelled before it started. */
  readonly cancels = new Map<string | undefined, number>();
  readonly autoTried = new Map<string, string>();
}

/** Which outputs stay current: the `live` option, `shown` without it. */
export const liveNow = (me: Parts): Live => me.options.live ?? "shown";

/** What a model keeps per output. */
interface OutState {
  items: Item[];
  status: OutputStatus;
  error?: { code: string; message: string; step?: string; ms?: number };
  run?: RunInfo;
  code?: string;
  firstLine?: number;
  documentHash?: string;
  /**
   * The document whose run was stopped or passed a bound, by its hash: the output does not follow
   * the code there (D180).
   */
  stopped?: string;
  /** The items came from `seed()`, this call of it: their `ref`s belong to another session. */
  seeded: object | false;
  /** Some of the items came from foreign code or a foreign package, as each run was sent (D115). */
  foreign?: boolean;
  /** The step a worker announced, while running. */
  step?: string;
  startedAt?: number;
  /** How long the last run that a worker answered took (D191). */
  ms?: number;
  /** A press of the reader's ran it here: where the site asks for it, it follows their typing (D193). */
  pressed?: boolean;
  /** When its run was sent to the worker (`performance.now()`), and how long the last one took, in ms. */
  sentAt?: number | undefined;
  took?: number;
}

const DEBOUNCE_MS = 500;

/** Why a run ends that was stopped: the kernel gives its worker a second to end it (D180). */
const stopped = () => new PlaygroundError("cancelled", "the run was stopped");

/** Stops the runs under way, of one output or of all, and those asked for that have not begun. */
export function stopRuns(me: Parts, output?: string, left = false): void {
  const { cancels, due } = me.outputs;
  cancels.set(output, (cancels.get(output) ?? 0) + 1);
  const waiting = due.size;
  if (output === undefined) due.clear();
  else due.delete(output);
  endRuns(me, output, left);
  if (due.size < waiting && !me.disposed) refresh(me);
}

/**
 * Ends the runs under way as stopped. `left`: the playground goes, is reset or moves to another
 * engine, so a run that only followed the code is given up, and costs no other playground a restart.
 */
export function endRuns(me: Parts, output?: string, left = false): void {
  const { controllers, outs } = me.outputs;
  for (const [id, controller] of [...controllers])
    if (output === undefined || id === output)
      controller.abort(left && outs.get(id)?.run?.by === "auto" ? SUPERSEDED : stopped());
}

let nextRun = 0;

/** The codes whose error `failureText` tells the reader: in a sentence with all of it, or in its own words. */
const SAID: readonly PlaygroundErrorCode[] = [
  "worker-failed",
  "timeout",
  "cancelled",
  "output-too-long",
  "engine-restarted",
  "no-variant",
  "remote-consent",
  "dependency-cycle",
  "dependency-language",
  "dependency-missing",
];

/** The parts of a `PlaygroundError` an output's snapshot keeps. The console has the rest (D226). */
function errorOf(error: unknown): NonNullable<OutState["error"]> {
  const e = asError(error);
  if (!SAID.includes(e.code)) logOnce(e);
  return {
    code: e.code,
    message: e.message,
    ...(e.step === undefined ? {} : { step: e.step }),
    ...(e.ms === undefined ? {} : { ms: e.ms }),
  };
}

/** The run inputs an output declares, from what the caller gave (D84); the rest are left out. */
function inputsOf(
  decl: OutputDecl,
  inputs: RunInputs,
): Pick<ProduceParams, "stdin" | "argv" | "options"> {
  // What the caller and the features gave, and what the output declares, by own keys: a `stdin`
  // or a `takes` on `Object.prototype` puts no input in a run.
  const given = own(inputs);
  const takes = (Object.hasOwn(decl, "takes") && decl.takes) || [];
  const declared = (Object.hasOwn(decl, "options") && decl.options) || [];
  const options = Object.fromEntries(
    Object.entries(given.options ?? {}).filter(([id]) => declared.some((o) => o.id === id)),
  );
  return {
    ...(given.stdin !== undefined && takes.includes("stdin") ? { stdin: given.stdin } : {}),
    ...(given.argv !== undefined && takes.includes("argv") ? { argv: [...given.argv] } : {}),
    ...(Object.keys(options).length > 0 ? { options } : {}),
  };
}

/** One iteration of a run: the newest batch of each output it has not given yet, and who waits for one. */
interface Iteration {
  readonly batches: Map<string, ItemsDetail>;
  readonly waiting: Set<() => void>;
}

/**
 * Gives a run's promise its handle: `id`, `cancel()`, and async iterators over the `playground-items`
 * batches of that run, each on its own. Only each output's newest batch waits for an iteration: it holds
 * all the output's items so far, so an iteration that lags or begins late skips to it and misses no item.
 * More would be a copy of the whole text for each message a program prints (D177).
 *
 * The handle is what rejects, and nothing here takes that (D229): an iteration does, as it throws the error,
 * and a run that nobody awaits or iterates is an unhandled rejection, as any promise is.
 */
function runHandle(
  pg: EventTarget,
  id: string,
  result: Promise<RunResult>,
  cancel: () => void,
): Run {
  /** Each output's newest batch, for an iteration that begins later. */
  const newest = new Map<string, ItemsDetail>();
  const iterations = new Set<Iteration>();
  let settled: { failure?: { error: unknown } } | undefined;
  const wake = ({ waiting }: Iteration) => {
    for (const resolve of waiting) resolve();
    waiting.clear();
  };
  const heard = (event: Event) => {
    const detail = (event as CustomEvent<ItemsDetail>).detail;
    if (detail.run?.id !== id) return;
    newest.set(detail.output, detail);
    for (const iteration of iterations) {
      iteration.batches.set(detail.output, detail);
      wake(iteration);
    }
  };
  pg.addEventListener("playground-items", heard);
  const done = (how: typeof settled) => {
    settled = how;
    pg.removeEventListener("playground-items", heard);
    iterations.forEach(wake);
  };
  const handle = result.then(
    (value) => {
      done({});
      return value;
    },
    (error: unknown) => {
      done({ failure: { error } });
      throw error;
    },
  );
  const over = { value: undefined, done: true } as const;
  return Object.assign(handle, {
    id,
    cancel,
    [Symbol.asyncIterator](): AsyncIterator<ItemsDetail> {
      handle.catch(() => {});
      const mine: Iteration = { batches: new Map(newest), waiting: new Set() };
      iterations.add(mine);
      let ended = false;
      const end = () => {
        ended = true;
        iterations.delete(mine);
        wake(mine);
      };
      return {
        async next(): Promise<IteratorResult<ItemsDetail>> {
          for (;;) {
            if (ended) return over;
            const [batch] = mine.batches.values();
            if (batch) {
              mine.batches.delete(batch.output);
              return { value: batch, done: false };
            }
            if (settled) {
              end();
              if (settled.failure) throw settled.failure.error;
              return over;
            }
            await new Promise<void>((resolve) => mine.waiting.add(resolve));
          }
        },
        async return(): Promise<IteratorResult<ItemsDetail>> {
          end();
          return over;
        },
      };
    },
  }) as Run;
}

export function scheduleLive(me: Parts): void {
  const l = me.session.conn;
  if (l?.state.kind !== "ready") return;
  clearTimeout(me.outputs.changeTimer);
  me.outputs.changeTimer = setTimeout(() => {
    const due = l.package.manifest.outputs.filter(
      (o) => o.triggers.includes("change") && isLiveOutput(me, o.id) && !wasStopped(me, o.id),
    );
    for (const o of due) void produce(me, o.id, "auto", "change").catch(() => {});
  }, DEBOUNCE_MS);
}

/** A view shows `output`: it stays current while live. Returns the release. */
export function showing(me: Parts, output: string): () => void {
  me.outputs.follows.set(output, (me.outputs.follows.get(output) ?? 0) + 1);
  queueMicrotask(() => produceDue(me));
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const left = (me.outputs.follows.get(output) ?? 1) - 1;
    if (left > 0) me.outputs.follows.set(output, left);
    else me.outputs.follows.delete(output);
  };
}

/**
 * What follows an edit made here (the reader's, `insertText`, a fix; not a remote change): the
 * engine starts where the page said `start: "edit"`, and the live outputs are due.
 */
export function followEdit(me: Parts): void {
  if (me.options.start === "edit" && me.session.conn?.state.kind === "idle")
    void me.model.activate().catch(() => {});
  scheduleLive(me);
  followTyping(me);
}

/**
 * Whether an output that runs on Run is to run again by itself (D193): `live` names it, a press of the
 * reader's ran it here before, and its result is of other text. Only the page's text and the reader's
 * own run so, never a stranger's (D115), and not in a session, whose memory each run would change.
 */
function followsTyping(me: Parts, o: OutputDecl): boolean {
  const live = liveNow(me);
  const out = me.outputs.outs.get(o.id);
  return (
    typeof live === "object" &&
    live.includes(o.id) &&
    ownTrigger(o) === "run" &&
    !o.triggers.includes("change") &&
    out?.pressed === true &&
    (staleness(me, out) || out.status === "cancelled") &&
    !(keepsSession(o) && me.options.session !== undefined) &&
    !me.model.foreign &&
    !wasStopped(me, o.id)
  );
}

/** The outputs that are to run again by themselves; none while no engine is ready, which this never starts. */
function typedOutputs(me: Parts): OutputDecl[] {
  const conn = me.session.conn;
  if (me.disposed || conn?.state.kind !== "ready") return [];
  return conn.package.manifest.outputs.filter((o) => followsTyping(me, o));
}

/**
 * The outputs that run on Run and follow the reader's typing (D193). A run of the text that is gone ends
 * now; the next one waits for a pause, longer by the time the last one took, so that a slow language
 * does not run at each rest of the fingers.
 */
function followTyping(me: Parts): void {
  const { outs, due, running, controllers } = me.outputs;
  clearTimeout(me.outputs.typingTimer);
  due.clear();
  let took = 0;
  for (const { id } of typedOutputs(me)) {
    if (running.has(id)) controllers.get(id)?.abort(SUPERSEDED);
    const out = outs.get(id);
    const now = out?.sentAt === undefined ? 0 : performance.now() - out.sentAt;
    took = Math.max(took, out?.took ?? 0, now);
    due.add(id);
  }
  if (due.size === 0) return;
  me.outputs.typingTimer = setTimeout(() => {
    const now = typedOutputs(me).map((o) => o.id);
    for (const id of [...due]) {
      if (!now.includes(id)) {
        due.delete(id);
        continue;
      }
      const { ceiling, clear } = ceilingOf(me);
      void produce(me, id, "auto", "run", { ceiling })
        .catch(() => {})
        .finally(clear);
    }
    refresh(me);
  }, DEBOUNCE_MS + took);
}

/**
 * Whether the output's last run was stopped, or passed a bound, on the document as it is: it starts
 * there only when asked.
 */
const wasStopped = (me: Parts, id: string): boolean =>
  me.outputs.outs.get(id)?.stopped === composedDocument(me).hash;

function isLiveOutput(me: Parts, id: string): boolean {
  if (me.outputs.follows.has(id)) return true;
  const live = liveNow(me);
  if (live === "all") return true;
  if (live === "none" || live === "shown") return false;
  return live.includes(id);
}

/**
 * A feature holds this run, item's action or output that follows the code back (the remote, until
 * the reader agrees). `again` does it once more, for the question's Send (`AskedBy`).
 */
export function holds(
  me: Parts,
  conn: Connection,
  kind: "reader" | "site" | "auto",
  by: By | "auto",
  check = false,
  again?: AskedBy["again"],
): boolean {
  let held = false;
  // Every question is asked: one may count the ask (the remote's consent).
  for (const question of me.hosts.hooks.hold) if (question({ kind, by, check })) held = true;
  if (kind === "reader") askedBy.set(me.model, { by, again });
  // No feature to ask the reader: an output that follows the code never starts a remote.
  return held || (kind === "auto" && reachesRemote(conn, "outputs") && !me.hosts.remote);
}

/**
 * Produces the live `change` and `demand` outputs that are empty or stale, once the engine is
 * ready; not one that a run in progress has still to come to, which would be produced twice.
 */
export function produceDue(me: Parts): void {
  const l = me.session.conn;
  if (!l || me.disposed || l.state.kind !== "ready") return;
  for (const o of l.package.manifest.outputs) {
    if (!o.triggers.includes("change") && !o.triggers.includes("demand")) continue;
    if (!isLiveOutput(me, o.id) || me.outputs.running.has(o.id) || wasStopped(me, o.id)) continue;
    if ([...me.outputs.coming].some((ids) => ids.has(o.id))) continue;
    if (me.outputs.autoTried.get(o.id) === composedDocument(me).hash && !isStaleOut(me, o.id))
      continue;
    const out = me.outputs.outs.get(o.id);
    const empty = !out || (out.items.length === 0 && out.status === "idle");
    if (!empty && !isStaleOut(me, o.id)) continue;
    me.outputs.autoTried.set(o.id, composedDocument(me).hash);
    void produce(me, o.id, "auto", o.triggers.includes("change") ? "change" : "demand").catch(
      () => {},
    );
  }
}

function staleness(
  me: Parts,
  out: OutState | undefined,
  hash = () => composedDocument(me).hash,
): boolean {
  if (!out) return false;
  if (out.documentHash !== undefined) return out.documentHash !== hash();
  return out.code !== undefined && out.code !== me.model.code;
}

function isStaleOut(me: Parts, id: string, hash?: () => string): boolean {
  const o = me.outputs.outs.get(id);
  if (!o || (o.items.length === 0 && o.status === "idle")) return false;
  return staleness(me, o, hash);
}

/** The outputs whose items came from other code; the document is composed once for all of them. */
export function staleOuts(me: Parts): string[] {
  let now: string | undefined;
  const hash = () => (now ??= composedDocument(me).hash);
  return [...me.outputs.outs.keys()].filter((id) => isStaleOut(me, id, hash));
}

/** An output's items or status changed: its snapshot is built again, and the listeners hear. */
function outputMoved(me: Parts, id: string): void {
  me.outputs.moved.add(id);
  touched(me);
}

/** The hash an invalidated output's results hold: no document has it, so they are stale until its next run. */
const GONE = "gone";

/** Makes the outputs' results stale though the document is as it was: what they came from is gone. */
export function invalidate(me: Parts, ids: Iterable<string>): void {
  for (const id of ids) {
    const out = me.outputs.outs.get(id);
    if (!out) continue;
    out.documentHash = GONE;
    outputMoved(me, id);
  }
}

/** Every output is empty again, as before its first run. */
export function clearOutputs(me: Parts): void {
  for (const id of me.outputs.outs.keys()) me.outputs.moved.add(id);
  me.outputs.outs.clear();
  me.outputs.due.clear();
  me.outputs.autoTried.clear();
}

export function snapshotOf(me: Parts, id: string): OutputSnapshot {
  const o = me.outputs.outs.get(id);
  return {
    snapshot: 1,
    output: id,
    language: me.session.conn?.package.manifest.id ?? me.options.language,
    items: o ? [...o.items] : [],
    status: o?.status ?? "idle",
    ...(o?.code === undefined ? {} : { code: o.code }),
    ...(o?.firstLine === undefined ? {} : { firstLine: o.firstLine }),
    ...(o?.documentHash === undefined ? {} : { documentHash: o.documentHash }),
    ...(o?.foreign ? { foreign: true } : {}),
    ...(o?.error === undefined ? {} : { error: o.error }),
    ...(o?.ms === undefined || o.status === "running" ? {} : { ms: o.ms }),
  };
}

export function isStale(me: Parts, snapshot: OutputSnapshot | ItemsDetail): boolean {
  if (snapshot.items.length === 0 && snapshot.status === "idle") return false;
  if (snapshot.documentHash !== undefined)
    return snapshot.documentHash !== composedDocument(me).hash;
  return snapshot.code !== undefined && snapshot.code !== me.model.code;
}

export function isCurrent(me: Parts, snapshot: string | OutputSnapshot | ItemsDetail): boolean {
  if (typeof snapshot === "string") {
    const o = me.outputs.outs.get(snapshot);
    return !!o?.run && !o.seeded && !staleness(me, o);
  }
  if (!("run" in snapshot) || !snapshot.run) return false;
  const o = me.outputs.outs.get(snapshot.output);
  return !!o && !o.seeded && o.run?.id === snapshot.run.id && !staleness(me, o);
}

function emit(me: Parts, id: string, final: boolean): void {
  const o = me.outputs.outs.get(id);
  if (!o?.run) return;
  // What the page's tests came to, as the `checks` feature counts it (D193).
  const answers = final && me.model.outputs.some((decl) => decl.id === id && decl.tests);
  const checks = answers ? me.state.store.get().checks : undefined;
  fire(me, "playground-items", {
    ...snapshotOf(me, id),
    run: o.run,
    final,
    ...(checks ? { checks } : {}),
  } satisfies ItemsDetail);
}

/**
 * Shows items for an output: `replace` them, or apply them as ops. `foreign` says it of the run
 * that gave them; an output that keeps an earlier foreign run's items stays foreign. Items that
 * replace seeded ones are of this session.
 */
function show(me: Parts, id: string, next: Item[], replace: boolean, foreign = false): void {
  const o = me.outputs.outs.get(id) as OutState;
  const before = o.items;
  const after = applyItems(replace ? [] : before, next);
  // What came and went within `next` was never shown, and the worker keeps it all the same.
  const refs = releasedRefs([...(o.seeded ? [] : before), ...next], after);
  if (refs.length > 0) me.session.conn?.tell(METHOD.release, { refs });
  if (replace) o.seeded = false;
  o.foreign = after.length > 0 && (foreign || (!replace && o.foreign === true));
  // Each says it itself too, for a page that hands them on without their snapshot (D225).
  o.items = o.foreign ? markForeign(after) : after;
}

/**
 * Says in the console why a snapshot given to `seed()` is not shown, or which of its items are not (`some`).
 * It is no error: one that was kept from an older version of the page is not the reader's fault (D229).
 */
function unread(value: unknown, some: boolean, errors: readonly ItemIssue[]): void {
  const output = (value as { output?: unknown } | null | undefined)?.output;
  const said = errors.slice(0, 3).map(({ path, message }) => `${path}: ${message}`);
  if (errors.length > said.length) said.push(`and ${errors.length - said.length} more`);
  console.warn(
    `seed(): ${some ? "left out items" : "did not take the snapshot"} of the output ${JSON.stringify(output)}: ${said.join("; ")}`,
  );
}

/** Shows `given`; the function it returns takes back what of it is still shown. */
export function seed(me: Parts, given: OutputSnapshot | readonly OutputSnapshot[]): () => void {
  const list = Array.isArray(given) ? given : [given];
  const call = {};
  let gone = false;
  void me.session.ready.then(
    () => {
      if (gone) return;
      const manifest = (me.session.conn as Connection).package.manifest;
      for (const value of list) {
        const { snapshot, errors } = validateSnapshot(value);
        if (errors.length > 0) unread(value, snapshot !== undefined, errors);
        if (!snapshot) continue;
        let id = snapshot.output;
        if (manifest.retired?.includes(id)) continue;
        if (!manifest.outputs.some((o) => o.id === id)) {
          const renamed = manifest.outputs.find((o) => o.replaces?.includes(id));
          if (!renamed) {
            unread(value, false, [
              {
                path: "output",
                message: `the package ${manifest.name} has no output of this name`,
              },
            ]);
            continue;
          }
          id = renamed.id;
        }
        if (me.outputs.running.has(id)) continue;
        const items = applyItems([], snapshot.items);
        me.outputs.outs.set(id, {
          items: snapshot.foreign ? markForeign(items) : items,
          status: snapshot.status === "running" ? "idle" : snapshot.status,
          ...(snapshot.error ? { error: snapshot.error } : {}),
          ...(snapshot.code === undefined ? {} : { code: snapshot.code }),
          ...(snapshot.firstLine === undefined ? {} : { firstLine: snapshot.firstLine }),
          ...(snapshot.documentHash === undefined ? {} : { documentHash: snapshot.documentHash }),
          ...(snapshot.foreign ? { foreign: true } : {}),
          seeded: call,
        });
        me.outputs.moved.add(id);
      }
      touched(me);
    },
    () => {},
  );
  return () => {
    gone = true;
    for (const [id, out] of me.outputs.outs) {
      if (out.seeded !== call) continue;
      if (me.outputs.running.has(id)) {
        // The run goes on, and shows what it gives.
        show(me, id, [], true);
        outputMoved(me, id);
      } else {
        me.outputs.outs.delete(id);
        outputMoved(me, id);
      }
    }
  };
}

export function run(me: Parts, outputs?: string | readonly string[], given: RunOptions = {}): Run {
  // The caller's own keys: what `Object.prototype` holds is no `by`, `timeoutMs` or input of a run.
  const options = own(given);
  // The old flags are gone: say so, rather than run as the site's own call (D115).
  if ((options as { by?: unknown }).by === "reader")
    throw new TypeError(
      'run(output, { by: "reader" }) is gone: pass the event that caused the call, run(output, { by: event }); a script has no reader\'s action to pass',
    );
  if ((options as { remote?: unknown }).remote !== undefined)
    throw new TypeError(
      'run(output, { remote }) is gone: the reader agrees to send code to the remote with a press on a control that names its host ((await pg.feature("remote")).nameRemoteHost)',
    );
  const run: RunInfo = {
    id: `run-${++nextRun}`,
    by: "site",
    trigger: "run",
  };
  const serial = ++me.outputs.serial;
  const cancel = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, cancel.signal]) : cancel.signal;
  const { cancels } = me.outputs;
  const before = new Map(cancels);
  const over = (id: string) =>
    [undefined, id].some((name) => cancels.get(name) !== before.get(name)) ||
    (outputs === undefined && me.outputs.serial !== serial);
  const result = runMany(me, run, outputs, own({ ...options, signal }), over);
  return runHandle(me.model, run.id, result, () => cancel.abort(stopped()));
}

/** What ends a whole run that takes longer than the site allows (`runTimeoutMs`), and what takes that away. */
function ceilingOf(me: Parts): { ceiling: AbortController; clear: () => void } {
  const ceiling = new AbortController();
  const ms = me.options.runTimeoutMs;
  if (ms === undefined) return { ceiling, clear: () => {} };
  const timer = setTimeout(
    () =>
      ceiling.abort(
        new PlaygroundError("timeout", `the run took longer than ${ms} ms`, {
          step: "the whole run",
          ms,
        }),
      ),
    ms,
  );
  return { ceiling, clear: () => clearTimeout(timer) };
}

async function runMany(
  me: Parts,
  run: RunInfo,
  wanted: string | readonly string[] | undefined,
  options: RunOptions,
  over: (id: string) => boolean,
): Promise<RunResult> {
  if (me.disposed) throw disposedError();
  begin(me);
  await me.session.ready.catch((e) => {
    throw asError(e);
  });
  // The code to run is what a link or the store put in the editor, if either did (D105).
  await me.document.loaded;
  await installed(me);
  if (me.disposed) throw disposedError();
  const conn = me.session.placing ? await placed(me) : (me.session.conn as Connection);
  // Foreign code waits for the reader's own Run (D105): the kernel refuses, before anything starts.
  const by = options.by ?? "site";
  try {
    conn.admission.admit(makeWhy(me, by));
    admitBeside(me, conn, by, true);
  } catch (error) {
    refused(me, conn, run, wanted, by, error);
    throw error;
  }
  run.by = conn.admission.reader(by) ? "reader" : "site";
  // The reader's agreement to send the code to the site's remote (D93, D115): only a press through
  // an element that names its host carries it. A press without it is held back, and the view asks.
  const again = wanted === undefined ? undefined : (by: Event) => me.model.run(wanted, { by });
  if (holds(me, conn, run.by, by, false, again)) return { run, outputs: {} };
  askServerAgain(me);
  const manifest = (me.session.conn as Connection).package.manifest;
  const ids =
    wanted === undefined
      ? runOutputs(manifest.outputs).map((o) => o.id)
      : typeof wanted === "string"
        ? [wanted]
        : [...wanted];
  for (const id of ids)
    if (!manifest.outputs.some((o) => o.id === id))
      throw new RangeError(`the package has no output "${id}"`);
  const result: RunResult = { run, outputs: {} };
  if (wanted === undefined && ids.length === 0) {
    // A package that only checks (no `run` or `demand` output): Run starts its language server.
    await me.model.activate();
    return result;
  }
  const first = manifest.outputs.find((o) => o.id === ids[0]);
  run.trigger = first ? ownTrigger(first) : "run";
  const { ceiling, clear } = ceilingOf(me);
  const coming = new Set(ids);
  me.outputs.coming.add(coming);
  try {
    for (const id of ids) {
      coming.delete(id);
      if (over(id) || options.signal?.aborted) {
        result.outputs[id] = { ...snapshotOf(me, id), status: "cancelled" };
        continue;
      }
      result.outputs[id] = await produce(me, id, by, undefined, { options, run, ceiling });
    }
  } finally {
    clear();
    me.outputs.coming.delete(coming);
  }
  return result;
}

/**
 * A reader's press the kernel refused before the run started (foreign text came after it, D115):
 * the outputs it would have run say why, as a refusal during a run does. A site's own call gets
 * the rejection alone.
 */
function refused(
  me: Parts,
  conn: Connection,
  run: RunInfo,
  wanted: string | readonly string[] | undefined,
  by: By,
  error: unknown,
): void {
  if (!(error instanceof PlaygroundError && error.code === "foreign-code")) return;
  if (!conn.admission.reader(by)) return;
  run.by = "reader";
  const named = typeof wanted === "string" ? [wanted] : wanted;
  const runs = runOutputs(conn.package.manifest.outputs);
  for (const o of conn.package.manifest.outputs) {
    const id = o.id;
    if (!(named ? named.includes(id) : runs.includes(o))) continue;
    // A run in progress keeps its own status.
    if (me.outputs.running.has(id)) continue;
    const state: OutState = me.outputs.outs.get(id) ?? { items: [], status: "idle", seeded: false };
    me.outputs.outs.set(id, state);
    state.run = run;
    state.status = "failed";
    state.error = errorOf(error);
    delete state.step;
    // As a run that fails: what an earlier run showed goes.
    show(me, id, [], true);
    outputMoved(me, id);
    emit(me, id, true);
  }
}

function ownTrigger(o: OutputDecl): "run" | "change" | "demand" {
  return o.triggers.includes("run") ? "run" : o.triggers.includes("demand") ? "demand" : "change";
}

/**
 * Produces one output and settles with its snapshot, after the final event.
 * An older run of the same output is cancelled and resolves `cancelled`.
 */
async function produce(
  me: Parts,
  id: string,
  by: By | "auto",
  trigger?: "run" | "change" | "demand",
  given: {
    options?: RunOptions;
    run?: RunInfo;
    ceiling?: AbortController;
    action?: { id: string; item: string; args?: unknown };
  } = {},
): Promise<OutputSnapshot> {
  // Own keys only: an `action`, `run` or `timeoutMs` on `Object.prototype` is no part of this run.
  const extra = own(given);
  await me.session.ready.catch((e) => {
    throw asError(e);
  });
  const l = me.session.conn as Connection;
  const decl = l.package.manifest.outputs.find((o) => o.id === id) as OutputDecl;
  // It waits no longer, whatever comes of it (D193).
  if (me.outputs.due.delete(id)) refresh(me);
  // An output that follows the code never starts a remote by itself (D93): it waits for the reader's Run.
  if (by === "auto" && holds(me, l, "auto", "auto")) return snapshotOf(me, id);
  const kind = trigger ?? ownTrigger(decl);
  // The cells it builds on must join into one document (D92).
  const joined = contributed(me).error;
  if (joined) throw joined;
  const info: RunInfo = extra.run ?? {
    id: `run-${++nextRun}`,
    by: by === "auto" ? "auto" : l.admission.reader(by) ? "reader" : "site",
    trigger: kind,
    ...(extra.action ? { action: { id: extra.action.id, item: extra.action.item } } : {}),
  };
  if (extra.action && !info.action) info.action = { id: extra.action.id, item: extra.action.item };
  const options = own(extra.options ?? {});
  // The reader who presses Run again waits no longer for the older run than after Stop (D180).
  me.outputs.controllers.get(id)?.abort(info.by === "reader" ? stopped() : SUPERSEDED);
  const controller = new AbortController();
  me.outputs.controllers.set(id, controller);
  // What ends this output: a later run or `cancel()`, the caller's signal, the run's ceiling.
  // Joined, not forwarded by a listener, so a signal that outlives the run holds nothing of it.
  const signal = AbortSignal.any(
    [controller.signal, options.signal, extra.ceiling?.signal].filter((s) => s !== undefined),
  );
  const fresh = !extra.action;
  const doc = composedDocument(me);
  // A run of an output that keeps a session names it on any trigger but `change`, which runs in
  // a fresh environment (D145).
  const keeps = fresh && keepsSession(decl) && kind !== "change";
  const state: OutState = me.outputs.outs.get(id) ?? { items: [], status: "idle", seeded: false };
  /** The reader's typing brought it, not their press (D193): `followTyping`. */
  const typed = by === "auto" && kind === "run";
  // What a refusal leaves of a run that nobody pressed for (an autorun, D123; an output that follows
  // the code or the typing, or comes once the engine is there): the output as it was.
  const before = isAutorun(by) || by === "auto" ? { ...state, items: [...state.items] } : undefined;
  me.outputs.outs.set(id, state);
  if (info.by === "reader" && fresh) state.pressed = true;
  delete state.sentAt;
  state.run = info;
  state.status = "running";
  delete state.error;
  delete state.step;
  delete state.stopped;
  if (fresh) delete state.ms;
  state.startedAt = Date.now();
  state.code = me.model.code;
  state.firstLine = doc.firstLine;
  state.documentHash = doc.hash;
  // A run that follows the code keeps what is shown until it has items: its first take its place.
  const over = fresh && (kind === "change" || typed);
  if (fresh && !over) show(me, id, [], true);
  me.outputs.running.add(id);
  // An output that follows the code, and an autorun, are nobody's act: the Reset can still be undone.
  if (by !== "auto" && !isAutorun(by)) resetStands(me);
  outputMoved(me, id);
  emit(me, id, false);

  // What the run printed and no event has told: one tells all that a turn brings, since each
  // carries the whole output, and a loop prints thousands of messages (D133).
  let printed: Item[] = [];
  /** Whether foreign code gives this run's items: said by the engine it goes to. */
  let foreign = false;
  /** Whether the next items take the place of the last run's: until then this one shows none. */
  let first = over;
  const tell = () => {
    if (printed.length === 0) return;
    const items = printed;
    printed = [];
    if (me.outputs.controllers.get(id) !== controller) return;
    // Nothing to show yet: what the last run showed stays.
    if (first && items.every((item) => item.op === "clear")) return;
    show(me, id, items, first, foreign);
    first = false;
    outputMoved(me, id);
    emit(me, id, false);
  };

  const finish = (status: OutputStatus, error?: unknown): OutputSnapshot => {
    tell();
    if (me.outputs.controllers.get(id) === controller) me.outputs.controllers.delete(id);
    me.outputs.running.delete(id);
    state.status = status;
    delete state.step;
    if (error !== undefined) state.error = errorOf(error);
    const bySelf = status === "ok" || status === "error";
    // One that was given up would have taken longer.
    if (state.sentAt !== undefined && (bySelf || signal.reason === SUPERSEDED)) {
      const took = performance.now() - state.sentAt;
      state.took = bySelf ? took : Math.max(took, state.took ?? 0);
    }
    delete state.sentAt;
    // The code changed while the engine started, say: the next run waits for the reader's pause.
    if (bySelf && followsTyping(me, decl)) followTyping(me);
    outputMoved(me, id);
    emit(me, id, true);
    return snapshotOf(me, id);
  };
  /** Ends a run that did not end by itself: its text does not start again by itself. */
  const ended = (status: OutputStatus, error?: unknown): OutputSnapshot => {
    state.stopped = doc.hash;
    return finish(status, error);
  };
  const limit = options.timeoutMs ?? undefined;
  /** What the run draws on, where a feature shows it (D203). */
  let drawing: CanvasServing | undefined;
  const run = async (): Promise<OutputSnapshot> => {
    const conn = await engineReady(
      me,
      limit ?? START_STEP_MS,
      signal,
      extra.action ? "action" : "run",
      by,
    );
    if (signal.aborted) throw signal.reason ?? new DOMException("", "AbortError");
    // A dependency's text that changed a moment ago is put in the editor first, which the server
    // reads the document from (D92); then what the features do before a run, which it waits for.
    prefixNow(me);
    for (const before of [...me.hosts.hooks.beforeRun]) await before(info.by);
    await me.attach.editorMaking?.catch(() => {});
    await installed(me);
    await connect(me, conn);
    await syncHeadless(me);
    if (signal.aborted) throw signal.reason ?? new DOMException("", "AbortError");
    // The kernel sends a foreign document to a foreign engine alone (D109 row 7), so the engine
    // the run goes to says whose code gives its items, whatever the document is when they come.
    foreign = conn.package.provenance === "foreign" || !conn.suits("site");
    const print = (items: readonly Item[]) => {
      if (printed.length === 0) queueMicrotask(tell);
      for (const item of items) printed.push(item);
    };
    const { canvas } = conn;
    /** The request of the run, as its messages name it. */
    let request: Id = "";
    drawing =
      fresh && canvas
        ? me.hosts.canvas?.({
            output: id,
            run: info.id,
            show: (item) => print([item]),
            hand: (given, over) => canvas(request, given, over),
            tell: (events) => conn.tell(METHOD.canvasEvents, { request, events: [...events] }),
            stop: () => controller.abort(stopped()),
          })
        : undefined;
    const during = [
      serve(METHOD.items, ({ items }) => print(items)),
      serve(METHOD.progress, ({ step }) => {
        state.step = step;
        touched(me);
      }),
      ...(drawing
        ? [
            serve(METHOD.canvas, (params, { signal }) => {
              request = params.request;
              return (drawing as CanvasServing).asked(params, signal);
            }),
            serve(METHOD.canvasState, (state) => drawing?.said(state)),
          ]
        : []),
      // What the features answer while this run waits (`run.serve`, D145), bound to it; an
      // item's action asks none of them.
      ...(extra.action
        ? []
        : [...me.hosts.runServed].map(([row, handler]) =>
            serve(row, (params, { signal }) => {
              askedBy.set(me.model, { by });
              return handler(
                params,
                Object.freeze({ signal, output: id, run: info.id, kind: info.by }),
              );
            }),
          )),
    ];
    // Where the reader put the cursor is theirs: no part of an autorun's run (D123).
    const selection = isAutorun(by) ? undefined : me.attach.editor?.selection();
    // The session's name and the run's text as they are now, with the admission that judges
    // them: foreign code that came during the waits above runs under `:foreign`.
    const session = keeps ? sessionName(me) : undefined;
    // A run leaves out what ran in its session, and the parts for reading (D201). The text that is left
    // goes with it, and the positions that follow are counted in it.
    const sent = runDocument(me, session !== undefined);
    const admitted = admittedWith(me, sent);
    const firstLine = (sent ?? doc).firstLine;
    state.firstLine = firstLine;
    const whole = decl.needs ? needsRange(me, options.range, selection, decl) : undefined;
    // The range is counted in the text the run sends: the lines left out come off.
    const left = doc.firstLine - firstLine;
    const range =
      whole && left > 0
        ? {
            start: { ...whole.start, line: whole.start.line - left },
            end: { ...whole.end, line: whole.end.line - left },
          }
        : whole;
    // The kernel admits the produce (D105), the run's own text with it, and makes a worker's
    // timeout the error `timeout`.
    // The kernel lets the site repeat what the reader admitted of a stranger's text: not this run.
    if (typed && me.model.foreign)
      throw new PlaygroundError("foreign-code", "code from elsewhere runs on the reader's press");
    state.sentAt = performance.now();
    const asking = {
      why: makeWhy(me, by, admitted),
      signal,
      during,
      // A text that its language did not come out of is computed again for who asks, not by itself (D208).
      anew: by !== "auto" && !isAutorun(by),
      // Of a run, not of an item's action.
      took: (ms: number) => {
        if (fresh && !signal.aborted) state.ms = Math.ceil(ms);
      },
      ...(limit === undefined ? {} : { timeoutMs: limit }),
    };
    const result = extra.action
      ? await conn.call(
          METHOD.action,
          {
            output: id,
            textDocument: { uri: conn.uri },
            item: extra.action.item,
            action: extra.action.id,
            ...(extra.action.args === undefined ? {} : { args: extra.action.args }),
          },
          asking,
        )
      : await conn.call(
          METHOD.produce,
          {
            output: id,
            textDocument: { uri: conn.uri, ...sent },
            trigger: kind,
            ...(range ? { range } : {}),
            ...(me.options.tests ? { tests: me.options.tests } : {}),
            ...(options.args === undefined ? {} : { args: options.args }),
            ...inputsOf(decl, runInputs(me, id, options, kind, by)),
            // The model's name, never a feature's (D145).
            ...(session === undefined ? {} : { session }),
          },
          asking,
        );
    if (signal.aborted) throw signal.reason ?? new DOMException("", "AbortError");
    tell();
    drawing?.end();
    tell();
    show(me, id, result.items ?? [], first, foreign);
    return finish(result.status);
  };
  try {
    return await run();
  } catch (error) {
    drawing?.end();
    if (me.outputs.controllers.get(id) !== controller) {
      // A later run took its place: it owns the output now.
      return { ...snapshotOf(me, id), status: "cancelled" };
    }
    // An autorun the kernel refused (its text, a part or the remote changed since the switch
    // weighed it), or a run that came by itself (a stranger's text that the reader admitted for a
    // check alone, D157), draws nothing: the output is as it was, and the ordinary Run stays (D123).
    if (
      before &&
      error instanceof PlaygroundError &&
      /^(foreign-code|remote-consent)$/.test(error.code)
    ) {
      me.outputs.controllers.delete(id);
      me.outputs.running.delete(id);
      me.outputs.outs.set(id, before);
      outputMoved(me, id);
      // The run's listeners heard it start: it ends for them, with the output as it was.
      fire(me, "playground-items", {
        ...snapshotOf(me, id),
        run: info,
        final: true,
      } satisfies ItemsDetail);
      return snapshotOf(me, id);
    }
    if (signal.reason instanceof PlaygroundError && signal.reason.code === "timeout")
      return ended("timeout", signal.reason);
    if (signal.aborted || (error instanceof DOMException && error.name === "AbortError"))
      return signal.reason === SUPERSEDED ? finish("cancelled") : ended("cancelled");
    if (error instanceof PlaygroundError && error.code === "timeout")
      return ended("timeout", error);
    // The engine was closed under it: somebody ended it on purpose (`release()`, a page that left).
    if (error instanceof PlaygroundError && error.code === "cancelled") return ended("cancelled");
    if (error instanceof PlaygroundError && error.code === "output-too-long")
      return ended("failed", error);
    return finish("failed", error);
  }
}

/**
 * The session a run names now (D145): the `session` option, with `:foreign` appended while the
 * composed document is foreign, so foreign code never runs in the environment the page's code
 * built. The page's text and the reader's own share one name.
 */
export function sessionName(me: Parts): string | undefined {
  const name = me.options.session;
  if (name === undefined) return undefined;
  return composedDocument(me).provenance === "foreign" ? `${name}:foreign` : name;
}

/**
 * What the run of `id` asks for up front: the call's own, over what the features supply (D91).
 * An autorun's run is wholly the page's (D123): it sends what its call named and nothing a
 * feature holds, which the reader may have typed or chosen. The hooks still hear of the run.
 */
function runInputs(
  me: Parts,
  id: string,
  given: RunOptions,
  trigger: Trigger,
  by: By | "auto",
): RunInputs {
  const named: RunInputs = {
    ...(given.stdin === undefined ? {} : { stdin: given.stdin }),
    ...(given.argv === undefined ? {} : { argv: given.argv }),
    ...(given.options === undefined ? {} : { options: given.options }),
  };
  let inputs = named;
  for (const give of me.hosts.hooks.inputs) inputs = give(id, inputs, trigger) ?? inputs;
  return isAutorun(by) ? named : inputs;
}

/** The range an output that `needs` one gets: the host's, else the editor's selection. */
function needsRange(
  me: Parts,
  given: RangeInput | undefined,
  selection: { from: number; to: number } | undefined,
  decl: OutputDecl,
): Range | undefined {
  const layout = documentLayout(me);
  const code =
    given !== undefined
      ? resolveRange(given, layout)
      : selection
        ? codeRangeOf(layout.code, selection.from, selection.to)
        : undefined;
  if (!code) return undefined;
  const doc = toDocumentRange(code, layout);
  // `position` is the cursor: an empty range at the selection's head.
  return decl.needs === "position" ? { start: doc.end, end: doc.end } : doc;
}

export function act(
  me: Parts,
  output: string,
  item: string,
  action: string,
  args?: unknown,
  options: { by?: By } = {},
): Promise<RunResult> {
  if (me.disposed) return Promise.reject(disposedError());
  const by = own(options).by ?? "site";
  const o = me.outputs.outs.get(output);
  if (!o || o.seeded || !o.run || staleness(me, o))
    return Promise.reject(
      new PlaygroundError(
        "cancelled",
        `the output "${output}" is not live: its buttons belong to another run or to older code`,
        { output },
      ),
    );
  const conn = me.session.conn;
  const run: RunInfo = {
    id: `run-${++nextRun}`,
    by: conn?.admission.reader(by) ? "reader" : "site",
    trigger: "demand",
    action: { id: action, item },
  };
  // An item's button sends what the reader chose: toward the site's remote their press waits for
  // their agreement, as a press of Run does (D93); an autorun's output is none (D123).
  // Send presses the button again; once the code is another, whose output this is not, it runs that.
  const again = (by: Event) =>
    isCurrent(me, output)
      ? me.model.act(output, item, action, args, { by })
      : me.model.run(output, { by });
  if (conn && holds(me, conn, run.by, by, false, again))
    return Promise.resolve({ run, outputs: {} });
  return produce(me, output, by, "demand", {
    run,
    action: { id: action, item, ...(args === undefined ? {} : { args }) },
  }).then((snapshot) => ({ run, outputs: { [output]: snapshot } }));
}
