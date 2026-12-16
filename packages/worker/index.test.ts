// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { serve } from "./index.ts";

/** A worker on an in-memory endpoint: what the host sends, and what comes back. */
function start() {
  const out: Record<string, unknown>[] = [];
  let receive: (text: string) => void = () => {};
  serve(
    {
      name: "toy",
      outputs: [{ id: "run", title: "Run", triggers: ["run"], kinds: ["text/plain"] }],
      produce: { run: () => "ok" },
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
  });

  it("hands a produce request's args to the output, and none when it has none (D52)", async () => {
    const seen: unknown[] = [];
    let receive: (text: string) => void = () => {};
    serve(
      {
        name: "toy",
        outputs: [{ id: "run", title: "Run", triggers: ["run"], kinds: ["text/plain"] }],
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

  it("hands a produce request's firstLine to the output, 0 when it has none (D62)", async () => {
    const seen: number[] = [];
    let receive: (text: string) => void = () => {};
    serve(
      {
        name: "toy",
        outputs: [{ id: "run", title: "Run", triggers: ["run"], kinds: ["text/plain"] }],
        produce: {
          run: ({ firstLine }) => {
            seen.push(firstLine);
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
    for (const [id, extra] of [
      [2, { firstLine: 4 }],
      [3, {}],
    ] as const)
      send({
        jsonrpc: "2.0",
        id,
        method: "playground/produce",
        params: { output: "run", textDocument: { uri }, trigger: "run", ...extra },
      });
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([4, 0]);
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
  const outputs = [
    {
      id: "run",
      title: "Run",
      triggers: ["run" as const],
      kinds: ["text/plain"],
      takes: ["stdin" as const, "argv" as const],
      options: [
        {
          id: "mode",
          title: "Mode",
          values: [
            { id: "fast", title: "Fast" },
            { id: "slow", title: "Slow" },
          ],
        },
      ],
    },
    { id: "plain", title: "Plain", triggers: ["run" as const], kinds: ["text/plain"] },
  ];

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
        outputs,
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
  });

  it("hands the output the inputs, the options with defaults, and what the host named", async () => {
    const { out, seen, tick, produce, init } = begin();
    init({
      locale: "de",
      capabilities: {
        experimental: { playground: { version: 1, kinds: [], features: ["input"] } },
      },
    });
    produce(2, "run", { stdin: "hi\n", argv: ["-n", "3"], options: {} });
    produce(3, "run", { options: { mode: "slow" } });
    produce(4, "plain");
    await tick();
    expect(seen[0]).toMatchObject({
      stdin: "hi\n",
      argv: ["-n", "3"],
      options: { mode: "fast" },
      host: { features: ["input"], locale: "de" },
    });
    expect(seen[1]).toMatchObject({ options: { mode: "slow" } });
    expect(seen[1]).not.toHaveProperty("stdin");
    expect(seen[2]).toMatchObject({ options: {} });
    expect(out.filter((m) => "result" in m)).toHaveLength(4);
  });

  it("refuses inputs the output does not declare, with InvalidParams", async () => {
    const { out, seen, tick, produce, init } = begin();
    init();
    produce(2, "plain", { stdin: "x" });
    produce(3, "plain", { argv: [] });
    produce(4, "run", { options: { mode: "medium" } });
    produce(5, "run", { options: { other: "fast" } });
    await tick();
    expect(seen).toHaveLength(0);
    for (const id of [2, 3, 4, 5])
      expect(out.find((m) => m["id"] === id)).toMatchObject({ error: { code: -32602 } });
  });
});

describe("sessions (D98)", () => {
  it("hands a run its session and its own text, refuses a session to an output that keeps none, and relays reset and release", async () => {
    const out: Record<string, unknown>[] = [];
    const seen: Record<string, unknown>[] = [];
    const calls: unknown[] = [];
    let receive: (text: string) => void = () => {};
    const uri = "playground:///s/main.toy";
    serve(
      {
        name: "toy",
        outputs: [
          { id: "kept", title: "Kept", triggers: ["run"], kinds: ["text/plain"], session: true },
          { id: "fresh", title: "Fresh", triggers: ["run"], kinds: ["text/plain"] },
        ],
        produce: {
          kept: (ctx) => {
            seen.push(ctx as unknown as Record<string, unknown>);
            return "ok";
          },
          fresh: () => "ok",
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
    const tests = { name: "tests", text: "check", role: "tests" };
    produce(2, "kept", {
      session: "nb",
      context: [tests, { name: "run", text: "use a", role: "document" }],
    });
    produce(3, "kept", {});
    produce(4, "fresh", { session: "nb" });
    send({ jsonrpc: "2.0", id: 5, method: "playground/reset", params: { session: "nb:foreign" } });
    send({ jsonrpc: "2.0", id: 6, method: "playground/reset" });
    send({ jsonrpc: "2.0", id: 7, method: "playground/reset", params: { session: "not a name" } });
    send({ jsonrpc: "2.0", method: "playground/release", params: { refs: [], sessions: ["nb"] } });
    send({ jsonrpc: "2.0", method: "playground/release", params: { refs: ["r"] } });
    await tick();
    // The run's own text is its document; the other context stays, without it.
    expect(seen[0]).toMatchObject({
      session: "nb",
      document: { uri, text: "use a" },
      context: [tests],
    });
    expect(seen[1]).not.toHaveProperty("session");
    expect(seen[1]).toMatchObject({ document: { text: "def a\nuse a" }, context: [] });
    for (const id of [4, 7])
      expect(out.find((m) => m["id"] === id)).toMatchObject({ error: { code: -32602 } });
    expect(calls).toEqual([
      ["reset", "nb:foreign"],
      ["reset", undefined],
      ["release", [], ["nb"]],
      ["release", ["r"], []],
    ]);
  });
});
