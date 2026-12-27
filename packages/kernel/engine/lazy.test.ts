/**
 * A worker's lazy files (D189), as the engine brings them: by the manifest's list alone, once, and
 * with every limit of the worker's standing still. The frame's part is in `packages/frame/`.
 */
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Manifest, METHOD } from "../../protocol/index.ts";
import { serve } from "../../worker/index.ts";
import { pair } from "../channel.ts";
import { type Arriving, Engine } from "../engine.ts";
import type { Launcher, LazyFiles } from "../sandbox.ts";
import { MISSED_MS } from "./lazy.ts";
import { CHECK_MS } from "./stuck.ts";

const file = (path: string) => ({
  path,
  hash: createHash("sha256").update(path).digest("hex"),
  bytes: path.length,
  compressed: path.length,
});
const variant = (entry: string, ...lazy: string[]) => ({
  runtime: "js" as const,
  entry,
  files: [file(entry), ...lazy.map((path) => ({ ...file(path), lazy: true }))],
  policy: "wasm" as const,
});
const manifest: Manifest = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [
    { id: "out", serves: ["outputs"], variants: [variant("out.js", "std.pack")] },
    { id: "lsp", serves: ["lsp"], variants: [variant("lsp.js", "std.pack", "theirs.pack")] },
  ],
  outputs: [{ id: "run", title: "Run", triggers: ["run"], timeoutMs: 100, kinds: ["text/plain"] }],
  examples: [],
  license: "MIT",
};
const uri = "playground:///p1/main.toy";
const run = { output: "run", textDocument: { uri }, trigger: "run" as const };
const at = { textDocument: { uri }, position: { line: 0, character: 0 } };

/**
 * The package's engine, whose files hold their own names. A run reads `std.pack`, a hover both
 * packs, and with `endless` does not come to an end after. `answer` is what the server does with a
 * request for a pack.
 */
function rig(described = manifest) {
  const fetched: string[] = [];
  /** The sandbox frames: how many are open, and were at most. */
  const frames = { open: 0, most: 0 };
  const starts: { files: string[]; lazy: readonly string[] | undefined }[] = [];
  const given = new Map<string, LazyFiles | undefined>();
  const server = {
    answer: async (path: string): Promise<Response> => new Response(path),
    endless: false,
  };
  const text = async (worker: string, path: string) =>
    (await (given.get(worker) as LazyFiles).get(path)).text();
  const launch = async (): Promise<Launcher> => {
    frames.most = Math.max(frames.most, ++frames.open);
    return opened;
  };
  const opened: Launcher = {
    unpack: async (_file, size) => new Blob(["-".repeat(size)]),
    start(id, _entry, _module, files, { lazy } = {}) {
      starts.push({ files: Object.keys(files), lazy: lazy?.paths });
      given.set(id, lazy);
      const [host, worker] = pair();
      serve(
        id === "out"
          ? {
              name: id,
              produce: {
                run: async () => ({
                  status: "ok",
                  items: [{ kind: "text/plain", data: await text(id, "std.pack") }],
                }),
              },
            }
          : {
              name: id,
              hover: async () => {
                const read = (await text(id, "std.pack")) + (await text(id, "theirs.pack"));
                return server.endless ? new Promise<never>(() => {}) : read;
              },
            },
        { post: (m) => worker.send(m), listen: (h) => worker.subscribe(h) },
      );
      return {
        channel: host,
        ready: Promise.resolve(),
        onFailed: () => {},
        refused: [],
        stop: () => {},
      };
    },
    close: () => void frames.open--,
  };
  const engine = new Engine({
    manifest: described,
    base: new URL("https://packages.invalid/"),
    launch,
    fetch: async (url) => {
      const path = url.pathname.slice(1);
      fetched.push(path);
      return path.endsWith(".pack") ? server.answer(path) : new Response(path);
    },
    missing: () => [],
    languageTimeoutMs: 100,
  });
  const begin = async () => {
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    engine.sync(METHOD.didOpen, { textDocument: { uri, languageId: "toy", version: 1, text: "" } });
  };
  return { engine, fetched, frames, starts, given, server, begin };
}

afterEach(() => void vi.restoreAllMocks());

describe("a worker's lazy files (D189)", () => {
  it("stored as brotli are unpacked in one frame, however many come at a time (D19)", async () => {
    const described = structuredClone(manifest);
    for (const f of described.workers[1]?.variants[0]?.files ?? [])
      if (f.lazy) Object.assign(f, { encoding: "brotli", decoded: 3 });
    const { engine, frames, given } = rig(described);
    await engine.activate();
    expect(frames).toEqual({ open: 1, most: 1 });
    const lazy = given.get("lsp") as LazyFiles;
    const got = await Promise.all(lazy.paths.map(async (path) => (await lazy.get(path)).text()));
    expect(got).toEqual(["---", "---"]);
    expect(frames).toEqual({ open: 1, most: 2 });
  });

  it("come once they are asked for, once for the engine's workers and restarts, and by the list alone", async () => {
    const { engine, fetched, starts, given, begin } = rig();
    // What a press downloads: no lazy file.
    expect(engine.downloadOf(["outputs"]).bytes).toBe("out.js".length);
    await begin();
    expect(starts).toEqual([
      { files: ["out.js"], lazy: ["std.pack"] },
      { files: ["lsp.js"], lazy: ["std.pack", "theirs.pack"] },
    ]);
    expect(fetched.splice(0).sort()).toEqual(["lsp.js", "out.js"]);

    const came: (Arriving | undefined)[] = [];
    engine.onArriving(() => came.push(engine.arriving));
    expect(await engine.produce(run)).toMatchObject({ items: [{ data: "std.pack" }] });
    expect(came).toEqual([
      { loaded: 0, total: 8, waiting: ["outputs"] },
      { loaded: 8, total: 8, waiting: ["outputs"] },
      undefined,
    ]);
    await engine.restart("again");
    await engine.produce(run);
    await engine.call(METHOD.hover, at);
    expect(fetched).toEqual(["std.pack", "theirs.pack"]);

    // Another worker's, a file that is not lazy, a path outside and an address are none of its own.
    for (const path of [
      "theirs.pack",
      "out.js",
      "../std.pack",
      "https://packages.invalid/std.pack",
    ])
      await expect(given.get("out")?.get(path), path).rejects.toThrow("no lazy file");
    expect(fetched).toHaveLength(2);
  });

  it("fail the run by name, and are asked for again by the next one, not by a loop", async () => {
    const { engine, fetched, given, server, begin } = rig();
    await begin();
    fetched.length = 0;
    const whole = server.answer;
    server.answer = async () => new Response("", { status: 500 });
    await expect(engine.produce(run)).rejects.toThrow("std.pack: HTTP 500");
    const again = () => (given.get("out") as LazyFiles).get("std.pack");
    await expect(again()).rejects.toThrow("std.pack: HTTP 500");
    expect(fetched).toEqual(["std.pack"]);
    // Something else than the manifest lists is no file of the package's.
    server.answer = async () => new Response("other");
    await expect(engine.produce(run)).rejects.toThrow(
      "std.pack is not the file the manifest lists",
    );
    expect(fetched).toEqual(["std.pack", "std.pack"]);
    // An editor that needs it has no next run: after a while it is asked for again.
    server.answer = whole;
    const now = performance.now();
    vi.spyOn(performance, "now").mockImplementation(() => now + MISSED_MS);
    expect(await (await again()).text()).toBe("std.pack");
  });

  it("take none of the time that a run or the language server has", async () => {
    const { engine, starts, server, begin } = rig();
    await begin();
    const slowly = server.answer;
    server.answer = async (path) => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return slowly(path);
    };
    // The limit of either is 100 ms.
    const [ran, hover] = await Promise.all([engine.produce(run), engine.call(METHOD.hover, at)]);
    expect(ran.status).toBe("ok");
    expect(hover).toBeDefined();
    expect(starts).toHaveLength(2);
  });

  it("are no silence of the language server over a text (D208)", async () => {
    const { engine, starts, server, begin } = rig();
    await begin();
    const now = performance.now.bind(performance);
    let waited = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now() + waited);
    const quickly = server.answer;
    server.answer = async (path) => {
      waited += CHECK_MS;
      return quickly(path);
    };
    server.endless = true;
    await expect(engine.call(METHOD.hover, at)).rejects.toThrow("did not answer");
    await vi.waitFor(() => expect(starts).toHaveLength(4));
    expect(engine.stuck(uri)).toBe(false);
  });
});
