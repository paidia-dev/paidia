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
import { until } from "../../data/until.ts";
import {
  type By,
  type Connection,
  isAutorun,
  isShown,
  type RunBehind,
  SUPERSEDED,
  serve,
} from "../../kernel/index.ts";
import { OtherProgram, questionOf } from "../pressed-for.ts";
import { type AskedBy, askedBy, runOutputs } from "../runs.ts";
import {
  applyItems,
  type DocumentContext,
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
  type Role,
  pageSettings,
  type ParamValue,
  settingsOf,
} from "../../protocol/index.ts";
import { own } from "../../protocol/freeze.ts";
import { codeRangeOf, resolveRange, toDocumentRange } from "../code-range.ts";
import {
  besideKeys,
  composedDocument,
  contributed,
  documentLayout,
  makeWhy,
  prefixNow,
  resetStands,
  admittedWith,
  runDocument,
} from "./document.ts";
import { askAgain } from "./again.ts";
import { asError, disposedError } from "./errors.ts";
import type { CanvasServing } from "./core-port.ts";
import type { RunInputs, Trigger } from "./feature.ts";
import { forAct, forRun } from "../given.ts";
import { alike } from "../options.ts";
import { isPlainObject } from "../../protocol/schema.ts";
import { begin, installed } from "./hosts.ts";
import type { Parts } from "./parts.ts";
import {
  admitBeside,
  askServerAgain,
  connect,
  engineReady,
  ownText,
  placed,
  reachesRemote,
  START_STEP_MS,
  syncHeadless,
} from "./session.ts";
import { fire, refresh, touched } from "./state.ts";
import type { ActOptions, Live, Run, RunOptions } from "./types.ts";

/** A model's outputs: each one's snapshot, the runs under way, what follows the code. */
export class OutputsState {
  readonly outs = new Map<string, OutState>();
  /** The outputs that changed since the snapshot was built last (`outputMoved`). */
  readonly moved = new Set<string>();
  /** The run of each output that is under way. */
  readonly going = new Map<string, Going>();
  readonly follows = new Map<string, number>();
  /** The document that the reader last pressed Run on (`knownNow`). */
  pressedOn: string | undefined;
  /** The wait between a change of the code and the live outputs it brings up to date. */
  changeTimer: ReturnType<typeof setTimeout> | undefined;
  /** What that timer produces again of the outputs that follow the code: all, or these. */
  changeDue: "all" | Set<string> = new Set();
  /** The outputs that run on Run and wait for the reader's pause (`followTyping`), and the wait. */
  readonly due = new Set<string>();
  typingTimer: ReturnType<typeof setTimeout> | undefined;
  /** Each run that waits for the package (`awaited`): what ends its wait on a Stop of an output, or of all. */
  readonly waits = new Set<(output?: string) => void>();
  /** What each run in progress has still to come to. */
  readonly coming = new Set<ReadonlySet<string>>();
  serial = 0;
  /** How often `stop()` was called for an output, or for all (undefined): a run skips what was cancelled before it started. */
  readonly cancels = new Map<string | undefined, number>();
  readonly autoTried = new Map<string, string>();
  /** What the reader set of an output's parameters (D255); none while no feature gives them. */
  given: ((output: string) => Readonly<Record<string, ParamValue>> | undefined) | undefined;
  /** The same of its options (D265). */
  chosen: ((output: string) => Readonly<Record<string, string>> | undefined) | undefined;
  /** The result the page gave each output for its own code (`seed()`), which Reset shows again (D229). */
  readonly page = new Map<string, OutState>();
}

/** A run of an output that is under way. */
interface Going {
  /** Ends it for its worker (Stop, `cancel()`, a text that is gone): it is over once the kernel says so. */
  readonly controller: AbortController;
  /** Everything that ends it, its caller's signal too. */
  readonly signal: AbortSignal;
  /**
   * Ends it here and now, given up for `reason`: something else takes the output, a later run or a Reset.
   * Its last event and its result are what it gave until then (D229), and what its worker still sends is
   * dropped.
   */
  leave(reason: unknown): void;
}

/** Which outputs stay current: the `live` option, `shown` without it. */
export const liveNow = (me: Parts): Live => me.options.live ?? "shown";

/** What a result is of: the text, and the page's parameters for the output as they then were (D252). */
interface RunText extends Pick<OutputSnapshot, "code" | "firstLine" | "documentHash"> {
  args?: unknown;
}

/** What a model keeps per output; its own text is that of the items. */
interface OutState extends RunText {
  items: Item[];
  status: OutputStatus;
  error?: { code: string; message: string; step?: string; ms?: number };
  run?: RunInfo;
  /**
   * The text of the last run, while the items are still an earlier one's: it has shown nothing yet, or
   * ended without a result (D229).
   */
  next?: RunText;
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
  /** The last run followed the typing, the code or a control of the page (D274). */
  live?: boolean;
  /** While such a run is quiet: what ends that. */
  quiet?: ReturnType<typeof setTimeout> | undefined;
  /** How long the last run that a worker answered took (D191). */
  ms?: number;
  /** A press of the reader's ran it here: where the site asks for it, it follows their typing (D193). */
  pressed?: boolean;
  /** When its run was sent to the worker (`performance.now()`), and how long the last one took, in ms. */
  sentAt?: number | undefined;
  took?: number;
}

const DEBOUNCE_MS = 500;

/** How long a run that follows something goes on before a view shows it (D274). */
const QUIET_MS = 1000;

/** Why a run ends that was stopped: the kernel gives its worker a second at most to end it (D180). */
const stopped = () => new PlaygroundError("cancelled", "the run was stopped");

/** Stops the runs under way, of one output or of all, and those asked for that have not begun. */
export function stopRuns(me: Parts, output?: string, left = false): void {
  const { cancels, due } = me.outputs;
  cancels.set(output, (cancels.get(output) ?? 0) + 1);
  const waiting = due.size;
  if (output === undefined) due.clear();
  else due.delete(output);
  for (const end of [...me.outputs.waits]) end(output);
  endRuns(me, output, left);
  if (due.size < waiting && !me.disposed) refresh(me);
}

/**
 * Ends the runs under way as stopped. `left`: the playground goes, is reset or moves to another
 * engine, so a run that only followed the code is given up, and costs no other playground a restart. `moves`: it
 * moves, so a run that was not sent yet was asked for another program than the one there is now, and nobody stopped it.
 */
export function endRuns(me: Parts, output?: string, left = false, moves = false): void {
  const { going, outs } = me.outputs;
  for (const [id, { controller }] of [...going]) {
    if (output !== undefined && id !== output) continue;
    const { run, sentAt } = outs.get(id) as OutState;
    const unsent = moves && sentAt === undefined;
    controller.abort(
      left && run?.by === "auto" ? SUPERSEDED : unsent ? new OtherProgram() : stopped(),
    );
  }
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
  "no-webassembly",
  "code-too-long",
  "remote-consent",
  "dependency-cycle",
  "dependency-language",
  "dependency-missing",
  "dependency-failed",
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

/** The run inputs an output declares, from what the caller gave (D84), over the `page`'s options; the rest are left out. */
function inputsOf(
  decl: OutputDecl,
  inputs: RunInputs,
  page: Readonly<Record<string, string>> | undefined,
): Pick<ProduceParams, "stdin" | "argv" | "options"> {
  // What the caller and the features gave, and what the output declares, by own keys: a `stdin`
  // or a `takes` on `Object.prototype` puts no input in a run.
  const given = own(inputs);
  const takes = (Object.hasOwn(decl, "takes") && decl.takes) || [];
  const declared = (Object.hasOwn(decl, "options") && decl.options) || [];
  const options = Object.fromEntries(
    Object.entries({ ...page, ...given.options }).filter(([id]) =>
      declared.some((o) => o.id === id),
    ),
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

/** After a pause, produces the live outputs that follow the code again: all of them, or the `ids` alone. */
export function scheduleLive(me: Parts, ids?: readonly string[]): void {
  const l = me.session.conn;
  if (l?.state.kind !== "ready") return;
  const { changeDue } = me.outputs;
  me.outputs.changeDue = ids && changeDue !== "all" ? new Set([...changeDue, ...ids]) : "all";
  clearTimeout(me.outputs.changeTimer);
  me.outputs.changeTimer = setTimeout(() => {
    const wanted = me.outputs.changeDue;
    me.outputs.changeDue = new Set();
    const due = l.package.manifest.outputs.filter(
      (o) =>
        (wanted === "all" || wanted.has(o.id)) &&
        bySelf(me, o) === "change" &&
        isLiveOutput(me, o.id) &&
        !wasStopped(me, o.id),
    );
    for (const o of due) void produce(me, o.id, "auto", "change").catch(() => {});
  }, DEBOUNCE_MS);
}

/** A view shows `output`: it stays current while live. Returns the release. */
export function showing(me: Parts, output: string): () => void {
  me.outputs.follows.set(output, (me.outputs.follows.get(output) ?? 0) + 1);
  queueMicrotask(() => produceDue(me, output));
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
    (behind(me, o.id, out) || out.status === "cancelled") &&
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
 * The outputs that run on Run and follow the reader's typing (D193), and what the playground is built on, once that
 * has its result (`CorePort.follow`, D262). A run of the text that is gone ends now; the next one waits for a pause,
 * longer by the time the last one took, so that a slow language does not run at each rest of the fingers.
 */
export function followTyping(me: Parts): void {
  const { outs, due, going } = me.outputs;
  clearTimeout(me.outputs.typingTimer);
  due.clear();
  let took = 0;
  for (const { id } of typedOutputs(me)) {
    going.get(id)?.controller.abort(SUPERSEDED);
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

/**
 * What an output is produced by with no run that asks for it: the code, else a view that shows it. With
 * `live="none"` none follows the code (D252), and a view that is opened still asks for its own.
 */
function bySelf(me: Parts, { triggers }: OutputDecl): "change" | "demand" | undefined {
  if (triggers.includes("change") && liveNow(me) !== "none") return "change";
  return triggers.includes("demand") ? "demand" : undefined;
}

/** Whether an output is on the page, or named by `live`. */
function isLiveOutput(me: Parts, id: string): boolean {
  if (me.outputs.follows.has(id)) return true;
  const live = liveNow(me);
  if (live === "all") return true;
  if (live === "none" || live === "shown") return false;
  return live.includes(id);
}

/** All of the document that a run takes, as one text to compare: whole, since a stranger can make another of the same hash. */
const wholeText = (me: Parts): string =>
  JSON.stringify([composedDocument(me).text, ...besideKeys(me)]);

/** What `isKnown()` answers. */
export const knownNow = (me: Parts): boolean =>
  !me.model.foreign || me.outputs.pressedOn === wholeText(me);

/**
 * A feature holds this run, item's action or output that follows the code back (the remote, until
 * the reader agrees). `check`: it runs nothing, and goes to the worker of that role. `again` does it once more,
 * for the question's Send (`AskedBy`).
 */
export function holds(
  me: Parts,
  conn: Connection,
  kind: "reader" | "site" | "auto",
  by: By | "auto",
  check?: Role,
  again?: AskedBy["again"],
): boolean {
  let held = false;
  const start = { kind, by, check: check !== undefined, role: check ?? "outputs" };
  // Every question is asked: one may count the ask (the remote's consent).
  for (const question of me.hosts.hooks.hold) if (question(start)) held = true;
  if (kind === "reader") {
    askedBy.set(me.model, { by, again, held });
    if (!check) me.outputs.pressedOn = wholeText(me);
  }
  // No feature to ask the reader: an output that follows the code never starts a remote.
  return held || (kind === "auto" && reachesRemote(conn, "outputs") && !me.hosts.remote);
}

/**
 * Produces the live `change` and `demand` outputs that are empty or stale, once the engine is
 * ready; not one that a run in progress has still to come to, which would be produced twice. When a view has
 * `opened` an output, a stale `demand` output is produced only if it is that one: the others wait for a Run.
 */
export function produceDue(me: Parts, opened?: string): void {
  const l = me.session.conn;
  if (!l || me.disposed || l.state.kind !== "ready") return;
  for (const o of l.package.manifest.outputs) {
    const trigger = bySelf(me, o);
    if (!trigger) continue;
    if (!isLiveOutput(me, o.id) || me.outputs.going.has(o.id) || wasStopped(me, o.id)) continue;
    if ([...me.outputs.coming].some((ids) => ids.has(o.id))) continue;
    const out = me.outputs.outs.get(o.id);
    const empty = !out || (out.items.length === 0 && out.status === "idle");
    const old = !empty && behind(me, o.id, out);
    if (old && trigger === "demand" && opened !== undefined && opened !== o.id) continue;
    if (me.outputs.autoTried.get(o.id) === composedDocument(me).hash && !old) continue;
    if (!empty && !old) continue;
    me.outputs.autoTried.set(o.id, composedDocument(me).hash);
    void produce(me, o.id, "auto", trigger).catch(() => {});
  }
}

function staleness(
  me: Parts,
  id: string,
  out: RunText | undefined,
  hash = () => composedDocument(me).hash,
): boolean {
  if (!out) return false;
  if (!sameArgs(me, id, out.args, argsFor(me, id))) return true;
  if (out.documentHash !== undefined) return out.documentHash !== hash();
  return out.code !== undefined && out.code !== me.model.code;
}

/** Whether the output's last run was of other text or parameters, whichever run's items it shows. */
const behind = (me: Parts, id: string, out: OutState): boolean =>
  staleness(me, id, out.next ?? out);

/** Whether a run of the program as it is, or of `any`, gives that output, now or once it comes to it: none that is ending. */
export const runsNow = (me: Parts, id: string, any = false): boolean =>
  [...me.outputs.coming].some((ids) => ids.has(id)) ||
  (me.outputs.going.get(id)?.signal.aborted === false &&
    (any || !behind(me, id, me.outputs.outs.get(id) as OutState)));

function isStaleOut(me: Parts, id: string, hash: () => string): boolean {
  const o = me.outputs.outs.get(id);
  if (!o || (o.items.length === 0 && o.status === "idle")) return false;
  return staleness(me, id, o, hash);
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
    if (out.next) out.next = { ...out.next, documentHash: GONE };
    outputMoved(me, id);
  }
}

/**
 * What `output` is sent beside the text changed (`CorePort.renew`): the result of one that follows the code is of the
 * old, and a live one is produced again as after an edit.
 */
export function renew(me: Parts, output: string, reset = false): void {
  const decl = me.model.outputs.find((o) => o.id === output);
  if (!decl?.triggers.includes("change")) return;
  if (reset && isPages(me, me.outputs.page.get(output))) return;
  invalidate(me, [output]);
  scheduleLive(me, [output]);
}

/** The page's own parameters for `output` (D252), and the values that it gives its options (D264). */
const pageArgs = ({ options: { args } }: Parts, output: string): unknown =>
  args && Object.hasOwn(args, output) ? args[output] : undefined;

/** `above` laid over `under` where both are objects; else `above`, and `under` where there is none. */
const laidOver = (above: unknown, under: unknown): unknown =>
  above === undefined
    ? under
    : isPlainObject(under) && isPlainObject(above)
      ? { ...under, ...above }
      : above;

/** The parameters that a run of `output` is sent: the page's, and what the reader set of them (D255). */
const argsFor = (me: Parts, output: string): unknown =>
  laidOver(me.outputs.given?.(output), pageArgs(me, output));

/** What a run of `decl` is sent with the parameters `given` (`argsFor`): an option that the reader chose is theirs. */
function sentWith(me: Parts, decl: OutputDecl, given: unknown) {
  const { args, options } = pageSettings(decl, given);
  return settingsOf(decl, { args, options: { ...options, ...me.outputs.chosen?.(decl.id) } });
}

/** What the outputs are set to now, as their runs are sent it, for a language server that reads it (D265). */
export function settingsNow(me: Parts): DocumentContext["settings"] {
  if (!me.session.conn?.package.manifest.readsSettings) return undefined;
  return Object.fromEntries(
    me.model.outputs
      .filter((decl) => decl.options || decl.params)
      .map((decl) => [decl.id, sentWith(me, decl, argsFor(me, decl.id))]),
  );
}

/**
 * Whether two `args` of `output` are the same to its run: one that names no parameter or option has the default, and
 * the page's value of an option that the reader chose says nothing.
 */
function sameArgs(me: Parts, output: string, one: unknown, other: unknown): boolean {
  const decl = me.model.outputs.find((o) => o.id === output);
  const whole = (args: unknown) => (decl ? sentWith(me, decl, args) : args);
  return alike(whole(one), whole(other));
}

/**
 * Makes `change`, after which outputs may have other parameters than before. A result of the old ones is stale then
 * (`staleness`), and an output that follows the code is produced again, also where a run of the old ones was
 * stopped or came to nothing.
 */
export function changeArgs(me: Parts, change: () => void): void {
  const before = me.model.outputs.map(({ id }) => ({ id, args: argsFor(me, id) }));
  change();
  // The language server that reads them checks the text again (D265), once the rest of an update is there too;
  // `syncHeadless` says it only where it moved.
  if (me.session.conn?.package.manifest.readsSettings)
    queueMicrotask(() => void syncHeadless(me).catch(() => {}));
  const changed = before
    .filter(({ id, args }) => !sameArgs(me, id, args, argsFor(me, id)))
    .map(({ id }) => id);
  if (changed.length === 0) return;
  for (const id of changed) {
    delete me.outputs.outs.get(id)?.stopped;
    me.outputs.autoTried.delete(id);
    outputMoved(me, id);
  }
  scheduleLive(me, changed);
}

/** Every output is empty again, as before its first run: one that runs is given up, and ends here. */
export function clearOutputs(me: Parts): void {
  for (const run of [...me.outputs.going.values()]) run.leave(SUPERSEDED);
  for (const id of me.outputs.outs.keys()) me.outputs.moved.add(id);
  me.outputs.outs.clear();
  me.outputs.due.clear();
  me.outputs.autoTried.clear();
}

/** Whether a result is of the page's own code. One that says nothing of its text is, unless it is foreign. */
function isPages(me: Parts, out: OutState | undefined): out is OutState {
  if (!out) return false;
  const { original } = me.document;
  if (out.documentHash !== undefined)
    return out.documentHash === composedDocument(me, original).hash;
  return out.code === undefined ? out.foreign !== true : out.code === original;
}

/** After a Reset, once the code is the page's again: each output shows the result the page gave for it (D229). */
export function pageOutputs(me: Parts): void {
  for (const [id, out] of me.outputs.page) {
    if (!isPages(me, out)) continue;
    me.outputs.outs.set(id, { ...out });
    outputMoved(me, id);
  }
}

/**
 * The page's parameters that a snapshot's run had (D252), for `isStale()`: no field of a snapshot, which a page may
 * store, holds them. One that this model did not make has none here, and is judged by its text alone.
 */
const argsOf = new WeakMap<object, unknown>();

const withArgs = <T extends object>(snapshot: T, args: unknown): T => {
  argsOf.set(snapshot, args);
  return snapshot;
};

/** What an output shows. */
export function snapshotOf(me: Parts, id: string): OutputSnapshot {
  const o = me.outputs.outs.get(id);
  const snapshot: OutputSnapshot = {
    snapshot: 1,
    output: id,
    language: me.session.conn?.package.manifest.id ?? me.options.language,
    items: o ? [...o.items] : [],
    status: o?.status ?? "idle",
    ...(o?.code === undefined ? {} : { code: o.code }),
    ...(o?.firstLine === undefined ? {} : { firstLine: o.firstLine }),
    ...(o?.documentHash === undefined ? {} : { documentHash: o.documentHash }),
    ...(o?.foreign ? { foreign: true } : {}),
    ...(o?.next ? { earlier: true } : {}),
    ...(o?.error === undefined ? {} : { error: o.error }),
    ...(o?.ms === undefined || o.status === "running" ? {} : { ms: o.ms }),
  };
  return withArgs(snapshot, o?.args);
}

/**
 * What the output's last run gave, for its events and its result: nothing of an earlier run that still
 * shows. Asked while the output is that run's, so nothing of a later one either (`Going.leave`).
 */
function givenOf(me: Parts, id: string): OutputSnapshot {
  const next = me.outputs.outs.get(id)?.next;
  const shown = snapshotOf(me, id);
  if (!next) return shown;
  const { foreign: _, earlier: __, ...rest } = shown;
  const { args, ...text } = next;
  return withArgs({ ...rest, ...text, items: [] }, args);
}

/** What a run gave an output that it did not come to, or was not let start: nothing, as stopped (D229). */
const nothing = (me: Parts, id: string): OutputSnapshot => ({
  snapshot: 1,
  output: id,
  language: me.session.conn?.package.manifest.id ?? me.options.language,
  items: [],
  status: "cancelled",
});

/** Whether the output's last run was this playground's own, of the text as it is. */
const ranHere = (
  me: Parts,
  id: string,
  o: OutState | undefined,
): o is OutState & { run: RunInfo } => !!o?.run && !behind(me, id, o);

/**
 * Whether the output has such a run, whatever it shows: what produces an output again by itself asks this,
 * since an earlier run's result stays until the last one has its own (`CorePort.ran`, D229).
 */
export const ran = (me: Parts, id: string): boolean => ranHere(me, id, me.outputs.outs.get(id));

export function isStale(me: Parts, snapshot: OutputSnapshot | ItemsDetail): boolean {
  if (snapshot.items.length === 0 && snapshot.status === "idle") return false;
  const { output } = snapshot;
  if (argsOf.has(snapshot) && !sameArgs(me, output, argsOf.get(snapshot), argsFor(me, output)))
    return true;
  if (snapshot.documentHash !== undefined)
    return snapshot.documentHash !== composedDocument(me).hash;
  return snapshot.code !== undefined && snapshot.code !== me.model.code;
}

/**
 * Whether something is what the output's last run gave, and that run this playground's own, of the text as
 * it is: what the output shows, by its id, or a run's snapshot.
 */
export function isCurrent(me: Parts, snapshot: string | OutputSnapshot | ItemsDetail): boolean {
  const id = typeof snapshot === "string" ? snapshot : snapshot.output;
  const o = me.outputs.outs.get(id);
  if (!ranHere(me, id, o)) return false;
  return typeof snapshot === "string"
    ? !o.next
    : "run" in snapshot && snapshot.run?.id === o.run.id;
}

function emit(me: Parts, id: string, final: boolean): void {
  const o = me.outputs.outs.get(id);
  if (!o?.run) return;
  // What the page's tests came to, as the `checks` feature counts it (D193).
  const answers = final && me.model.outputs.some((decl) => decl.id === id && decl.tests);
  const checks = answers ? me.state.store.get().checks : undefined;
  const detail: ItemsDetail = {
    ...givenOf(me, id),
    run: o.run,
    final,
    ...(checks ? { checks } : {}),
  };
  fire(me, "playground-items", withArgs(detail, (o.next ?? o).args));
}

/**
 * Shows items for an output: `replace` them, or apply them as ops. `foreign` says it of the run
 * that gave them; an output that keeps an earlier foreign run's items stays foreign. Items that
 * replace seeded ones are of this session, and those that replace an earlier run's are of the last one's text.
 */
function show(me: Parts, id: string, next: Item[], replace: boolean, foreign = false): void {
  const o = me.outputs.outs.get(id) as OutState;
  const before = o.items;
  const after = applyItems(replace ? [] : before, next);
  // What came and went within `next` was never shown, and the worker keeps it all the same.
  const refs = releasedRefs([...(o.seeded ? [] : before), ...next], after);
  if (refs.length > 0) me.session.conn?.tell(METHOD.release, { refs });
  if (replace) {
    o.seeded = false;
    if (o.next) Object.assign(o, o.next);
    delete o.next;
  }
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

/**
 * Shows what `given` holds until a run replaces it; the function it returns takes back what of it is still
 * shown. `pages`: one of them may be the page's result, which a Reset shows again; not what stands at a place
 * of the page's text (`CorePort.seedAt`).
 */
export function seed(
  me: Parts,
  given: OutputSnapshot | readonly OutputSnapshot[],
  pages = true,
): () => void {
  const list = Array.isArray(given) ? given : [given];
  const call = {};
  let gone = false;
  // However often the package has to be asked for.
  void me.session.came.then(() => {
    if (gone || me.disposed) return;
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
      if (me.outputs.going.has(id)) continue;
      const text: RunText = {
        ...(snapshot.code === undefined ? {} : { code: snapshot.code }),
        ...(snapshot.firstLine === undefined ? {} : { firstLine: snapshot.firstLine }),
        ...(snapshot.documentHash === undefined ? {} : { documentHash: snapshot.documentHash }),
        args: argsFor(me, id),
      };
      const items = applyItems([], snapshot.items);
      const out: OutState = {
        items: snapshot.foreign ? markForeign(items) : items,
        status: snapshot.status === "running" ? "idle" : snapshot.status,
        ...(snapshot.error ? { error: snapshot.error } : {}),
        ...text,
        ...(snapshot.foreign ? { foreign: true } : {}),
        ...(snapshot.earlier ? { next: text } : {}),
        seeded: call,
      };
      const { stopped } = me.outputs.outs.get(id) ?? {};
      me.outputs.outs.set(id, out);
      // The first one stands: a later one may be a step of the page's, or a result the reader stored.
      if (pages && isPages(me, out) && !isPages(me, me.outputs.page.get(id)))
        me.outputs.page.set(id, { ...out });
      // A text that was stopped does not start again by itself because a result was given (D180), until a Reset.
      if (stopped !== undefined) out.stopped = stopped;
      me.outputs.moved.add(id);
    }
    touched(me);
  });
  return () => {
    gone = true;
    for (const [id, out] of me.outputs.page) if (out.seeded === call) me.outputs.page.delete(id);
    for (const [id, out] of me.outputs.outs) {
      if (out.seeded !== call) continue;
      // A run since then that has shown nothing, or ended without a result: it stays, and what it kept goes.
      const { stopped } = out;
      if (out.run) show(me, id, [], true);
      else if (stopped === undefined) me.outputs.outs.delete(id);
      else me.outputs.outs.set(id, { items: [], status: "idle", seeded: false, stopped });
      outputMoved(me, id);
    }
  };
}

/**
 * `model.run()`. `handed`: the question of the run this one runs for (`CorePort.runFor`), which it asks
 * wherever a run asks its own (`questionOf`).
 */
export function run(
  me: Parts,
  outputs?: string | readonly string[],
  given?: RunOptions,
  handed?: () => void,
): Run {
  const options = forRun(outputs, given);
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
  const result = runMany(me, run, outputs, own({ ...options, signal }), over, handed);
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

/**
 * Waits for the package, a feature's file that comes late, and what a link or the store holds, before a run; the state says so
 * (`waiting`), and Stop or the run's own signal ends the wait. Whether the run goes on.
 */
export async function awaited(
  me: Parts,
  wanted: readonly string[] | undefined,
  signal: AbortSignal | undefined,
): Promise<boolean> {
  const waiting = (async () => {
    await me.session.ready.catch((e) => {
      throw asError(e);
    });
    // The code to run is what a link or the store put in the editor, if either did (D105).
    await me.document.loaded;
    await installed(me);
    return true;
  })();
  if (me.session.conn && me.hosts.loading.size === 0) return waiting;
  let end = () => {};
  const ended = new Promise<false>((resolve) => {
    end = () => resolve(false);
  });
  // A Stop of one output ends the wait of a run of that one alone.
  const stop = (output?: string) => {
    if (output === undefined || wanted?.every((id) => id === output)) end();
  };
  me.outputs.waits.add(stop);
  signal?.addEventListener("abort", end, { once: true });
  if (signal?.aborted) end();
  refresh(me);
  waiting.catch(() => {});
  try {
    return await Promise.race([waiting, ended]);
  } finally {
    signal?.removeEventListener("abort", end);
    me.outputs.waits.delete(stop);
    if (!me.disposed) refresh(me);
  }
}

async function runMany(
  me: Parts,
  run: RunInfo,
  wanted: string | readonly string[] | undefined,
  options: RunOptions,
  over: (id: string) => boolean,
  handed?: () => void,
): Promise<RunResult> {
  if (me.disposed) throw disposedError();
  begin(me);
  askAgain(me);
  const named = typeof wanted === "string" ? [wanted] : wanted;
  const goes = await awaited(me, named, options.signal);
  if (me.disposed) throw disposedError();
  if (!goes)
    return { run, outputs: Object.fromEntries((named ?? []).map((id) => [id, nothing(me, id)])) };
  const conn = me.session.placing ? await placed(me) : (me.session.conn as Connection);
  // Foreign code waits for the reader's own Run (D105): the kernel refuses, before anything starts.
  const by = options.by ?? "site";
  const check = questionOf(by, handed);
  // Now: the press may be too old to count once the engine is there.
  const asks = asksBy(me, by, check);
  try {
    // A press for another program than the one that is there (D230) starts nothing.
    check?.();
    conn.admission.admit(makeWhy(me, by));
    admitBeside(me, conn, by, true);
    const behind = handed && askers.get(handed);
    // Its own question (`CorePort.asks`) is no other run's that takes it along.
    const taken = behind && behind.conn !== conn;
    // Throws where that run will be refused there itself: this one does not begin.
    if (taken && conn.remote.goesWith(behind, makeWhy(me, "site", besideKeys(me)).document))
      me.session.along = { engine: conn.engineId, text: ownText(me) };
  } catch (error) {
    refused(me, conn, run, wanted, by, error);
    throw error;
  }
  run.by = conn.admission.reader(by) ? "reader" : "site";
  // The reader's agreement to send the code to the site's remote (D93, D115): only a press through
  // an element that names its host carries it. A press without it is held back, and the view asks.
  const again = wanted === undefined ? undefined : (by: Event) => me.model.run(wanted, { by });
  if (holds(me, conn, run.by, by, undefined, again)) return { run, outputs: {} };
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
    await me.model.activate(isAutorun(by) ? {} : { by });
    return result;
  }
  const first = manifest.outputs.find((o) => o.id === ids[0]);
  run.trigger = first ? ownTrigger(first) : "run";
  const { ceiling, clear } = ceilingOf(me);
  const coming = new Set(ids);
  me.outputs.coming.add(coming);
  try {
    for (const id of ids) {
      if (over(id) || options.signal?.aborted || ceiling.signal.reason instanceof OtherProgram) {
        coming.delete(id);
        result.outputs[id] = nothing(me, id);
        continue;
      }
      result.outputs[id] = await produce(me, id, by, undefined, {
        options,
        run,
        ceiling,
        asks,
        begins: () => coming.delete(id),
        ...(handed ? { handed } : {}),
      });
    }
  } finally {
    clear();
    me.outputs.coming.delete(coming);
    // Who waits for an output that it did not come to hears of it (`runNeeded`).
    if (!me.disposed) refresh(me);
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
    if (me.outputs.going.has(id)) continue;
    const state: OutState = me.outputs.outs.get(id) ?? { items: [], status: "idle", seeded: false };
    me.outputs.outs.set(id, state);
    state.run = run;
    state.live = false;
    state.status = "failed";
    state.error = errorOf(error);
    delete state.step;
    // As a run that could not start: what an earlier run showed stays, as that (D229).
    if (state.items.length > 0) state.next = textNow(me, id);
    else show(me, id, [], true);
    outputMoved(me, id);
    emit(me, id, true);
  }
}

/** What a run of the output that starts now is of. */
function textNow(me: Parts, id: string): RunText {
  const { hash, firstLine } = composedDocument(me);
  return { code: me.model.code, firstLine, documentHash: hash, args: argsFor(me, id) };
}

/**
 * The run that each question belongs to, by the question as `beforeRun` gets it: what the reader's run has another
 * playground run first goes to the site's remote with it (D249).
 */
const askers = new WeakMap<() => void, RunBehind>();

/** The question of a run by `by` here, for what it has other playgrounds run: `check`, its own or the one it was handed, or one of its own that never refuses. */
export function asksBy(me: Parts, by: By, check = questionOf(by)): () => void {
  const guard = check ?? (() => {});
  const conn = me.session.conn;
  // Handed on from cell to cell, it stays that of the run that began it.
  if (conn && !askers.has(guard)) {
    conn.remote.begins(by, guard);
    askers.set(guard, { conn, guard });
  }
  return guard;
}

/** `CorePort.held`. */
export function heldNow(me: Parts, by: By, again: (by: Event) => Promise<unknown>): boolean {
  const { conn } = me.session;
  if (!conn?.admission.reader(by)) return false;
  admitBeside(me, conn, by, true);
  return holds(me, conn, "reader", by, undefined, again);
}

function ownTrigger(o: OutputDecl): "run" | "change" | "demand" {
  return o.triggers.includes("run") ? "run" : o.triggers.includes("demand") ? "demand" : "change";
}

/**
 * Produces one output and settles with what the run gave, after its final event. A run of the same
 * output that is under way ends first, as `cancelled`.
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
    /** The question of the run this one runs for (`run()`). */
    handed?: () => void;
    /** The run's question for what it has other playgrounds run, where it began before this (`asksBy`). */
    asks?: () => void;
    /** Hears that the output runs now. */
    begins?: () => void;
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
  if (by === "auto" && holds(me, l, "auto", "auto")) {
    // Nor was it tried: it comes once the reader agrees and turns to the playground (`produceDue`).
    me.outputs.autoTried.delete(id);
    return nothing(me, id);
  }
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
  me.outputs.going.get(id)?.leave(info.by === "reader" ? stopped() : SUPERSEDED);
  const controller = new AbortController();
  // What ends this output: a later run or `cancel()`, the caller's signal, the run's ceiling.
  // Joined, not forwarded by a listener, so a signal that outlives the run holds nothing of it.
  const signal = AbortSignal.any(
    [controller.signal, options.signal, extra.ceiling?.signal].filter((s) => s !== undefined),
  );
  const fresh = !extra.action;
  let doc = composedDocument(me);
  // A run of an output that keeps a session names it on any trigger but `change`, which runs in
  // a fresh environment (D145).
  const keeps = fresh && keepsSession(decl) && kind !== "change";
  const state: OutState = me.outputs.outs.get(id) ?? { items: [], status: "idle", seeded: false };
  /** The reader's typing brought it, not their press (D193): `followTyping`. */
  const typed = by === "auto" && kind === "run";
  /**
   * Throws `OtherProgram` once the run is not to be: it is by a press for a program that is there no more, or
   * runs for one (D230). Asked before each thing that runs for it, a cell it builds on, and then with the run
   * itself as the kernel sends it. None for any other run.
   */
  const check = questionOf(by, extra.handed);
  const asks = extra.asks ?? asksBy(me, by === "auto" ? "site" : by, check);
  // What a refusal leaves of a run that nobody pressed for (an autorun, D123; an output that follows
  // the code or the typing, or comes once the engine is there), or of a run whose program is
  // gone (D230): the output as it was.
  const before = { ...state, items: [...state.items] };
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
  state.live = by === "auto" || options.live === true;
  if (state.live)
    state.quiet = setTimeout(() => {
      delete state.quiet;
      outputMoved(me, id);
    }, QUIET_MS);
  // What an earlier run showed stays until this one has items, or ends with none of its own: its
  // first take the place (D229). An item's action adds to what is there.
  const text = textNow(me, id);
  const over = fresh && state.items.length > 0;
  if (over) state.next = text;
  else {
    Object.assign(state, text);
    if (fresh) show(me, id, [], true);
  }

  // What the run printed and no event has told: one tells all that a turn brings, since each
  // carries the whole output, and a loop prints thousands of messages (D133).
  let printed: Item[] = [];
  /** Whether foreign code gives this run's items: said by the engine it goes to. */
  let foreign = false;
  /** Whether the next items take the place of an earlier run's: until then this one shows none. */
  let first = over;
  const tell = () => {
    if (printed.length === 0) return;
    const items = printed;
    printed = [];
    if (me.outputs.going.get(id) !== mine) return;
    // Nothing to show yet: what an earlier run showed stays.
    if (first && items.every((item) => item.op === "clear")) return;
    show(me, id, items, first, foreign);
    first = false;
    outputMoved(me, id);
    emit(me, id, false);
  };

  /** What the run gave, once it is over. */
  let gave: OutputSnapshot | undefined;
  /** Ends the run, once. `stays`: it did not end by itself, so its text does not start again by itself. */
  const finish = (status: OutputStatus, error?: unknown, stays = false): OutputSnapshot => {
    // What it printed and no event has told is its own still. A listener of that may end the run.
    tell();
    if (gave) return gave;
    me.outputs.going.delete(id);
    if (stays) state.stopped = doc.hash;
    state.status = status;
    delete state.step;
    clearTimeout(state.quiet);
    delete state.quiet;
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
    // Before its listeners hear, who may do anything to the output.
    gave = givenOf(me, id);
    emit(me, id, true);
    return gave;
  };
  /** Ends a run that did not end by itself. */
  const ended = (status: OutputStatus, error?: unknown) => finish(status, error, true);
  /** Ends a run whose signal says that it is over, as the signal says why. */
  const aborted = (): OutputSnapshot => {
    const { reason } = signal;
    if (reason instanceof PlaygroundError && reason.code === "timeout")
      return ended("timeout", reason);
    return reason === SUPERSEDED ? finish("cancelled") : ended("cancelled");
  };
  const mine: Going = {
    controller,
    signal,
    leave: (reason) => {
      controller.abort(reason);
      aborted();
    },
  };
  me.outputs.going.set(id, mine);
  extra.begins?.();
  // An output that follows the code, and an autorun, are nobody's act: the Reset can still be undone.
  if (by !== "auto" && !isAutorun(by)) resetStands(me);
  outputMoved(me, id);
  emit(me, id, false);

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
    for (const before of [...me.hosts.hooks.beforeRun])
      await until(signal, Promise.resolve(before(info.by, asks, signal)));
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
        if (me.outputs.going.get(id) !== mine) return;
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
              // A question that stands is still about the press that was held back.
              askedBy.set(me.model, { ...askedBy.get(me.model), by });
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
    // A file that another playground makes came while the run waited for it (D262): the result is of that one.
    const now = composedDocument(me);
    if (now.text === doc.text) {
      doc = now;
      (state.next ?? state).documentHash = now.hash;
    }
    const firstLine = (sent ?? doc).firstLine;
    (state.next ?? state).firstLine = firstLine;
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
      ...(check ? { guard: check } : {}),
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
    // As they are now, with the text: the engine may have taken a while to start.
    const reader = pagesAlone(me, by) ? undefined : me.outputs.given?.(id);
    const own = laidOver(reader, pageArgs(me, id));
    if (fresh) (state.next ?? state).args = own;
    const page = pageSettings(decl, own);
    // The call's stand in place of the page's (D252), and what the reader set stays beside them.
    const args = options.args === undefined ? page.args : laidOver(options.args, reader);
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
            ...(args === undefined ? {} : { args }),
            ...inputsOf(decl, runInputs(me, id, options, kind, by), page.options),
            // The model's name, never a feature's (D145).
            ...(session === undefined ? {} : { session }),
          },
          asking,
        );
    if (signal.aborted) throw signal.reason ?? new DOMException("", "AbortError");
    tell();
    drawing?.end();
    tell();
    // A listener of the last words may have ended the run: what shows is another's now.
    if (gave) return gave;
    show(me, id, result.items ?? [], first, foreign);
    return finish(result.status);
  };
  try {
    return await run();
  } catch (error) {
    drawing?.end();
    // A later run or a Reset took the output: the run ended there.
    if (gave) return gave;
    // An autorun the kernel refused (its text, a part or the remote changed since the switch
    // weighed it), or a run that came by itself (a stranger's text that the reader admitted for a
    // check alone, D157), draws nothing: the output is as it was, and the ordinary Run stays (D123). So does
    // a press for a program that is there no more (D230).
    const other = error instanceof OtherProgram;
    if (
      other ||
      (!check &&
        (isAutorun(by) || by === "auto") &&
        error instanceof PlaygroundError &&
        /^(foreign-code|remote-consent)$/.test(error.code))
    ) {
      // Nor is what the same press would run next.
      if (other) extra.ceiling?.abort(error);
      me.outputs.going.delete(id);
      clearTimeout(state.quiet);
      me.outputs.outs.set(id, before);
      outputMoved(me, id);
      // The run's listeners heard it start: it ends for them with nothing, and the output is as it was.
      gave = { ...nothing(me, id), ...text };
      fire(me, "playground-items", { ...gave, run: info, final: true } satisfies ItemsDetail);
      // The run that waits for this one hears that it did not run, and ends the same way.
      if (extra.handed) throw error;
      return gave;
    }
    if (signal.aborted) return aborted();
    if (error instanceof DOMException && error.name === "AbortError") return ended("cancelled");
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
 * feature holds, which the reader may have typed or chosen. So does one that shows what a check reached on the
 * site's remote, until the reader's first Run there (D249). The hooks still hear of the run.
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
  return pagesAlone(me, by) ? named : inputs;
}

/** Whether a run is wholly the page's, with nothing that the reader set: an autorun, and what a check shows at a remote. */
function pagesAlone(me: Parts, by: By | "auto"): boolean {
  const { conn } = me.session;
  const shows = isShown(by) && conn && reachesRemote(conn, "outputs") && !conn.remote.follows;
  return isAutorun(by) || shows === true;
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

export async function act(me: Parts, given: ActOptions): Promise<RunResult> {
  if (me.disposed) throw disposedError();
  const asked = forAct(given);
  const { output, item, action, args, by = "site" } = asked;
  if (!isCurrent(me, output))
    throw new PlaygroundError(
      "cancelled",
      `the output "${output}" is not live: its buttons belong to another run or to older code`,
      { output },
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
    isCurrent(me, output) ? me.model.act({ ...asked, by }) : me.model.run(output, { by });
  if (conn && holds(me, conn, run.by, by, undefined, again)) return { run, outputs: {} };
  const snapshot = await produce(me, output, by, "demand", {
    run,
    action: { id: action, item, ...(args === undefined ? {} : { args }) },
  });
  return { run, outputs: { [output]: snapshot } };
}
