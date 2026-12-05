import { describe, expect, it } from "vitest";
import { type Channel, Listeners, pair } from "./channel.ts";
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

  it("takes an answer only from the worker the request went to", async () => {
    const { router, lsp, out, heard, say, tick } = setup();
    router.send(JSON.stringify({ jsonrpc: "2.0", id: 7, method: "textDocument/hover" }));
    await tick();
    say(out, { jsonrpc: "2.0", id: 7, result: "from the wrong worker" });
    await tick();
    expect(heard).toEqual([]);
    say(lsp, { jsonrpc: "2.0", id: 7, result: "right" });
    await tick();
    expect(heard).toEqual([{ jsonrpc: "2.0", id: 7, result: "right" }]);
  });

  it("gives a worker's requests ids of its own, and returns the answer under the worker's id", async () => {
    const { router, lsp, out, heard, seen, say, tick } = setup();
    const toLsp = seen(lsp);
    say(lsp, { jsonrpc: "2.0", id: 1, method: "workspace/configuration" });
    say(out, { jsonrpc: "2.0", id: 1, method: "workspace/configuration" });
    await tick();
    const ids = heard.map((m) => m["id"]);
    expect(new Set(ids).size).toBe(2);
    router.send(JSON.stringify({ jsonrpc: "2.0", id: ids[0], result: [] }));
    await tick();
    expect(toLsp).toEqual([{ jsonrpc: "2.0", id: 1, result: [] }]);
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
});
