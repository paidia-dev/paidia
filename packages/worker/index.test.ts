// SPDX-License-Identifier: MIT OR Apache-2.0
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  CHECKER_FAILED,
  MAX_CHECKING_RANGES,
  MAX_FILE_DATA_LENGTH,
  MAX_GOALS,
  MAX_INSPECT_CONTENTS_LENGTH,
  MAX_MESSAGE_LENGTH,
  type Range,
} from "../protocol/index.ts";
import { type Item, parseAnsi } from "../protocol/public.ts";
import {
  type CompletionItem,
  type ServerDiagnostic,
  type TextDocument,
  type ProduceContext,
  RpcError,
  type Server,
  type Serving,
  serve,
  type World,
} from "./index.ts";

/** A worker on an in-memory endpoint: what the host sends, and what comes back. */
function start() {
  const out: Record<string, unknown>[] = [];
  let receive: (text: string) => void = () => {};
  serve(
    {
      name: "toy",
      produce: {
        run: () => "ok",
        refused: () => {
          throw new RpcError(-32001, "refused", { line: 3 });
        },
      },
    },
    {
      post: (m) => out.push(JSON.parse(m) as Record<string, unknown>),
      listen: (h) => {
        receive = h;
      },
    },
  );
  const send = (message: object) => receive(JSON.stringify(message));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return { out, send, tick };
}

const uri = "playground:///a.toy";

describe("serve", () => {
  it("answers only the outputs and requests it declares, not Object.prototype's", async () => {
    const { out, send, tick } = start();
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    send({
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 1, text: "" } },
    });
    for (const [id, method, output] of [
      [2, "playground/produce", "run"],
      [3, "playground/produce", "constructor"],
      [4, "toString", undefined],
      [5, "playground/produce", "refused"],
    ] as const)
      send({
        jsonrpc: "2.0",
        id,
        method,
        params: { output, textDocument: { uri }, trigger: "run" },
      });
    await tick();
    const answer = (id: number) => out.find((m) => m["id"] === id);
    expect(answer(2)).toMatchObject({ result: { status: "ok" } });
    expect(answer(3)).toMatchObject({ error: { code: -32602 } });
    expect(answer(4)).toMatchObject({ error: { code: -32601 } });
    // A handler's error goes out whole: its code, message and data.
    expect(answer(5)).toMatchObject({
      error: { code: -32001, message: "refused", data: { line: 3 } },
    });
    // Each run whose program is called says so first, by items of which there are none (D180).
    const begun = out.filter((m) => m["method"] === "playground/items").map((m) => m["params"]);
    expect(begun).toEqual([2, 5].map((request) => ({ request, items: [] })));
  });

  it("begins a run when the one before has ended, a live output's and one of `sideBySide` at once, each behind the answer of the one it waits for (D184)", async () => {
    const interrupt = new Int32Array(2);
    vi.stubGlobal("playground", { interrupt });
    const out: Record<string, unknown>[] = [];
    let receive: (text: string) => void = () => {};
    const ends: (() => void)[] = [];
    const ran: string[] = [];
    const produce = {
      run: async ({ document }: ProduceContext) => {
        ran.push(document.text);
        await new Promise<void>((resolve) => ends.push(resolve));
        return "ok" as const;
      },
      live: () => "ok" as const,
    };
    const endpoint = {
      post: (m: string) => void out.push(JSON.parse(m) as Record<string, unknown>),
      listen: (h: (text: string) => void) => {
        receive = h;
      },
    };
    expect(() => serve({ name: "toy", produce, sideBySide: ["rum"] }, endpoint)).toThrow(TypeError);
    serve({ name: "toy", produce }, endpoint);
    const send = (message: object) => receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const run = (id: number, output: string, trigger = "run") =>
      send({
        id,
        method: "playground/produce",
        params: { output, textDocument: { uri }, trigger },
      });
    const begun = () =>
      out
        .filter((m) => m["method"] === "playground/items")
        .map((m) => (m["params"] as { request: number }).request);
    send({ id: 1, method: "initialize", params: {} });
    send({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 1, text: "old" } },
    });
    run(2, "run");
    await tick();
    run(3, "run");
    run(4, "run");
    run(5, "live", "change");
    await tick();
    // The word of an interrupt names the one that computes, as the others are not begun (D165).
    expect({ begun: begun(), word: interrupt[1] }).toEqual({ begun: [2, 5], word: 2 });

    // One stopped while it waits is answered then, and the one behind it still waits for the first.
    send({ method: "$/cancelRequest", params: { id: 3 } });
    // An edit meanwhile: a run is of the text it was asked for.
    send({
      method: "textDocument/didChange",
      params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: "new" }] },
    });
    await tick();
    expect(out.find((m) => m["id"] === 3)).toMatchObject({ error: { code: -32800 } });
    expect(begun()).toEqual([2, 5]);

    ends[0]?.();
    await tick();
    expect({ begun: begun(), word: interrupt[1] }).toEqual({ begun: [2, 5, 4], word: 4 });
    // The one before has answered, as the next may compute for long.
    expect(out.slice(-2)).toMatchObject([{ id: 2 }, { params: { request: 4 } }]);
    ends[1]?.();
    await tick();
    expect(ran).toEqual(["old", "old"]);

    // The list decides for every output: the named one's runs go side by side, a live one's in turn.
    serve({ name: "toy", produce, sideBySide: ["run"] }, endpoint);
    send({ id: 1, method: "initialize", params: {} });
    send({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 1, text: "" } },
    });
    for (const id of [6, 7]) run(id, "run");
    await tick();
    expect(begun().slice(3)).toEqual([6, 7]);

    // Behind a stopped one it begins after that one's answer, and soon where none comes.
    const stop = (id: number) => send({ method: "$/cancelRequest", params: { id } });
    stop(6);
    run(8, "run");
    await tick();
    expect(begun().slice(5)).toEqual([]);
    ends[2]?.();
    await vi.waitFor(() => expect(begun().slice(5)).toEqual([8]));
    expect(out.slice(-2)).toMatchObject([{ id: 6 }, { params: { request: 8 } }]);
    stop(7);
    run(9, "run");
    await vi.waitFor(() => expect(begun().slice(6)).toEqual([9]));
    expect(out.some((m) => m["id"] === 7)).toBe(false);
    // An edit hurries nobody.
    run(10, "run", "change");
    expect(begun().slice(7)).toEqual([10]);
    vi.unstubAllGlobals();
  });

  it("keeps the protocol's limits: cuts a long print, and ends a run with an item it cannot send, never throwing from emit (D163)", async () => {
    const out: Record<string, unknown>[] = [];
    const lengths: number[] = [];
    const threw: unknown[] = [];
    let receive: (text: string) => void = () => {};
    const goals = {
      kind: "application/vnd.playground.goals+json",
      data: {
        goals: Array.from({ length: MAX_GOALS + 1 }, () => ({
          hypotheses: [],
          conclusion: { text: "x" },
        })),
      },
    };
    // One print longer than a message, a character of two code units across the first cut.
    const print = `${"x".repeat(MAX_MESSAGE_LENGTH / 8 - 1)}\u{1F600}${"y".repeat(MAX_MESSAGE_LENGTH)}`;
    const long = "x".repeat(MAX_MESSAGE_LENGTH);
    // A red ANSI print, its escape across the first cut.
    const colour = `${"x".repeat(MAX_MESSAGE_LENGTH / 8 - 3)}\u001b[31m${"y".repeat(MAX_MESSAGE_LENGTH)}`;
    const emitting =
      (...batches: Item[][]) =>
      ({ emit }: ProduceContext) => {
        for (const items of batches)
          try {
            emit(items);
          } catch (error) {
            threw.push(error);
          }
        return "ok" as const;
      };
    serve(
      {
        name: "toy",
        produce: {
          returned: () => ({ status: "ok", items: [goals] }),
          huge: () => ({ status: "ok", items: [{ kind: "text/plain", data: long }] }),
          print: emitting([{ kind: "text/plain", data: print }]),
          unfit: emitting(
            [{ kind: "text/plain", data: "before" }, goals],
            [{ kind: "text/plain", data: "after" }],
          ),
          whole: emitting([{ kind: "text/plain", id: "w", data: long }]),
          colour: emitting([{ kind: "text/x-ansi", data: { stream: "stdout", text: colour } }]),
        },
        completion: () => [],
        requests: { "completionItem/resolve": () => ({ label: long }) },
      },
      {
        post: (m) => {
          lengths.push(m.length);
          out.push(JSON.parse(m) as Record<string, unknown>);
        },
        listen: (h) => {
          receive = h;
        },
      },
    );
    const send = (message: object) => receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
    send({ id: 1, method: "initialize", params: {} });
    send({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 1, text: "" } },
    });
    const outputs = ["returned", "huge", "print", "unfit", "whole", "colour"];
    for (const [i, output] of outputs.entries())
      send({
        id: i + 2,
        method: "playground/produce",
        params: { output, textDocument: { uri }, trigger: "run" },
      });
    send({ id: 8, method: "completionItem/resolve", params: { label: "" } });
    await new Promise((r) => setTimeout(r, 0));
    const answer = (id: number) => out.find((m) => m["id"] === id);
    const items = (id: number) =>
      out
        .filter((m) => m["method"] === "playground/items")
        .map((m) => m["params"] as { request: number; items: { data: string }[] })
        .filter((p) => p.request === id);
    const texts = (id: number) => items(id).flatMap((p) => p.items.map((it) => it.data));
    // A returned item is judged as an emitted one: one the host would refuse ends the run with an
    // error that names the field and the bound.
    expect(answer(2)).toMatchObject({
      error: {
        code: -32603,
        message: `playground/items: the items do not fit the protocol: items[0]: data.goals: more than ${MAX_GOALS} items`,
      },
    });
    // A print arrives whole, returned or emitted, in messages that each fit, cut between code points.
    expect(answer(3)).toMatchObject({ result: { status: "ok", items: [] } });
    expect(texts(3).join("")).toBe(long);
    expect(answer(4)).toMatchObject({ result: { status: "ok" } });
    expect(texts(4).length).toBeGreaterThan(1);
    expect(texts(4).join("")).toBe(print);
    expect(texts(4).some((piece) => /[\uD800-\uDBFF]$/.test(piece))).toBe(false);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
    // A cut moves before an escape it would split, and each later piece starts red.
    const coloured = (texts(7) as unknown as { text: string }[]).map(({ text }) => parseAnsi(text));
    expect(coloured.length).toBeGreaterThan(2);
    expect(coloured[0]?.map((run) => run.classes)).toEqual([""]);
    for (const runs of coloured.slice(1))
      expect(runs.map((run) => run.classes)).toEqual(["pg-ansi-fg-1"]);
    expect(
      coloured
        .flat()
        .map((run) => run.text)
        .join(""),
    ).toBe(colour.replace("\u001b[31m", ""));
    // An item that does not fit, or cannot be cut, ends the run: the items before it are sent,
    // nothing from it on.
    expect(answer(5)).toMatchObject({
      error: {
        code: -32603,
        message: `playground/items: the items do not fit the protocol: items[1]: data.goals: more than ${MAX_GOALS} items`,
      },
    });
    expect(texts(5)).toEqual(["before"]);
    expect(answer(6)).toMatchObject({
      error: { code: -32603, message: expect.stringContaining("playground/items: an item of") },
    });
    expect(texts(6)).toEqual([]);
    // An answer past a message's length with no items to stream is the error.
    expect(answer(8)).toMatchObject({
      error: {
        code: -32603,
        message: expect.stringMatching(
          `^completionItem/resolve: a message of \\d+ characters is longer than ${MAX_MESSAGE_LENGTH}$`,
        ),
      },
    });
    expect(threw).toEqual([]);
  });

  it("hands the reader a file in its place among the items, and ends a run with one too large (D194)", async () => {
    const out: { id?: number; method?: string; params?: { items: Item[] }; error?: object }[] = [];
    let receive: (text: string) => void = () => {};
    const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => i % 251);
    const kinds = ["text/x-ansi", "application/vnd.playground.file+json"] as const;
    serve(
      {
        name: "toy",
        produce: {
          run: ({ print, file }) => {
            print("stdout", "before");
            file("a.bin", bytes);
            file("b.bin", bytes.subarray(2, 5));
            file("c.bin", bytes.slice(0, 1).buffer);
            file("d.txt", "né");
            return "ok";
          },
          large: ({ file }) => {
            file("large.bin", new Uint8Array((MAX_FILE_DATA_LENGTH / 4) * 3 + 1));
            return "ok";
          },
        },
      },
      {
        post: (m) => out.push(JSON.parse(m)),
        listen: (h) => {
          receive = h;
        },
      },
    );
    const send = (message: object) => receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
    send({ id: 1, method: "initialize", params: {} });
    send({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 1, text: "" } },
    });
    for (const [id, output] of [
      [2, "run"],
      [3, "large"],
    ])
      send({
        id,
        method: "playground/produce",
        params: { output, textDocument: { uri }, trigger: "run" },
      });
    await vi.waitFor(() => expect(out.some((m) => m.id === 3)).toBe(true));
    const items = out.flatMap((m) =>
      m.method === "playground/items" ? (m.params?.items ?? []) : [],
    );
    expect(items.map((item) => item.kind)).toEqual([kinds[0], ...Array(4).fill(kinds[1])]);
    const files = items.slice(1).map((item) => item.data as { name: string; base64: string });
    expect(files.map((f) => f.name)).toEqual(["a.bin", "b.bin", "c.bin", "d.txt"]);
    const read = files.map((f) => Buffer.from(f.base64, "base64"));
    expect(read[0]?.equals(bytes)).toBe(true);
    expect([...(read[1] ?? [])]).toEqual([2, 3, 4]);
    expect([...(read[2] ?? [])]).toEqual([0]);
    expect(read[3]?.toString()).toBe("né");
    expect(out.find((m) => m.id === 3)?.error).toMatchObject({
      message: expect.stringContaining(`data.base64: longer than ${MAX_FILE_DATA_LENGTH}`),
    });
  });

  it("calls a class's hover, completion and action as its methods", async () => {
    class Toy {
      readonly name = "toy";
      readonly word = "from the class";
      hover() {
        return this.word;
      }
      completion() {
        return [{ label: this.word }];
      }
      action() {
        return { status: "ok" as const, items: [{ kind: "text/plain", data: this.word }] };
      }
    }
    const out: Record<string, unknown>[] = [];
    let receive: (text: string) => void = () => {};
    serve(new Toy(), {
      post: (m) => out.push(JSON.parse(m) as Record<string, unknown>),
      listen: (h) => {
        receive = h;
      },
    });
    const send = (message: object) => receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
    send({ id: 1, method: "initialize", params: {} });
    send({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 1, text: "" } },
    });
    const at = { textDocument: { uri }, position: { line: 0, character: 0 } };
    send({ id: 2, method: "textDocument/hover", params: at });
    send({ id: 3, method: "textDocument/completion", params: at });
    send({
      id: 4,
      method: "playground/action",
      params: { output: "run", textDocument: { uri }, item: "i", action: "a" },
    });
    await new Promise((r) => setTimeout(r, 0));
    const answer = (id: number) => out.find((m) => m["id"] === id);
    expect(answer(2)).toMatchObject({ result: { contents: { value: "from the class" } } });
    expect(answer(3)).toMatchObject({ result: [{ label: "from the class" }] });
    expect(answer(4)).toMatchObject({ result: { items: [{ data: "from the class" }] } });
    // An action runs a program too, so it says that it begins (D180).
    const said = out.filter((m) => m["method"] === "playground/items").map((m) => m["params"]);
    expect(said).toEqual([{ request: 4, items: [] }]);
  });

  it("hands a produce request's args to the output, and none when it has none (D52)", async () => {
    const seen: unknown[] = [];
    let receive: (text: string) => void = () => {};
    serve(
      {
        name: "toy",
        produce: {
          run: ({ args }) => {
            seen.push(args);
            return "ok";
          },
        },
      },
      { post: () => {}, listen: (h) => (receive = h) },
    );
    const send = (message: object) => receive(JSON.stringify(message));
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    send({
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 1, text: "" } },
    });
    const produce = (id: number, extra: object) =>
      send({
        jsonrpc: "2.0",
        id,
        method: "playground/produce",
        params: { output: "run", textDocument: { uri }, trigger: "run", ...extra },
      });
    produce(2, { args: { seed: 7, runs: 1000 } });
    produce(3, {});
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([{ seed: 7, runs: 1000 }, undefined]);
  });

  it("ignores notifications without the params it reads", async () => {
    const { out, send, tick } = start();
    for (const method of [
      "$/cancelRequest",
      "textDocument/didOpen",
      "textDocument/didChange",
      "textDocument/didClose",
      "playground/release",
    ])
      send({ jsonrpc: "2.0", method });
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    await tick();
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 1 });
  });
});

describe("negotiation and run inputs (D84)", () => {
  function begin(features?: string[]) {
    const out: Record<string, unknown>[] = [];
    const seen: Record<string, unknown>[] = [];
    let receive: (text: string) => void = () => {};
    const handler = (ctx: unknown) => {
      seen.push(ctx as Record<string, unknown>);
      return "ok" as const;
    };
    serve(
      {
        name: "toy",
        ...(features ? { features } : {}),
        produce: { run: handler, plain: handler },
      },
      {
        post: (m) => out.push(JSON.parse(m) as Record<string, unknown>),
        listen: (h) => {
          receive = h;
        },
      },
    );
    const send = (message: object) => receive(JSON.stringify(message));
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const produce = (id: number, output: string, extra: object = {}) =>
      send({
        jsonrpc: "2.0",
        id,
        method: "playground/produce",
        params: { output, textDocument: { uri }, trigger: "run", ...extra },
      });
    const init = (params: object = {}) =>
      send({ jsonrpc: "2.0", id: 1, method: "initialize", params });
    send({
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 1, text: "" } },
    });
    return { out, seen, send, tick, produce, init };
  }

  const capability = (out: Record<string, unknown>[]) =>
    (
      out[0] as {
        result: { capabilities: { experimental: { playground: Record<string, unknown> } } };
      }
    ).result.capabilities.experimental.playground;

  it("names no features unless the server gives some", async () => {
    const a = begin();
    a.init();
    await a.tick();
    expect(capability(a.out)).not.toHaveProperty("features");
    const b = begin(["steps", "steps", "inspect"]);
    b.init();
    await b.tick();
    expect(capability(b.out)["features"]).toEqual(["steps", "inspect"]);
    // A list the host would not read is the server's error, at once.
    expect(() => begin(["view-range"])).toThrow(TypeError);
  });

  it("hands the output the inputs, the options and what the host named", async () => {
    const { out, seen, tick, produce, init } = begin();
    init({
      locale: "de",
      capabilities: {
        experimental: {
          playground: { version: 1, kinds: ["text/plain"], features: ["input"] },
        },
      },
    });
    produce(2, "run", { stdin: "hi\n", argv: ["-n", "3"], options: { mode: "fast" } });
    produce(3, "plain");
    await tick();
    expect(seen[0]).toMatchObject({
      stdin: "hi\n",
      argv: ["-n", "3"],
      options: { mode: "fast" },
      host: { features: ["input"], kinds: ["text/plain"], locale: "de" },
    });
    expect(seen[1]).toMatchObject({ options: {} });
    expect(seen[1]).not.toHaveProperty("stdin");
    expect(out.filter((m) => "result" in m)).toHaveLength(3);
  });
});

describe("sessions (D98)", () => {
  it("hands a run its session, the text to run and the tests, and relays reset and release", async () => {
    const out: Record<string, unknown>[] = [];
    const seen: Record<string, unknown>[] = [];
    const calls: unknown[] = [];
    let receive: (text: string) => void = () => {};
    const uri = "playground:///s/main.toy";
    serve(
      {
        name: "toy",
        produce: {
          kept: (ctx) => {
            seen.push(ctx as unknown as Record<string, unknown>);
            return "ok";
          },
        },
        reset: (session) => void calls.push(["reset", session]),
        release: (refs, sessions) => void calls.push(["release", refs, sessions]),
      },
      {
        post: (m) => out.push(JSON.parse(m) as Record<string, unknown>),
        listen: (h) => {
          receive = h;
        },
      },
    );
    const send = (message: object) => receive(JSON.stringify(message));
    const tick = () => new Promise((r) => setTimeout(r, 0));
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    send({
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 1, text: "def a\nuse a" } },
    });
    const produce = (id: number, output: string, extra: object) =>
      send({
        jsonrpc: "2.0",
        id,
        method: "playground/produce",
        params: { output, textDocument: { uri }, trigger: "run", ...extra },
      });
    produce(2, "kept", {
      session: "nb",
      tests: "check",
      textDocument: { uri, text: "use a", firstLine: 0 },
    });
    produce(3, "kept", {});
    send({ jsonrpc: "2.0", id: 5, method: "playground/reset", params: { session: "nb:foreign" } });
    send({ jsonrpc: "2.0", id: 6, method: "playground/reset" });
    send({ jsonrpc: "2.0", id: 7, method: "playground/reset", params: { session: "not a name" } });
    send({ jsonrpc: "2.0", method: "playground/release", params: { refs: [], sessions: ["nb"] } });
    send({ jsonrpc: "2.0", method: "playground/release", params: { refs: ["r"] } });
    await tick();
    // The text to run is the document's, whichever it is: there is no second name for it.
    expect(seen[0]).toMatchObject({
      session: "nb",
      document: { uri, text: "use a" },
      tests: "check",
    });
    expectTypeOf<
      Extract<keyof ProduceContext, "text" | "context" | "files" | "firstLine">
    >().toBeNever();
    expect(seen[1]).toMatchObject({ document: { text: "def a\nuse a", files: [] } });
    for (const name of ["session", "tests", "after"]) expect(seen[1]).not.toHaveProperty(name);
    expect(out.find((m) => m["id"] === 7)).toMatchObject({ error: { code: -32602 } });
    expect(calls).toEqual([
      ["reset", "nb:foreign"],
      ["reset", undefined],
      ["release", [], ["nb"]],
      ["release", ["r"], []],
    ]);
  });
});

describe("a document's context (D179)", () => {
  /** A server with no outputs, as a language server beside a runner is, and one run in a session. */
  function begin() {
    const out: Record<string, unknown>[] = [];
    const seen: (TextDocument | undefined)[] = [];
    const runs: Pick<ProduceContext, "after">[] = [];
    let asked = 0;
    let receive: (text: string) => void = () => {};
    serve(
      {
        name: "toy",
        diagnose: (document) => {
          seen.push(document);
          return [];
        },
        sideBySide: ["run"],
        produce: {
          run: ({ document, after }) => {
            seen.push(document);
            runs.push(after === undefined ? {} : { after });
            return "ok";
          },
        },
        requests: {
          "textDocument/definition": (_params, _signal, document) => {
            seen.push(document);
            return null;
          },
        },
      },
      {
        post: (m) => out.push(JSON.parse(m) as Record<string, unknown>),
        listen: (h) => {
          receive = h;
        },
      },
    );
    const tell = (method: string, params: object) =>
      receive(JSON.stringify({ jsonrpc: "2.0", method, params }));
    const ask = (method: string, params: object) =>
      receive(JSON.stringify({ jsonrpc: "2.0", id: ++asked, method, params }));
    ask("initialize", {});
    return { out, seen, runs, tell, ask };
  }
  const open = (text: string) => ({ textDocument: { uri, languageId: "toy", version: 1, text } });
  const context = (files: object[], over: object = {}) => ({
    textDocument: { uri, version: 1 },
    firstLine: 1,
    codeStart: 4,
    afterLength: 3,
    files,
    ...over,
  });

  it("goes with the text after it: kept while the reader types, whole each time, gone with the document", async () => {
    const { out, seen, runs, tell, ask } = begin();
    const lib = { name: "lib/x.h", text: "int x;" };
    // Told before the document is open; the file's text is no document.
    tell("playground/documentContext", context([lib]));
    tell("textDocument/didOpen", open("pre\ncode\n;;"));
    const change = (text: string, version: number) =>
      tell("textDocument/didChange", {
        textDocument: { uri, version },
        contentChanges: [{ text }],
      });
    change("pre\ncodes\n;;", 2);
    // A run with a text of its own, here one with two hidden lines: its places are counted in that text.
    ask("playground/produce", {
      output: "run",
      textDocument: { uri, text: "a\nbc\ncodes\n;;", firstLine: 2 },
      trigger: "run",
    });
    ask("playground/produce", { output: "run", textDocument: { uri }, trigger: "run" });
    // A name that leaves the directory refuses the whole: what was told before stays.
    tell("playground/documentContext", context([{ name: "../x.h", text: "" }]));
    change("pre\ncodes!\n;;", 3);
    const settings = { run: { options: { dialect: "british" } } };
    tell("playground/documentContext", context([], { afterLength: 0, settings }));
    change("pre\ncode", 4);
    tell("textDocument/didClose", { textDocument: { uri } });
    tell("textDocument/didOpen", open("code"));
    ask("playground/produce", { output: "run", textDocument: { uri }, trigger: "run" });
    ask("textDocument/definition", { textDocument: { uri }, position: { line: 0, character: 0 } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    // A handler of `requests` gets the document that the others get.
    expect(seen.pop()).toBe(seen.at(-1));
    expect(out.find((m) => m["id"] === 1)).toMatchObject({
      result: { capabilities: { experimental: { playground: { version: 1 } } } },
    });
    const at = { firstLine: 1, codeStart: 4 };
    expect(seen).toMatchObject([
      { files: [lib], ...at, codeEnd: 8 },
      { files: [lib], ...at, codeEnd: 9 },
      { files: [lib], firstLine: 2, codeStart: 5, codeEnd: 10, text: "a\nbc\ncodes\n;;" },
      { files: [lib], ...at, codeEnd: 9 },
      { files: [lib], ...at, codeEnd: 10 },
      { files: [], ...at, codeEnd: 8, settings },
      { files: [], firstLine: 0, codeStart: 0, codeEnd: 4 },
      { files: [], text: "code", codeEnd: 4 },
    ]);
    expect(seen.map((document) => document?.settings)).toEqual([
      ...Array(5).fill(undefined),
      settings,
      undefined,
      undefined,
    ]);
    // A run has the hidden text after the code from it, with a text of its own too.
    expect(runs).toEqual([{ after: ";;" }, { after: ";;" }, {}]);
  });

  it("refuses a run whose own text ends before the line where its code is to start", async () => {
    const { out, runs, tell, ask } = begin();
    tell("textDocument/didOpen", open("code"));
    ask("playground/produce", {
      output: "run",
      textDocument: { uri, text: "a\nb", firstLine: 2 },
      trigger: "run",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(out.find((m) => m["id"] === 2)).toMatchObject({
      error: { code: -32602, message: "textDocument.firstLine: the text has no line 2" },
    });
    expect(runs).toEqual([]);
  });
});

describe("input during a run (D97)", () => {
  /** A worker whose run reads lines with `ctx.input` until the end, then prints what it heard. */
  function reader(features: string[]) {
    const out: Record<string, unknown>[] = [];
    let receive: (text: string) => void = () => {};
    serve(
      {
        name: "toy",
        produce: {
          run: async ({ input }) => {
            const heard: string[] = [];
            for (let line = await input("Name?"); line !== null; line = await input("Name?"))
              heard.push(line);
            // A second request while one waits is refused here, before the host hears it.
            const first = input("again");
            const second = await input("twice").catch((e: Error) => e.message);
            void first.catch(() => {});
            return { status: "ok", items: [{ kind: "text/plain", data: `${heard} | ${second}` }] };
          },
        },
      },
      {
        post: (m) => out.push(JSON.parse(m) as Record<string, unknown>),
        listen: (h) => {
          receive = h;
        },
      },
    );
    const send = (message: object) => receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
    const tick = () => new Promise((r) => setTimeout(r, 0));
    send({
      id: 1,
      method: "initialize",
      params: { capabilities: { experimental: { playground: { version: 1, features } } } },
    });
    send({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 1, text: "" } },
    });
    const asks = () => out.filter((m) => m["method"] === "playground/input");
    return { out, send, tick, asks };
  }

  // The text a run was given is its whole input; only a run given none asks, where the host can.
  it.each([
    ["the text given", [], "a\r\nb\n", 0, "a,b | null"],
    ["the text given, though the host can ask", ["input"], "a\r\nb\n", 0, "a,b | null"],
    ["nothing, where the host cannot ask", [], undefined, 0, " | null"],
    ["nothing for an empty text there", [], "", 0, " | null"],
    ["the reader's answers", ["input"], undefined, 1, undefined],
    ["the reader's answers for an empty text", ["input"], "", 1, undefined],
  ])("reads %s", async (_, features, stdin, asked, printed) => {
    const { out, send, tick, asks } = reader(features);
    const input = stdin === undefined ? {} : { stdin };
    send({
      id: 2,
      method: "playground/produce",
      params: { output: "run", textDocument: { uri }, trigger: "run", ...input },
    });
    await tick();
    expect(asks()).toHaveLength(asked);
    const answer = out.find((m) => m["id"] === 2);
    if (printed === undefined) expect(answer).toBeUndefined();
    else expect(answer).toMatchObject({ result: { items: [{ data: printed }] } });
  });

  it("asks the host for each line, by the produce's id, and takes the end", async () => {
    const { out, send, tick, asks } = reader(["input"]);
    send({
      id: 2,
      method: "playground/produce",
      params: { output: "run", textDocument: { uri }, trigger: "run" },
    });
    await tick();
    expect(asks()).toMatchObject([{ params: { request: 2, prompt: "Name?" } }]);
    send({ id: asks()[0]?.["id"], result: { text: "Ada" } });
    await tick();
    // An answer the row does not take is no line.
    send({ id: asks()[1]?.["id"], result: { text: 5 } });
    await tick();
    expect(out.find((m) => m["id"] === 2)).toMatchObject({ error: { code: -32603 } });
    const again = reader(["input"]);
    again.send({
      id: 2,
      method: "playground/produce",
      params: { output: "run", textDocument: { uri }, trigger: "run" },
    });
    await again.tick();
    again.send({ id: again.asks()[0]?.["id"], result: { text: "Ada" } });
    await again.tick();
    again.send({ id: again.asks()[1]?.["id"], result: { eof: true } });
    await again.tick();
    expect(again.out.find((m) => m["id"] === 2)).toMatchObject({
      result: { items: [{ data: "Ada | input: one request at a time" }] },
    });
  });

  it("reads many lines in a time that grows with their number", async () => {
    const { out, send } = reader([]);
    const params = {
      output: "run",
      textDocument: { uri },
      trigger: "run",
      stdin: "x\n".repeat(2e5),
    };
    // The processor's time, in microseconds: a busy machine makes a test wait, not compute.
    const start = process.threadCpuUsage();
    send({ id: 2, method: "playground/produce", params });
    await vi.waitFor(() => expect(out.find((m) => m["id"] === 2)).toHaveProperty("result"));
    const { user, system } = process.threadCpuUsage(start);
    expect(user + system).toBeLessThan(1e6);
  });

  it("ends a wait at Stop", async () => {
    const stopped = reader(["input"]);
    stopped.send({
      id: 2,
      method: "playground/produce",
      params: { output: "run", textDocument: { uri }, trigger: "run" },
    });
    await stopped.tick();
    stopped.send({ method: "$/cancelRequest", params: { id: 2 } });
    await stopped.tick();
    expect(stopped.out.find((m) => m["id"] === 2)).toMatchObject({ error: { code: -32800 } });
  });
});

describe("a server that loads first", () => {
  afterEach(() => void vi.unstubAllGlobals());

  it("is given as a promise: the frame hears that the worker starts, and messages wait for it", async () => {
    const promises: PromiseLike<unknown>[] = [];
    const starting = (promise: PromiseLike<unknown>) => void promises.push(promise);
    vi.stubGlobal("playground", { files: [], url: String, starting } satisfies World);
    const out: { id: number }[] = [];
    let receive: ((text: string) => void) | undefined;
    const endpoint = {
      post: (m: string) => void out.push(JSON.parse(m)),
      listen: (h: (text: string) => void) => {
        receive = h;
      },
    };
    let loaded: (server: Server) => void = () => {};
    serve(new Promise<Server>((resolve) => (loaded = resolve)), endpoint);
    expect(promises).toHaveLength(1);
    // The world keeps what comes before somebody listens.
    expect(receive).toBeUndefined();
    loaded({ name: "toy" });
    await promises[0];
    receive?.(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }));
    await vi.waitFor(() => expect(out).toMatchObject([{ id: 1, result: {} }]));
    // One that does not load makes the worker unavailable, by the promise the frame waits for.
    serve(Promise.reject(new Error("no module")), endpoint);
    await expect(promises[1]).rejects.toThrow("no module");
    expectTypeOf(globalThis.playground).toEqualTypeOf<World>();
  });
});

describe("diagnose", () => {
  afterEach(() => void vi.restoreAllMocks());

  it("says that the checker failed, to the page and the console, and nothing of a cancelled check", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const out: Record<string, unknown>[] = [];
    let receive: (text: string) => void = () => {};
    const start = { line: 1, character: 0 };
    const long: ServerDiagnostic = {
      range: { start, end: start },
      message: "no",
      relatedInformation: [{ location: { uri, range: { start, end: start } }, message: "here" }],
      code: "E".repeat(200),
      source: "s".repeat(200),
    };
    const errors: Record<string, unknown> = {
      broken: new Error("no such rule"),
      stopped: new RpcError(-32800, "stopped"),
      aborted: AbortSignal.abort().reason,
    };
    serve(
      {
        name: "toy",
        diagnose: ({ text }) => {
          const [, word = ""] = text.split("\n");
          if (word === "unfit") return [{ message: "nowhere" } as never];
          if (word === "long") return [long];
          throw errors[word];
        },
      },
      {
        post: (m) => void out.push(JSON.parse(m) as Record<string, unknown>),
        listen: (h) => {
          receive = h;
        },
      },
    );
    const tell = (method: string, params: object) =>
      receive(JSON.stringify({ jsonrpc: "2.0", method, params }));
    const beside = { firstLine: 1, codeStart: 4, afterLength: 0, files: [] };
    tell("playground/documentContext", { textDocument: { uri, version: 1 }, ...beside });
    const document = { uri, languageId: "toy", version: 1 };
    tell("textDocument/didOpen", { textDocument: { ...document, text: "pre\nbroken\nmore" } });
    for (const [version, text] of [
      [2, "pre\nstopped"],
      [3, "pre\naborted"],
      [4, "pre\nunfit"],
      [5, "pre\nlong"],
    ] as const) {
      await new Promise((r) => setTimeout(r, 0));
      const contentChanges = [{ text }];
      tell("textDocument/didChange", { textDocument: { uri, version }, contentChanges });
    }
    await new Promise((r) => setTimeout(r, 0));
    const failed = (version: number, length: number, why: string) => {
      const range = { start: { line: 1, character: 0 }, end: { line: 1, character: length } };
      const message = `The checker failed: ${why}`;
      const diagnostics = [{ range, severity: 1, code: CHECKER_FAILED, source: "toy", message }];
      return { uri, version, diagnostics };
    };
    // A list that does not fit the protocol is a check that broke, too.
    const unfit = "the diagnostics do not fit the protocol: [0].range: missing";
    expect(out.map((m) => m["params"])).toEqual([
      failed(1, 6, "no such rule"),
      failed(4, 5, unfit),
      // What the page shows is no fault: a code and a source of any length.
      { uri, version: 5, diagnostics: [long] },
    ]);
    expect(said.mock.calls).toEqual([
      ["toy: diagnose failed:", errors["broken"]],
      ["toy: diagnose failed:", new Error(unfit)],
    ]);
  });
});

describe("diagnoseAfter", () => {
  afterEach(() => void vi.useRealTimers());

  it("checks an opened document at once and a changed one after a pause, and aborts the check of an old text", async () => {
    vi.useFakeTimers();
    const begun: string[] = [];
    const ended: string[] = [];
    const published: unknown[] = [];
    let receive: (text: string) => void = () => {};
    serve(
      {
        name: "toy",
        diagnoseAfter: 200,
        diagnose: async ({ text }, signal) => {
          begun.push(text);
          signal.addEventListener("abort", () => ended.push(text));
          await new Promise((resolve) => setTimeout(resolve, 100));
          return [];
        },
      },
      {
        post: (m) => void published.push(JSON.parse(m).params.version),
        listen: (h) => {
          receive = h;
        },
      },
    );
    const tell = (method: string, params: object) =>
      receive(JSON.stringify({ jsonrpc: "2.0", method: `textDocument/${method}`, params }));
    const change = (version: number) =>
      tell("didChange", {
        textDocument: { uri, version },
        contentChanges: [{ text: `text ${version}` }],
      });
    tell("didOpen", { textDocument: { uri, languageId: "toy", version: 1, text: "text 1" } });
    expect(begun).toEqual(["text 1"]);
    for (const version of [2, 3, 4]) {
      change(version);
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(ended).toEqual(["text 1"]);
    await vi.advanceTimersByTimeAsync(300);
    expect(begun).toEqual(["text 1", "text 4"]);
    expect(published).toEqual([4]);
    // Closed while it waits, and while it is checked.
    change(5);
    await vi.advanceTimersByTimeAsync(250);
    tell("didClose", { textDocument: { uri } });
    await vi.advanceTimersByTimeAsync(300);
    expect(ended).toEqual(["text 1", "text 4", "text 5"]);
    expect(published).toEqual([4]);
  });
});

describe("the interrupt word (D165)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("keeps an interrupt that comes as soon as the word names the run", () => {
    const interrupt = new Int32Array(new SharedArrayBuffer(8));
    vi.stubGlobal("playground", { interrupt });
    // The frame looks after each store of the worker. The run 2 was stopped before it began.
    const { store } = Atomics;
    let stopped = true;
    vi.spyOn(Atomics, "store").mockImplementation((its, index, value) => {
      const stored = store(its, index, value);
      if (stopped && interrupt[1] === 2) {
        stopped = false;
        interrupt[0] = 2;
      }
      return stored;
    });
    let receive: (text: string) => void = () => {};
    let found: number | undefined;
    const requests = {
      "completionItem/resolve": (item: CompletionItem) => {
        found = interrupt[0];
        return item;
      },
    };
    const listen = (h: typeof receive) => {
      receive = h;
    };
    serve({ name: "toy", completion: () => [], requests }, { post: () => {}, listen });
    for (const [id, method] of [
      [1, "initialize"],
      [2, "completionItem/resolve"],
    ])
      receive(JSON.stringify({ jsonrpc: "2.0", id, method, params: { label: "" } }));
    expect(found).toBe(2);
  });

  it("names the run that computes, and none where two may go on; an interrupt goes with its run", async () => {
    expectTypeOf<Serving["interrupt"]>().toEqualTypeOf<Int32Array | undefined>();
    const interrupt = new Int32Array(new SharedArrayBuffer(8));
    vi.stubGlobal("playground", { interrupt });
    let said: string[] = [];
    const say = (what: string) => said.push(`${what}: ${Atomics.load(interrupt, 1)}`);
    /** Each document's work waits once for something that is no line, until the test opens it. */
    const gates = new Map<string, () => void>();
    const gate = (name: string) => new Promise<void>((open) => gates.set(name, open));
    let receive: (text: string) => void = () => {};
    const serving = serve(
      {
        name: "toy",
        diagnose: async ({ text }) => {
          if (text !== "check") return [];
          say("check");
          await gate(text);
          return [];
        },
        sideBySide: ["run"],
        produce: {
          run: async ({ document: { text }, input }) => {
            say(text);
            if (text === "leaves") {
              void input();
              return "ok" as const;
            }
            if (text === "other") Atomics.store(interrupt, 0, 2);
            await gate(text);
            say(`${text} goes on`);
            if (text === "asks") {
              await input();
              say("its line");
            }
            return "ok" as const;
          },
        },
      },
      {
        post: (text) => {
          const { id, method } = JSON.parse(text);
          if (typeof id === "number" && id > 1) say(`answer ${id}`);
          if (method === "playground/input") say("asks");
        },
        listen: (h) => {
          receive = h;
        },
      },
    );
    expect(serving.interrupt).toBe(interrupt);
    /** Does it and waits until the worker does nothing; what was said, and what the word names then. */
    const doing = async (does: () => void) => {
      said = [];
      does();
      await new Promise((r) => setTimeout(r, 0));
      say("then");
      return said;
    };
    const send = (message: object) => receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
    const open = (text: string) =>
      send({
        method: "textDocument/didOpen",
        params: { textDocument: { uri: text, languageId: "toy", version: 1, text } },
      });
    const produce = (id: number, uri: string) =>
      send({
        id,
        method: "playground/produce",
        params: { output: "run", textDocument: { uri }, trigger: "run" },
      });
    const playground = { version: 1, features: ["input"] };
    send({
      id: 1,
      method: "initialize",
      params: { capabilities: { experimental: { playground } } },
    });
    for (const text of ["asks", "other", "leaves"]) open(text);

    expect(await doing(() => produce(2, "asks"))).toEqual(["asks: 2", "then: 2"]);
    expect(await doing(() => gates.get("asks")?.())).toEqual([
      "asks goes on: 2",
      "asks: 0",
      "then: 0",
    ]);
    // Alone again with its line, and before the worker answers it is over.
    expect(await doing(() => send({ id: "input-1", result: { text: "" } }))).toEqual([
      "its line: 2",
      "answer 2: 0",
      "then: 0",
    ]);
    // The interrupt of a run that did not take it yet stays while it waits, and is cleared for the next.
    await doing(() => produce(3, "other"));
    expect(await doing(() => send({ method: "$/cancelRequest", params: { id: 9 } }))).toEqual([
      "then: 3",
    ]);
    expect(Atomics.load(interrupt, 0)).toBe(2);
    // Two that wait: either may go on, so neither is named. So with a check.
    expect(await doing(() => produce(4, "asks"))).toEqual(["asks: 4", "then: 0"]);
    expect(Atomics.load(interrupt, 0)).toBe(0);
    expect(await doing(() => gates.get("asks")?.())).toEqual([
      "asks goes on: 0",
      "asks: 3",
      "then: 3",
    ]);
    expect(await doing(() => open("check"))).toEqual(["check: 0", "then: 0"]);
    expect(await doing(() => gates.get("check")?.())).toEqual(["then: 3"]);
    expect(await doing(() => gates.get("other")?.())).toEqual([
      "other goes on: 3",
      "answer 3: 0",
      "then: 0",
    ]);
    // A line for a run that ended without waiting for it.
    await doing(() => produce(5, "leaves"));
    await doing(() => send({ id: "input-3", result: { eof: true } }));
    expect(await doing(() => produce(6, "other"))).toEqual(["other: 6", "then: 6"]);
  });
});

describe("stepping, checking, the lines in view and a tag's detail (D95)", () => {
  /** A worker that steps a line at a time and has one tag's detail, under a host naming `features`. */
  function stepper(features: string[]) {
    const out: Record<string, unknown>[] = [];
    const views: unknown[] = [];
    let receive: (text: string) => void = () => {};
    const serving = serve(
      {
        name: "toy",
        step: ({ from, to }) =>
          to === "next"
            ? { line: (from?.line ?? -1) + 1, character: 0 }
            : { line: 0, character: 0 },
        inspect: ({ tag }) =>
          tag === "t1"
            ? { contents: "`nat`" }
            : tag === "long"
              ? { contents: "x".repeat(MAX_INSPECT_CONTENTS_LENGTH + 1) }
              : null,
        viewRange: (_document, range) => void views.push(range),
      },
      {
        post: (m) => out.push(JSON.parse(m) as Record<string, unknown>),
        listen: (h) => {
          receive = h;
        },
      },
    );
    const send = (message: object) => receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
    send({
      id: 1,
      method: "initialize",
      params: {
        capabilities: { experimental: { playground: { version: 1, kinds: [], features } } },
      },
    });
    send({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 3, text: "a\nb\n" } },
    });
    const tick = () => new Promise((r) => setTimeout(r, 0));
    return { out, views, serving, send, tick };
  }

  it("names the features of the handlers it has, answers a step and a tag, and hears the lines in view", async () => {
    const { out, views, send, tick } = stepper([]);
    const at = { line: 1, character: 0 };
    send({
      id: 2,
      method: "playground/step",
      params: { textDocument: { uri }, from: at, to: "next" },
    });
    send({ id: 3, method: "playground/step", params: { textDocument: { uri }, to: "previous" } });
    send({ id: 4, method: "playground/step", params: { textDocument: { uri }, to: "last" } });
    const asked = { output: "goals", textDocument: { uri }, item: "g" };
    send({ id: 5, method: "playground/inspect", params: { ...asked, tag: "t1" } });
    send({ id: 6, method: "playground/inspect", params: { ...asked, tag: "t2" } });
    send({ id: 7, method: "playground/inspect", params: { ...asked, tag: "long" } });
    const range = { start: at, end: { line: 2, character: 0 } };
    send({ method: "playground/viewRange", params: { textDocument: { uri }, range } });
    send({ method: "playground/viewRange", params: { textDocument: { uri: "other" }, range } });
    await tick();
    const answer = (id: number) => out.find((m) => m["id"] === id);
    expect(answer(1)).toMatchObject({
      result: {
        capabilities: {
          experimental: { playground: { features: ["inspect", "steps", "viewRange"] } },
        },
      },
    });
    expect(answer(2)).toMatchObject({ result: { position: { line: 2, character: 0 } } });
    expect(answer(3)).toMatchObject({ result: { position: { line: 0, character: 0 } } });
    expect(answer(4)).toMatchObject({ error: { code: -32602 } });
    expect(answer(5)).toMatchObject({ result: { contents: "`nat`" } });
    expect(answer(6)).toMatchObject({ result: { contents: "" } });
    expect(answer(7)).toMatchObject({
      error: {
        code: -32603,
        message: `playground/inspect: the answer does not fit the protocol: contents: longer than ${MAX_INSPECT_CONTENTS_LENGTH}`,
      },
    });
    expect(views).toEqual([range]);
  });

  it("says what it still checks only to a host that named checking", async () => {
    const doc = { uri, languageId: "toy", version: 3, text: "a\nb\n" };
    const ranges = [{ start: { line: 1, character: 0 }, end: { line: 2, character: 0 } }];
    const deaf = stepper([]);
    deaf.serving.checking(doc, ranges);
    expect(deaf.out.some((m) => m["method"] === "playground/checking")).toBe(false);
    const named = stepper(["checking"]);
    named.serving.checking(doc, ranges);
    expect(named.out.find((m) => m["method"] === "playground/checking")).toMatchObject({
      params: { textDocument: { uri, version: 3 }, ranges },
    });
  });

  it("joins ranges that touch or overlap, and keeps within the cap", () => {
    const at = (line: number, character = 0) => ({ line, character });
    const r = (a: number, b: number) => ({ start: at(a), end: at(b) });
    const doc = { uri, languageId: "toy", version: 3, text: "" };
    const merged = (ranges: Range[]) => {
      const named = stepper(["checking"]);
      named.serving.checking(doc, ranges);
      const sent = named.out.find((m) => m["method"] === "playground/checking");
      return (sent?.["params"] as { ranges: Range[] } | undefined)?.ranges ?? [];
    };
    // Out of order, backwards, overlapping, touching, apart.
    expect(merged([r(5, 6), { start: at(2), end: at(1) }, r(1, 3), r(3, 4), r(8, 9)])).toEqual([
      r(1, 4),
      r(5, 6),
      r(8, 9),
    ]);
    // 150 ranges apart: 99 as they were, the 100th reaching to the end of the last.
    const apart = Array.from({ length: 150 }, (_, i) => r(2 * i, 2 * i + 1));
    const capped = merged(apart);
    expect(capped).toHaveLength(MAX_CHECKING_RANGES);
    expect(capped.slice(0, 99)).toEqual(apart.slice(0, 99));
    expect(capped[99]).toEqual(r(198, 299));
    expect(merged([])).toEqual([]);
  });
});
