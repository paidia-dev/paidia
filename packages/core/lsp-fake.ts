/**
 * Servers for the session's tests (docs/plan.md D85): the echo package's worker
 * running under Node, and one written inline that answers what a test says.
 */
import { cp, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assemble, type ManifestSource } from "../build/assemble.ts";
import { type NodeWorker, startNodeWorker } from "../conformance/node-host.ts";
import type { Manifest } from "../protocol/index.ts";
import { type Channel, pair } from "../kernel/channel.ts";
import { linkOver } from "../kernel/node.ts";
import { LspConnection, type LspSession } from "./lsp-session.ts";

const fixture = join(import.meta.dirname, "..", "conformance", "fixtures", "echo");

/** The echo package, assembled; `terminate` stops its worker. */
export async function echoServer(): Promise<{
  channel: Channel;
  manifest: Manifest;
  terminate(): Promise<void>;
}> {
  const dir = await mkdtemp(join(tmpdir(), "session-"));
  await cp(fixture, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  await assemble(dir, source);
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
  const variant = manifest.workers[0]?.variants[0];
  if (!variant) throw new Error("no variant");
  const node: NodeWorker = startNodeWorker(dir, variant);
  await node.ready;
  return { channel: node.channel, manifest, terminate: () => node.terminate() };
}

/** A document open at the server on `channel`, over a connection of its own. */
export async function sessionOver(
  channel: Channel,
  uri: string,
  languageId: string,
  text: string,
): Promise<LspSession> {
  const link = linkOver(channel);
  return (await LspConnection.start(link)).open(uri, languageId, text, link);
}

export type Handler = (params: Record<string, unknown>) => unknown;

/** A server written for the test: answers what `handlers` say (a promise: once it is there), records the notifications. */
export function fake(
  capabilities: Record<string, unknown>,
  handlers: Record<string, Handler> = {},
): {
  channel: Channel;
  seen: { method: string; params: Record<string, unknown> }[];
  push(m: object): void;
  /** The responses the page sent to the server's own requests. */
  responses: { id: unknown; result?: unknown }[];
} {
  const [page, server] = pair();
  const seen: { method: string; params: Record<string, unknown> }[] = [];
  const responses: { id: unknown; result?: unknown }[] = [];
  server.subscribe((text) => {
    const m = JSON.parse(text) as { id?: number; method: string; params: Record<string, unknown> };
    if (m.method === undefined) {
      responses.push(m as never);
      return;
    }
    if (m.id === undefined) {
      seen.push({ method: m.method, params: m.params });
      return;
    }
    if (m.method === "initialize") {
      server.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { capabilities } }));
      return;
    }
    const answer = (result: unknown) =>
      server.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: result ?? null }));
    try {
      const result = handlers[m.method]?.(m.params);
      if (result instanceof Promise) void result.then(answer);
      else answer(result);
    } catch (error) {
      const code = (error as { code?: number }).code ?? -32603;
      server.send(
        JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code, message: String(error) } }),
      );
    }
  });
  return {
    channel: page,
    seen,
    responses,
    push: (m) => server.send(JSON.stringify({ jsonrpc: "2.0", ...m })),
  };
}
