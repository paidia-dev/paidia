import { describe, expect, it } from "vitest";
import { ErrorCodes, type Item, METHODS } from "../protocol/index.ts";
import { type Endpoint, type Server, serve } from "../worker/index.ts";
import { type Channel, pair } from "./channel.ts";
import { Client, RpcError, Timeout } from "./rpc.ts";
import { Router } from "./router.ts";

const endpoint = (channel: Channel): Endpoint => ({
  post: (m) => channel.send(m),
  listen: (h) => channel.subscribe(h),
});

/** A server on one end of a pair; the other end for the host. */
function start(server: Server): Channel {
  const [host, worker] = pair();
  serve(server, endpoint(worker));
  return host;
}

const uri = "playground:///a/main.toy";
const open = (client: Client, text: string) =>
  client.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "toy", version: 1, text },
  });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const toy: Server = {
  name: "toy",
  outputs: [{ id: "run", title: "Run", triggers: ["run"], kinds: ["text/plain"] }],
  diagnose: (doc) =>
    doc.text.includes("!")
      ? [
          {
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
            message: "no bangs",
          },
        ]
      : [],
  hover: (doc) => `length ${doc.text.length}`,
  produce: {
    run: async ({ document, emit, signal }) => {
      if (document.text === "loop") {
        await new Promise((_, reject) => signal.addEventListener("abort", reject));
      }
      emit([{ kind: "text/plain", data: "first" }]);
      return { status: "ok", items: [{ kind: "text/plain", data: document.text.toUpperCase() }] };
    },
  },
};

describe("client and worker", () => {
  it("initialises with the playground capability", async () => {
    const client = new Client(start(toy));
    const result = await client.request<{ capabilities: Record<string, unknown> }>("initialize", {
      capabilities: {},
    }).result;
    expect(result.capabilities).toMatchObject({
      hoverProvider: true,
      textDocumentSync: 1,
      experimental: { playground: { version: 1, outputs: toy.outputs } },
    });
  });

  it("refuses requests before initialize, and unknown methods after", async () => {
    const client = new Client(start(toy));
    await expect(client.request("textDocument/hover", {}).result).rejects.toMatchObject({
      code: ErrorCodes.ServerNotInitialized,
    });
    await client.request("initialize", {}).result;
    await expect(client.request("nope/nothing", {}).result).rejects.toBeInstanceOf(RpcError);
  });

  it("publishes diagnostics, hovers, and streams items before the answer", async () => {
    const client = new Client(start(toy));
    await client.request("initialize", {}).result;
    const diagnostics = new Promise((resolve) =>
      client.onNotification("textDocument/publishDiagnostics", resolve),
    );
    open(client, "hi!");
    expect(await diagnostics).toMatchObject({ uri, diagnostics: [{ message: "no bangs" }] });
    expect(
      await client.request("textDocument/hover", {
        textDocument: { uri },
        position: { line: 0, character: 0 },
      }).result,
    ).toEqual({ contents: { kind: "markdown", value: "length 3" } });

    const streamed: Item[] = [];
    client.onNotification(METHODS.items, (p) => streamed.push(...(p as { items: Item[] }).items));
    const result = await client.request(METHODS.produce, {
      output: "run",
      textDocument: { uri },
      trigger: "run",
    }).result;
    expect(streamed).toEqual([{ kind: "text/plain", data: "first" }]);
    expect(result).toEqual({ status: "ok", items: [{ kind: "text/plain", data: "HI!" }] });
  });

  it("cancels, and times out", async () => {
    const client = new Client(start(toy));
    await client.request("initialize", {}).result;
    open(client, "loop");
    const pending = client.request(METHODS.produce, {
      output: "run",
      textDocument: { uri },
      trigger: "run",
    });
    pending.cancel();
    await expect(pending.result).rejects.toMatchObject({ code: ErrorCodes.RequestCancelled });
    await expect(
      client.request(
        METHODS.produce,
        { output: "run", textDocument: { uri }, trigger: "run" },
        { timeoutMs: 20 },
      ).result,
    ).rejects.toBeInstanceOf(Timeout);
  });

  it("reports what is not JSON-RPC, and goes on", async () => {
    const [host, worker] = pair();
    const reasons: string[] = [];
    const client = new Client(host);
    client.onMalformed = (r) => reasons.push(r);
    worker.send("<script>");
    worker.send(JSON.stringify({ jsonrpc: "2.0", method: 3 }));
    await sleep(0);
    expect(reasons).toHaveLength(2);
  });

  it("uses string ids of its own with a prefix", () => {
    const [host] = pair();
    expect(new Client(host, { idPrefix: "pg-" }).request("x").id).toBe("pg-1");
  });
});

describe("router", () => {
  const lsp: Server = { name: "merlin", hover: () => "from lsp" };
  const runner: Server = {
    name: "toplevel",
    outputs: toy.outputs ?? [],
    produce: { run: () => ({ status: "ok", items: [{ kind: "text/plain", data: "ran" }] }) },
  };

  it("merges initialize, and sends each method to its worker", async () => {
    const router = new Router([
      { id: "lsp", serves: ["lsp"], channel: start(lsp) },
      { id: "run", serves: ["outputs"], channel: start(runner) },
    ]);
    const client = new Client(router);
    const init = await client.request<{
      capabilities: { hoverProvider?: boolean; experimental?: Record<string, unknown> };
      serverInfo: { name: string };
    }>("initialize", {}).result;
    expect(init.serverInfo.name).toBe("merlin");
    expect(init.capabilities.hoverProvider).toBe(true);
    expect(init.capabilities.experimental?.["playground"]).toEqual({
      version: 1,
      outputs: runner.outputs,
    });
    open(client, "x");
    expect(
      await client.request("textDocument/hover", {
        textDocument: { uri },
        position: { line: 0, character: 0 },
      }).result,
    ).toEqual({ contents: { kind: "markdown", value: "from lsp" } });
    expect(
      await client.request(METHODS.produce, {
        output: "run",
        textDocument: { uri },
        trigger: "run",
      }).result,
    ).toEqual({ status: "ok", items: [{ kind: "text/plain", data: "ran" }] });
    expect(await client.request("shutdown").result).toBeNull();
  });

  it("gives the workers' requests ids of its own, and answers each worker", async () => {
    const [hostA, workerA] = pair();
    const [hostB, workerB] = pair();
    const router = new Router([
      { id: "a", serves: ["lsp"], channel: hostA },
      { id: "b", serves: ["outputs"], channel: hostB },
    ]);
    const client = new Client(router);
    client.onRequest("workspace/configuration", () => ["answer"]);
    const answers: unknown[] = [];
    workerA.subscribe((m) => answers.push(["a", JSON.parse(m)]));
    workerB.subscribe((m) => answers.push(["b", JSON.parse(m)]));
    const ask = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "workspace/configuration" });
    workerA.send(ask);
    workerB.send(ask);
    await sleep(5);
    expect(answers).toEqual([
      ["a", { jsonrpc: "2.0", id: 1, result: ["answer"] }],
      ["b", { jsonrpc: "2.0", id: 1, result: ["answer"] }],
    ]);
  });

  it("takes an answer only from the worker the request went to", async () => {
    const [hostA, workerA] = pair();
    const [hostB, workerB] = pair();
    const router = new Router([
      { id: "a", serves: ["lsp"], channel: hostA },
      { id: "b", serves: ["outputs"], channel: hostB },
    ]);
    const client = new Client(router);
    const pending = client.request("textDocument/hover", {});
    workerB.send(JSON.stringify({ jsonrpc: "2.0", id: pending.id, result: "forged" }));
    workerA.send(JSON.stringify({ jsonrpc: "2.0", id: pending.id, result: "real" }));
    expect(await pending.result).toBe("real");
  });
});
