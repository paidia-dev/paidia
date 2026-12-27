import { describe, expect, it, vi } from "vitest";
import {
  ErrorCodes,
  MAX_MESSAGE_LENGTH,
  type Message,
  notification,
  request,
  success,
} from "../protocol/index.ts";
import type { GivenCanvas } from "../sandbox/switch.ts";
import { type Channel, Listeners, pair } from "./channel.ts";
import type { Speaker } from "./peer.ts";
import { Router } from "./router.ts";

/** A router over two workers, each as the far end of a channel pair. */
function setup() {
  const [lspHost, lsp] = pair();
  const [outHost, out] = pair();
  const router = new Router([
    { id: "lsp", serves: ["lsp"], channel: lspHost },
    { id: "outputs", serves: ["outputs"], channel: outHost },
  ]);
  const heard: Record<string, unknown>[] = [];
  router.subscribe((m) => heard.push(JSON.parse(m) as Record<string, unknown>));
  const seen = (worker: Channel) => {
    const got: Record<string, unknown>[] = [];
    worker.subscribe((m) => got.push(JSON.parse(m) as Record<string, unknown>));
    return got;
  };
  const say = (worker: Channel, message: object) => worker.send(JSON.stringify(message));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return { router, lsp, out, heard, seen, say, tick };
}

describe("the router", () => {
  it("answers a broadcast request once every worker has, and a repeat does not count twice", async () => {
    const { router, lsp, out, heard, say, tick } = setup();
    router.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }));
    await tick();
    say(lsp, { jsonrpc: "2.0", id: 1, result: { capabilities: { hoverProvider: true } } });
    say(lsp, { jsonrpc: "2.0", id: 1, result: { capabilities: { hoverProvider: false } } });
    await tick();
    expect(heard).toEqual([]);
    say(out, {
      jsonrpc: "2.0",
      id: 1,
      result: { capabilities: { experimental: { playground: { version: 1, outputs: [] } } } },
    });
    await tick();
    expect(heard).toEqual([
      {
        jsonrpc: "2.0",
        id: 1,
        result: {
          capabilities: {
            hoverProvider: true,
            experimental: { playground: { version: 1, outputs: [] } },
          },
        },
      },
    ]);
  });

  it("reads each worker's answer to initialize by its row, and says who spoke and whether it is ready (D133)", async () => {
    const answers = [null, 5, "x", [], { capabilities: 5 }, { capabilities: null }];
    for (const wrong of answers)
      for (const at of ["lsp", "out"] as const) {
        const { router, lsp, out, heard, say, tick } = setup();
        router.post(request(1, "initialize", {}));
        await tick();
        const other = at === "lsp" ? out : lsp;
        say(at === "lsp" ? lsp : out, { jsonrpc: "2.0", id: 1, result: wrong });
        say(other, { jsonrpc: "2.0", id: 1, result: { capabilities: {} } });
        await tick();
        expect(heard).toEqual([
          {
            jsonrpc: "2.0",
            id: 1,
            error: {
              code: ErrorCodes.InternalError,
              message: expect.stringMatching(/^\w+: initialize: the worker answered with /),
            },
          },
        ]);
        // The one that answered well may speak; the other may not yet.
        const from: (Speaker | undefined)[] = [];
        router.onMessage = (_, speaker) => from.push(speaker);
        say(lsp, notification("textDocument/publishDiagnostics"));
        say(out, notification("window/logMessage"));
        await tick();
        expect(from).toEqual([
          { id: "lsp", serves: ["lsp"], initialized: at !== "lsp" },
          { id: "outputs", serves: ["outputs"], initialized: at !== "out" },
        ]);
      }
  });

  it("hands a string client every message, one too deep for JSON without what it carried", async () => {
    const { router, lsp, heard, tick } = setup();
    // Under a key that is a number: V8 writes most other nestings at any depth.
    const deep = `{"1":${"[".repeat(1e5)}${"]".repeat(1e5)}}`;
    router.post(request(1, "textDocument/hover"));
    lsp.send(`{"jsonrpc":"2.0","method":"x","params":{"deep":${deep}}}`);
    lsp.send(`{"jsonrpc":"2.0","id":1,"result":${deep}}`);
    await tick();
    expect(heard).toEqual([
      { jsonrpc: "2.0", method: "x" },
      { jsonrpc: "2.0", id: 1, error: expect.objectContaining({ code: ErrorCodes.InternalError }) },
    ]);
  });

  it("sends playground methods to the outputs worker and the rest to the lsp worker", async () => {
    const { router, lsp, out, seen, tick } = setup();
    const toLsp = seen(lsp);
    const toOut = seen(out);
    router.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "playground/produce" }));
    router.send(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "textDocument/hover" }));
    await tick();
    expect(toOut.map((m) => m["method"])).toEqual(["playground/produce"]);
    expect(toLsp.map((m) => m["method"])).toEqual(["textDocument/hover"]);
  });

  it("counts a broadcast's answers only from the workers it asked, not one still joining", async () => {
    const { router, lsp, heard, seen, say, tick } = setup();
    const [lateHost, late] = pair();
    router.add({ id: "late", serves: ["lsp"], channel: lateHost });
    const toLsp = seen(lsp);
    router.post(request("p1", "shutdown", null));
    await tick();
    const id = toLsp.at(-1)?.["id"];
    // The outputs worker is silent; the joining one answers in its place.
    say(lsp, success(id as number, null));
    say(late, success(id as number, null));
    await tick();
    expect(heard).toEqual([]);
  });

  it("hands on a worker's items only for a request of the router's that waits for that worker", async () => {
    const { router, lsp, out, heard, seen, say, tick } = setup();
    const toOut = seen(out);
    const reported: string[] = [];
    router.onMalformed = (worker, reason) => reported.push(`${worker}: ${reason}`);
    router.post(request("p2", "playground/produce", {}));
    await tick();
    const id = toOut.at(-1)?.["id"] as number;
    // The host's own id, a string, and the produce of another worker reach nobody.
    say(out, notification("playground/items", { request: "p2", items: [] }));
    say(lsp, notification("playground/items", { request: id, items: [] }));
    say(out, notification("playground/progress", { request: "p2", step: "x" }));
    await tick();
    expect(heard).toEqual([]);
    expect(reported).toEqual([
      "outputs: playground/items: request is no id it was sent",
      "outputs: playground/progress: request is no id it was sent",
    ]);
    say(out, notification("playground/items", { request: id, items: [] }));
    await tick();
    expect(heard).toEqual([notification("playground/items", { request: "p2", items: [] })]);
  });

  it("maps a worker's request during a run to the host's id, and answers it under the worker's (D145)", async () => {
    const { router, lsp, out, heard, seen, say, tick } = setup();
    const toOut = seen(out);
    const toLsp = seen(lsp);
    router.post(request("p2", "playground/produce", {}));
    await tick();
    const id = toOut.at(-1)?.["id"] as number;
    say(out, request(5, "playground/input", { request: id, prompt: "name? " }));
    await tick();
    const asked = heard.at(-1) as { id: string; params: object };
    expect(asked).toMatchObject({ method: "playground/input", params: { request: "p2" } });
    router.post(success(asked.id, { text: "Ada" }));
    await tick();
    expect(toOut.at(-1)).toEqual(success(5, { text: "Ada" }));
    // Another worker's run, the host's own id and none: refused here, and the host hears nothing.
    heard.length = 0;
    say(lsp, request(6, "playground/input", { request: id }));
    say(out, request(7, "playground/input", { request: "p2" }));
    say(out, request(8, "playground/input", {}));
    await tick();
    expect(heard).toEqual([]);
    const refused = (got: Record<string, unknown>[], n: number) =>
      got.find((m) => m["id"] === n)?.["error"] as { code: number } | undefined;
    expect(refused(toLsp, 6)?.code).toBe(ErrorCodes.InvalidRequest);
    expect(refused(toOut, 7)?.code).toBe(ErrorCodes.InvalidRequest);
    expect(refused(toOut, 8)?.code).toBe(ErrorCodes.InvalidRequest);
  });

  it("answers for the page with what the outputs' worker names, and tells every worker a document's context (D179)", async () => {
    const { router, lsp, out, heard, seen, say, tick } = setup();
    const named = (...features: string[]) => ({
      capabilities: { experimental: { playground: { version: 1, features } } },
    });
    const told = [seen(lsp), seen(out)];
    router.post(request(1, "initialize", {}));
    await tick();
    say(lsp, success(1, named("steps")));
    say(out, success(1, named("interrupt")));
    await tick();
    expect(heard).toEqual([success(1, named("interrupt"))]);
    router.post(notification("playground/documentContext", {}));
    await tick();
    for (const got of told) expect(got.at(-1)?.["method"]).toBe("playground/documentContext");
  });

  it("takes an answer only from the worker the request went to", async () => {
    const { router, lsp, out, heard, seen, say, tick } = setup();
    const toLsp = seen(lsp);
    router.send(JSON.stringify({ jsonrpc: "2.0", id: 7, method: "textDocument/hover" }));
    await tick();
    const id = toLsp[0]?.["id"];
    say(out, { jsonrpc: "2.0", id, result: "from the wrong worker" });
    await tick();
    expect(heard).toEqual([]);
    say(lsp, { jsonrpc: "2.0", id, result: "right" });
    await tick();
    expect(heard).toEqual([{ jsonrpc: "2.0", id: 7, result: "right" }]);
  });

  it("gives the workers integer ids of its own, a joining worker's too, and answers each client under its id (D133)", async () => {
    const { router, lsp, out, heard, seen, say, tick } = setup();
    const toLsp = seen(lsp);
    const toOut = seen(out);
    const idOf = (got: Record<string, unknown>[], method: string) =>
      got.findLast((m) => m["method"] === method)?.["id"] as number;
    // A client's string id, and a number another client gives: the workers see the router's.
    router.send(JSON.stringify(request("p1", "textDocument/hover", {})));
    router.send(JSON.stringify(request(1, "playground/produce", {})));
    await tick();
    say(out, notification("playground/items", { request: idOf(toOut, "playground/produce") }));
    say(out, notification("playground/items", { request: idOf(toLsp, "textDocument/hover") }));
    say(lsp, success(idOf(toLsp, "textDocument/hover"), "hover"));
    await tick();
    // A cancel names the id the worker saw.
    router.send(JSON.stringify(notification("$/cancelRequest", { id: 1 })));
    await tick();
    expect(toOut.at(-1)).toEqual(
      notification("$/cancelRequest", { id: idOf(toOut, "playground/produce") }),
    );
    say(out, success(idOf(toOut, "playground/produce"), { status: "ok" }));
    // A worker that starts later is initialized under an id of the router's.
    const [lateHost, late] = pair();
    const toLate = seen(late);
    const worker = { id: "late", serves: ["lsp"] as const, channel: lateHost };
    router.add(worker);
    const joined = router.join(worker, { capabilities: {} }, 1000);
    await tick();
    say(late, success(idOf(toLate, "initialize"), { capabilities: {} }));
    await joined;
    await tick();
    expect(heard).toEqual([
      notification("playground/items", { request: 1 }),
      success("p1", "hover"),
      success(1, { status: "ok" }),
    ]);
    for (const got of [toLsp, toOut, toLate]) {
      const ids = got.filter((m) => "method" in m && "id" in m).map((m) => m["id"]);
      expect(ids.every((id) => Number.isSafeInteger(id))).toBe(true);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("interrupts a worker for a cancelled run, and for no other request (D165)", async () => {
    const [host, worker] = pair();
    /** What the worker is told, and when its word is written. */
    const told: string[] = [];
    const router = new Router([
      {
        id: "w",
        serves: ["lsp", "outputs"],
        channel: { ...host, send: (m) => told.push(nameOf(m)) },
        interrupt: (id) => told.push(`word ${id}`),
      },
    ]);
    const nameOf = (text: string) => {
      const { method, id, params } = JSON.parse(text);
      return id === undefined ? `cancel ${params.id}` : `${method.split("/")[1]} ${id}`;
    };
    const cancel = (id: string) => router.post(notification("$/cancelRequest", { id }));
    const answer = async (id: number) => {
      worker.send(JSON.stringify(success(id, null)));
      await new Promise((r) => setTimeout(r, 0));
    };
    router.post(request("a", "playground/produce", {}));
    router.post(request("b", "playground/produce", {}));
    router.post(request("c", "playground/action", {}));
    router.post(request("d", "playground/inspect", {}));
    expect(told.splice(0)).toEqual(["produce 1", "produce 2", "action 3", "inspect 4"]);
    // It names the run it is for, whatever the worker computes now: the frame waits for its turn.
    for (const id of ["b", "c", "d"]) cancel(id);
    expect(told.splice(0)).toEqual(["word 2", "cancel 2", "word 3", "cancel 3", "cancel 4"]);
    await answer(2);
    cancel("b");
    expect(told).toEqual([]);
  });

  it("hands a canvas to the worker of the run it is for, once, and tells that worker alone what the reader does on it (D203)", async () => {
    const [host, worker] = pair();
    const heard: Message[] = [];
    worker.subscribe((m) => heard.push(JSON.parse(m) as Message));
    const canvas = vi.fn();
    const router = new Router([
      { id: "a", serves: ["outputs"], channel: host, canvas },
      { id: "b", serves: ["lsp"], channel: pair()[0] },
    ]);
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const given = {} as GivenCanvas;
    const events = (id: string) =>
      router.post(notification("playground/canvasEvents", { request: id, events: [] }));
    router.post(request("other", "playground/inspect", {}));
    router.post(request("run", "playground/produce", {}));
    events("run");
    events("other");
    events("nobody");
    await tick();
    expect(heard.slice(2)).toEqual([
      notification("playground/canvasEvents", { request: 2, events: [] }),
      notification("playground/canvasEvents", { request: 1, events: [] }),
    ]);
    const over = vi.fn();
    const give = (id: string) => router.canvas(id, given, over);
    expect(["nobody", "other", "run", "run"].map(give)).toEqual([false, false, true, false]);
    expect(canvas.mock.calls).toEqual([[2, given]]);
    worker.send(JSON.stringify(success(2, { status: "ok" })));
    await tick();
    events("run");
    await tick();
    expect(heard).toHaveLength(4);
    // The run is over once its worker answered it, whatever else that has to do, or is gone.
    expect(over.mock.calls.splice(0)).toEqual([[false]]);
    router.post(request("next", "playground/produce", {}));
    expect(give("next")).toBe(true);
    router.close();
    expect(over.mock.calls).toEqual([[true]]);
  });

  it("gives a worker's requests ids of its own, and returns the answer under the worker's id", async () => {
    const { router, lsp, out, heard, seen, say, tick } = setup();
    const toLsp = seen(lsp);
    say(lsp, { jsonrpc: "2.0", id: 1, method: "workspace/configuration" });
    say(out, { jsonrpc: "2.0", id: 1, method: "workspace/configuration" });
    await tick();
    const ids = heard.map((m) => m["id"]);
    expect(new Set(ids).size).toBe(2);
    // Both wait under id 1: the worker that cancels its own request is heard, under the router's
    // id, and the other's request is not cancelled by it.
    const cancels = () => heard.filter((m) => m["method"] === "$/cancelRequest");
    say(out, { jsonrpc: "2.0", method: "$/cancelRequest", params: { id: 1 } });
    await tick();
    expect(cancels()).toEqual([
      { jsonrpc: "2.0", method: "$/cancelRequest", params: { id: ids[1] } },
    ]);
    router.send(JSON.stringify({ jsonrpc: "2.0", id: ids[0], result: [] }));
    await tick();
    expect(toLsp).toEqual([{ jsonrpc: "2.0", id: 1, result: [] }]);
    // A request the page answered is cancelled no more.
    say(lsp, { jsonrpc: "2.0", method: "$/cancelRequest", params: { id: 1 } });
    await tick();
    expect(cancels()).toHaveLength(1);
  });

  it("parses a worker's message once and hands the object on; an answer reaches a lone worker", async () => {
    const [host, worker] = pair();
    const router = new Router([{ id: "w", serves: ["lsp", "outputs"], channel: host }]);
    const got: Message[] = [];
    router.onMessage = (message) => got.push(message);
    const answers: string[] = [];
    worker.subscribe((text) => answers.push(text));
    const parse = vi.spyOn(JSON, "parse");
    try {
      worker.send(JSON.stringify(request(1, "workspace/configuration", { items: [{}] })));
      worker.send("x".repeat(MAX_MESSAGE_LENGTH + 1));
      await new Promise((r) => setTimeout(r, 0));
      expect(parse).toHaveBeenCalledTimes(1);
    } finally {
      parse.mockRestore();
    }
    expect(got).toEqual([request("router:1", "workspace/configuration", { items: [{}] })]);
    router.post(success("router:1", [null]));
    await new Promise((r) => setTimeout(r, 0));
    expect(answers).toEqual([JSON.stringify(success(1, [null]))]);
  });
});

describe("what a worker sends that belongs to no run (D240)", () => {
  const longest = (message: object) => JSON.stringify(message).padEnd(MAX_MESSAGE_LENGTH);
  const other = longest(notification("x/none"));

  /** A router over one worker, with its own words, and why it ended the worker. */
  function one() {
    const told: string[] = [];
    const listeners = new Listeners();
    const failed: string[] = [];
    const lost: [unknown, string][] = [];
    const channel: Channel = {
      send: vi.fn(),
      subscribe: listeners.add,
      unsubscribe: listeners.delete,
    };
    const fail = ({ code }: { code: string }) => void failed.push(code);
    const router = new Router([
      {
        id: "w",
        serves: ["lsp", "outputs"],
        channel,
        fail,
        interrupt: (id) => told.push(`interrupt ${id}`),
      },
    ]);
    router.onLost = (id, { code }) => void lost.push([id, code]);
    const malformed = vi.fn();
    router.onMalformed = malformed;
    return {
      router,
      say: (text: string) => listeners.emit(text),
      failed,
      lost,
      malformed,
      send: channel.send,
      told,
    };
  }

  it("is read once where it is as long as a message may be, and the next one ends the worker unread", () => {
    const { say, failed } = one();
    const parse = vi.spyOn(JSON, "parse");
    try {
      say(other);
      expect([parse.mock.calls.length, failed]).toEqual([1, []]);
      for (let i = 0; i < 3; i++) say(other);
      expect([parse.mock.calls.length, failed]).toEqual([1, ["output-too-long"]]);
    } finally {
      parse.mockRestore();
    }
  });

  it("counts while a run goes on too, and a run's items and its answer do not", () => {
    const { router, say, failed } = one();
    router.post(request("a", "playground/produce", {}));
    say(other);
    say(longest(notification("playground/items", { request: 1, items: [] })));
    say(longest(success(1, { status: "ok" })));
    expect(failed).toEqual([]);
    router.post(request("b", "playground/produce", {}));
    // A run that is over, and one nobody sent.
    say(longest(notification("playground/items", { request: 1, items: [] })));
    expect(failed).toEqual(["output-too-long"]);
  });

  it("ends the one request a worker had to answer when it sent more than a message may hold", () => {
    const long = `${other} `;
    for (const [asked, over] of [
      [["playground/produce"], [["0", "output-too-long"]]],
      [["textDocument/hover"], [["0", "output-too-long"]]],
      // Whose it was, nobody knows.
      [["playground/produce", "textDocument/hover"], []],
    ] as const) {
      const { router, say, lost, failed, malformed, send } = one();
      for (const [i, method] of asked.entries()) router.post(request(String(i), method, {}));
      say(long);
      expect([lost, failed]).toEqual([over, []]);
      expect(malformed.mock.calls).toEqual([["w", expect.stringContaining("is longer than")]]);
      const cancel = JSON.stringify(notification("$/cancelRequest", { id: 1 }));
      const sent = vi.mocked(send).mock.calls.flat().slice(asked.length);
      expect(sent).toEqual(over.length > 0 ? [cancel] : []);
    }
  });

  it("goes on with that request until the worker answers it", () => {
    const { router, say, told, lost } = one();
    const heard = vi.fn();
    router.onMessage = heard;
    router.post(request("a", "playground/produce", {}));
    say(`${other} `);
    // More of it ends nothing else.
    router.post(request("b", "playground/produce", {}));
    say(`${other} `);
    expect([lost, heard.mock.calls, told]).toEqual([
      [["a", "output-too-long"]],
      [],
      ["interrupt 1"],
    ]);
    say(JSON.stringify(success(1, null)));
    expect(heard.mock.calls.map(([{ id }]) => id)).toEqual(["a"]);
  });

  it("ends the request that a message too long begins to answer, whatever else waits, and tells the worker nothing", () => {
    const [ok, no] = ['"result":{', '"error":{'];
    for (const [text, over] of [
      [`{"jsonrpc":"2.0","id":2,${ok}`, ["b"]],
      [`{ "id": 2, "jsonrpc": "2.0", ${no}`, ["b"]],
      // A request of the worker's own, an answer to nothing, and a text that only holds an answer.
      [`{"jsonrpc":"2.0","id":2,"method":"x"`, []],
      [`{"jsonrpc":"2.0","id":9,${ok}`, []],
      [`{"params":{"jsonrpc":"2.0","id":2,${ok}`, []],
    ] as const) {
      const { router, say, told, lost, send } = one();
      const heard = vi.fn();
      router.onMessage = heard;
      for (const id of ["a", "b"]) router.post(request(id, "playground/produce", {}));
      say(text.padEnd(MAX_MESSAGE_LENGTH + 1));
      expect([lost.map(([id]) => id), heard.mock.calls.map(([{ id }]) => id)]).toEqual([
        over,
        over,
      ]);
      expect([told, vi.mocked(send).mock.calls.length]).toEqual([[], 2]);
    }
  });

  it("takes an answer that is too long as the end of a run that had one such message before", () => {
    const { router, say, lost } = one();
    const heard = vi.fn();
    router.onMessage = heard;
    router.post(request("a", "playground/produce", {}));
    say(`${other} `);
    say('{"jsonrpc":"2.0","id":1,"result":{'.padEnd(MAX_MESSAGE_LENGTH + 1));
    expect([lost.length, heard.mock.calls.map(([{ id }]) => id)]).toEqual([1, ["a"]]);
  });

  it("shares one rate among the workers, and none of them loses what the others do not need", () => {
    vi.useFakeTimers();
    const failed: string[] = [];
    const says = new Map<string, (text: string) => void>();
    new Router(
      ["a", "b", "c"].map((id) => ({
        id,
        serves: ["outputs"] as const,
        channel: {
          send: () => {},
          subscribe: (h) => says.set(id, h),
          unsubscribe: () => says.delete(id),
        },
        fail: () => failed.push(id),
      })),
    );
    const mi = (n: number) =>
      JSON.stringify(notification("x/none")).padEnd(Math.floor(n * 1024 * 1024));
    const [large, small] = [mi(3.9), mi(0.01)];
    // One at nearly the whole rate, beside one that says little, for as long as it likes.
    for (let second = 0; second < 60; second++) {
      says.get("a")?.(large);
      says.get("b")?.(small);
      vi.advanceTimersByTime(1000);
    }
    expect(failed).toEqual([]);
    // A second one like it uses up what each may hold at once, and then one of them is over.
    for (let second = 0; second < 12; second++) {
      says.get("a")?.(large);
      says.get("c")?.(large);
      vi.advanceTimersByTime(1000);
    }
    expect(failed).toHaveLength(1);
    vi.useRealTimers();
  });
});

describe("listeners", () => {
  it("give every handler the message even if one throws", () => {
    const listeners = new Listeners();
    const got: string[] = [];
    const error = console.error;
    console.error = () => {};
    try {
      listeners.add(() => {
        throw new Error("bad handler");
      });
      listeners.add((m) => got.push(m));
      listeners.emit("x");
    } finally {
      console.error = error;
    }
    expect(got).toEqual(["x"]);
  });

  describe("a worker that joins later (D113)", () => {
    const initialize = (id: number) =>
      JSON.stringify({ jsonrpc: "2.0", id, method: "initialize", params: { locale: "en" } });

    it("is initialized with the page's own initialize, and gets no broadcast before", async () => {
      const [outHost, out] = pair();
      const [lspHost, lsp] = pair();
      const router = new Router([{ id: "outputs", serves: ["outputs"], channel: outHost }]);
      const heard: Record<string, unknown>[] = [];
      router.subscribe((m) => heard.push(JSON.parse(m) as Record<string, unknown>));
      const toOut: Record<string, unknown>[] = [];
      out.subscribe((m) => toOut.push(JSON.parse(m) as Record<string, unknown>));
      const toLsp: Record<string, unknown>[] = [];
      lsp.subscribe((m) => toLsp.push(JSON.parse(m) as Record<string, unknown>));
      const tick = () => new Promise((r) => setTimeout(r, 0));
      // The page initializes with one worker.
      router.send(initialize(1));
      await tick();
      out.send(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { capabilities: {} } }));
      router.send(JSON.stringify({ jsonrpc: "2.0", method: "initialized", params: {} }));
      // The second worker joins.
      const joining = { id: "lsp", serves: ["lsp" as const], channel: lspHost };
      router.add(joining);
      router.send(
        JSON.stringify({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { x: 1 } }),
      );
      await tick();
      expect(toLsp).toEqual([]);
      const done = router.join(joining, { locale: "en" }, 1000);
      await tick();
      expect(toLsp.map((m) => m["method"])).toEqual(["initialize"]);
      lsp.send(
        JSON.stringify({
          jsonrpc: "2.0",
          id: toLsp[0]?.["id"],
          result: { capabilities: { hoverProvider: true } },
        }),
      );
      await done;
      expect(toLsp.map((m) => m["method"])).toEqual(["initialize", "initialized"]);
      // Now it takes broadcasts and its requests.
      router.send(
        JSON.stringify({ jsonrpc: "2.0", method: "textDocument/didChange", params: { x: 2 } }),
      );
      router.send(JSON.stringify({ jsonrpc: "2.0", id: 9, method: "textDocument/hover" }));
      await tick();
      expect(toLsp.map((m) => m["method"]).slice(2)).toEqual([
        "textDocument/didChange",
        "textDocument/hover",
      ]);
      // A client that initializes later is answered from both workers' answers, asking neither again.
      const before = toOut.length + toLsp.length;
      router.send(initialize(2));
      await tick();
      expect(toOut.length + toLsp.length).toBe(before);
      expect(heard.at(-1)).toMatchObject({
        id: 2,
        result: { capabilities: { hoverProvider: true } },
      });
    });

    it("holds an initialize that comes while a worker joins, and answers it with the worker in it", async () => {
      const [outHost, out] = pair();
      const [lspHost, lsp] = pair();
      const router = new Router([{ id: "outputs", serves: ["outputs"], channel: outHost }]);
      const heard: Record<string, unknown>[] = [];
      router.subscribe((m) => heard.push(JSON.parse(m) as Record<string, unknown>));
      const toLsp: Record<string, unknown>[] = [];
      lsp.subscribe((m) => toLsp.push(JSON.parse(m) as Record<string, unknown>));
      const tick = () => new Promise((r) => setTimeout(r, 0));
      out.subscribe((m) => {
        const message = JSON.parse(m) as { id: number; method?: string };
        if (message.method === "initialize")
          out.send(
            JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { capabilities: {} } }),
          );
      });
      router.send(initialize(1));
      await tick();
      const joining = { id: "lsp", serves: ["lsp" as const], channel: lspHost };
      router.add(joining);
      const done = router.join(joining, { locale: "en" }, 1000);
      // Held: nothing is answered, and the joiner is asked once, by `join`.
      router.send(initialize(2));
      await tick();
      expect(heard.map((m) => m["id"])).toEqual([1]);
      expect(toLsp.map((m) => m["method"])).toEqual(["initialize"]);
      lsp.send(
        JSON.stringify({
          jsonrpc: "2.0",
          id: toLsp[0]?.["id"],
          result: { capabilities: { hoverProvider: true } },
        }),
      );
      await done;
      await tick();
      expect(toLsp.filter((m) => m["method"] === "initialize")).toHaveLength(1);
      expect(heard.at(-1)).toMatchObject({
        id: 2,
        result: { capabilities: { hoverProvider: true } },
      });
    });

    it("does not join with an answer that does not fit (D133)", async () => {
      const [outHost] = pair();
      const [lspHost, lsp] = pair();
      const router = new Router([{ id: "outputs", serves: ["outputs"], channel: outHost }]);
      const joining = { id: "lsp", serves: ["lsp" as const], channel: lspHost };
      router.add(joining);
      lsp.subscribe((m) => {
        const { id } = JSON.parse(m) as { id: string };
        lsp.send(JSON.stringify(success(id, { capabilities: 5 })));
      });
      // In the kernel's words, so under no code whose message a reader is shown (D226).
      await expect(router.join(joining, {}, 1000)).rejects.toMatchObject({
        code: "protocol",
        message: expect.stringMatching(
          /^lsp: initialize: the worker answered with \{"capabilities":5\}/,
        ),
      });
    });

    it("can be dropped when it fails to join", async () => {
      const [outHost] = pair();
      const [lspHost] = pair();
      const router = new Router([{ id: "outputs", serves: ["outputs"], channel: outHost }]);
      const joining = { id: "lsp", serves: ["lsp" as const], channel: lspHost };
      router.add(joining);
      await expect(router.join(joining, {}, 20)).rejects.toThrow(/did not answer initialize/);
      router.drop(joining);
      const heard: string[] = [];
      router.subscribe((m) => heard.push(m));
      router.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "textDocument/hover" }));
      // With the joiner gone, the outputs worker is the one that gets it.
      await new Promise((r) => setTimeout(r, 0));
      expect(heard).toEqual([]);
    });
  });
});
