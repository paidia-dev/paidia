/**
 * The peer (`peer.ts`): what it sends, what it lets through and what it answers, over a worker the
 * test speaks for. The rows of methods this version does not have are made here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ErrorCodes,
  type Item,
  KINDS,
  type Message,
  METHOD,
  notification,
  PlaygroundError,
  type RequestMessage,
  request,
  success,
} from "../protocol/index.ts";
import { method } from "../protocol/methods.ts";
import { literal, map, number, object, optional, string, union } from "../protocol/schema.ts";
import { SUPERSEDED } from "./engine/rows.ts";
import { GRACE_MS, Peer, RpcError, type Speaker, STOP_MS, serve, Timeout } from "./peer.ts";

const requestId = union([number(), string()]);
const input = method({
  name: "playground/input",
  from: "worker",
  kind: "request",
  role: "outputs",
  during: ["playground/produce"],
  feature: { side: "host", name: "input" },
  limits: { pending: 1, holdMs: 500, answerBytes: 30 },
  params: object({ request: requestId, prompt: optional(string()) }),
  result: union([object({ text: string() }), object({ eof: literal(true) })]),
});
const step = method({
  name: "playground/step",
  from: "host",
  kind: "request",
  role: "outputs",
  admits: "check",
  feature: { side: "worker", name: "steps" },
  params: object({ to: string() }),
  result: object({ position: number() }),
});
const viewRange = method({
  name: "playground/viewRange",
  from: "host",
  kind: "notification",
  role: "outputs",
  admits: "none",
  idle: "skip",
  feature: { side: "worker", name: "viewRange" },
  params: object({ line: number() }),
});
const checking = method({
  name: "playground/checking",
  from: "worker",
  kind: "notification",
  role: "outputs",
  document: ({ uri }: { uri: string }) => uri,
  feature: { side: "host", name: "checking" },
  limits: { perSecond: 3 },
  params: object({ uri: string(), line: number() }),
});
const table = { ...METHOD, input, step, viewRange, checking };

const uri = "playground:///p1/main.toy";
const a = { uri };
const run = { output: "run", textDocument: { uri }, trigger: "run" as const };
const text = (data: string): Item => ({ kind: "text/plain", data });
/** A worker of both roles whose `initialize` was answered. */
const ready: Speaker = { serves: ["outputs", "lsp"], initialized: true };

function rig(named: { host?: string[]; worker?: string[] } = {}) {
  const sent: Message[] = [];
  const reasons: string[] = [];
  /** Who said each of `reasons`, by the worker's id. */
  const by: (string | undefined)[] = [];
  const peer = new Peer({
    table,
    send: (message) => sent.push(message),
    negotiated: () => ({ host: named.host ?? [], worker: named.worker ?? [] }),
    malformed: (reason, from) => {
      reasons.push(reason);
      by.push(from?.id);
    },
  });
  /** A worker's notification, and its request; the code of the error that answers it, or the result. */
  const says = (name: string, params?: unknown, from = ready) =>
    peer.receive(notification(name, params), from);
  let asked = 0;
  const asks = async (name: string, params?: unknown, from = ready): Promise<unknown> => {
    const id = `w${++asked}`;
    peer.receive(request(id, name, params), from);
    await vi.advanceTimersByTimeAsync(0);
    const answer = sent.find((m) => "id" in m && m.id === id && !("method" in m));
    if (!answer || "method" in answer) return undefined;
    return answer.error ? answer.error.code : answer.result;
  };
  return { peer, sent, reasons, by, says, asks };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("what the peer sends", () => {
  it("a request by its row, its items judged one by one, its answer checked", async () => {
    const { peer, sent, reasons, says } = rig();
    const got: Item[] = [];
    const during = [serve(METHOD.items, ({ items }) => void got.push(...items))];
    const { id, result } = peer.call(METHOD.produce, run, { during });
    expect(sent).toEqual([request(id, "playground/produce", run)]);
    says("playground/items", { request: id, items: [text("a"), 7, text("b")] });
    expect(got).toEqual([text("a"), text("b")]);
    expect(reasons).toEqual([expect.stringContaining("1 of items left out, the first items[1]")]);
    expect(peer.receive(success(id, { status: "ok", items: [text("c"), {}] }))).toBe(true);
    expect(await result).toEqual({ status: "ok", items: [text("c")] });

    for (const answer of [null, { status: "maybe" }, { status: "ok", items: 5 }]) {
      const wrong = peer.call(METHOD.produce, run);
      peer.receive(success(wrong.id, answer));
      await expect(wrong.result).rejects.toThrow(/playground\/produce: the worker answered with/);
    }
    // What nobody waits for is not the peer's, a second answer among it.
    expect(peer.receive(success(id, { status: "ok" }))).toBe(false);
  });

  it("an answer its row defers comes as a Deferred, and only what fits is read from it", async () => {
    const { peer } = rig();
    const params = { textDocument: { uri }, position: { line: 0, character: 0 } };
    const { id, result } = peer.call(METHOD.hover, params);
    peer.receive(success(id, { contents: "hi" }));
    const answer = await result;
    expect(Object.keys(answer).sort()).toEqual(["read", "validate"]);
    const hover = object({ contents: string() });
    expect(answer.validate(hover)).toEqual({ ok: true, value: { contents: "hi" } });
    expect(answer.read(map(hover, (h) => h.contents.length))).toEqual({ ok: true, value: 2 });
    expect(answer.validate(object({ contents: number() })).ok).toBe(false);
  });

  it("fails a request at once for an answer that does not fit, however deep it is nested", async () => {
    const { peer, reasons } = rig();
    const nest = (open: string, close: string): unknown =>
      JSON.parse(open.repeat(1e5) + close.repeat(1e5));
    const deep = nest("[", "]");
    const tree = nest('{"label":"","children":[', "]}");
    for (const answer of [deep, { status: deep }, { status: "maybe", said: deep }]) {
      const { id, result } = peer.call(METHOD.produce, run);
      peer.receive(success(id, answer));
      await expect(result).rejects.toThrow(/playground\/produce: the worker answered with/);
    }
    // A check that cannot end is a misfit too: of one item, or of what is read from a deferred answer.
    const { id, result } = peer.call(METHOD.produce, run);
    const item = { kind: "application/vnd.playground.tree+json", data: tree };
    peer.receive(success(id, { status: "ok", items: [item, text("b")] }));
    expect(await result).toEqual({ status: "ok", items: [text("b")] });
    expect(reasons).toEqual([expect.stringContaining("1 of items left out")]);
    const hover = peer.call(METHOD.hover, {
      textDocument: { uri },
      position: { line: 0, character: 0 },
    });
    peer.receive(success(hover.id, tree));
    const answer = await hover.result;
    const schema = KINDS["application/vnd.playground.tree+json"];
    expect([answer.validate(schema).ok, answer.read(map(schema, (t) => t)).ok]).toEqual([
      false,
      false,
    ]);
  });

  it("a cancel when the signal aborts, and hands on nothing the worker says about it then", async () => {
    const { peer, sent, says, asks } = rig({ host: ["input"] });
    const stop = new AbortController();
    const got = vi.fn();
    const call = { signal: stop.signal, notified: got };
    const during = [serve(METHOD.items, got), serve(METHOD.progress, got), serve(input, got)];
    const { id, result } = peer.call(METHOD.produce, run, { ...call, during });
    const answered = peer.call(METHOD.produce, run, call);
    const wrong = peer.call(METHOD.produce, run, call);
    stop.abort();
    expect(sent.at(-3)).toEqual(notification("$/cancelRequest", { id }));
    // At once, whatever the worker does (D180).
    for (const over of [result, answered.result, wrong.result])
      await expect(over).rejects.toMatchObject({ name: "AbortError" });
    says("playground/items", { request: id, items: [text("late")] });
    says("playground/progress", { request: id, step: "late" });
    expect(await asks("playground/input", { request: id })).toBe(ErrorCodes.InvalidRequest);
    expect(got).not.toHaveBeenCalled();
    peer.receive({ jsonrpc: "2.0", id, error: { code: -32800, message: "cancelled" } });
    peer.receive(success(answered.id, { status: "ok", items: [text("late")] }));
    peer.receive(success(wrong.id, 5));
    // Aborted before it is sent: it is not.
    const before = sent.length;
    expect(() => peer.call(METHOD.produce, run, { signal: stop.signal })).toThrow(/abort/i);
    expect(sent).toHaveLength(before);
  });

  it("nothing, if the parameters are no JSON: no limit runs for it", () => {
    const peer = new Peer({
      send: (message) => void JSON.stringify(message),
      negotiated: () => ({ host: [], worker: [] }),
      malformed: () => {},
    });
    const stuck = vi.fn();
    const args: Record<string, unknown> = {};
    args["self"] = args;
    expect(() => peer.call(METHOD.produce, { ...run, args }, { timeoutMs: 10, stuck })).toThrow(
      /circular/i,
    );
    vi.advanceTimersByTime(1000);
    expect(stuck).not.toHaveBeenCalled();
  });

  it("fails at its limit, which can start again; a worker that does not stop is stuck", async () => {
    const { peer, sent } = rig();
    const limited = peer.call(METHOD.reset, undefined, { timeoutMs: 100 });
    const over = expect(limited.result).rejects.toMatchObject({ name: "Timeout", ms: 100 });
    vi.advanceTimersByTime(90);
    limited.restart();
    vi.advanceTimersByTime(90);
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(10);
    expect(sent.at(-1)).toEqual(notification("$/cancelRequest", { id: limited.id }));
    await over;

    const stuck = vi.fn();
    const deaf = peer.call(METHOD.reset, undefined, { timeoutMs: 100, stuck });
    const polite = peer.call(METHOD.reset, undefined, { timeoutMs: 100, stuck });
    const both = [deaf, polite].map((sent) => expect(sent.result).rejects.toThrow(Timeout));
    vi.advanceTimersByTime(100);
    peer.receive({ jsonrpc: "2.0", id: polite.id, error: { code: -32800, message: "cancelled" } });
    vi.advanceTimersByTime(GRACE_MS);
    await Promise.all(both);
    expect(stuck).toHaveBeenCalledTimes(1);
  });

  it("hears first what a worker said while the page stood still, and then ends one that says nothing", async () => {
    const { peer, sent } = rig();
    const now = performance.now.bind(performance);
    let frozen = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now() + frozen);
    /** The page does nothing for ten seconds, and then what is due, its timers first. */
    const freeze = () => {
      frozen += 10_000;
      vi.advanceTimersByTime(100);
    };
    const asked = () => peer.call(METHOD.reset, undefined, { timeoutMs: 100 });
    const answered = asked();
    freeze();
    vi.advanceTimersByTime(50);
    peer.receive(success(answered.id, null));
    await expect(answered.result).resolves.toBeNull();

    const draws = asked();
    const over = expect(draws.result).rejects.toThrow(Timeout);
    freeze();
    draws.restart();
    freeze();
    expect(sent.some((m) => "method" in m && m.method === "$/cancelRequest")).toBe(false);
    vi.advanceTimersByTime(999);
    // It listens once for each time its limit began, however slow the page is.
    frozen += 10_000;
    vi.advanceTimersByTime(1);
    expect(sent.at(-1)).toEqual(notification("$/cancelRequest", { id: draws.id }));
    await over;
  });

  it("gives a superseded run the rest of its limit, which nothing starts again (D133)", async () => {
    const { peer, sent, says, asks } = rig({ host: ["input"] });
    const stuck = vi.fn();
    const stop = new AbortController();
    const deaf = peer.call(METHOD.produce, run, {
      signal: stop.signal,
      timeoutMs: 100,
      stuck,
      during: [serve(input, () => new Promise<never>(() => {}))],
    });
    const over = expect(deaf.result).rejects.toMatchObject({ name: "AbortError" });
    vi.advanceTimersByTime(40);
    // The reader's answer is waited for, until the request is given up.
    await asks("playground/input", { request: deaf.id });
    vi.advanceTimersByTime(300);
    stop.abort(SUPERSEDED);
    const told = sent.length;
    for (let ms = 0; ms < 50; ms += 10) {
      says("playground/progress", { request: deaf.id, step: "on and on" });
      deaf.restart();
      vi.advanceTimersByTime(10);
    }
    expect(stuck).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10);
    expect(stuck).toHaveBeenCalledTimes(1);
    await over;
    // Once cancelled is enough: the limit sends no second cancel.
    expect(sent.slice(told).filter((m) => "method" in m)).toEqual([]);
  });

  it("gives a stopped run a second, and one of its output that was given up before it (D180)", async () => {
    const { peer } = rig();
    const its = { owner: {}, timeoutMs: 60_000, stuck: vi.fn() };
    const edit = new AbortController();
    const older = peer.call(METHOD.produce, run, { ...its, signal: edit.signal });
    const over = [older.result.catch((error: Error) => error.name)];
    edit.abort(SUPERSEDED);
    vi.advanceTimersByTime(5000);
    const stop = new AbortController();
    const newer = peer.call(METHOD.produce, run, { ...its, signal: stop.signal });
    over.push(newer.result.catch((error: Error) => error.name));
    vi.advanceTimersByTime(5000);
    expect(its.stuck).not.toHaveBeenCalled();
    stop.abort();
    expect(await Promise.all(over)).toEqual(["AbortError", "AbortError"]);
    vi.advanceTimersByTime(STOP_MS - 1);
    expect(its.stuck).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(its.stuck).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      stopped: true,
      loud: false,
    });
    // A run with less left of its limit gets no more for being stopped.
    const [late, stuck] = [new AbortController(), vi.fn()];
    const options = { timeoutMs: 1000, signal: late.signal, stuck };
    const last = rig().peer.call(METHOD.produce, run, options);
    last.result.catch(() => {});
    vi.advanceTimersByTime(700);
    late.abort();
    vi.advanceTimersByTime(300);
    expect(stuck).toHaveBeenCalledTimes(1);
  });

  it("gives a stopped run `GRACE_MS` from its stop while a run that hastens it waits behind it (D180)", () => {
    /** A run that went on for `ms`, those after it, and how long after `now = 0` it counted as stuck. */
    const loop = (ms = 5000) => {
      const { peer, says } = rig();
      const start = (hastens = false, stuck = () => {}) => {
        const stop = new AbortController();
        const options = { signal: stop.signal, timeoutMs: 60_000, hastens, stuck };
        const { id, result } = peer.call(METHOD.produce, run, { ...options, owner: {} });
        result.catch(() => {});
        return { id, stop: () => stop.abort() };
      };
      let [now, at] = [0, -1];
      const wait = (ms: number) => {
        for (const end = now + ms; now < end; ) {
          now++;
          vi.advanceTimersByTime(1);
        }
      };
      const first = start(false, () => (at = now));
      wait(ms);
      now = 0;
      const answer = () => peer.receive(success(first.id, { status: "ok" }));
      const over = () => {
        wait(2 * STOP_MS);
        return at;
      };
      return { first, start, says, wait, answer, over };
    };
    // It waited already, it is asked for within the time or after it: at once then.
    for (const [after, over] of [
      [-1, GRACE_MS],
      [100, GRACE_MS],
      [GRACE_MS + 200, GRACE_MS + 201],
    ] as const) {
      const it = loop();
      if (after < 0) it.start(true);
      it.first.stop();
      it.wait(Math.max(0, after));
      if (after >= 0) it.start(true);
      expect(it.over()).toBe(over);
    }
    // One that had its turn a moment ago has a second from then: it may be about to end.
    const short = loop(600);
    short.first.stop();
    short.start(true);
    expect(short.over()).toBe(STOP_MS - 600);
    // The second stays behind it: for a run that does not hasten, one that was stopped itself, and one that
    // the worker took up beside it, which the restart would end.
    for (const then of [
      (it: ReturnType<typeof loop>) => void it.start(),
      (it: ReturnType<typeof loop>) => it.start(true).stop(),
      (it: ReturnType<typeof loop>) =>
        it.says("playground/items", { request: it.start(true).id, items: [] }),
    ]) {
      const it = loop();
      it.first.stop();
      it.wait(100);
      then(it);
      expect(it.over()).toBe(STOP_MS);
    }
    // A run that goes on is not hastened, and one whose worker ended it in time is not stuck.
    const goes = loop();
    goes.start(true);
    expect(goes.over()).toBe(-1);
    const ends = loop();
    ends.first.stop();
    ends.start(true);
    ends.wait(GRACE_MS - 1);
    ends.answer();
    expect(ends.over()).toBe(-1);
  });

  it("listens to a page that stood still before it ends a hastened run (D180)", () => {
    const { peer } = rig();
    const [stop, stuck] = [new AbortController(), vi.fn()];
    const first = peer.call(METHOD.produce, run, { signal: stop.signal, stuck });
    first.result.catch(() => {});
    vi.advanceTimersByTime(STOP_MS);
    stop.abort();
    // The timers did not run meanwhile: the press comes first.
    const stood = performance.now() + 5000;
    vi.spyOn(performance, "now").mockImplementation(() => stood);
    peer.call(METHOD.produce, run, { hastens: true }).result.catch(() => {});
    vi.advanceTimersByTime(GRACE_MS - 1);
    expect(stuck).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stuck).toHaveBeenCalledTimes(1);
  });

  it("hurries no run but those of the same output that were given up (D180)", () => {
    const { peer, says } = rig();
    const owner = {};
    const ended: string[] = [];
    const start = (name: string, owner: object, output = "run") => {
      const stop = new AbortController();
      const { id, result } = peer.call(
        METHOD.produce,
        { ...run, output },
        { owner, signal: stop.signal, timeoutMs: 60_000, stuck: () => void ended.push(name) },
      );
      result.catch(() => {});
      return { id, stop: (why?: unknown) => stop.abort(why) };
    };
    const [another, other, , before, last] = [
      start("another playground's", {}),
      start("another output's", owner, "other"),
      start("one that goes on", owner),
      start("given up before", owner),
      start("stopped", owner),
    ] as const;
    // The worker took all of them up: each one's time counts.
    says("playground/progress", { request: last.id, step: "begun" });
    for (const run of [another, other, before]) run.stop(SUPERSEDED);
    last.stop();
    vi.advanceTimersByTime(STOP_MS);
    expect(ended).toEqual(["given up before", "stopped"]);
  });

  it("counts a run's time from its turn, and a stopped one's too that waited for the reader (D180)", async () => {
    const { peer, asks } = rig({ host: ["input"] });
    const stuck = vi.fn();
    const stop = new AbortController();
    const waits = peer.call(METHOD.produce, run, {
      signal: stop.signal,
      stuck,
      during: [serve(input, () => new Promise<never>(() => {}))],
    });
    waits.result.catch(() => {});
    const [second, third] = [100, 100].map((timeoutMs) =>
      peer.call(METHOD.produce, run, { timeoutMs }),
    ) as [typeof waits, typeof waits];
    vi.advanceTimersByTime(1000);
    // The worker goes on with the next run while the reader is asked, and hears the stop after it.
    await asks("playground/input", { request: waits.id });
    stop.abort(new PlaygroundError("cancelled", "stopped"));
    vi.advanceTimersByTime(90);
    peer.receive(success(second.id, { status: "ok" }));
    vi.advanceTimersByTime(90);
    peer.receive(success(third.id, { status: "ok" }));
    expect(await Promise.all([second.result, third.result])).toHaveLength(2);
    vi.advanceTimersByTime(STOP_MS - 1);
    expect(stuck).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stuck).toHaveBeenCalledTimes(1);
    // While one waits for the reader, the next one's time counts.
    const asking = peer.call(METHOD.produce, run, {
      during: [serve(input, () => new Promise<never>(() => {}))],
    });
    asking.result.catch(() => {});
    const behind = peer.call(METHOD.produce, run, { timeoutMs: 100 });
    const over = expect(behind.result).rejects.toThrow(Timeout);
    await asks("playground/input", { request: asking.id });
    vi.advanceTimersByTime(100);
    await over;
  });

  it("counts no time while a run stands still, however long, and gives a stopped one its second (D203)", async () => {
    const { peer, sent } = rig({ worker: ["canvas"], host: ["canvas"] });
    const [stuck, telling, stop] = [vi.fn(), vi.fn(), new AbortController()];
    const start = (options: object) =>
      peer.call(METHOD.produce, run, { timeoutMs: 100, ...options });
    const draws = start({ telling, stuck, signal: stop.signal });
    vi.advanceTimersByTime(60);
    draws.still(true);
    vi.advanceTimersByTime(3_600_000);
    // The worker is free for another run meanwhile, whose own time counts.
    const next = expect(start({}).result).rejects.toThrow(Timeout);
    vi.advanceTimersByTime(100);
    await next;
    // The limit goes on where it was, unless it starts again.
    draws.still(false);
    vi.advanceTimersByTime(39);
    draws.restart();
    vi.advanceTimersByTime(99);
    draws.still(true);
    const count = sent.length;
    const params = { request: draws.id, events: [] };
    peer.tell(METHOD.canvasEvents, params);
    expect(telling).toHaveBeenCalledWith(METHOD.canvasEvents, params);
    // A stopped run stands still no more: the worker is ended if it goes on.
    stop.abort();
    await expect(draws.result).rejects.toThrow();
    peer.tell(METHOD.canvasEvents, params);
    expect(sent.slice(count).map((m) => "method" in m && m.method)).toEqual([
      "playground/canvasEvents",
      "$/cancelRequest",
    ]);
    expect(stuck).not.toHaveBeenCalled();
    vi.advanceTimersByTime(STOP_MS);
    expect(stuck).toHaveBeenCalledTimes(1);
  });

  it("tells how long the worker had a run: from its turn, without the reader's time (D191)", async () => {
    const { peer, asks } = rig({ host: ["input"] });
    const took = vi.fn();
    let type = (_: { text: string }) => {};
    const typed = () => new Promise<{ text: string }>((give) => (type = give));
    const during = [serve(input, typed)];
    const [first, second] = [0, 1].map(() => peer.call(METHOD.produce, run, { took, during }));
    vi.advanceTimersByTime(40);
    peer.receive(success(first?.id as string, { status: "ok" }));
    expect(took).toHaveBeenLastCalledWith(40);
    vi.advanceTimersByTime(10);
    await asks("playground/input", { request: second?.id });
    await vi.advanceTimersByTimeAsync(200);
    type({ text: "x" });
    await vi.advanceTimersByTimeAsync(5);
    peer.receive(success(second?.id as string, { status: "ok" }));
    expect(took).toHaveBeenLastCalledWith(15);
    expect(took).toHaveBeenCalledTimes(2);
  });

  it("gives a run that computes a second after a stop, also behind one that waits and before one that was answered (D180)", () => {
    const { peer, says } = rig();
    const start = (options: object = {}) => {
      const call = peer.call(METHOD.produce, run, { timeoutMs: 60_000, ...options });
      call.result.catch(() => {});
      return call;
    };
    const [stop, stuck] = [new AbortController(), vi.fn()];
    start();
    const computes = start({ signal: stop.signal, stuck });
    // The answer marks the runs before it as taken up, and begins no limit of theirs.
    peer.receive(success(start().id, { status: "ok" }));
    expect(computes.taken).toBe(true);
    says("playground/items", { request: computes.id, items: [] });
    stop.abort();
    vi.advanceTimersByTime(STOP_MS - 1);
    expect(stuck).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stuck).toHaveBeenCalledTimes(1);
  });

  it("counts no time while the worker waits for a file of its own, but a stopped run's (D189)", async () => {
    const { peer } = rig();
    const stuck = vi.fn();
    const stop = new AbortController();
    const hover = { textDocument: { uri }, position: { line: 0, character: 0 } };
    const other = peer.call(METHOD.hover, hover, { timeoutMs: 100 });
    const slow = expect(other.result).rejects.toThrow(Timeout);
    const waits = peer.call(METHOD.produce, run, { timeoutMs: 100, stuck, signal: stop.signal });
    waits.result.catch(() => {});
    vi.advanceTimersByTime(60);
    const came = [peer.wait(["outputs"]), peer.wait(["outputs"])] as const;
    // One sent meanwhile stands still too; a request to another worker does not.
    const later = peer.call(METHOD.reset, undefined, { timeoutMs: 30 });
    vi.advanceTimersByTime(5000);
    await slow;
    came[0]();
    vi.advanceTimersByTime(5000);
    came[1]();
    vi.advanceTimersByTime(29);
    peer.receive(success(later.id, null));
    vi.advanceTimersByTime(10 + GRACE_MS);
    expect(stuck).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stuck).toHaveBeenCalledTimes(1);

    const stopped = peer.call(METHOD.produce, run, { stuck, signal: stop.signal });
    stopped.result.catch(() => {});
    peer.wait(["outputs"]);
    stop.abort();
    vi.advanceTimersByTime(STOP_MS);
    expect(stuck).toHaveBeenCalledTimes(2);
  });

  it("counts what a cancelled request prints, and stops its worker past the bound (D133)", async () => {
    const { peer, says } = rig();
    const stuck = vi.fn();
    const shown = vi.fn();
    const stop = new AbortController();
    const { id, result } = peer.call(METHOD.produce, run, {
      signal: stop.signal,
      stuck,
      during: [serve(METHOD.items, shown)],
    });
    const over = expect(result).rejects.toMatchObject({ name: "AbortError" });
    const { runItems } = METHOD.produce.limits;
    const print = (count: number) =>
      says("playground/items", {
        request: id,
        items: Array.from({ length: count }, () => ({ kind: "text/plain", data: "x" })),
      });
    print(1);
    stop.abort();
    print(runItems - 1);
    // The message that goes past: the worker was told to end the run, and may (D186).
    print(1);
    expect(stuck).not.toHaveBeenCalled();
    print(1);
    expect(stuck).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "output-too-long" }),
      { stopped: true, loud: true },
    );
    await over;
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it("counts what does not fit towards its run too (D240)", async () => {
    const { peer } = rig();
    const { id, result } = peer.call(METHOD.produce, run, { stuck: () => {} });
    const over = expect(result).rejects.toMatchObject({ code: "output-too-long" });
    const { runLength } = METHOD.produce.limits;
    const unfit = notification("playground/items", { request: id, items: {} });
    peer.receive(unfit, ready, runLength);
    peer.receive(unfit, ready, 1);
    await vi.advanceTimersByTimeAsync(2 * STOP_MS);
    await over;
  });

  it("nothing that needs a feature the worker did not name", () => {
    const { peer, sent } = rig();
    expect(() => peer.call(step, { to: "next" })).toThrow(RpcError);
    peer.tell(viewRange, { line: 3 });
    expect(sent).toEqual([]);
    const named = rig({ worker: ["steps", "viewRange"] });
    named.peer.tell(viewRange, { line: 3 });
    expect(named.sent).toEqual([notification("playground/viewRange", { line: 3 })]);
  });

  it("fails what waits when the workers stop", async () => {
    const { peer } = rig();
    const { result } = peer.call(METHOD.reset, undefined);
    peer.stop(new Error("a restart"));
    await expect(result).rejects.toThrow("a restart");
  });
});

describe("what the peer serves", () => {
  it("a request during the one it belongs to, with its signal, and refuses it after", async () => {
    const { peer, asks } = rig({ host: ["input"] });
    let signal: AbortSignal | undefined;
    const during = [
      serve(input, ({ prompt }, context) => {
        signal = context.signal;
        return { text: `re: ${prompt}` };
      }),
    ];
    const { id, result } = peer.call(METHOD.produce, run, { during });
    expect(await asks("playground/input", { request: id, prompt: "name?" })).toEqual({
      text: "re: name?",
    });
    const other = peer.call(METHOD.reset, undefined);
    for (const request of [other.id, "p99", undefined])
      expect(await asks("playground/input", { request })).toBe(ErrorCodes.InvalidRequest);
    expect(signal?.aborted).toBe(false);
    peer.receive(success(id, { status: "ok" }));
    await result;
    expect(signal?.aborted).toBe(true);
    expect(await asks("playground/input", { request: id })).toBe(ErrorCodes.InvalidRequest);
  });

  it("nothing it has no row, feature or handler for, and no parameters that do not fit", async () => {
    const { peer, reasons, says, asks } = rig({ host: ["input"] });
    const got = vi.fn();
    peer.serve(METHOD.diagnostics, got, a);
    const { id } = peer.call(METHOD.produce, run, {
      during: [serve(METHOD.progress, got), serve(input, got)],
    });
    expect(await asks("evil/method")).toBe(ErrorCodes.MethodNotFound);
    expect(await asks("playground/produce", run)).toBe(ErrorCodes.MethodNotFound);
    expect(await asks("playground/items", { request: id, items: [] })).toBe(
      ErrorCodes.MethodNotFound,
    );
    expect(await asks("workspace/configuration", { items: [] })).toBe(ErrorCodes.MethodNotFound);
    expect(await asks("playground/input", { request: id, prompt: 7 })).toBe(
      ErrorCodes.InvalidParams,
    );
    expect(reasons).toEqual([]);
    says("window/logMessage", { message: "started" });
    says("textDocument/didOpen", { textDocument: { uri } });
    says("playground/checking", { uri, line: 1 });
    says("playground/progress", { request: "p99", step: "late" });
    expect(reasons).toEqual([]);
    says("playground/progress", { request: id });
    says("playground/progress", null);
    says("textDocument/publishDiagnostics", { uri });
    expect(reasons).toHaveLength(3);
    expect(got).not.toHaveBeenCalled();
  });

  it("nothing from a worker that has not answered initialize, or that does not serve the role", async () => {
    const { peer, reasons, says, asks } = rig({ host: ["input"] });
    const got = vi.fn();
    peer.serve(METHOD.diagnostics, got, a);
    peer.serve(METHOD.applyEdit, () => ({ applied: true }), a);
    const { id } = peer.call(METHOD.produce, run, {
      during: [serve(METHOD.items, got), serve(input, () => ({ text: "x" }))],
    });
    const from = (serves: Speaker["serves"], initialized = true): Speaker => ({
      serves,
      initialized,
    });
    const edit = { edit: { changes: {} } };
    const about = { uri, diagnostics: [] };
    const { MethodNotFound, InvalidRequest } = ErrorCodes;
    const refusals: [Speaker, unknown, unknown][] = [
      [from(["lsp", "outputs"], false), InvalidRequest, InvalidRequest],
      [from(["lsp"]), { applied: true }, MethodNotFound],
      [from(["outputs"]), MethodNotFound, { text: "x" }],
      [from([]), MethodNotFound, MethodNotFound],
    ];
    for (const [worker, edited, given] of refusals) {
      expect(await asks("workspace/applyEdit", edit, worker)).toEqual(edited);
      expect(await asks("playground/input", { request: id }, worker)).toEqual(given);
      if (!worker.initialized || !worker.serves.includes("lsp"))
        says("textDocument/publishDiagnostics", about, worker);
      if (!worker.initialized || !worker.serves.includes("outputs"))
        says("playground/items", { request: id, items: [text("forged")] }, worker);
    }
    // A message that names no worker is nobody's.
    peer.receive(notification("textDocument/publishDiagnostics", about));
    expect(got).not.toHaveBeenCalled();
    expect(reasons).toEqual([]);
    says("textDocument/publishDiagnostics", about, from(["lsp"]));
    says("playground/items", { request: id, items: [] }, from(["outputs"]));
    expect(got).toHaveBeenCalledTimes(2);
  });

  it("sends no answer that does not fit the row, is too long or comes too late", async () => {
    const { peer, sent, asks, says } = rig({ host: ["input"] });
    const answers: unknown[] = [{ text: 5 }, { text: "x".repeat(40) }];
    let reader: (line: unknown) => void = () => {};
    const waits = new Promise((resolve) => {
      reader = resolve;
    });
    const during = [
      serve(input, (async () => (answers.length > 0 ? answers.shift() : waits)) as never),
    ];
    const { id } = peer.call(METHOD.produce, run, { during });
    for (let i = 0; i < 2; i++)
      expect(await asks("playground/input", { request: id })).toBe(ErrorCodes.InternalError);
    // One waits for the reader; `pending` is 1, so a second is refused.
    expect(await asks("playground/input", { request: id })).toBeUndefined();
    expect(await asks("playground/input", { request: id })).toBe(ErrorCodes.InvalidRequest);
    says("$/cancelRequest", { id: "w3" });
    reader({ text: "secret" });
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.at(-1)).toMatchObject({ id: "w3", error: { code: ErrorCodes.RequestCancelled } });
    expect(JSON.stringify(sent)).not.toContain("secret");
  });

  it("stops the clock of a request that waits for the reader, for `holdMs` at most", async () => {
    const { peer, sent, asks } = rig({ host: ["input"] });
    const during = [serve(input, () => new Promise<{ text: string }>(() => {}))];
    const { id, result } = peer.call(METHOD.produce, run, { during, timeoutMs: 100 });
    result.catch(() => {});
    vi.advanceTimersByTime(60);
    await asks("playground/input", { request: id });
    vi.advanceTimersByTime(530);
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(10);
    expect(sent.at(-1)).toEqual(notification("$/cancelRequest", { id }));
  });

  it("holds a run's clock for `holdMs` in all, whatever its requests: asking again holds no more", async () => {
    const { peer, sent, asks, says } = rig({ host: ["input"] });
    // A handler that ends when the request is cancelled, so the next one is let in.
    const waits = (_: unknown, { signal }: { signal: AbortSignal }) =>
      new Promise<{ text: string }>((_, fail) => signal.addEventListener("abort", fail));
    const during = [serve(input, waits)];
    const { id, result } = peer.call(METHOD.produce, run, { during, timeoutMs: 100 });
    result.catch(() => {});
    // Each request is cancelled by the worker after 400 ms, and asked again.
    for (let n = 0; n < 5; n++) {
      void asks("playground/input", { request: id });
      await vi.advanceTimersByTimeAsync(400);
      says("$/cancelRequest", { id: `w${n + 1}` });
      await vi.advanceTimersByTimeAsync(0);
    }
    // 500 ms of hold in all, then the step's 100 ms ran out.
    expect(sent.find((m) => "method" in m && m.method === "$/cancelRequest")).toEqual(
      notification("$/cancelRequest", { id }),
    );
  });

  it("a notification at its row's rate: the newest is kept, and the excess reported once", () => {
    const { peer, reasons, says } = rig({ host: ["checking"] });
    const lines: number[] = [];
    peer.serve(checking, ({ line }) => void lines.push(line), a);
    for (let line = 1; line <= 1000; line++) says("playground/checking", { uri, line });
    expect(lines).toEqual([1, 2, 3]);
    vi.advanceTimersByTime(1000);
    expect(lines).toEqual([1, 2, 3, 1000]);
    for (let line = 1001; line <= 2000; line++) says("playground/checking", { uri, line });
    vi.advanceTimersByTime(1000);
    expect(lines).toEqual([1, 2, 3, 1000, 1001, 1002, 2000]);
    expect(reasons).toEqual(["playground/checking: more than 3 in a second"]);
  });

  it("names the worker that said each message it could not use, whichever check found it", () => {
    const { peer, by, says } = rig({ host: ["checking"] });
    const one: Speaker = { ...ready, id: "one" };
    const two: Speaker = { ...ready, id: "two" };
    const three: Speaker = { ...ready, id: "three" };
    peer.serve(checking, () => {}, a);
    says("playground/checking", { uri, line: "x" }, one);
    for (let line = 1; line <= 4; line++) says("playground/checking", { uri, line }, two);
    const { id } = peer.call(METHOD.produce, run);
    peer.receive(success(id, { status: "ok", items: [7] }), three);
    expect(by).toEqual(["one", "two", "three"]);
  });

  it("a worker that floods the page is held to each row's rate: items, steps and diagnostics", async () => {
    const { peer, reasons, says } = rig();
    const items: string[] = [];
    const steps: string[] = [];
    const during = [
      serve(METHOD.items, ({ items: got }) => void items.push(...got.map((i) => String(i.data)))),
      serve(METHOD.progress, ({ step }) => void steps.push(step)),
    ];
    const { id } = peer.call(METHOD.produce, run, { during, timeoutMs: 60_000 });
    const sets: number[] = [];
    peer.serve(
      METHOD.diagnostics,
      ({ diagnostics }) => void sets.push(diagnostics?.length ?? 0),
      a,
    );
    for (let n = 1; n <= 5000; n++) {
      says("playground/items", { request: id, items: [text(`${n}`)] });
      says("playground/progress", { request: id, step: `${n}` });
      says("textDocument/publishDiagnostics", { uri, diagnostics: Array(n % 7).fill({}) });
    }
    expect([items.length, steps.length, sets.length]).toEqual([1000, 100, 30]);
    vi.advanceTimersByTime(1000);
    // Steps and diagnostics: the newest says it all. Items: every one, in order.
    expect([steps.length, steps.at(-1), sets.length, sets.at(-1)]).toEqual([
      101,
      "5000",
      31,
      5000 % 7,
    ]);
    expect(items).toEqual(Array.from({ length: 5000 }, (_, n) => `${n + 1}`));
    expect(reasons).toEqual([
      "textDocument/publishDiagnostics: more than 30 in a second",
      "playground/progress: more than 100 in a second",
      "playground/items: more than 1000 in a second",
    ]);
  });

  it("a run's items past the rate all reach the page before its answer, or the run fails cut", async () => {
    const { peer, says } = rig();
    const items: string[] = [];
    const during = [
      serve(METHOD.items, ({ items: got }) => void items.push(...got.map((i) => String(i.data)))),
    ];
    const sent = peer.call(METHOD.produce, run, { during, timeoutMs: 60_000 });
    for (let n = 1; n <= 5000; n++)
      says("playground/items", { request: sent.id, items: [text(`${n}`)] });
    peer.receive(success(sent.id, { status: "ok", items: [] }));
    await sent.result;
    expect(items).toHaveLength(5000);
    expect(items.at(-1)).toBe("5000");

    // More waiting than one message may hold: the run fails, with what came before the cut.
    items.length = 0;
    const flood = peer.call(METHOD.produce, run, { during, timeoutMs: 60_000 });
    const failed = expect(flood.result).rejects.toMatchObject({ code: "output-too-long" });
    for (let n = 1; n <= 1000; n++)
      says("playground/items", { request: flood.id, items: [text(`${n}`)] });
    const long = text("x".repeat(1024 * 1024));
    for (let n = 0; n < 17; n++) says("playground/items", { request: flood.id, items: [long] });
    expect(items.length).toBeGreaterThan(1000);
    expect(items.length).toBeLessThan(1017);
    peer.receive(success(flood.id, { status: "ok", items: [] }));
    await failed;
    vi.advanceTimersByTime(1000);
    expect(items.length).toBeLessThan(1017);

    // Data too deep to measure does not fit: the run fails cut, as above, and nothing is thrown.
    vi.advanceTimersByTime(1000);
    const deep = peer.call(METHOD.produce, run, { during, timeoutMs: 60_000 });
    const cut = expect(deep.result).rejects.toMatchObject({ code: "output-too-long" });
    for (let n = 1; n <= 1000; n++)
      says("playground/items", { request: deep.id, items: [text(`${n}`)] });
    // Under a key that is a number: V8 writes most other nestings at any depth.
    const nested = JSON.parse(`{"1":${"[".repeat(1e5)}${"]".repeat(1e5)}}`) as unknown;
    expect(() =>
      says("playground/items", {
        request: deep.id,
        items: [{ kind: "application/vnd.acme.deep+json", data: nested, text: "x" }],
      }),
    ).not.toThrow();
    peer.receive(success(deep.id, { status: "ok", items: [] }));
    await cut;
  });

  it("a server's own requests: so many wait at once, and an answer so long, then a refusal", async () => {
    const { peer, asks } = rig();
    peer.serve(METHOD.registerCapability, () => new Promise<null>(() => {}), a);
    const waiting = [];
    for (let n = 0; n < 16; n++)
      waiting.push(asks("client/registerCapability", { registrations: [] }));
    expect(await asks("client/registerCapability", { registrations: [] })).toBe(
      ErrorCodes.InvalidRequest,
    );
    peer.serve(METHOD.configuration, ({ items }) => items.map(() => null), a);
    expect(await asks("workspace/configuration", { items: Array(13_000).fill({}) })).toHaveLength(
      13_000,
    );
    expect(await asks("workspace/configuration", { items: Array(14_000).fill({}) })).toBe(
      ErrorCodes.InternalError,
    );
    peer.serve(METHOD.applyEdit, () => ({ applied: false, failureReason: "x".repeat(1000) }), a);
    expect(await asks("workspace/applyEdit", { edit: {} })).toBe(ErrorCodes.InternalError);
  });

  it("each owner its own document, the rest to all, one handler each, until it is taken back", async () => {
    const { peer, says, asks } = rig({ host: ["input"] });
    const b = { uri: "playground:///p2/main.toy" };
    const got: string[] = [];
    const told = (who: string) => () => void got.push(who);
    const off = peer.serve(METHOD.diagnostics, told("a"), a);
    peer.serve(METHOD.diagnostics, told("b"), b);
    peer.serve(METHOD.diagnostics, told("engine"), {});
    expect(() => peer.serve(METHOD.diagnostics, told("again"), a)).toThrow(/a handler already/);
    const diagnostics = (about: string) =>
      says("textDocument/publishDiagnostics", { uri: about, diagnostics: [] });
    diagnostics(uri);
    diagnostics(b.uri);
    diagnostics("playground:///p3/main.toy");
    expect(got.splice(0)).toEqual(["a", "engine", "b", "engine", "engine"]);
    off();
    diagnostics(uri);
    expect(got).toEqual(["engine"]);
    // Of a request that names no document, the first that serves it.
    peer.serve(METHOD.configuration, () => ["b"], b);
    peer.serve(METHOD.configuration, () => ["a"], a);
    expect(await asks("workspace/configuration", { items: [] })).toEqual(["b"]);
    // What belongs to a request goes to its own connection.
    peer.serve(input, () => ({ text: "b" }), b);
    const { id } = peer.call(METHOD.produce, run, { owner: a });
    expect(await asks("playground/input", { request: id })).toBe(ErrorCodes.MethodNotFound);
    peer.serve(input, () => ({ text: "a" }), a);
    expect(await asks("playground/input", { request: id })).toEqual({ text: "a" });
  });

  it("names a host feature while something serves it", () => {
    const { peer } = rig();
    const off = peer.serve(input, () => ({ eof: true as const }), a);
    expect(peer.hostFeatures()).toEqual(["input"]);
    off();
    expect(peer.hostFeatures()).toEqual([]);
  });

  it("answers nobody once the workers that asked are gone, whose ids come again", async () => {
    const { peer, sent } = rig();
    let answer: (value: unknown[]) => void = () => {};
    const old = new Promise<unknown[]>((resolve) => {
      answer = resolve;
    });
    peer.serve(METHOD.configuration, () => old, a);
    const ask: RequestMessage = request("router:1", "workspace/configuration", { items: [] });
    peer.receive(ask, ready);
    peer.stop(new Error("a restart"));
    answer(["old"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([]);
  });
});

describe("a row", () => {
  it("is known by identity: one of the same shape is refused, and one sent the wrong way", () => {
    const { peer, sent } = rig({ worker: ["steps"] });
    const forged = { ...METHOD.reset, admits: "none" as const };
    expect(() => peer.call(forged, undefined)).toThrow(TypeError);
    expect(() => peer.call(METHOD.diagnostics as never, undefined as never)).toThrow(TypeError);
    expect(() => peer.call(METHOD.release as never, undefined as never)).toThrow(TypeError);
    expect(() => peer.tell(METHOD.reset as never, undefined as never)).toThrow(TypeError);
    expect(() => peer.serve(METHOD.hover as never, () => null, a)).toThrow(TypeError);
    expect(() => peer.serve({ ...METHOD.diagnostics }, () => {}, a)).toThrow(TypeError);
    const items = serve(METHOD.items, () => {});
    expect(() => peer.call(METHOD.reset, undefined, { during: [items] })).toThrow(
      /not sent during/,
    );
    expect(() => peer.call(METHOD.produce, run, { during: [items, items] })).toThrow(
      /two handlers/,
    );
    expect(sent).toEqual([]);
  });
});
