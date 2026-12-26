/**
 * The kit's check of runs at the same time (docs/plan.md D183, docs/protocol.md §5.2). The playgrounds
 * of a page share a package's workers, so a second run may be asked for while the first one waits for
 * a timer, an `await` or the reader's line. Each must give what it gives alone.
 *
 * On workers of its own, those that serve `outputs`, the kit sends in one go:
 *
 * - Run on two examples, one with another status than the first where there is one;
 * - another output of the first example, a live one (`change`) where there is one;
 * - twice a program that waits: the option `waits`, or the example that waited longest;
 * - twice an example that asks for a line (`playground/input`), each with lines of its own;
 * - a button of an item (`playground/action`);
 * - a run that is stopped (`$/cancelRequest`).
 *
 * Then, where something waits, all of them again in the opposite order. A line is typed, and the run stopped, once nothing
 * more happens by itself: until then each run that waits is under way beside all the others.
 *
 * What a run gives alone is known from the kit's checks of every example (`Alone`), or found here
 * first. One that gives something else beside the others is run alone twice more, on new workers: if the
 * two differ, the run is not judged. Numbers count only where they are another run's, and both runs give the
 * same each time alone, for a time or a count of the runs is not (`steady`).
 *
 * Whether a run waits is measured while it is alone: the kit asks the worker something else all the
 * while (`listener`), and a worker that computes does not answer. A package none of whose runs waits
 * passes, and the kit says that this proves nothing. One whose runs wait and yet never overlap passes
 * too, and the kit says what that costs a page (`inTurn`).
 *
 * A worker that ends by itself fails the check with its words, in a round, in a run alone or after the last
 * one: each session asks its workers to shut down and hears by that whether one ended (`Session.close`).
 */
import { isDeepStrictEqual } from "node:util";
import { clientCapabilities } from "../../core/queries/client.ts";
import { Client } from "../../kernel/node.ts";
import {
  applyItems,
  checkItem,
  declaredFeatures,
  type DocumentContext,
  type Id,
  isResponse,
  type Item,
  type Manifest,
  METHOD,
  NO_CONTEXT,
  type OutputDecl,
  parseMessage,
  type ProduceParams,
  type ProduceResult,
  type Range,
  request,
  streamedItems,
  type Trigger,
  validate,
  workersFor,
} from "../../protocol/index.ts";
import type { NodeWorker } from "../node-host.ts";
import { connect, serving, type StartedWorker } from "../workers.ts";

/** How long the kit waits between two questions to a worker, in ms. */
const PAUSE_MS = 1;
/** How long it waits for the answer to one, in ms: a worker that computes gives none. */
const ANSWER_MS = 1000;
/** A run waited if its worker answered so many questions meanwhile. */
const WAITED = 4;
/** Nothing more happens by itself once no run said anything for so long, in ms. */
const QUIET_MS = 50;
/** The same for a worker that answers no question: it may compute. */
const DEAF_MS = 5000;
/**
 * A remote closes a client that sends more than 100 messages in a second (`framesPerSecond`,
 * docs/remote.md). Of the kit's questions it gets `BURST` at once, then `PER_SECOND`; of what the
 * rounds send, `FRAMES` a second, `PER_RUN` for each run.
 */
const BURST = 10;
const PER_SECOND = 20;
const FRAMES = 50;
const PER_RUN = 4;
/** Ids that the router, which counts from 1, does not give: a worker is promised integers. */
const FIRST_ID = 1_000_000;
/** The most examples tried for one that asks for a line, and for one that waits. */
const ASKING = 8;
const WAITING = 2;
/** So often a run alone must give the same numbers for them to count. */
const STEADY = 5;
/** What the kit types for each of the two runs that ask; then their input ends. */
const LINES = [
  ["11", "12"],
  ["21", "22"],
] as const;

const ADVICE =
  "Runs that are under way at the same time share a state here, such as a console, an instance or a " +
  "variable that says who prints. Keep that state for each run, or begin a run when the one before " +
  "has ended, as `serve()` does for an output that `sideBySide` does not name (docs/guide.md, " +
  '"Runs at the same time").';

const IN_TURN =
  "the runs go in turn, so a program that waits holds up every other playground of the page. If each " +
  "run has a state of its own, name the output in `sideBySide` of `serve()` (docs/guide.md, " +
  '"Runs at the same time")';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const onRemote = (started: readonly StartedWorker[]): boolean =>
  started.some((s) => "closedWith" in s.node);

/** Asks the worker that serves the outputs for a method no worker has: whether it answered. */
export function listener(started: readonly StartedWorker[]): () => Promise<boolean> {
  const channel = serving(started, "outputs")?.node.channel;
  const waiting = new Map<Id, () => void>();
  let next = FIRST_ID;
  channel?.subscribe((text) => {
    const message = parseMessage(text);
    if (!(message instanceof Error) && isResponse(message) && message.id !== null)
      waiting.get(message.id)?.();
  });
  const bounded = onRemote(started);
  let left = BURST;
  let at = performance.now();
  /** Resolves when a remote may be asked again. */
  const turn = async () => {
    if (!bounded) return;
    const now = performance.now();
    left = Math.min(BURST, left + ((now - at) / 1000) * PER_SECOND) - 1;
    at = now;
    if (left < 0) await sleep((-left / PER_SECOND) * 1000);
  };
  return async () => {
    await turn();
    return new Promise((resolve) => {
      const id = next++;
      const end = (answered: boolean) => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve(answered);
      };
      const timer = setTimeout(() => end(false), ANSWER_MS);
      waiting.set(id, () => end(true));
      channel?.send(JSON.stringify(request(id, "playground/conformance", {})));
    });
  };
}

/** Counts how often the worker hears something else, until `stop` gives the count. */
export function hearing(hears: () => Promise<boolean>): { stop(): number } {
  let heard = 0;
  let over = false;
  void (async () => {
    while (!over) {
      if ((await hears()) && !over) heard++;
      await sleep(PAUSE_MS);
    }
  })();
  return {
    stop: () => {
      over = true;
      return heard;
    },
  };
}

/** The range an output that needs one is asked with: all of `text`, or an empty one at the caret. */
export function rangeOf(
  output: Pick<OutputDecl, "needs">,
  text: string,
  caret: "start" | "end" = "start",
): Range {
  const lines = text.split("\n");
  const start = { line: 0, character: 0 };
  const end = { line: lines.length - 1, character: (lines.at(-1) ?? "").length };
  const at = caret === "end" ? end : start;
  return output.needs === "position" ? { start: at, end: at } : { start, end };
}

/** A run as a host asks for it. */
interface Asked {
  /** What it runs: an example's name. */
  readonly of: string;
  readonly text: string;
  readonly beside: DocumentContext;
  readonly params: Omit<ProduceParams, "textDocument">;
}

/** What an output gave on an example while nothing else ran. */
export interface Alone extends Asked {
  readonly status: ProduceResult["status"];
  readonly items: readonly Item[];
  /** How often the worker heard something else meanwhile (`hearing`). */
  readonly heard: number;
}

/** What must be the same alone and beside others: the text of each stream, the other items in order. */
interface Shown {
  /** How it ended, as a sentence says it of a run. */
  readonly ended: string;
  readonly streams: Readonly<Record<string, string>>;
  readonly items: readonly string[];
}

const withStatus = (status: ProduceResult["status"]): string => `ended with status ${status}`;

function shownOf(ended: string, given: readonly Item[]): Shown {
  const streams: Record<string, string> = {};
  const items: string[] = [];
  for (const item of applyItems([], given)) {
    if (item.kind === "text/x-ansi") {
      const { stream, text } = item.data as { stream: string; text: string };
      streams[stream] = (streams[stream] ?? "") + text;
      continue;
    }
    // Names the worker makes up, which may count its runs.
    const { id: _id, ref: _ref, ...rest } = item;
    items.push(JSON.stringify(rest));
  }
  return { ended, streams, items };
}

const same = (a: Shown | undefined, b: Shown | undefined): boolean => isDeepStrictEqual(a, b);

const asIs = (shown: Shown | undefined): Shown | undefined => shown;

/** `shown` with every number as "#". */
function numberless(shown: Shown | undefined): Shown | undefined {
  if (!shown) return undefined;
  const plain = (text: string) => text.replace(/\p{N}+([.,]\p{N}+)*/gu, "#");
  const streams = Object.entries(shown.streams).map(([name, text]) => [name, plain(text)]);
  return { ...shown, streams: Object.fromEntries(streams), items: shown.items.map(plain) };
}

interface Sent extends Asked {
  /** What it gives alone; absent when that is what the kit wants to know. */
  readonly alone?: Shown;
  /** What the kit types when it asks for a line; without it, its input ends. */
  readonly lines?: readonly string[];
  /** Runs it first, then sends the first button its items offer. */
  readonly press?: true;
  /** Stops it while others are under way, and does not judge what it gives. */
  readonly stop?: true;
}

/** A run that was sent. */
interface Run {
  readonly sent: Sent;
  readonly id: Id;
  readonly items: Item[];
  /** Whether it asked for a line, and how many it got. */
  asked: boolean;
  typed: number;
  /** Answers the line it asks for now; `refuse`, as a host answers for a run that was stopped. */
  asking?: { answer(): void; refuse(): void } | undefined;
  stopped: boolean;
  /** How often the worker heard something else before this run ended. */
  heard: number;
  /** When its worker first said something of it, and when it ended, in the count of all their words. */
  began?: number;
  ended?: number;
  /** What it gave, once it ended. */
  shown?: Shown;
}

/**
 * Whether of `runs`, which all wait, each began only when the one before had ended. Runs of which the
 * worker said nothing before they ended prove nothing.
 */
function inTurn(runs: readonly Run[]): boolean {
  const known = runs
    .filter((r) => r.began !== undefined && r.ended !== undefined)
    .toSorted((a, b) => (a.began as number) - (b.began as number));
  return (
    known.length > 1 &&
    known.every((r, i) => i === 0 || (r.began as number) > (known[i - 1]?.ended as number))
  );
}

interface Session {
  /**
   * Sends all of `sent` in one go, and resolves once each has ended but the one that is stopped.
   * `served`: which of the runs that wait for a line gets it before the others.
   */
  round(sent: readonly Sent[], served?: "first" | "last"): Promise<readonly Run[]>;
  /** The first worker that ended by itself, with why, as far as the kit has heard. */
  fallen(): string | undefined;
  /**
   * Ends the workers, and gives `fallen`. It asks them something first, then to shut down: a worker that
   * ended at the last thing it was told has done so before it answers. `now`: without asking. A second call
   * does nothing, and gives what the first gave.
   */
  close(now?: "now"): Promise<string | undefined>;
}

interface Chosen {
  readonly worker: Manifest["workers"][number];
  readonly start: () => NodeWorker;
}

/** Starts the workers, and initializes them as a page does. */
async function startSession(
  manifest: Manifest,
  chosen: readonly Chosen[],
  features: readonly string[],
  patience: number,
): Promise<Session> {
  const started = chosen.map((c) => ({ worker: c.worker, node: c.start() }));
  const connected = connect(started);
  const { router } = connected;
  const client = new Client(router);
  const hears = listener(started);
  const fallen = () => connected.fallen().map(({ id, why }) => `worker ${id}: ${why}`)[0];
  /** Whether a run was given up: its worker may compute, and answer nothing more. */
  let deaf = false;
  const end = async (now?: "now"): Promise<string | undefined> => {
    if (!deaf && !now) {
      await hears();
      // One that has nothing to do needs no longer; a worker that never answers costs this each time.
      const timeoutMs = Math.min(patience, DEAF_MS);
      await client.request("shutdown", undefined, { timeoutMs }).result.catch(() => {});
    }
    const fell = fallen();
    client.close();
    router.close();
    await Promise.all(started.map((s) => s.node.terminate()));
    return fell;
  };
  let ended: Promise<string | undefined> | undefined;
  const close: Session["close"] = (now) => {
    ended ??= end(now);
    return ended;
  };
  try {
    await Promise.all(started.map((s) => s.node.ready));
    const params = {
      processId: null,
      rootUri: null,
      locale: "en",
      capabilities: clientCapabilities(features),
    };
    await client.request("initialize", params, { timeoutMs: patience }).result;
    client.notify("initialized", {});
  } catch (error) {
    deaf = true;
    await close();
    throw error;
  }

  const running = new Map<Id, Run>();
  /** Counts what the workers say of the runs. */
  let words = 0;
  const valid = (raw: readonly unknown[]) =>
    raw.map(checkItem).filter((item): item is Item => typeof item !== "string");
  client.onNotification(METHOD.items.name, (params) => {
    words++;
    const said = streamedItems(params);
    const run = said && running.get(said.request);
    if (!run) return;
    run.began ??= words;
    run.items.push(...valid(said.items));
  });
  client.onNotification(METHOD.progress.name, () => {
    words++;
  });
  client.onRequest(METHOD.input.name, (params) => {
    words++;
    const asks = validate(METHOD.input.params, params);
    const run = asks.ok ? running.get(asks.value.request) : undefined;
    if (!run || run.stopped) throw new Error("the run was stopped");
    run.asked = true;
    const { lines } = run.sent;
    if (!lines) return { eof: true };
    return new Promise((resolve, reject) => {
      const end = (then: () => void) => () => {
        run.asking = undefined;
        then();
      };
      run.asking = {
        answer: end(() => {
          const text = lines[run.typed++];
          resolve(text === undefined ? { eof: true } : { text });
        }),
        refuse: end(() => reject(new Error("the run was stopped"))),
      };
    });
  });

  const bounded = onRemote(started);
  let sentAt: number[] = [];
  /** Resolves when a remote takes `count` more runs. */
  const room = async (count: number) => {
    const wanted = Math.min(count * PER_RUN, FRAMES);
    while (bounded) {
      const now = performance.now();
      sentAt = sentAt.filter((time) => now - time < 1000);
      if (sentAt.length + wanted <= FRAMES) break;
      await sleep(PAUSE_MS);
    }
    sentAt.push(...Array<number>(wanted).fill(performance.now()));
  };

  let opened = 0;
  const open = ({ text, beside }: Asked): string => {
    const uri = `playground:///conformance/together-${++opened}${manifest.extensions[0] ?? ""}`;
    client.notify(METHOD.documentContext.name, { ...beside, textDocument: { uri, version: 1 } });
    const languageId = manifest.languageId ?? manifest.id;
    client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId, version: 1, text },
    });
    return uri;
  };
  const send = (sent: Sent, method: string, params: object): Run => {
    const pending = client.request<ProduceResult>(method, params);
    const { id } = pending;
    const run: Run = { sent, id, items: [], asked: false, typed: 0, stopped: false, heard: 0 };
    running.set(id, run);
    const end = (how: string, more: readonly unknown[] = []) => {
      run.ended = ++words;
      running.delete(id);
      run.items.push(...valid(more));
      run.shown ??= shownOf(how, run.items);
    };
    pending.result.then(
      ({ status, items }) => end(withStatus(status), items),
      (error: unknown) => end(`failed (${error instanceof Error ? error.message : String(error)})`),
    );
    return run;
  };

  const round: Session["round"] = async (sent, served = "first") => {
    // The buttons to press, each of a run of its own that has ended.
    const buttons = new Map<Sent, object>();
    for (const one of sent) {
      if (!one.press) continue;
      const { press: _, ...made } = one;
      const [run] = await round([made]);
      const item = applyItems([], run?.items ?? []).find(offers);
      const action = item?.actions?.[0];
      buttons.set(one, { item: item?.id, action: action?.id, args: action?.args });
    }
    await room(sent.length);
    const uris = sent.map(open);
    const runs = sent.map((one, i) => {
      const textDocument = { uri: uris[i] };
      const button = buttons.get(one);
      return button
        ? send(one, METHOD.action.name, { output: one.params.output, textDocument, ...button })
        : send(one, METHOD.produce.name, { ...one.params, textDocument });
    });
    const left = () => runs.filter((r) => r.shown === undefined);
    let heard = 0;
    let last = words;
    let since = performance.now();
    while (left().some((r) => !r.sent.stop)) {
      const free = await hears();
      const under = left();
      if (free) heard++;
      if (free) for (const run of under) run.heard++;
      // The limit is for the time in which no run says or ends anything: one that begins only when
      // the one before has ended has all of it from then on.
      if (words !== last) since = performance.now();
      last = words;
      const silent = performance.now() - since;
      if (silent > patience) {
        deaf = true;
        for (const run of under) run.shown = shownOf(`gave no answer in ${patience} ms`, run.items);
        break;
      }
      const waiting = silent > (free ? QUIET_MS : DEAF_MS);
      const stop = under.find((r) => r.sent.stop && !r.stopped);
      const asking = under.filter((r) => r.asking);
      // One that asks for a line waits as long as the kit likes; any other may end at any time.
      const now = !stop?.sent.lines && (heard >= WAITED || under.length < runs.length);
      if (stop && (waiting || now)) {
        stop.stopped = true;
        client.notify("$/cancelRequest", { id: stop.id });
        stop.asking?.refuse();
        words++;
      } else if (waiting && asking.length > 0) {
        (served === "first" ? asking[0] : asking.at(-1))?.asking?.answer();
        words++;
      }
      await sleep(PAUSE_MS);
    }
    for (const run of runs) running.delete(run.id);
    for (const uri of uris) client.notify("textDocument/didClose", { textDocument: { uri } });
    return runs;
  };
  return { round, fallen, close };
}

/** Whether an item offers a button. */
const offers = (item: Item): boolean => item.id !== undefined && (item.actions?.length ?? 0) > 0;

const quoted = (lines: readonly string[]): string => {
  const text = JSON.stringify(lines.join("\n"));
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
};

const nameOf = ({ sent }: Run): string => {
  const what = `${sent.press ? "a button of " : ""}${sent.params.output} on ${sent.of}`;
  return sent.stop ? `${what} (a copy that the kit stops)` : what;
};

/** What a run showed, line by line and item by item. */
const partsOf = (shown: Shown | undefined): string[] =>
  shown === undefined
    ? []
    : [...Object.values(shown.streams).flatMap((text) => text.split("\n")), ...shown.items].filter(
        (part) => part !== "",
      );

/** The parts of `shown` that `other` has not, or has less often. */
function beyond(shown: Shown | undefined, other: Shown | undefined): string[] {
  const rest = partsOf(other);
  return partsOf(shown).filter((part) => {
    const at = rest.indexOf(part);
    if (at >= 0) rest.splice(at, 1);
    return at < 0;
  });
}

/** A run that gave something else beside `runs` than `alone`, compared as `read` gives it. */
interface Fault {
  readonly run: Run;
  readonly alone: Shown | undefined;
  readonly runs: readonly Run[];
  readonly read: typeof asIs;
}

/**
 * A fault in words. `near`: the run that has the text `run` lacks, and the one that gives the text it has too
 * much; where there is neither, the words name all of the others.
 */
function describe({ run, alone, runs, read }: Fault): { said: string; near: readonly Run[] } {
  const others = runs.filter((r) => r !== run);
  const more = beyond(read(run.shown), read(alone));
  const less = beyond(read(alone), read(run.shown));
  const giver = others.find((o) => partsOf(read(o.sent.alone)).some((p) => more.includes(p)));
  const taker = others.find((o) =>
    beyond(read(o.shown), read(o.sent.alone)).some((p) => less.includes(p)),
  );
  const what: string[] = [];
  if (run.shown?.ended !== alone?.ended)
    what.push(`it ${run.shown?.ended}, alone it ${alone?.ended}`);
  if (more.length > 0)
    what.push(
      `it gave ${quoted(more)} more than alone${giver ? `, as ${nameOf(giver)} does` : ""}`,
    );
  if (less.length > 0)
    what.push(
      `it did not give ${quoted(less)}${taker ? `, which came with ${nameOf(taker)}` : ""}`,
    );
  if (what.length === 0) what.push("it gave the same in another order, or on another stream");
  const near = [...new Set([giver, taker].filter((o) => o !== undefined))];
  const beside = (near.length > 0 ? near : others).map(nameOf);
  const said = `${nameOf(run)}, sent together with ${beside.join(", ")}: ${what.join("; ")}`;
  return { said, near };
}

/** What the check needs of the kit. */
export interface TogetherCheck {
  readonly manifest: Manifest;
  readonly chosen: readonly Chosen[];
  /** What each output gave on each example, for each trigger it declares. */
  readonly alone: readonly Alone[];
  /** The option `waits`. */
  readonly waits: { readonly text: string } | undefined;
  /** Whether the variant declares `checking`, which the kit then names. */
  readonly checking: boolean;
  /** How long the workers may say nothing, in ms. */
  readonly patience: number;
  readonly note: (ok: boolean, message?: string) => void;
}

export async function checkTogether(check: TogetherCheck): Promise<void> {
  const { manifest, alone, note } = check;
  const output = manifest.outputs.find((o) => o.triggers.includes("run")) ?? manifest.outputs[0];
  const trigger: Trigger = output?.triggers.includes("run")
    ? "run"
    : (output?.triggers[0] ?? "run");
  const isRun = ({ params }: Alone) => params.output === output?.id && params.trigger === trigger;
  const examples = alone.filter(isRun);
  const [first] = examples;
  if (!output || !first) return;
  const input = manifest.workers.flatMap(declaredFeatures).includes("input");
  const serving = workersFor(manifest, ["outputs"]);
  const start = () =>
    startSession(
      manifest,
      check.chosen.filter((_, i) => serving.includes(i)),
      [...(check.checking ? ["checking"] : []), ...(input ? ["input"] : [])],
      check.patience,
    );
  let session: Session | undefined;
  /** A run with nothing beside it, on the workers of now. */
  const solo = async (sent: Sent): Promise<Run | undefined> => {
    const { alone: _alone, stop: _stop, ...only } = sent;
    return (await session?.round([only]))?.[0];
  };
  /** The same with what it gives alone, for a run that the kit's other checks did not make. */
  const known = async (sent: Sent): Promise<Sent> => {
    const shown = (await solo(sent))?.shown;
    return shown ? { ...sent, alone: shown } : sent;
  };
  /** Whether a run waits. What a worker loads at the first run of a program is no wait of its. */
  const waited = async (sent: Sent): Promise<boolean> => {
    await solo(sent);
    return ((await solo(sent))?.heard ?? 0) >= WAITED;
  };
  const again = ({ of, text, beside, params, status, items }: Alone): Sent => ({
    ...{ of, text, beside, params },
    alone: shownOf(withStatus(status), items),
  });
  /** Whether `sent` alone gives `shown` each time, its numbers too. */
  const steady = async (sent: Sent, shown: Shown | undefined): Promise<boolean> => {
    if (!same(sent.alone, shown)) return false;
    for (let n = 0; n < STEADY; n++) if (!same((await solo(sent))?.shown, shown)) return false;
    return true;
  };
  /**
   * What is wrong with `runs`. Each that gave something else than alone is run alone on new workers
   * first; `differs` is told those that never give the same. A worker that ends there needs no other run
   * for it: that is said in its words, not as a fault of mixed runs.
   */
  const judge = async (runs: readonly Run[], differs: Set<string>): Promise<string | undefined> => {
    const wrong = runs.filter((r) => !r.sent.stop && !same(r.shown, r.sent.alone));
    if (wrong.length === 0) return undefined;
    let fell = await session?.close();
    /** At most two faults, and the end of a worker that they do not name. */
    const mixed = (said: readonly string[]) => {
      const two = said.slice(0, 2);
      const more = [fell].filter((why) => why && !two.some((one) => one.includes(why)));
      return `${[...two, ...more].join(". Also ")}. ${ADVICE}`;
    };
    session = await start();
    const faults: string[] = [];
    const alike: Fault[] = [];
    for (const run of wrong) {
      const one = (await solo(run.sent))?.shown;
      const two = (await solo(run.sent))?.shown;
      if (session.fallen() !== undefined) break;
      if (!same(numberless(one), numberless(two))) {
        differs.add(nameOf(run));
        continue;
      }
      if (same(run.shown, one)) continue;
      const inNumbers = same(numberless(run.shown), numberless(one));
      const read = inNumbers || same(one, two) ? asIs : numberless;
      const fault: Fault = { run, alone: one, runs, read };
      const { said, near } = describe(fault);
      // Numbers alone prove a fault only as another's, where both runs give the same each time.
      if (inNumbers) {
        let proves = near.length > 0 && (await steady(run.sent, one));
        for (const { sent } of near) proves &&= await steady(sent, sent.alone);
        if (!proves) continue;
      }
      if (near.length > 0) faults.push(said);
      else alike.push(fault);
    }
    if (faults.length === 0 && alike.length === 0) return fell;
    const alone = await session.close();
    // What is only that worker's end is no fault of mixed runs; any other stands beside its words.
    const isFault = (said: string) => alone === undefined || !said.includes(alone);
    const real = faults.filter(isFault);
    const unnamed = alike.filter((fault) => isFault(describe(fault).said));
    fell = alone ?? fell;
    if (real.length > 0) return mixed(real);
    const [any] = unnamed;
    if (!any) return alone;
    // No text says which of the others it was: the first two that do it by themselves, on workers
    // that no other pair left a mark on.
    for (const { run, alone: one, read } of unnamed)
      for (const other of runs) {
        if (other === run) continue;
        session = await start();
        const pair = runs.filter((r) => r === run || r === other).map((r) => r.sent);
        const made = await session.round(pair);
        await session.close("now");
        const got = made.find((r) => r.sent === run.sent);
        if (got && !same(read(got.shown), read(one)))
          return mixed([describe({ run: got, alone: one, runs: made, read }).said]);
      }
    return mixed([describe(any).said]);
  };
  const copy = (sent: Sent): Sent => ({ ...sent, of: `a copy of ${sent.of}` });
  try {
    session = await start();
    // What a worker loads at its first run is no wait of a program's.
    await solo(again(first));

    const second = examples.find((a) => a.status !== first.status) ?? examples[1];
    const more = alone.filter((a) => a.of === first.of && !isRun(a));
    const other = more.find((a) => a.params.trigger === "change") ?? more[0];

    let program: Sent | undefined;
    let proved = false;
    if (check.waits) {
      const { text } = check.waits;
      const range = output.needs ? { range: rangeOf(output, text) } : {};
      const params = { output: output.id, trigger, ...range };
      program = await known({ of: "the program of `waits`", text, beside: NO_CONTEXT, params });
      proved = await waited(program);
    } else {
      const byWait = examples.toSorted((a, b) => b.heard - a.heard).slice(0, WAITING);
      for (const example of byWait) {
        if (proved) break;
        proved = example.heard >= WAITED && (await waited(again(example)));
        if (proved || !program) program = again(example);
      }
    }

    let asks: Sent[] = [];
    if (input)
      for (const { of, text, beside, params } of examples.slice(0, ASKING)) {
        const { stdin: _stdin, ...unread } = params;
        const typing = (lines: readonly string[]): Sent => ({
          ...{ text, beside, lines, params: unread },
          of: `${of} (its reader types ${lines.join(", ")})`,
        });
        const run = await solo(typing(LINES[0]));
        if (!run?.asked || !run.shown) continue;
        asks = [{ ...typing(LINES[0]), alone: run.shown }, await known(typing(LINES[1]))];
        break;
      }

    const button = alone.find((a) => applyItems([], a.items).some(offers));
    const press = button && (await known({ ...again(button), press: true }));

    const waiter = asks[0] ?? program;
    const all: Sent[] = [
      // First, so that what the others print goes to one that is judged, if to a wrong one.
      { ...(waiter ?? again(second ?? first)), stop: true },
      again(first),
      ...(other ? [again(other)] : []),
      second ? again(second) : copy(again(first)),
      // Not a second time if it is one of the two examples.
      ...(program && ![first.of, second?.of].includes(program.of) ? [program] : []),
      ...(program && (second || program.of !== first.of) ? [copy(program)] : []),
      ...asks,
      ...(press ? [press] : []),
    ];

    const differs = new Set<string>();
    const waits = proved || asks.length > 0;
    const waiters = asks.length > 0 ? asks : all.filter((s) => !s.stop && s.text === program?.text);
    let queued = waits;
    for (const served of waits ? (["first", "last"] as const) : (["first"] as const)) {
      // One that ended although no run failed beside another: its own words, and nothing of mixed runs.
      const fell = session.fallen();
      if (fell !== undefined) return note(false, fell);
      const made = await session.round(served === "first" ? all : all.toReversed(), served);
      const wrong = await judge(made, differs);
      if (wrong !== undefined) return note(false, wrong);
      queued &&= inTurn(made.filter((r) => waiters.includes(r.sent)));
    }

    const fell = await session.close();
    if (fell !== undefined) return note(false, fell);

    const lacks = [
      ...(other ? [] : ["another output"]),
      ...(press ? [] : ["a button"]),
      ...(asks.length > 0 ? [] : ["a line of input"]),
    ];
    const said = [
      ...(waits
        ? []
        : check.waits
          ? ["not proved: the program of `waits` does not wait, its worker hears nothing meanwhile"]
          : [
              "not proved: no example waits, so no run was under way beside another; if a program " +
                "can wait (for a timer, say), give one as the option `waits`",
            ]),
      ...(differs.size > 0
        ? [`not judged, for they differ from run to run: ${[...differs].join(", ")}`]
        : []),
      ...(queued ? [IN_TURN] : []),
      ...(lacks.length > 0 ? [`skipped, the package has none: ${lacks.join(", ")}`] : []),
    ];
    note(true, said.join("; ") || undefined);
  } catch (error) {
    note(false, String(error));
  } finally {
    await session?.close();
  }
}
