import { createHash } from "node:crypto";
import { brotliCompressSync, brotliDecompressSync, gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  ErrorCodes,
  type Item,
  type Manifest,
  METHOD,
  type Method,
  PlaygroundError,
  type Policy,
  readManifest,
} from "../protocol/index.ts";
import { type Server, serve } from "../worker/index.ts";
import { pair } from "./channel.ts";
import { unknown } from "../protocol/schema.ts";
import { applyChanges } from "../protocol/text.ts";
import { fakeLanguage, fakeRegistry } from "../core/kernel-fake.ts";
import { open } from "./connection.ts";
import {
  type Asking,
  Engine,
  type EngineOptions,
  type EngineState,
  MALFORMED_WARNINGS,
} from "./engine.ts";
import { SUPERSEDED } from "./engine/rows.ts";
import { FAILURES_BEFORE_PAUSE, STAYED_UP_MS, WORKER_START_MS } from "./engine/workers.ts";
import { NODE_REQUIREMENTS, readerToken } from "./node.ts";
import { CHECK_MS } from "./engine/stuck.ts";
import { GRACE_MS, STOP_MS } from "./peer.ts";
import { Client, Timeout } from "./rpc.ts";
import type { RequirementRows } from "./engine/requirements.ts";
import type { Launched, Launcher } from "./sandbox.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("./registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const hex = (s: string) => createHash("sha256").update(s).digest("hex");
const FILES: Record<string, string> = { "wasm/server.js": "wasm", "js/server.js": "js" };

function manifest(): Manifest {
  const file = (path: string) => ({
    path,
    hash: hex(FILES[path] as string),
    bytes: 4,
    compressed: path.startsWith("wasm") ? 100 : 300,
  });
  return {
    manifest: 1,
    id: "toy",
    name: "Toy",
    version: "1",
    aliases: [],
    extensions: [".toy"],
    grammar: { scopeName: "source.toy", path: "g.json" },
    workers: [
      {
        id: "server",
        serves: ["lsp", "outputs"],
        variants: [
          {
            runtime: "wasm",
            entry: "wasm/server.js",
            files: [file("wasm/server.js")],
            probes: ["gc"],
            policy: "wasm",
          },
          { runtime: "js", entry: "js/server.js", files: [file("js/server.js")], policy: "eval" },
        ],
      },
    ],
    outputs: [
      { id: "run", title: "Run", triggers: ["run"], timeoutMs: 100, kinds: ["text/plain"] },
    ],
    examples: [],
    license: "MIT",
  };
}

/**
 * Starts `server` in-process for every worker; `unavailable` entries fail to
 * start, and so do the starts numbered in `failStarts` (from 1).
 */
function launcher(server: () => Server, unavailable: string[] = [], failStarts: number[] = []) {
  const log: string[] = [];
  let starts = 0;
  const make = (policy: string): Launcher => {
    log.push(`open ${policy}`);
    return {
      start(id, entry, _module, files, { interrupt } = {}) {
        const word = interrupt ? " with an interrupt word" : "";
        log.push(`start ${id} ${entry} ${Object.keys(files).join(",")}${word}`);
        const [host, worker] = pair();
        let stopped = false;
        const fails = unavailable.includes(entry) || failStarts.includes(++starts);
        if (!fails)
          serve(server(), {
            post: (m) => {
              if (!stopped) worker.send(m);
            },
            listen: (h) => worker.subscribe((m) => stopped || h(m)),
          });
        const launched: Launched = {
          channel: host,
          ready: fails ? Promise.reject(new Error("no gc here")) : Promise.resolve(),
          onFailed: () => {},
          refused: [],
          stop: () => {
            stopped = true;
            log.push(`stop ${id}`);
          },
        };
        launched.ready.catch(() => {});
        return launched;
      },
      close: () => log.push(`close ${policy}`),
    };
  };
  return { log, launch: async (policy: Policy) => make(policy) };
}

type Heard = {
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number };
};

/** An engine over workers the test speaks for: `hear` gets each message of the worker `id`, and `say` answers. */
function spoken(
  hear: (message: Heard, say: (message: object) => void, id: string) => void,
  described: Manifest = manifest(),
  /** `away`: its workers run on the site's remote. */
  { away = false, ...options }: Partial<EngineOptions> & { away?: boolean } = {},
) {
  const log: string[] = [];
  const heard: Heard[] = [];
  let say: (message: object) => void = () => {};
  let fail: (message: string, error?: Error) => void = () => {};
  /** What each start's `ready` is: at once, unless a test sets it. */
  const starting = { ready: (): Promise<void> => Promise.resolve() };
  const launch = async (): Promise<Launcher> => ({
    start: (id) => {
      log.push("start");
      const [host, worker] = pair();
      let stopped = false;
      const speak = (message: object) => {
        if (!stopped) worker.send(JSON.stringify({ jsonrpc: "2.0", ...message }));
      };
      say = speak;
      worker.subscribe((text) => {
        const message = JSON.parse(text) as Heard;
        heard.push(message);
        hear(message, speak, id);
      });
      return {
        channel: host,
        ready: starting.ready(),
        onFailed: (handler) => {
          fail = (message, error) => stopped || handler(message, error);
        },
        refused: [],
        stop: () => {
          stopped = true;
        },
      };
    },
    close: () => void log.push("close"),
  });
  const remote: NonNullable<EngineOptions["remote"]> = {
    name: "run",
    host: "run.example.org",
    prefer: "remote",
    allowed: () => true,
    launcher: launch,
  };
  const engine = new Engine({
    manifest: described,
    base,
    launch,
    fetch: fetchFiles,
    missing: () => [],
    ...(away ? { remote } : {}),
    ...options,
  });
  return {
    engine,
    log,
    heard,
    say: (message: object) => say(message),
    /** The last worker started fails, as a crash in it says. */
    fail: (message: string, error?: Error) => fail(message, error),
    starting,
  };
}

const fetchFiles = async (url: URL) => {
  const path = url.pathname.replace(/^\//, "");
  const body = FILES[path];
  return body === undefined ? new Response("", { status: 404 }) : new Response(body);
};

const base = new URL("https://packages.invalid/");
const uri = "playground:///p1/main.toy";
const start = { textDocument: { uri }, position: { line: 0, character: 0 } };

describe("engine", () => {
  it("takes the first variant whose probes pass, and says its download", () => {
    const { launch } = launcher(() => ({ name: "toy" }));
    const options = { manifest: manifest(), base, launch, fetch: fetchFiles };
    expect(new Engine({ ...options, missing: () => [] }).download).toEqual({
      variant: 0,
      runtime: "wasm",
      bytes: 100,
    });
    expect(new Engine({ ...options, missing: (p) => p }).download).toMatchObject({
      variant: 1,
      runtime: "js",
    });
  });

  it("falls back to the next variant when one will not start, in a frame of its policy", async () => {
    const { log, launch } = launcher(() => ({ name: "toy" }), ["wasm/server.js"]);
    const engine = new Engine({
      manifest: manifest(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
    });
    const states: EngineState["kind"][] = [];
    engine.onState((s) => states.push(s.kind));
    await engine.activate();
    expect(engine.state).toMatchObject({
      kind: "ready",
      variant: 1,
      fallbackInfo: { kind: "refused", error: { code: "worker-failed" } },
    });
    expect(log).toEqual([
      "open wasm",
      "start server wasm/server.js wasm/server.js",
      "stop server",
      "close wasm",
      "open eval",
      "start server js/server.js js/server.js",
    ]);
    expect(states).toContain("loading");
    expect(states).toContain("starting");
  });

  it.each(["network", "integrity", "frame-blocked", "frame-silent"] as const)(
    "fails the start for %s, which says nothing of the variant, and the next one starts the same (D247)",
    async (code) => {
      const { launch } = launcher(() => ({ name: "toy" }));
      let opens = 0;
      const engine = new Engine({
        manifest: manifest(),
        base,
        launch: async (policy) => {
          if (++opens === 1) throw new PlaygroundError(code, "once");
          return launch(policy);
        },
        fetch: fetchFiles,
        missing: () => [],
      });
      await expect(engine.activate()).rejects.toMatchObject({ code });
      expect(engine.state.kind).toBe("failed");
      await engine.activate();
      expect(engine.state).toEqual({ kind: "ready", variant: 0 });
    },
  );

  it("refuses a file whose sha256 is not the manifest's", async () => {
    const { launch } = launcher(() => ({ name: "toy" }));
    const engine = new Engine({
      manifest: manifest(),
      base,
      launch,
      missing: () => [],
      fetch: async () => new Response("tampered"),
    });
    await expect(engine.activate()).rejects.toThrow(/sha256 differs/);
    expect(engine.state.kind).toBe("failed");
  });

  it("says how much of a large file came while it comes, and uses it once all of it is checked", async () => {
    vi.useFakeTimers();
    try {
      const code = "0123456789".repeat(20);
      const m = manifest();
      const file = m.workers[0]?.variants[0]?.files[0];
      // The host compresses it: a page is told how much of the unpacked file came, and no more.
      if (file) Object.assign(file, { hash: hex(code), bytes: code.length, compressed: 50 });
      const { launch } = launcher(() => ({ name: "toy" }));
      const slow = () =>
        new ReadableStream<Uint8Array>({
          async start(out) {
            for (let at = 0; at < code.length; at += 10) {
              await new Promise((r) => setTimeout(r, 500));
              out.enqueue(new TextEncoder().encode(code.slice(at, at + 10)));
            }
            out.close();
          },
        });
      const engine = new Engine({
        manifest: m,
        base,
        launch,
        missing: () => [],
        fetch: async () => new Response(slow()),
      });
      const said: number[] = [];
      engine.onState((s) => {
        if (s.kind === "loading") said.push(s.loaded / s.total);
      });
      const active = engine.activate();
      await vi.advanceTimersByTimeAsync(9_000);
      expect(engine.state.kind).toBe("loading");
      await vi.advanceTimersByTimeAsync(2_000);
      await active;
      expect(new Set(said).size).toBeGreaterThanOrEqual(10);
      expect(said).toEqual([...said].sort((a, b) => a - b));
      expect(said.at(0)).toBe(0);
      expect(said.at(-1)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  describe("a file in parts", () => {
    const PARTS: Record<string, string> = {
      "wasm/server.js.part0": "wa",
      "wasm/server.js.part1": "sm",
    };
    const partedManifest = () => {
      const m = manifest();
      const file = m.workers[0]?.variants[0]?.files[0];
      if (file)
        file.parts = [
          { path: "wasm/server.js.part0", hash: hex("wa"), bytes: 2, compressed: 40 },
          { path: "wasm/server.js.part1", hash: hex("sm"), bytes: 2, compressed: 60 },
        ];
      return m;
    };
    const serve =
      (override: Record<string, string> = {}) =>
      async (url: URL) => {
        const path = url.pathname.replace(/^\//, "");
        if (path === "wasm/server.js") return new Response("", { status: 404 });
        const body = override[path] ?? PARTS[path];
        return body === undefined ? new Response("", { status: 404 }) : new Response(body);
      };

    it("is fetched as its parts, joined, and handed over as one file", async () => {
      const { launch } = launcher(() => ({ name: "toy" }));
      const seen: Record<string, Blob>[] = [];
      const engine = new Engine({
        manifest: partedManifest(),
        base,
        launch: async (policy) => {
          const l = await launch(policy);
          return {
            ...l,
            start: (id, entry, module, files) => {
              seen.push(files);
              return l.start(id, entry, module, files);
            },
          };
        },
        fetch: serve(),
        missing: () => [],
      });
      expect(engine.download.bytes).toBe(100);
      const loaded: number[] = [];
      engine.onState((s) => s.kind === "loading" && loaded.push(s.loaded));
      await engine.activate();
      expect(Object.keys(seen[0] ?? {})).toEqual(["wasm/server.js"]);
      expect(await seen[0]?.["wasm/server.js"]?.text()).toBe("wasm");
      expect(loaded.at(-1)).toBe(100);
    });

    it("refuses a part whose sha256 is not the manifest's", async () => {
      const { launch } = launcher(() => ({ name: "toy" }));
      const engine = new Engine({
        manifest: partedManifest(),
        base,
        launch,
        fetch: serve({ "wasm/server.js.part1": "xx" }),
        missing: () => [],
      });
      await expect(engine.activate()).rejects.toThrow(/part1 is not the file.*sha256 differs/);
    });

    // A whole that differs from its parts is the manifest's own error, which the
    // conformance kit reports at build time ("the parts joined differ…").
    it("hands over the parts as they are, without a joined copy", async () => {
      const { launch } = launcher(() => ({ name: "toy" }));
      const m = partedManifest();
      const file = m.workers[0]?.variants[0]?.files[0];
      if (file) file.hash = hex("other");
      const engine = new Engine({ manifest: m, base, launch, fetch: serve(), missing: () => [] });
      await expect(engine.activate()).resolves.toBeUndefined();
    });
  });

  describe("a built directory (D68)", () => {
    it("fetches each file as blobs/<hash>.<ext>, not from the package's directory", async () => {
      const { launch } = launcher(() => ({ name: "toy" }));
      const urls: string[] = [];
      const engine = new Engine({
        manifest: manifest(),
        base: new URL("https://packages.invalid/packages/toy.0123/"),
        blobs: new URL("https://packages.invalid/blobs/"),
        launch,
        fetch: async (url) => {
          urls.push(url.href);
          return new Response("wasm");
        },
        missing: () => [],
      });
      await engine.activate();
      expect(urls).toEqual([`https://packages.invalid/blobs/${hex("wasm")}.js`]);
    });

    it.each(["plain", "wasm", "eval"] as const)(
      "opens the %s frame for a %s variant",
      async (policy) => {
        const opened: Policy[] = [];
        const { launch } = launcher(() => ({ name: "toy" }));
        const m = manifest();
        const variant = m.workers[0]?.variants[0];
        if (variant) variant.policy = policy;
        const engine = new Engine({
          manifest: m,
          base,
          launch: async (p) => {
            opened.push(p);
            return launch(p);
          },
          fetch: fetchFiles,
          missing: () => [],
        });
        await engine.activate();
        expect(opened).toEqual([policy]);
      },
    );
  });

  describe("an encoded file", () => {
    const TEXT = "hello, ".repeat(50);
    const stored = new Uint8Array(gzipSync(TEXT));
    const halves = [stored.subarray(0, 20), stored.subarray(20)];
    const digest = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
    const encodedManifest = (parts: boolean, decoded = TEXT.length) => {
      const m = manifest();
      const variant = m.workers[0]?.variants[0];
      variant?.files.push({
        path: "wasm/data.bin",
        hash: digest(stored),
        bytes: stored.length,
        compressed: stored.length,
        encoding: "gzip",
        decoded,
        ...(parts
          ? {
              parts: halves.map((h, i) => ({
                path: `wasm/data.bin.part${i}`,
                hash: digest(h),
                bytes: h.length,
                compressed: h.length,
              })),
            }
          : {}),
      });
      return m;
    };
    const serve =
      (override: Record<string, Uint8Array> = {}) =>
      async (url: URL) => {
        const path = url.pathname.replace(/^\//, "");
        const body: Uint8Array | string | undefined =
          override[path] ??
          { "wasm/server.js": "wasm", "wasm/data.bin": stored }[path] ??
          { "wasm/data.bin.part0": halves[0], "wasm/data.bin.part1": halves[1] }[path];
        return body === undefined
          ? new Response("", { status: 404 })
          : new Response(body as BodyInit);
      };
    async function activated(m: Manifest, fetch: (url: URL) => Promise<Response>) {
      const { launch } = launcher(() => ({ name: "toy" }));
      const seen: Record<string, Blob>[] = [];
      const engine = new Engine({
        manifest: m,
        base,
        launch: async (policy) => {
          const l = await launch(policy);
          return {
            ...l,
            start: (id, entry, module, files) => {
              seen.push(files);
              return l.start(id, entry, module, files);
            },
          };
        },
        fetch,
        missing: () => [],
      });
      return { engine, seen };
    }

    it("is decoded, and handed over under its own path", async () => {
      const { engine, seen } = await activated(encodedManifest(false), serve());
      await engine.activate();
      expect(await seen[0]?.["wasm/data.bin"]?.text()).toBe(TEXT);
      expect(seen[0]?.["wasm/data.bin"]?.type).toBe("application/octet-stream");
      expect(await seen[0]?.["wasm/server.js"]?.text()).toBe("wasm");
    });

    it("in parts is joined and decoded", async () => {
      const { engine, seen } = await activated(encodedManifest(true), serve());
      await engine.activate();
      expect(await seen[0]?.["wasm/data.bin"]?.text()).toBe(TEXT);
    });

    it("fails the hash when a stored byte is changed", async () => {
      const bad = new Uint8Array(stored);
      bad[12] = (bad[12] ?? 0) ^ 1;
      const { engine } = await activated(encodedManifest(false), serve({ "wasm/data.bin": bad }));
      await expect(engine.activate()).rejects.toThrow(/data\.bin is not the file.*sha256 differs/);
    });

    it("fails the hash when a stored byte of a part is changed", async () => {
      const bad = new Uint8Array(halves[1] ?? []);
      bad[3] = (bad[3] ?? 0) ^ 1;
      const { engine } = await activated(
        encodedManifest(true),
        serve({ "wasm/data.bin.part1": bad }),
      );
      await expect(engine.activate()).rejects.toThrow(/part1 is not the file.*sha256 differs/);
    });

    /** An engine whose one file beside the script is brotli, and what it did; the frame in which it unpacks is `frame`. */
    const brotli = (frame: Partial<Launcher> = {}) => {
      const packed = new Uint8Array(brotliCompressSync(TEXT));
      const m = encodedManifest(false);
      const file = m.workers[0]?.variants[0]?.files[1];
      const sizes = { bytes: packed.length, compressed: packed.length };
      Object.assign(file ?? {}, { ...sizes, encoding: "brotli", hash: digest(packed) });
      const { log, launch } = launcher(() => ({ name: "toy" }));
      let handed: Blob | undefined;
      const options: EngineOptions = {
        manifest: m,
        base,
        launch: async (policy) => {
          const opened = await launch(policy);
          await new Promise((soon) => setTimeout(soon, 5));
          log.push("opened");
          return {
            ...opened,
            start: (id, entry, module, files) => {
              handed = files["wasm/data.bin"];
              return opened.start(id, entry, module, files);
            },
            unpack: async (stored, _size, type) => {
              log.push("unpack");
              return new Blob([brotliDecompressSync(await stored.arrayBuffer())], { type });
            },
            ...frame,
          };
        },
        fetch: async (url) => {
          log.push(`fetch ${url.pathname}`);
          const js = url.pathname === "/js/server.js";
          return js ? new Response("js") : serve({ "wasm/data.bin": packed })(url);
        },
        missing: () => [],
      };
      return { engine: new Engine(options), options, log, handed: () => handed };
    };

    it("as brotli is unpacked in a frame of its own, open before the files are asked for and closed after", async () => {
      const { engine, log, handed } = brotli();
      await engine.activate();
      expect(await handed()?.text()).toBe(TEXT);
      expect(handed()?.type).toBe("application/octet-stream");
      expect(log).toEqual([
        ...["open wasm", "opened"],
        ...["fetch /wasm/server.js", "fetch /wasm/data.bin"],
        ...["unpack", "close wasm"],
        ...["open wasm", "opened", "start server wasm/server.js wasm/server.js,wasm/data.bin"],
      ]);
    });

    it.each([
      ["package-invalid", { unpack: () => Promise.reject(new Error("no brotli stream")) }],
      // The browser ended the frame's process: it says nothing any more.
      ["engine-restarted", { unpack: () => new Promise(() => {}), alive: async () => false }],
    ] as [string, Partial<Launcher>][])(
      "as brotli that is not unpacked fails the start (%s), and the next one tries again",
      async (code, frame) => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const { engine, log, handed } = brotli(frame);
        await expect(engine.activate()).rejects.toMatchObject({ code });
        expect(engine.state.kind).toBe("failed");
        await vi.waitFor(() => expect(log.at(-1)).toBe("close wasm"));
        for (const key of ["unpack", "alive"] as const) delete frame[key];
        await engine.activate();
        expect(await handed()?.text()).toBe(TEXT);
      },
    );

    it.each([
      ["before its frame is open", "open wasm"],
      ["while it comes", "fetch /wasm/data.bin"],
      ["while it is unpacked", "unpack"],
    ])(
      "as brotli and closed %s takes its frame along, and the next start asks for no byte again",
      async (_, until) => {
        const frame: { unpack?: NonNullable<Launcher["unpack"]> } = {
          unpack: () => new Promise(() => {}),
        };
        const { options, log, handed } = brotli(frame);
        let come = () => {};
        const held = new Promise<void>((resolve) => (come = resolve));
        const engine = new Engine({
          ...options,
          launch: async (...asked) => {
            const opened = await options.launch(...asked);
            if (until.startsWith("open")) await held;
            return opened;
          },
          fetch: async (url) => {
            const answer = await options.fetch?.(url);
            if (url.pathname === "/wasm/data.bin" && until.startsWith("fetch")) await held;
            return answer as Response;
          },
        });
        const loaded: number[][] = [];
        engine.onState((s) => s.kind === "loading" && loaded.push([s.loaded, s.total]));
        const first = engine.activate();
        first.catch(() => {});
        const all = () => loaded.at(-1)?.[0] === loaded.at(-1)?.[1];
        await vi.waitFor(() => {
          expect(log).toContain(until === "unpack" ? "fetch /wasm/data.bin" : until);
          expect(all()).toBe(until === "unpack");
        });
        engine.close();
        loaded.length = 0;
        delete frame.unpack;
        const second = engine.activate();
        come();
        await expect(first).rejects.toThrow("the connection closed");
        await second;
        expect(await handed()?.text()).toBe(TEXT);
        const count = (what: string) => log.filter((l) => l === what).length;
        expect(count("fetch /wasm/data.bin")).toBe(1);
        // Two to unpack in, and the engine's own, which stays.
        expect([count("open wasm"), count("close wasm")]).toEqual([3, 2]);
        const came = loaded.map(([now]) => now as number);
        expect(came).toEqual(came.toSorted((x, y) => x - y));
        expect(new Set(loaded.map(([, total]) => total)).size).toBe(1);
        expect(all()).toBe(true);
      },
    );

    it("as brotli, on a page that opens no such frame, gives way to the next variant", async () => {
      const { launch } = launcher(() => ({ name: "toy" }));
      const engine = new Engine({
        ...brotli().options,
        launch: async (policy) => {
          if (policy === "wasm") throw new PlaygroundError("frame-policy", "not here");
          return launch(policy);
        },
      });
      await engine.activate();
      expect(engine.state).toMatchObject({ kind: "ready", variant: 1 });
    });

    it("fails when it decodes to another size than the manifest lists", async () => {
      const { engine } = await activated(encodedManifest(false, TEXT.length + 1), serve());
      await expect(engine.activate()).rejects.toThrow(/decodes to \d+ bytes/);
    });
  });

  it("streams items, and restarts and replays after a timeout", async () => {
    let initialized = 0;
    const seen: string[] = [];
    const server = (): Server => ({
      name: "toy",
      completion: () => [],
      requests: { "completionItem/resolve": () => new Promise(() => {}) },
      produce: {
        run: async ({ document, emit, signal }) => {
          seen.push(document.text);
          if (document.text.includes("loop")) await new Promise(() => {});
          if (signal.aborted) return "error";
          emit([{ kind: "text/plain", data: "streamed" }]);
          return { status: "ok", items: [{ kind: "text/plain", data: document.text }] };
        },
      },
      diagnose: () => {
        return [];
      },
      capabilities: { initializedHere: ++initialized },
    });
    const { launch, log } = launcher(server);
    const engine = new Engine({
      manifest: manifest(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
    });
    await engine.activate();

    // The editor's client initialises and opens a document through the engine.
    const editor = new Client(engine.channel);
    await editor.request("initialize", { capabilities: {} }).result;
    editor.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "toy", version: 1, text: "hello" },
    });
    editor.notify("textDocument/didChange", {
      textDocument: { uri, version: 2 },
      contentChanges: [
        {
          range: { start: { line: 0, character: 5 }, end: { line: 0, character: 5 } },
          text: " world",
        },
      ],
    });
    expect(engine.text(uri)).toBe("hello world");

    const streamed: Item[] = [];
    const result = await engine.produce(
      { output: "run", textDocument: { uri }, trigger: "run" },
      (i) => streamed.push(...i),
    );
    expect(streamed).toEqual([{ kind: "text/plain", data: "streamed" }]);
    expect(result).toEqual({ status: "ok", items: [{ kind: "text/plain", data: "hello world" }] });

    // A runaway: the engine cancels, waits, restarts, and replays.
    editor.notify("textDocument/didChange", {
      textDocument: { uri, version: 3 },
      contentChanges: [{ text: "loop" }],
    });
    const waiting = editor.request("completionItem/resolve", { label: "" });
    await expect(
      engine.produce({ output: "run", textDocument: { uri }, trigger: "run" }),
    ).rejects.toBeInstanceOf(Timeout);
    await expect(waiting.result).rejects.toMatchObject({ code: ErrorCodes.ContentModified });
    await new Promise((r) => setTimeout(r, 20));
    expect(engine.state.kind).toBe("ready");
    expect(log.filter((l) => l.startsWith("start"))).toHaveLength(2);
    expect(initialized).toBe(2);

    // The replayed document is the current text, and the workers answer again.
    editor.notify("textDocument/didChange", {
      textDocument: { uri, version: 4 },
      contentChanges: [{ text: "again" }],
    });
    expect(await engine.produce({ output: "run", textDocument: { uri }, trigger: "run" })).toEqual({
      status: "ok",
      items: [{ kind: "text/plain", data: "again" }],
    });
    expect(seen).toEqual(["hello world", "loop", "again"]);
  });

  it("times each step a worker announces, and names the step that ran too long (D57)", async () => {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const server = (): Server => ({
      name: "toy",
      produce: {
        // Steps of 60 ms under a limit of 100 ms: 300 ms in all, and fine.
        run: async ({ document, step }) => {
          const lengths = document.text.split(" ").map(Number);
          for (const [i, ms] of lengths.entries()) {
            step(`the phrase at line ${i + 1}`);
            await sleep(ms);
          }
          return { status: "ok", items: [{ kind: "text/plain", data: "done" }] };
        },
      },
    });
    const { launch } = launcher(server);
    const engine = new Engine({
      manifest: manifest(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
    });
    await engine.activate();
    const editor = new Client(engine.channel);
    await editor.request("initialize", { capabilities: {} }).result;
    const open = (text: string, version: number) =>
      editor.notify("textDocument/didOpen", {
        textDocument: { uri, languageId: "toy", version, text },
      });
    open("60 60 60 60 60", 1);
    expect(await engine.produce({ output: "run", textDocument: { uri }, trigger: "run" })).toEqual({
      status: "ok",
      items: [{ kind: "text/plain", data: "done" }],
    });
    editor.notify("textDocument/didChange", {
      textDocument: { uri, version: 2 },
      contentChanges: [{ text: "10 400" }],
    });
    await expect(
      engine.produce({ output: "run", textDocument: { uri }, trigger: "run" }),
    ).rejects.toThrow("the phrase at line 2 took longer than 100 ms");
  });

  it("replays an open document under the manifest's languageId, not the renamed id", async () => {
    const seen: string[] = [];
    const server = (): Server => ({
      name: "toy",
      produce: {
        run: async ({ document }) => {
          seen.push(document.languageId);
          return "ok" as const;
        },
      },
    });
    const { launch } = launcher(server);
    const engine = new Engine({
      manifest: { ...manifest(), id: "toy-two", languageId: "toy" },
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
    });
    await engine.activate();
    const editor = new Client(engine.channel);
    await editor.request("initialize", { capabilities: {} }).result;
    editor.notify("textDocument/didOpen", { textDocument: { uri, version: 1, text: "x" } });
    await engine.restart("test");
    await engine.produce({ output: "run", textDocument: { uri }, trigger: "run" });
    expect(seen).toEqual(["toy"]);
  });

  it("restarts workers that leave an editor request unanswered (D50)", async () => {
    const server = (): Server => ({
      name: "toy",
      requests: {
        "completionItem/resolve": () => new Promise(() => {}),
        "textDocument/codeAction": () => null,
        "codeAction/resolve": (action) => action,
      },
      hover: () => new Promise(() => {}),
      completion: () => [],
      produce: { run: async () => "ok" as const },
    });
    const { launch, log } = launcher(server);
    const engine = new Engine({
      manifest: manifest(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
      languageTimeoutMs: 50,
    });
    await engine.activate();
    const editor = new Client(engine.channel);
    await editor.request("initialize", { capabilities: {} }).result;
    editor.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "toy", version: 1, text: "x" },
    });

    // An answered request leaves the workers alone, however long the wait after it.
    const quick = { title: "done" };
    expect(await editor.request("codeAction/resolve", quick).result).toEqual(quick);
    await new Promise((r) => setTimeout(r, 120));
    expect(log.filter((l) => l.startsWith("start"))).toHaveLength(1);

    // One left unanswered: the engine restarts the workers and answers it with an error.
    const stuck = editor.request("completionItem/resolve", { label: "" });
    await expect(stuck.result).rejects.toMatchObject({
      code: ErrorCodes.ContentModified,
      message: expect.stringContaining("did not answer completionItem/resolve"),
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(engine.state.kind).toBe("ready");
    expect(log.filter((l) => l.startsWith("start"))).toHaveLength(2);
    expect(await editor.request("codeAction/resolve", quick).result).toEqual(quick);

    // So is a connection's own, while a run has limits of its own.
    await expect(engine.call(METHOD.hover, start)).rejects.toMatchObject({
      code: ErrorCodes.ContentModified,
      message: expect.stringContaining("did not answer textDocument/hover"),
    });

    // A third with no running a while between counts as a third crash would: no restart (D147).
    await vi.waitFor(() => expect(engine.state.kind).toBe("ready"));
    await expect(
      editor.request("completionItem/resolve", { label: "" }).result,
    ).rejects.toMatchObject({
      code: ErrorCodes.ContentModified,
    });
    expect(engine.state).toMatchObject({
      kind: "failed",
      reason: /did not answer completionItem\/resolve/,
    });
    expect(log.filter((l) => l.startsWith("start"))).toHaveLength(3);
    engine.close();
  });

  it("ends a run under a language request's limit as restarted, not as too slow (D226)", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const never = () => new Promise<never>(() => {});
    const server = (): Server => ({ name: "toy", hover: never, produce: { run: never } });
    const engine = new Engine({
      manifest: manifest(),
      base,
      launch: launcher(server).launch,
      fetch: fetchFiles,
      missing: () => [],
      languageTimeoutMs: 50,
    });
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    engine.sync(METHOD.didOpen, {
      textDocument: { uri, languageId: "toy", version: 1, text: "x" },
    });
    const hover = engine.call(METHOD.hover, start).catch((error: unknown) => error);
    // The run has 100 ms of its own, and its worker went after 50: the limit was the hover's.
    const ran = engine.produce({ output: "run", textDocument: { uri }, trigger: "run" });
    await expect(ran).rejects.toMatchObject({ code: "engine-restarted", output: "run" });
    expect(await hover).toMatchObject({ code: ErrorCodes.ContentModified });
    expect(said.mock.calls).toEqual([
      ["the language server did not answer textDocument/hover within 0.05 s"],
    ]);
    engine.close();
    said.mockRestore();
  });

  it("says protocol of an answer that does not fit its method: the sentence is no worker's (D226)", async () => {
    const { engine } = spoken(({ id, method }, say) => {
      if (method === "initialize") say({ id, result: { capabilities: {} } });
      if (method === "playground/produce") say({ id, result: { status: "fine" } });
    });
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    engine.sync(METHOD.didOpen, {
      textDocument: { uri, languageId: "toy", version: 1, text: "x" },
    });
    const ran = engine.produce({ output: "run", textDocument: { uri }, trigger: "run" });
    await expect(ran).rejects.toMatchObject({
      code: "protocol",
      message: expect.stringMatching(
        /^playground\/produce: the worker answered with \{"status":"fine"\}/,
      ),
    });
    engine.close();
  });

  it("holds a run while the workers restart, and retries a restart that failed", async () => {
    const server = (): Server => ({
      name: "toy",
      produce: {
        run: async ({ document }) => {
          if (document.text.includes("loop")) await new Promise(() => {});
          return { status: "ok", items: [{ kind: "text/plain", data: "done" }] };
        },
      },
    });
    const { launch } = launcher(server, [], [3]);
    const engine = new Engine({
      manifest: manifest(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
    });
    await engine.activate();
    const editor = new Client(engine.channel);
    await editor.request("initialize", { capabilities: {} }).result;
    editor.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "toy", version: 1, text: "loop" },
    });
    const run = () => engine.produce({ output: "run", textDocument: { uri }, trigger: "run" });
    // A run asked for as the restart begins waits for it, not "the connection is closed".
    let during: ReturnType<typeof run> | undefined;
    engine.onState((state) => {
      if (state.kind !== "restarting" || during) return;
      editor.notify("textDocument/didChange", {
        textDocument: { uri, version: 2 },
        contentChanges: [{ text: "quick" }],
      });
      during = run();
    });
    await expect(run()).rejects.toBeInstanceOf(Timeout);
    expect(await during).toMatchObject({ status: "ok" });

    // Start 3 fails: the engine is failed, and the next run restarts it (start 4).
    await engine.restart("test");
    expect(engine.state).toMatchObject({ kind: "failed", reason: "no gc here" });
    expect(await run()).toMatchObject({ status: "ok" });
    expect(engine.state.kind).toBe("ready");
  });

  it("starts the workers again at the next activation once a restart failed, and says why if it fails too", async () => {
    const { launch } = launcher(() => ({ name: "toy" }), [], [2, 3]);
    const options = { manifest: manifest(), base, launch, fetch: fetchFiles, missing: () => [] };
    const engine = new Engine(options);
    await engine.activate();
    await engine.restart("a worker failed");
    expect(engine.state.kind).toBe("failed");
    // Start 3 fails as the restart did: the activation says so at once, in the worker's own words. Start 4 does not.
    await expect(engine.activate()).rejects.toMatchObject({
      code: "worker-failed",
      message: "no gc here",
    });
    expect(engine.state).toEqual({ kind: "failed", reason: "no gc here" });
    await engine.activate();
    expect(engine.state.kind).toBe("ready");
  });

  it("fails a start whose worker never says it started, and starts again at the next activation", async () => {
    vi.useFakeTimers();
    try {
      const { engine, starting, log } = spoken(() => {});
      starting.ready = () => new Promise(() => {});
      const activation = engine.activate();
      activation.catch(() => {});
      // Each variant's worker waits the page's limit once, then the engine is failed with the reason.
      for (const started of [1, 2]) {
        await vi.waitUntil(() => log.filter((l) => l === "start").length === started);
        await vi.advanceTimersByTimeAsync(WORKER_START_MS);
      }
      await expect(activation).rejects.toMatchObject({
        code: "timeout",
        ms: WORKER_START_MS,
      });
      expect(engine.state).toEqual({
        kind: "failed",
        reason: `the worker server did not start within ${WORKER_START_MS / 1000} s`,
      });
      starting.ready = () => Promise.resolve();
      await engine.activate();
      expect(engine.state.kind).toBe("ready");
    } finally {
      vi.useRealTimers();
    }
  });

  it("survives a worker that answers wrongly, and reports it", async () => {
    let answer: (id: number | string) => void = () => {};
    const { engine, say } = spoken(({ id, method }, say) => {
      if (method === "initialize") say({ id, result: { capabilities: {} } });
      if (method === "playground/produce" && id !== undefined) answer(id);
    });
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    const reasons: string[] = [];
    engine.onMalformed = (r) => reasons.push(r);
    const produce = () =>
      engine.produce({ output: "run", textDocument: { uri }, trigger: "run" }, (i) =>
        got.push(...i),
      );
    const got: Item[] = [];
    const notify = (params: unknown) => say({ jsonrpc: "2.0", method: "playground/items", params });

    answer = (id) => {
      notify(null);
      notify({ request: id, items: "not a list" });
      notify({ request: id, items: [{ kind: "text/plain", data: "fine" }, 7] });
      say({ jsonrpc: "2.0", id, result: { status: "ok" } });
    };
    expect(await produce()).toEqual({ status: "ok", items: [] });
    expect(got).toEqual([{ kind: "text/plain", data: "fine" }]);
    expect(reasons).toHaveLength(3);

    answer = (id) => say({ jsonrpc: "2.0", id, result: null });
    await expect(produce()).rejects.toThrow(/answered with null/);

    // Whoever reads a message, it is parsed once (D133).
    answer = (id) => {
      notify({ request: id, items: [{ kind: "text/plain", data: "once" }] });
      say({ jsonrpc: "2.0", id, result: { status: "ok" } });
    };
    const parse = vi.spyOn(JSON, "parse");
    await produce();
    const parsed = parse.mock.calls.filter(([text]) => text.includes("once"));
    parse.mockRestore();
    expect(got.at(-1)).toEqual({ kind: "text/plain", data: "once" });
    expect(parsed).toHaveLength(1);
  });

  it("does not start a run that was cancelled before it began", async () => {
    const { launch, log } = launcher(() => ({ name: "toy" }));
    const engine = new Engine({
      manifest: manifest(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
    });
    await expect(
      engine.produce(
        { output: "run", textDocument: { uri }, trigger: "run" },
        () => {},
        AbortSignal.abort(),
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(log).toEqual([]);
  });

  it("forgets one session or every one, and tells the sessions the page left (D145)", async () => {
    const { engine, heard } = spoken(({ id }, say) => {
      if (id !== undefined) say({ id, result: null });
    });
    await engine.activate();
    await engine.reset("nb:foreign");
    await engine.reset();
    engine.release([], ["nb"]);
    engine.release(["r1"]);
    engine.release([]);
    await new Promise((r) => setTimeout(r, 0));
    const told = heard.filter(({ method }) => method?.startsWith("playground/"));
    expect(told.map((m) => [m.method, (m as { params?: unknown }).params])).toEqual([
      ["playground/reset", { session: "nb:foreign" }],
      ["playground/reset", {}],
      ["playground/release", { refs: [], sessions: ["nb"] }],
      ["playground/release", { refs: ["r1"] }],
    ]);
    engine.close();
  });

  it("sends nothing of a run that was cancelled while its workers started (D133)", async () => {
    const { engine, log, heard } = spoken(({ id }, say) => say({ id, result: { status: "ok" } }));
    const stop = new AbortController();
    engine.onState(({ kind }) => {
      if (kind === "starting") stop.abort();
    });
    const params = { output: "run", textDocument: { uri }, trigger: "run" as const };
    const run = engine.produce(params, () => {}, stop.signal);
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    // The start goes on for the runs to come, and the worker never hears of this one.
    await engine.activate();
    expect(engine.state.kind).toBe("ready");
    expect(log).toEqual(["start"]);
    await new Promise((r) => setTimeout(r, 20));
    expect(heard).toEqual([]);
    engine.close();
  });

  it("restarts a worker that goes on with its steps after a cancel (D133)", async () => {
    let turn: ReturnType<typeof setInterval> | undefined;
    const { engine, log } = spoken(({ id, method }, say) => {
      if (method === "initialize") say({ id, result: { capabilities: {} } });
      if (method !== "playground/produce") return;
      turn = setInterval(() => {
        const items = [{ kind: "text/plain", data: "more" }];
        say({ method: "playground/progress", params: { request: id, step: "on and on" } });
        say({ method: "playground/items", params: { request: id, items } });
      }, 10);
    });
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    const stop = new AbortController();
    const got: string[] = [];
    const onStep = (step: string) => got.push(step);
    const states: string[] = [];
    engine.onState(({ kind }) => states.push(kind));
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const run = engine.produce(
      { output: "run", textDocument: { uri }, trigger: "run" },
      (items) => got.push(...items.map((item) => String(item.data))),
      stop.signal,
      { onStep },
    );
    const over = expect(run).rejects.toMatchObject({ name: "AbortError" });
    // The last step before the cancel, at 50 ms, began the run's limit of 100 ms again.
    await vi.advanceTimersByTimeAsync(55);
    expect(got).toContain("more");
    stop.abort(SUPERSEDED);
    const before = got.length;
    await over;
    // No step after the cancel begins it once more: it ends the worker as it is over, and not sooner.
    await vi.advanceTimersByTimeAsync(94);
    expect(states).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(states[0]).toBe("restarting");
    clearInterval(turn);
    vi.useRealTimers();
    expect(got).toHaveLength(before);
    await vi.waitFor(() => expect(engine.state.kind).toBe("ready"));
    expect(log).toEqual(["start", "start"]);
    engine.close();
  });

  it("reads own keys only: no limit, table or feature is taken from every object (D133)", async () => {
    const put = { timeoutMs: 1, table: {}, features: ["polluted"], experimental: 5 };
    Object.assign(Object.prototype, put);
    try {
      const { engine } = spoken(({ id, method }, say) => {
        if (method === "initialize") say({ id, result: { capabilities: { experimental: {} } } });
        if (method === "playground/produce")
          setTimeout(() => say({ id, result: { status: "ok" } }), 30);
      });
      await engine.activate();
      await engine.initialize({ capabilities: {} });
      const params = { output: "run", textDocument: { uri }, trigger: "run" as const };
      expect(await engine.call(METHOD.produce, params)).toEqual({ status: "ok", items: [] });
      expect((await engine.produce(params)).status).toBe("ok");
      expect(engine.negotiated).toEqual({ host: [], worker: [] });
      engine.close();
    } finally {
      for (const key of Object.keys(put)) delete (Object.prototype as Record<string, unknown>)[key];
    }
  });

  it("serves no worker before its answer to initialize, whatever is set before the start (D133)", async () => {
    const { engine, heard, say } = spoken(() => {});
    const edited = vi.fn(() => ({ applied: true }));
    const marked = vi.fn();
    engine.serve(METHOD.applyEdit, edited, { uri });
    engine.serve(METHOD.diagnostics, marked, { uri });
    await engine.activate();
    const answered = engine.initialize({ capabilities: {} });
    const speak = async (id: string) => {
      say({ id, method: "workspace/applyEdit", params: { edit: { changes: {} } } });
      say({ method: "textDocument/publishDiagnostics", params: { uri, diagnostics: [] } });
      await vi.waitFor(() => expect(heard.map((m) => m.id)).toContain(id));
      return heard.find((m) => m.id === id);
    };
    expect(await speak("early")).toMatchObject({ error: { code: ErrorCodes.InvalidRequest } });
    expect([edited, marked].map((f) => f.mock.calls.length)).toEqual([0, 0]);
    say({ id: heard.find((m) => m.method === "initialize")?.id, result: { capabilities: {} } });
    await answered;
    expect(await speak("then")).toMatchObject({ result: { applied: true } });
    expect([edited, marked].map((f) => f.mock.calls.length)).toEqual([1, 1]);
    engine.close();
  });

  describe("negotiation and run inputs (D84)", () => {
    const withInputs = (): Manifest => {
      const m = manifest();
      m.outputs = [
        {
          id: "run",
          title: "Run",
          triggers: ["run"],
          kinds: ["text/plain"],
          takes: ["stdin"],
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
      ];
      return m;
    };
    const start = async (features?: string[]) => {
      const seen: Record<string, unknown>[] = [];
      const m = withInputs();
      const { launch } = launcher(() => ({
        name: "toy",
        outputs: m.outputs,
        ...(features ? { features } : {}),
        produce: {
          run: (ctx) => {
            seen.push({ stdin: ctx.stdin, options: ctx.options });
            return "ok";
          },
        },
      }));
      const engine = new Engine({
        manifest: m,
        base,
        launch,
        fetch: fetchFiles,
        missing: () => [],
      });
      await engine.activate();
      const editor = new Client(engine.channel);
      return { engine, editor, seen };
    };
    const init = (editor: Client, params: object) => editor.request("initialize", params).result;
    const host = (features: string[]) => ({
      locale: "de",
      capabilities: { experimental: { playground: { version: 1 as const, kinds: [], features } } },
    });
    const run = { output: "run", textDocument: { uri }, trigger: "run" as const };

    it("reads both sides' features and the locale", async () => {
      const { engine, editor } = await start(["steps"]);
      expect(engine.negotiated).toEqual({ host: [], worker: [] });
      await init(editor, host(["input"]));
      expect(engine.negotiated).toEqual({ host: ["input"], worker: ["steps"], locale: "de" });
    });

    it("reports a features list that is not one, and takes it as none", async () => {
      const [hostSide, worker] = pair();
      worker.subscribe((text) => {
        const m = JSON.parse(text) as { id?: number; method?: string };
        if (m.method === "initialize")
          worker.send(
            JSON.stringify({
              jsonrpc: "2.0",
              id: m.id,
              result: {
                capabilities: {
                  experimental: { playground: { version: 1, outputs: [], features: "steps" } },
                },
              },
            }),
          );
      });
      const launch = async (): Promise<Launcher> => ({
        start: () => ({
          channel: hostSide,
          ready: Promise.resolve(),
          onFailed: () => {},
          refused: [],
          stop: () => {},
        }),
        close: () => {},
      });
      const engine = new Engine({
        manifest: manifest(),
        base,
        launch,
        fetch: fetchFiles,
        missing: () => [],
      });
      const reasons: string[] = [];
      engine.onMalformed = (r) => reasons.push(r);
      await engine.activate();
      await init(new Client(engine.channel), {});
      expect(engine.negotiated.worker).toEqual([]);
      expect(reasons).toEqual(["initialize: features is not a list of distinct feature names"]);
    });

    it("sends the inputs an output declares, and refuses others before the worker sees them", async () => {
      const { engine, editor, seen } = await start();
      await init(editor, host([]));
      editor.notify("textDocument/didOpen", {
        textDocument: { uri, languageId: "toy", version: 1, text: "x" },
      });
      await engine.produce({ ...run, stdin: "in\n", options: { mode: "slow" } });
      await engine.produce(run);
      expect(seen).toEqual([
        { stdin: "in\n", options: { mode: "slow" } },
        { options: { mode: "fast" } },
      ]);
      for (const bad of [
        { argv: ["-n"] },
        { options: { mode: "medium" } },
        { stdin: "x".repeat(1_048_577) },
      ])
        await expect(engine.produce({ ...run, ...bad })).rejects.toMatchObject({
          code: "protocol",
        });
      expect(seen).toHaveLength(2);
    });

    it("keeps the first restart's features after the workers restart", async () => {
      const { engine } = await start(["inspect"]);
      await engine.initialize(host(["input"]));
      expect(engine.negotiated).toEqual({ host: ["input"], worker: ["inspect"], locale: "de" });
      await engine.restart("a test");
      expect(engine.negotiated.worker).toEqual(["inspect"]);
    });
  });

  it("applies LSP changes as servers do", () => {
    const r = (sl: number, sc: number, el: number, ec: number) => ({
      start: { line: sl, character: sc },
      end: { line: el, character: ec },
    });
    expect(applyChanges("ab\ncd", [{ range: r(1, 0, 1, 1), text: "X" }])).toBe("ab\nXd");
    expect(applyChanges("ab\ncd", [{ range: r(0, 1, 1, 1), text: "" }])).toBe("ad");
    expect(applyChanges("ab", [{ text: "new" }, { range: r(0, 3, 0, 3), text: "!" }])).toBe("new!");
  });
});

describe("engine: workers on the remote (D93)", () => {
  /** A remote that serves like a browser worker, and says where each worker was started. */
  const remoteOf = (
    over: { prefer?: "local" | "remote"; allowed?: () => boolean; fails?: Error } = {},
  ) => {
    const started: string[] = [];
    const launcherAt: Launcher = {
      start(id) {
        started.push(id);
        if (over.fails) {
          const refused: Launched = {
            channel: pair()[0],
            ready: Promise.reject(over.fails),
            onFailed: () => {},
            refused: [],
            stop: () => {},
          };
          refused.ready.catch(() => {});
          return refused;
        }
        // A remote worker serves like a browser one.
        const [host, worker] = pair();
        serve(
          { name: "toy" },
          { post: (m) => worker.send(m), listen: (h) => worker.subscribe((m) => h(m)) },
        );
        return {
          channel: host,
          ready: Promise.resolve(),
          onFailed: () => {},
          refused: [],
          stop: () => {},
        } satisfies Launched;
      },
      close: () => {},
    };
    return {
      started,
      remote: {
        name: "run",
        host: "run.example.org",
        prefer: over.prefer ?? "local",
        allowed: over.allowed ?? (() => true),
        launcher: async () => launcherAt,
      },
    };
  };
  const remoteOnly = () => {
    const m = manifest();
    m.workers.push({ id: "box", serves: ["outputs"], variants: [] } as never);
    return m;
  };

  it.each<[string, () => Manifest, Partial<EngineOptions["remote"]>, string[], object]>([
    // The download counts what runs here only.
    ["one with no browser variant", remoteOnly, {}, ["box"], { runtime: "wasm", bytes: 100 }],
    ["none", manifest, {}, [], { runtime: "wasm", bytes: 100 }],
    [
      "every one, where the site prefers it",
      manifest,
      { prefer: "remote" },
      ["server"],
      { runtime: "remote", bytes: 0 },
    ],
    // One that serves a role the remote does not take stays (D125).
    [
      "none that serves another role too",
      manifest,
      { prefer: "remote", roles: ["lsp"] },
      [],
      { runtime: "wasm" },
    ],
  ])("places %s on the remote", (_, described, over, placed, download) => {
    const { launch } = launcher(() => ({ name: "toy" }));
    const options = { manifest: described(), base, launch, fetch: fetchFiles, missing: () => [] };
    const engine = new Engine({ ...options, remote: { ...remoteOf().remote, ...over } });
    expect(engine.remoteWorkers).toEqual(placed);
    expect(engine.remote).toEqual({ name: "run", host: "run.example.org" });
    expect(engine.download).toMatchObject(download);
    const alone = new Engine({ ...options, manifest: manifest() });
    expect([alone.remoteWorkers, alone.remote]).toEqual([[], undefined]);
  });

  it("starts nothing on the remote until the reader agreed: remote-consent, no socket", async () => {
    const { launch } = launcher(() => ({ name: "toy" }));
    const { remote, started } = remoteOf({ allowed: () => false });
    const engine = new Engine({
      manifest: remoteOnly(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
      remote,
    });
    await expect(engine.activate()).rejects.toMatchObject({ code: "remote-consent" });
    expect(started).toEqual([]);
  });

  it("falls back to the browser's variants when the preferred remote refuses, and says why", async () => {
    const { launch, log } = launcher(() => ({ name: "toy" }));
    const refusal = new PlaygroundError(
      "remote-refused",
      "the remote run.example.org is in maintenance",
    );
    const { remote } = remoteOf({ prefer: "remote", fails: refusal });
    const engine = new Engine({
      manifest: manifest(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
      remote,
    });
    await engine.activate();
    expect(engine.state).toMatchObject({
      kind: "ready",
      fallbackInfo: { kind: "refused", error: { code: "remote-refused" } },
    });
    expect(engine.remoteWorkers).toEqual([]);
    expect(log).toContain("start server wasm/server.js wasm/server.js");
  });

  it("fails a worker with nowhere else to run alone, with the remote's own error, at each ask", async () => {
    const { launch } = launcher(() => ({ name: "toy" }));
    const refusal = new PlaygroundError("remote-refused", "the remote run.example.org is full");
    const { remote } = remoteOf({ fails: refusal });
    const engine = new Engine({
      manifest: remoteOnly(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
      remote,
    });
    // Run needs both workers: the one that runs here does not make it whole.
    for (const _press of [1, 2]) await expect(engine.activate(["outputs"])).rejects.toBe(refusal);
    expect(engine.state.kind).toBe("ready");
  });

  it("fails with the remote's refusal when no variant runs here and the remote took the workers (D160)", async () => {
    const { launch, log } = launcher(() => ({ name: "toy" }));
    const refusal = new PlaygroundError("remote-refused", "the remote run.example.org is full");
    const { remote, started } = remoteOf({ fails: refusal });
    const threaded = manifest();
    for (const w of threaded.workers)
      w.variants = w.variants.map((v) => ({ ...v, requires: ["threads"] }));
    const engine = new Engine({
      manifest: threaded,
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
      remote,
    });
    await expect(engine.activate()).rejects.toBe(refusal);
    expect(started).toEqual(["server"]);
    expect(log).toEqual([]);
  });

  it("tells a queue position while a worker waits for room", () => {
    const { launch } = launcher(() => ({ name: "toy" }));
    const { remote } = remoteOf();
    const engine = new Engine({
      manifest: remoteOnly(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
      remote,
    });
    // Only while starting.
    engine.noteQueued(2);
    expect(engine.state.kind).toBe("idle");
  });
});

describe("workers by role (D113)", () => {
  const ROLE_FILES: Record<string, string> = {
    "out.js": "outputs worker",
    "lsp.js": "language server",
    "shared.txt": "a file both list",
  };
  const entry = (path: string, compressed: number) => ({
    path,
    hash: hex(ROLE_FILES[path] as string),
    bytes: 4,
    compressed,
  });
  function twoWorkers(): Manifest {
    const m = manifest();
    return {
      ...m,
      workers: [
        {
          id: "out",
          serves: ["outputs"],
          variants: [
            {
              runtime: "js",
              entry: "out.js",
              files: [entry("out.js", 10), entry("shared.txt", 1000)],
              policy: "wasm",
            },
          ],
        },
        {
          id: "lsp",
          serves: ["lsp"],
          variants: [
            {
              runtime: "js",
              entry: "lsp.js",
              files: [entry("lsp.js", 20), entry("shared.txt", 1000)],
              policy: "wasm",
            },
          ],
        },
      ],
    };
  }
  /** Each worker's own server, the initializations each saw, and the fetches. */
  function rig(features: string[] = []) {
    const initialized: Record<string, number> = { out: 0, lsp: 0 };
    /** The notifications the language server heard of its documents, each with its version. */
    const told: [string, number | undefined][] = [];
    const opened: Record<string, string[]> = { out: [], lsp: [] };
    /** The params each worker was initialized with. */
    const initParams: Record<string, unknown> = {};
    const server = (id: "out" | "lsp"): Server => ({
      name: id,
      ...(id === "out"
        ? {
            produce: {
              run: (ctx) => ({
                status: "ok",
                items: [{ kind: "text/plain", data: ctx.document.text }],
              }),
            },
          }
        : { features, hover: (doc) => `hover ${doc.text}${doc.files.map((f) => f.text)}` }),
    });
    const started: string[] = [];
    /** The ids of the requests each worker started got, one list per start. */
    const ids: unknown[][] = [];
    /** Where the next language server stays in its start, until the function returned is called. */
    let held: { at: "download" | "ready" | "initialize"; over: Promise<void> } | undefined;
    const hold = (at: "download" | "ready" | "initialize") => {
      let release = () => {};
      held = { at, over: new Promise((resolve) => (release = resolve)) };
      return () => {
        held = undefined;
        release();
      };
    };
    const holds = (at: string, id: string) => id === "lsp" && held?.at === at;
    /** Makes the worker last started under an id fail. */
    const fail: Record<string, (message: string) => void> = {};
    const launch = async (): Promise<Launcher> => ({
      start(id, _entry, _module, _files) {
        started.push(id);
        const [host, worker] = pair();
        const got: unknown[] = [];
        ids.push(got);
        serve(server(id as "out" | "lsp"), {
          post: (m) => worker.send(m),
          listen: (h) =>
            worker.subscribe((m) => {
              const message = JSON.parse(m) as {
                id?: unknown;
                method?: string;
                params?: { textDocument?: { text?: string; version?: number } };
              };
              if (id === "lsp" && message.params?.textDocument && !("id" in message))
                told.push([message.method ?? "", message.params.textDocument.version]);
              if (message.method !== undefined && "id" in message) got.push(message.id);
              if (message.method === "textDocument/didOpen")
                opened[id as "out" | "lsp"]?.push(message.params?.textDocument?.text ?? "");
              if (message.method === "initialize" && holds("initialize", id)) return;
              if (message.method === "initialize") {
                initialized[id as "out" | "lsp"] = (initialized[id as "out" | "lsp"] ?? 0) + 1;
                initParams[id] = (message as { params?: unknown }).params;
              }
              h(m);
            }),
        });
        return {
          channel: host,
          // As in a browser: a worker that is stopped before it started never says so.
          ready: holds("ready", id) ? new Promise(() => {}) : Promise.resolve(),
          onFailed: (handler) => {
            fail[id] = handler;
          },
          refused: [],
          stop: () => {
            started.splice(started.indexOf(id), 1);
          },
        };
      },
      close: () => {},
    });
    const fetched: string[] = [];
    const fetchLogged = async (url: URL) => {
      const path = url.pathname.replace(/^\//, "");
      fetched.push(path);
      if (path === "lsp.js" && held?.at === "download") await held.over;
      const body = ROLE_FILES[path];
      return body === undefined ? new Response("", { status: 404 }) : new Response(body);
    };
    const engine = new Engine({
      manifest: twoWorkers(),
      base,
      launch,
      fetch: fetchLogged,
      missing: () => [],
    });
    return { engine, started, fetched, initialized, opened, initParams, hold, fail, ids, told };
  }
  const run = { output: "run", textDocument: { uri }, trigger: "run" as const };
  /** Until every start that is not held has gone as far as it can. */
  const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

  it("starts the outputs worker alone, and the language server later: joined, initialized once, told the document, state untouched", async () => {
    const { engine, started, fetched, initialized, opened } = rig();
    await engine.activate(["outputs"]);
    expect([started, fetched.sort(), engine.state.kind]).toEqual([
      ["out"],
      ["out.js", "shared.txt"],
      "ready",
    ]);
    const client = new Client(engine.channel);
    await client.request("initialize", { capabilities: {} }).result;
    client.notify("initialized", {});
    client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "toy", version: 1, text: "hello" },
    });
    const states: string[] = [];
    engine.onState((s) => states.push(s.kind));
    const came: unknown[] = [];
    engine.onArriving(() => came.push(engine.arriving));
    await engine.activate(["lsp"]);
    // What comes for it is told beside the state: the shared file is here.
    expect(came).toEqual([{ loaded: 0, total: 20 }, { loaded: 20, total: 20 }, undefined]);
    expect(started.sort()).toEqual(["lsp", "out"]);
    // The shared file was fetched before: only the server's own script comes now.
    expect(fetched.sort()).toEqual(["lsp.js", "out.js", "shared.txt"]);
    expect(states).toEqual([]);
    expect(initialized).toEqual({ out: 1, lsp: 1 });
    expect(opened["lsp"]).toEqual(["hello"]);
    // A client that initialises now is answered from what each worker said: nobody is asked twice.
    const late = new Client(engine.channel);
    await late.request("initialize", { capabilities: {} }).result;
    expect(initialized).toEqual({ out: 1, lsp: 1 });
    // The language server answers; the outputs worker still does.
    await expect(
      late.request("textDocument/hover", {
        textDocument: { uri },
        position: { line: 0, character: 0 },
      }).result,
    ).resolves.toMatchObject({});
    client.notify("textDocument/didChange", {
      textDocument: { uri, version: 2 },
      contentChanges: [{ text: "again" }],
    });
    expect(await engine.produce({ output: "run", textDocument: { uri }, trigger: "run" })).toEqual({
      status: "ok",
      items: [{ kind: "text/plain", data: "again" }],
    });
  });

  it("sends each worker integer ids, unique to it: the peer's requests, a late join, a restart's replay (D133)", async () => {
    const { engine, ids } = rig();
    await engine.activate(["outputs"]);
    await engine.initialize({ capabilities: {} });
    engine.sync(METHOD.didOpen, {
      textDocument: { uri, languageId: "toy", version: 1, text: "x" },
    });
    await engine.produce(run);
    await engine.activate(["lsp"]);
    await engine.call(METHOD.hover, start);
    await engine.restart("again");
    await engine.produce(run);
    await engine.call(METHOD.hover, start);
    expect(ids.map((got) => got.length)).toEqual([2, 2, 2, 2]);
    for (const got of ids) {
      expect(got.every((id) => Number.isSafeInteger(id))).toBe(true);
      expect(new Set(got).size).toBe(got.length);
    }
  });

  it("initializes a worker that starts later with the params its activation names, not the first client's", async () => {
    const { engine, initParams } = rig();
    await engine.activate(["outputs"]);
    const first = new Client(engine.channel);
    await first.request("initialize", { capabilities: {}, marker: "bare" }).result;
    first.notify("initialized", {});
    await engine.activate(["lsp"], {
      initialize: { capabilities: { hover: true }, marker: "session" },
    });
    expect(initParams["lsp"]).toEqual({ capabilities: { hover: true }, marker: "session" });
    expect(initParams["out"]).toEqual({ capabilities: {}, marker: "bare" });
  });

  it("tells a worker no document before its initialize: one that starts later, or again", async () => {
    const { engine, opened, fail, started } = rig();
    const sync = (its: string) =>
      engine.sync(METHOD.didOpen, {
        textDocument: { uri: its, languageId: "toy", version: 1, text: its },
      });
    sync(uri);
    await engine.activate(["outputs"]);
    await engine.activate(["lsp"]);
    fail["lsp"]?.("out of memory");
    await vi.waitFor(() => expect(engine.state.kind).toBe("restarting"));
    await vi.waitFor(() => expect(engine.state.kind).toBe("ready"));
    expect(started.sort()).toEqual(["lsp", "out"]);
    expect(opened).toEqual({ out: [], lsp: [] });
    // The page opens its documents after its own `initialize`, as after a first start.
    await engine.initialize({ capabilities: {} });
    sync(uri);
    await vi.waitFor(() => expect(opened).toEqual({ out: [uri], lsp: [uri] }));
  });

  it("fetches a file both workers list once, when both start together", async () => {
    const { engine, started, fetched } = rig();
    await engine.activate();
    expect(started.sort()).toEqual(["lsp", "out"]);
    expect(fetched.sort()).toEqual(["lsp.js", "out.js", "shared.txt"]);
  });

  it("runs a produce on an engine whose language server started first", async () => {
    const { engine, started } = rig();
    await engine.activate(["lsp"]);
    expect(started).toEqual(["lsp"]);
    const client = new Client(engine.channel);
    await client.request("initialize", { capabilities: {} }).result;
    client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "toy", version: 1, text: "x" },
    });
    // Run starts the outputs worker by itself.
    const result = await engine.produce({ output: "run", textDocument: { uri }, trigger: "run" });
    expect(started.sort()).toEqual(["lsp", "out"]);
    expect(result.items).toEqual([{ kind: "text/plain", data: "x" }]);
  });

  it("starts nothing for a method that admits nothing: a query fails, a reset is none (D133)", async () => {
    const { engine, started } = rig();
    const waits = { code: ErrorCodes.ServerNotInitialized };
    await expect(engine.call(METHOD.hover, start)).rejects.toMatchObject(waits);
    await expect(engine.initialize({})).rejects.toMatchObject(waits);
    expect(await engine.call(METHOD.reset, undefined)).toBeNull();
    engine.tell(METHOD.release, { refs: ["r"] });
    expect(started).toEqual([]);
    // Nor is the language server's worker asked before it started.
    await engine.activate(["outputs"]);
    await engine.initialize({});
    await expect(engine.call(METHOD.hover, start)).rejects.toMatchObject(waits);
    engine.sync(METHOD.didOpen, {
      textDocument: { uri, languageId: "toy", version: 1, text: "x" },
    });
    await engine.activate(["lsp"]);
    const answer = await engine.call(METHOD.hover, start);
    expect(answer.validate(unknown())).toMatchObject({ value: { contents: { value: "hover x" } } });
    expect(await engine.call(METHOD.reset, undefined)).toBeNull();
  });

  it("tells a document's context before the text it goes with, only if it changed, and again to a worker that starts (D179)", async () => {
    const context = (text: string) => ({
      ...{ firstLine: 0, codeStart: 0, afterLength: 0 },
      files: [{ name: "lib/x", text }],
    });
    const change = (version: number) => ({
      textDocument: { uri, version },
      contentChanges: [{ text: `v${version}` }],
    });
    const { engine, told } = rig();
    const hovers = async () =>
      ((await engine.call(METHOD.hover, start)).validate(unknown()) as { value: unknown }).value;
    await engine.activate(["outputs"]);
    await engine.initialize({});
    const document = { uri, languageId: "toy", version: 1, text: "v1" };
    engine.sync(METHOD.didOpen, { textDocument: document }, undefined, context("a"));
    // The language server's worker joins: it is told both.
    await engine.activate(["lsp"]);
    await engine.initialize({});
    engine.sync(METHOD.didChange, change(2), undefined, context("a"));
    await settled();
    expect(told).toEqual([
      ["playground/documentContext", 1],
      ["textDocument/didOpen", 1],
      ["textDocument/didChange", 2],
    ]);
    const refuse = () => {
      throw new Error("refused");
    };
    // A text that is refused changes nothing, its context neither.
    expect(() => engine.sync(METHOD.didChange, change(3), refuse, context("evil"))).toThrow();
    engine.sync(METHOD.didChange, change(3), undefined, context("b"));
    expect(await hovers()).toMatchObject({ contents: { value: "hover v3b" } });
    expect(told.slice(3)).toEqual([
      ["playground/documentContext", 3],
      ["textDocument/didChange", 3],
    ]);
    told.length = 0;
    await engine.restart("again");
    await settled();
    expect(told).toEqual([
      ["playground/documentContext", 3],
      ["textDocument/didOpen", 3],
    ]);
    // A text told without one has none from there on, also one that is opened again.
    const none = async (text: string) =>
      expect([await hovers(), engine.context(uri)?.files]).toMatchObject([
        { contents: { value: `hover ${text}` } },
        [],
      ]);
    engine.sync(METHOD.didChange, change(4));
    await none("v4");
    engine.sync(METHOD.didChange, change(5), undefined, context("c"));
    engine.sync(METHOD.didOpen, { textDocument: { ...document, version: 6, text: "v6" } });
    await none("v6");
    // While a session initializes the workers again, they still take what they took.
    const again = engine.initialize({});
    engine.sync(METHOD.didChange, change(7), undefined, context("d"));
    await again;
    expect(await hovers()).toMatchObject({ contents: { value: "hover v7d" } });

    // Where nothing goes with the text, the text goes alone.
    const old = rig();
    await old.engine.activate();
    await old.engine.initialize({});
    old.engine.sync(METHOD.didOpen, { textDocument: document });
    await settled();
    expect(old.told).toEqual([["textDocument/didOpen", 1]]);
  });

  it("sends each worker a change in the way that its own answer asked for, whatever the page was told", async () => {
    for (const [lsp, out] of [
      [2, 1],
      [{ change: 2 }, undefined],
      [1, 2],
    ] as const) {
      const got: Record<string, unknown[]> = { lsp: [], out: [] };
      const { engine } = spoken(
        (message, say, id) => {
          const textDocumentSync = id === "lsp" ? lsp : out;
          if (message.method === "initialize")
            say({ id: message.id, result: { capabilities: { textDocumentSync } } });
          if (message.method === "textDocument/didChange")
            got[id]?.push(Object(message.params).contentChanges);
        },
        twoWorkers(),
        {
          fetch: async (url) => new Response(ROLE_FILES[url.pathname.slice(1)]),
        },
      );
      await engine.activate(["lsp"]);
      await engine.initialize({});
      // The outputs' worker joins: the page has its answer to `initialize` already.
      await engine.activate(["outputs"]);
      engine.sync(METHOD.didOpen, {
        textDocument: { uri, languageId: "toy", version: 1, text: "bc" },
      });
      const ranged = [{ range: { start: start.position, end: start.position }, text: "a" }];
      const whole = [{ text: "abc" }];
      const change = (version: number, contentChanges: typeof ranged | typeof whole) =>
        engine.sync(METHOD.didChange, { textDocument: { uri, version }, contentChanges });
      change(2, ranged);
      change(3, whole);
      await settled();
      expect(got).toEqual({
        lsp: [lsp === 1 ? whole : ranged, whole],
        out: [out === 2 ? ranged : whole, whole],
      });
    }
  });

  it("keeps a document's text as it tells the workers, once it is admitted (D133)", async () => {
    const { engine } = rig();
    await engine.activate(["outputs"]);
    await engine.initialize({});
    const admitted: (string | undefined)[] = [];
    const admit = (text: string | undefined) => void admitted.push(text);
    const change = (text: string, version: number, id = uri) => ({
      textDocument: { uri: id, version },
      contentChanges: [{ range: { start: start.position, end: start.position }, text }],
    });
    const document = { uri, languageId: "toy", version: 1, text: "b" };
    engine.sync(METHOD.didOpen, { textDocument: document }, admit);
    engine.sync(METHOD.didChange, change("a", 2), admit);
    const refuse = () => {
      throw new Error("refused");
    };
    expect(() => engine.sync(METHOD.didChange, change("evil ", 3), refuse)).toThrow("refused");
    // A change of a text nobody told: what it leaves is not known here.
    engine.sync(METHOD.didChange, change("?", 1, "playground:///p9/main.toy"), admit);
    expect(admitted).toEqual(["b", "ab", undefined]);
    expect(engine.text(uri)).toBe("ab");
    const run = { output: "run", textDocument: { uri }, trigger: "run" as const };
    expect((await engine.produce(run)).items).toEqual([{ kind: "text/plain", data: "ab" }]);
    engine.sync(METHOD.didClose, { textDocument: { uri } });
    expect(engine.text(uri)).toBeUndefined();
  });

  describe("what one run prints in all", () => {
    const { runItems, runLines, runLength } = METHOD.produce.limits;
    const item = (data: string): Item => ({ kind: "text/plain", data });
    const lines = (count: number) => Array.from({ length: count }, () => item("x"));
    /** A run's messages: every one but the last still fits, and the last, an answer or not, does not. */
    const half = "x".repeat(runLength / 2 - 1000);
    const printed = (count: number): Item[] => [
      { kind: "text/x-ansi", data: { stream: "stdout", text: "\n".repeat(count) } },
    ];
    const code: Item = {
      kind: "application/vnd.playground.code+json",
      data: { language: "toy", text: "x\ny" },
    };
    const plain: Item = { kind: "application/vnd.toy.map+json", data: {}, text: "a\nb\n" };
    const cases: [string, Item[][], Item[]][] = [
      ["items, streamed", [lines(runItems - 1), lines(1), lines(1)], []],
      ["items, the answer's too", [lines(runItems)], lines(1)],
      ["lines, streamed", [printed(runLines - 1), [item("\nx")], printed(1)], []],
      ["lines, the answer's too", [printed(1), [item("\n".repeat(runLines - 1))]], printed(1)],
      ["lines of code and of an item's own text", [printed(runLines - 2), [code], [plain]], []],
      ["characters, streamed", [[item(half)], [item(half)], [item("x".repeat(3000))]], []],
      ["characters, the answer's too", [[item(half)], [item(half)]], [item("x".repeat(3000))]],
    ];

    it.each(cases)("is bounded, each run from zero: %s", async (_, streamed, answered) => {
      let whole = true;
      const { engine, log } = spoken((message, say) => {
        if (message.method === "initialize")
          say({ id: message.id, result: { capabilities: {}, serverInfo: { name: "toy" } } });
        if (message.method !== "playground/produce") return;
        const print = (items: Item[]) =>
          say({ method: "playground/items", params: { request: message.id, items } });
        for (const items of whole ? streamed : streamed.slice(0, 2)) print(items);
        // One that prints on never hears the cancel, as a loop does not.
        if (!whole || answered.length > 0)
          say({ id: message.id, result: { status: "ok", items: whole ? answered : [] } });
        else print(lines(1));
      });
      await engine.activate();
      await engine.initialize({});
      const got: Item[] = [];
      const limits = { timeoutMs: 60_000 };
      const ran = engine.produce(run, (items) => void got.push(...items), undefined, limits);
      await expect(ran).rejects.toMatchObject({ code: "output-too-long" });
      // What came before stays, and nothing after it.
      const kept = streamed.slice(0, 2).flat();
      expect(got).toHaveLength(kept.length);
      await vi.waitFor(() => expect(engine.state.kind).toBe("ready"));
      // A worker that prints on is stopped with its frame; one that answered is not.
      expect(log).toEqual(answered.length > 0 ? ["start"] : ["start", "close", "start"]);

      whole = false;
      got.length = 0;
      const again = engine.produce(run, (items) => void got.push(...items), undefined, limits);
      expect(await again).toMatchObject({ status: "ok" });
      expect(got).toHaveLength(kept.length);
    });

    it("ends no other run when its program stops where the library says so (D186)", async () => {
      let end = () => {};
      const ended = new Promise<void>((resolve) => {
        end = resolve;
      });
      const { log, launch } = launcher(() => ({
        name: "toy",
        sideBySide: ["run"],
        produce: {
          run: async ({ document, print }) => {
            if (document.text === "waits") await ended;
            else while (print("stdout", "\n".repeat(50_000))) await settled();
            end();
            return "ok" as const;
          },
        },
      }));
      const engine = new Engine({ manifest: manifest(), base, launch, fetch: fetchFiles });
      await engine.activate();
      await engine.initialize({ capabilities: {} });
      const other = "playground:///p2/main.toy";
      for (const [its, text] of [
        [uri, "prints"],
        [other, "waits"],
      ] as const)
        engine.sync(METHOD.didOpen, {
          textDocument: { uri: its, languageId: "toy", version: 1, text },
        });
      const limits = { timeoutMs: 60_000 };
      const waits = engine.produce(
        { ...run, textDocument: { uri: other } },
        undefined,
        undefined,
        limits,
      );
      await expect(engine.produce(run, undefined, undefined, limits)).rejects.toMatchObject({
        code: "output-too-long",
      });
      expect(await waits).toMatchObject({ status: "ok" });
      expect(log.filter((line) => line.startsWith("start"))).toHaveLength(1);
      engine.close();
    });
  });

  it.each(["download", "ready", "initialize"] as const)(
    "waits for nothing a restart stopped: the language server's start was at its %s",
    async (at) => {
      const { engine, started, fetched, opened, hold } = rig();
      await engine.activate(["outputs"]);
      await engine.initialize({ capabilities: {} });
      engine.sync(METHOD.didOpen, {
        textDocument: { uri, languageId: "toy", version: 1, text: "hello" },
      });
      const release = hold(at);
      const late = engine.activate(["lsp"]);
      const [came, what] = at === "download" ? [fetched, "lsp.js"] : [started, "lsp"];
      await vi.waitFor(() => expect(came).toContain(what));
      await settled();
      // The next server is not held, but its file may still be on its way.
      if (at !== "download") release();
      await engine.restart("an output timed out");
      expect(await engine.produce(run)).toMatchObject({ status: "ok" });
      await engine.activate(["outputs"]);
      release();
      // The server that was starting is there in the end, once, with the open document.
      await late;
      expect(started.sort()).toEqual(["lsp", "out"]);
      expect(opened["lsp"]).toEqual(["hello"]);
      expect(engine.state.kind).toBe("ready");
    },
  );

  it("loses no run to a restart that begins as the run is about to be sent", async () => {
    for (let hops = 0; hops < 16; hops++) {
      const { engine } = rig();
      await engine.activate(["outputs"]);
      await engine.initialize({ capabilities: {} });
      engine.sync(METHOD.didOpen, {
        textDocument: { uri, languageId: "toy", version: 1, text: "hello" },
      });
      const asked = engine.produce(run).then(
        ({ status }) => status,
        (error: PlaygroundError) => error.code,
      );
      for (let hop = 0; hop < hops; hop++) await Promise.resolve();
      await engine.restart("the page asked for it");
      // One that was sent before hears of the restart; any other waits for the new worker.
      expect(await asked).toMatch(/^(ok|engine-restarted)$/);
    }
  });

  it("ends every wait with the reason when it closes while a worker starts", async () => {
    const { engine, started, hold } = rig();
    await engine.activate(["outputs"]);
    const release = hold("ready");
    const late = engine.activate(["lsp"]);
    await settled();
    engine.close();
    await expect(late).rejects.toThrow("the connection closed");
    release();
    await engine.activate();
    hold("ready");
    const restarted = engine.restart("a worker failed");
    const stop = new AbortController();
    const cancelled = engine.produce(run, undefined, stop.signal);
    const waits = engine.produce(run);
    await settled();
    stop.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    engine.close();
    await expect(waits).rejects.toThrow("the connection closed");
    await restarted;
    await settled();
    expect(engine.state.kind).toBe("idle");
    expect(started).toEqual([]);
  });

  it("shares a download with the start that comes after a close, and its state says how far it is", async () => {
    const { engine, fetched, hold } = rig();
    const states: object[] = [];
    engine.onState((state) => states.push(state));
    const release = hold("download");
    const first = engine.activate(["lsp"]);
    // Its own file is held; the shared one came.
    const half = { kind: "loading", loaded: 1000, total: 1020 };
    await vi.waitFor(() => expect(states.at(-1)).toEqual(half));
    engine.close();
    await expect(first).rejects.toThrow("the connection closed");
    states.length = 0;
    const second = engine.activate(["lsp"]);
    await vi.waitFor(() => expect(states).toEqual([half]));
    release();
    await second;
    expect(states.at(-1)).toMatchObject({ kind: "ready" });
    expect(fetched.sort()).toEqual(["lsp.js", "shared.txt"]);
  });

  it("fails a server alone that fails while it joins: no worker restarts", async () => {
    const { engine, started, hold, fail } = rig();
    await engine.activate(["outputs"]);
    await engine.initialize({ capabilities: {} });
    const states: string[] = [];
    engine.onState(({ kind }) => states.push(kind));
    hold("initialize");
    const late = engine.activate(["lsp"]);
    await vi.waitFor(() => expect(started).toContain("lsp"));
    fail["lsp"]?.("out of memory");
    await expect(late).rejects.toThrow("a worker failed: out of memory");
    await settled();
    expect(states).toEqual([]);
    expect(started).toEqual(["out"]);
  });

  it("restarts the workers that ran, no others", async () => {
    const { engine, started } = rig();
    await engine.activate(["outputs"]);
    await engine.restart("test");
    expect(engine.state.kind).toBe("ready");
    expect(started).toEqual(["out"]);
  });
});

describe("a role placed on a remote (D125)", () => {
  const FILES_BY_ROLE: Record<string, string> = { "out.js": "outputs", "lsp.js": "server" };
  const worker = (id: string, serves: ("outputs" | "lsp")[], entry: string) => ({
    id,
    serves,
    variants: [
      {
        runtime: "js" as const,
        entry,
        files: [
          { path: entry, hash: hex(FILES_BY_ROLE[entry] as string), bytes: 4, compressed: 10 },
        ],
        policy: "wasm" as const,
      },
    ],
  });
  /** One worker per role, as a package with a separate language server has; `native` (D99): it has no browser variant. */
  const split = (native = false): Manifest => ({
    ...manifest(),
    workers: [
      worker("out", ["outputs"], "out.js"),
      { ...worker("lsp", ["lsp"], "lsp.js"), ...(native ? { variants: [] } : {}) },
    ],
  });
  const fetchRole = async (url: URL) => {
    const body = FILES_BY_ROLE[url.pathname.replace(/^\//, "")];
    return body === undefined ? new Response("", { status: 404 }) : new Response(body);
  };
  /** Where a document was checked, and what the outputs were set to there. */
  const checked: unknown[] = [];
  const diagnose = (where: string): NonNullable<Server["diagnose"]> => {
    return ({ settings }) => {
      checked.push([where, settings]);
      return [];
    };
  };
  const served = (run = async () => "ok" as const): Launched => {
    const [host, remote] = pair();
    serve(
      { name: "toy", produce: { run }, diagnose: diagnose("away") },
      { post: (m) => remote.send(m), listen: (h) => remote.subscribe((m) => h(m)) },
    );
    return {
      channel: host,
      ready: Promise.resolve(),
      onFailed: () => {},
      refused: [],
      stop: () => {},
    };
  };
  /**
   * The site's remote for the `lsp` role: where each worker started, whether the reader agreed,
   * and a refusal to give. `broken` are the entries that do not start in the browser.
   */
  function rig(
    over: {
      roles?: ("outputs" | "lsp")[] | undefined;
      prefer?: "local" | "remote";
      fails?: Error | undefined;
      /** Each worker on the remote says that it started, or that it did not, once this settles. */
      ready?: Promise<void> | undefined;
      /** A run in the browser does not end. */
      hangs?: boolean;
      /** Nor one on the remote. */
      hangsAway?: boolean;
      broken?: string[];
      native?: boolean;
    } = {},
  ) {
    const run = () => (over.hangs ? new Promise<"ok">(() => {}) : Promise.resolve("ok" as const));
    const here = launcher(
      () => ({ name: "toy", produce: { run }, diagnose: diagnose("here") }),
      over.broken,
    );
    const away: string[] = [];
    const state = { agreed: false };
    /** Ends the worker that started last on the remote, or the last of that name, as a close of its socket does. */
    const drops = new Map<string | undefined, (error: PlaygroundError) => void>();
    const runAway = () =>
      over.hangsAway ? new Promise<"ok">(() => {}) : Promise.resolve("ok" as const);
    const launcherAt: Launcher = {
      start(id) {
        away.push(id);
        if (!over.fails && !over.ready)
          return {
            ...served(runAway),
            onFailed: (heard) => {
              for (const name of [id, undefined])
                drops.set(name, (error) => heard(error.message, error));
            },
          };
        const refused = { ...served(), ready: over.ready ?? Promise.reject(over.fails) };
        refused.ready.catch(() => {});
        return refused;
      },
      close: () => {},
    };
    const engine = new Engine({
      manifest: split(over.native),
      base,
      launch: here.launch,
      fetch: fetchRole,
      missing: () => [],
      remote: {
        name: "run",
        host: "run.example.org",
        prefer: over.prefer ?? "remote",
        roles: "roles" in over ? over.roles : ["lsp"],
        allowed: () => state.agreed,
        launcher: async () => launcherAt,
      },
    });
    const drop = (error: PlaygroundError, id?: string) => drops.get(id)?.(error);
    return { engine, away, state, log: here.log, drop };
  }

  it("starts the browser's role with no socket, and the remote's only once the reader agreed", async () => {
    const { engine, away, state, log } = rig();
    const placed = (...roles: ("outputs" | "lsp")[]) => rig({ roles }).engine.remoteWorkers;
    expect([placed("lsp"), placed("outputs"), placed("outputs", "lsp")]).toEqual([
      ["lsp"],
      ["out"],
      ["out", "lsp"],
    ]);
    await engine.activate(["outputs"]);
    expect(engine.state.kind).toBe("ready");
    expect(log.filter((l) => l.startsWith("start"))).toEqual(["start out out.js out.js"]);
    await expect(engine.activate(["lsp"])).rejects.toMatchObject({ code: "remote-consent" });
    expect(away).toEqual([]);
    expect(engine.state.kind).toBe("ready");
    state.agreed = true;
    await engine.activate(["lsp"]);
    expect(away).toEqual(["lsp"]);
  });

  it("tells no worker on the remote what the outputs are set to (D265)", async () => {
    const { engine, state } = rig();
    state.agreed = true;
    await engine.activate(["outputs"]);
    await engine.initialize({});
    const settings = { run: { args: { n: 1 } } };
    const context = { firstLine: 0, codeStart: 0, afterLength: 0, files: [], settings };
    const change = (version: number) => ({
      textDocument: { uri, version },
      contentChanges: [{ text: `v${version}` }],
    });
    const document = { uri, languageId: "toy", version: 1, text: "v1" };
    checked.length = 0;
    engine.sync(METHOD.didOpen, { textDocument: document }, undefined, context);
    // Neither as it joins, nor at a change.
    await engine.activate(["lsp"]);
    await engine.initialize({});
    const moved = { run: { args: { n: 2 } } };
    engine.sync(METHOD.didChange, change(2), undefined, { ...context, settings: moved });
    await vi.waitFor(() => expect(checked).toHaveLength(4));
    expect(checked).toEqual([
      ["here", settings],
      ["away", undefined],
      ["here", moved],
      ["away", undefined],
    ]);
  });

  it("falls back to the browser for the role whose remote drops, and moves no other role", async () => {
    const refusal = new PlaygroundError(
      "remote-refused",
      "the remote run.example.org is in maintenance",
    );
    const { engine, away, state, log } = rig({ roles: ["lsp"], fails: refusal });
    state.agreed = true;
    await engine.activate(["outputs"]);
    await engine.activate(["lsp"]);
    expect(away).toEqual(["lsp"]);
    expect(engine.remoteWorkers).toEqual([]);
    expect(engine.state).toMatchObject({ kind: "ready" });
    expect(log.filter((l) => l.startsWith("start"))).toEqual([
      "start out out.js out.js",
      "start lsp lsp.js lsp.js",
    ]);
  });

  it("falls back for the outputs role alone, says why, and asks the remote for no other role", async () => {
    const refusal = new PlaygroundError("remote-refused", "full");
    const { engine, away, state } = rig({ roles: ["outputs"], fails: refusal });
    state.agreed = true;
    await engine.activate(["outputs"]);
    expect(engine.remoteWorkers).toEqual([]);
    expect(engine.state).toEqual({
      kind: "ready",
      variant: 0,
      fallbackInfo: { kind: "refused", error: refusal },
    });
    // The language server hears every key: the site keeps it here (D125).
    await engine.activate(["lsp"]);
    expect(away).toEqual(["out"]);
  });

  it("runs what it can here when the remote refuses a start, and fails the rest alone", async () => {
    const refusal = new PlaygroundError("remote-refused", "full");
    const over: Parameters<typeof rig>[0] = { roles: undefined, native: true, fails: refusal };
    const started = (log: string[]) => log.filter((l) => l.startsWith("start"));
    // Run's worker alone: the language server has no variant, and is not asked about.
    const run = rig(over);
    run.state.agreed = true;
    await run.engine.activate(["outputs"]);
    expect(started(run.log)).toEqual(["start out out.js out.js"]);
    expect(run.engine.remoteWorkers).toEqual(["lsp"]);
    // Both in one start, as a press that agrees makes: Run's worker runs, the server's start fails.
    const both = rig(over);
    both.state.agreed = true;
    await expect(both.engine.activate(["outputs", "lsp"])).rejects.toBe(refusal);
    expect(both.engine.state).toMatchObject({ kind: "ready", fallbackInfo: { error: refusal } });
    expect(both.engine.failure).toBe(refusal);
    expect(started(both.log)).toEqual(["start out out.js out.js"]);
    // The server is asked of the remote again, and only it.
    over.fails = undefined;
    await both.engine.activate(["outputs", "lsp"]);
    expect(both.away).toEqual(["out", "lsp", "lsp"]);
    expect(both.engine.failure).toBeUndefined();
    // Nothing of the engine runs: it failed.
    const alone = rig({ ...over, fails: refusal });
    alone.state.agreed = true;
    await expect(alone.engine.activate(["lsp"])).rejects.toBe(refusal);
    expect(alone.engine.state.kind).toBe("failed");
    // Run's worker starts later: the engine is ready, and the server is refused still.
    await alone.engine.activate(["outputs"]);
    expect(alone.engine.state.kind).toBe("ready");
    expect(alone.engine.failure).toBe(refusal);
  });

  it("runs what it can here when the remote refuses a restart, and asks for the rest again", async () => {
    const refusal = new PlaygroundError("remote-refused", "full");
    const over: Parameters<typeof rig>[0] = { prefer: "local", roles: undefined, native: true };
    const { engine, state, away, log } = rig(over);
    state.agreed = true;
    await engine.activate(["outputs", "lsp"]);
    const textDocument = { uri: "playground:///a/main.toy" };
    const page = new Client(engine.channel);
    await page.request("initialize", { capabilities: {} }).result;
    page.notify("textDocument/didOpen", {
      textDocument: { ...textDocument, version: 1, text: "" },
    });
    over.fails = refusal;
    await engine.restart("a worker failed");
    expect(engine.state).toEqual({ kind: "ready", variant: 0 });
    expect(engine.failure).toBe(refusal);
    // Run's worker starts once for the restart, not once more after the refusal (D147).
    const outs = log.filter((l) => l.startsWith("start out") || l === "stop out");
    expect(outs).toEqual(["start out out.js out.js", "stop out", "start out out.js out.js"]);
    const ran = await engine.produce({ output: "run", textDocument, trigger: "run" });
    expect(ran).toMatchObject({ status: "ok" });
    expect(away).toEqual(["lsp", "lsp"]);
    // An activation of its role asks the remote again, and so does a restart.
    await expect(engine.activate(["lsp"])).rejects.toBe(refusal);
    expect(engine.state.kind).toBe("ready");
    over.fails = undefined;
    await engine.restart("a worker failed");
    expect(engine.state.kind).toBe("ready");
    expect(away).toEqual(["lsp", "lsp", "lsp", "lsp"]);
    expect(engine.failure).toBeUndefined();
  });

  it("brings a worker here for good when the remote refuses a restart, and says so as a start does", async () => {
    const refusal = new PlaygroundError("remote-refused", "full");
    const over: Parameters<typeof rig>[0] = { roles: undefined };
    const { engine, state, away, log } = rig(over);
    const started = () => log.filter((l) => l.startsWith("start"));
    state.agreed = true;
    await engine.activate();
    expect(started()).toEqual([]);
    over.fails = refusal;
    const kinds: string[] = [];
    engine.onState((s) => void (kinds.at(-1) === s.kind || kinds.push(s.kind)));
    await engine.restart("a worker failed");
    // Their files were never here: the state says that they load.
    expect(kinds).toEqual(["restarting", "loading", "starting", "ready"]);
    expect(engine.state).toMatchObject({
      kind: "ready",
      fallbackInfo: { kind: "refused", error: refusal },
    });
    expect(started()).toEqual(["start out out.js out.js", "start lsp lsp.js lsp.js"]);
    expect(engine.remoteWorkers).toEqual([]);
    expect(engine.failure).toBeUndefined();
    // The remote has room again, and no restart moves them back.
    over.fails = undefined;
    await engine.restart("a worker failed");
    expect(engine.state.kind).toBe("ready");
    expect(away).toEqual(["out", "lsp", "out", "lsp"]);
  });

  it("starts nothing on the remote at a restart that the start did not, nor without the reader's consent", async () => {
    const { engine, state, away } = rig({ prefer: "local", roles: undefined, native: true });
    state.agreed = true;
    await engine.activate(["outputs"]);
    await engine.restart("a worker failed");
    expect(engine.state.kind).toBe("ready");
    expect(away).toEqual([]);
    await engine.activate(["lsp"]);
    expect(away).toEqual(["lsp"]);
    state.agreed = false;
    await engine.restart("a worker failed");
    expect(engine.state.kind).toBe("failed");
    expect(engine.failure).toMatchObject({ code: "remote-consent" });
    expect(away).toEqual(["lsp"]);
  });

  describe("a remote that took a worker away for now (D226)", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());
    const closed = (closeCode: number, retrySeconds?: number, word?: string) =>
      Object.assign(new PlaygroundError("remote-refused", `closed ${closeCode}`), {
        closeCode,
        retrySeconds,
        word,
      });
    /** The last of the wait: what the remote said, and all that the lot may add. */
    const wait = (seconds: number) =>
      vi.advanceTimersByTimeAsync((seconds + Math.max(5, seconds / 2)) * 1000);
    /** An engine whose workers `roles` run, its language server on the remote alone. */
    const running = async (roles: ("outputs" | "lsp")[]) => {
      const over: Parameters<typeof rig>[0] = { native: true, prefer: "local" };
      const rigged = rig(over);
      rigged.state.agreed = true;
      await rigged.engine.activate(roles);
      return { ...rigged, over };
    };

    it.each([
      ["the engine's only worker", ["lsp"] as const, "failed"],
      ["beside one that runs here", ["outputs", "lsp"] as const, "ready"],
    ])("is asked once more after the seconds it said: %s", async (_, roles, meanwhile) => {
      const { engine, away, over, drop } = await running([...roles]);
      // A deploy: it closes, and the restart that follows asks it at once, as every restart does.
      // That one's refusal names the operator's own time, and what the remote said last holds.
      over.fails = closed(4503, 60);
      drop(closed(4512, 5));
      await vi.advanceTimersByTimeAsync(0);
      expect(engine.state.kind).toBe(meanwhile);
      expect(engine.failure).toMatchObject({ closeCode: 4503 });
      expect(engine.remoteAgain).toBeGreaterThanOrEqual(60);
      expect(engine.remoteAgain).toBeLessThanOrEqual(90);
      await vi.advanceTimersByTimeAsync(59_000);
      expect(away).toEqual(["lsp", "lsp"]);
      // It is back: the engine runs as before, with no press.
      over.fails = undefined;
      await wait(60);
      expect(away).toEqual(["lsp", "lsp", "lsp"]);
      expect(engine.state.kind).toBe("ready");
      expect(engine.failure).toBeUndefined();
      expect(engine.remoteAgain).toBeUndefined();
    });

    it("is asked no more where the restart got the worker back: another machine took it", async () => {
      const { engine, away, drop } = await running(["outputs", "lsp"]);
      drop(closed(4512, 20));
      await vi.advanceTimersByTimeAsync(0);
      expect(away).toEqual(["lsp", "lsp"]);
      expect([engine.state.kind, engine.failure, engine.remoteAgain]).toEqual([
        "ready",
        undefined,
        undefined,
      ]);
      await wait(20);
      expect(away).toHaveLength(2);
    });

    it("is left alone after that, until somebody asks for the worker", async () => {
      const { engine, away, over, drop } = await running(["outputs", "lsp"]);
      over.fails = closed(4503, 20);
      drop(closed(4429));
      await wait(20);
      // The restart, and the page's one attempt.
      expect(away).toEqual(["lsp", "lsp", "lsp"]);
      expect(engine.remoteAgain).toBeUndefined();
      await wait(3_600);
      expect(away).toHaveLength(3);
      // A press is asked at once; that refusal is the reader's to act on, and the page has its one attempt again.
      await expect(engine.activate(["lsp"])).rejects.toBe(over.fails);
      expect(away).toHaveLength(4);
    });

    it("waits for a restart that is under way, and asks for what that left", async () => {
      const { engine, away, over, drop } = await running(["outputs", "lsp"]);
      over.fails = closed(4503, 20);
      drop(closed(4512, 20));
      await vi.advanceTimersByTimeAsync(0);
      // A restart asks the remote, which takes its time to refuse.
      let refuse = (_: Error): void => {};
      over.ready = new Promise<void>((_, reject) => {
        refuse = reject;
      });
      const restarted = engine.restart("the reader stopped a run");
      await wait(20);
      expect(away).toHaveLength(3);
      over.fails = over.ready = undefined;
      refuse(closed(1006));
      await restarted;
      await vi.advanceTimersByTimeAsync(0);
      expect(away).toHaveLength(4);
      expect([engine.state.kind, engine.failure]).toEqual(["ready", undefined]);
    });

    it("keeps its attempt where that restart is refused with a time of its own", async () => {
      const { engine, away, over, drop } = await running(["outputs", "lsp"]);
      over.fails = closed(4503, 20);
      drop(closed(4512, 20));
      await vi.advanceTimersByTimeAsync(0);
      let refuse = (_: Error): void => {};
      over.ready = new Promise<void>((_, reject) => {
        refuse = reject;
      });
      const restarted = engine.restart("the reader stopped a run");
      await wait(20);
      over.fails = over.ready = undefined;
      refuse(closed(4503, 600));
      await restarted;
      // The remote's last word holds, also for an attempt whose time had come.
      await vi.advanceTimersByTimeAsync(599_000);
      expect(away).toHaveLength(3);
      expect(engine.remoteAgain).toBeGreaterThanOrEqual(600);
      await wait(600);
      expect(away).toHaveLength(4);
      expect([engine.state.kind, engine.failure]).toEqual(["ready", undefined]);
    });

    it("is not asked by an attempt that waited for a restart which ended in the pause (D147)", async () => {
      const said = vi.spyOn(console, "error").mockImplementation(() => {});
      const now = { refuses: false, silent: false };
      const asked = { here: 0, away: 0 };
      let drop = (_: PlaygroundError): void => {};
      let crash = (_: string): void => {};
      /** A worker that answers `initialize`, unless it runs here and `silent` says not to. */
      const worker = (away: boolean): Launched => {
        const [host, end] = pair();
        end.subscribe((text) => {
          const { id, method } = JSON.parse(text) as Heard;
          if (method === "initialize" && (away || !now.silent))
            end.send(JSON.stringify({ jsonrpc: "2.0", id, result: { capabilities: {} } }));
        });
        const ready = away && now.refuses ? Promise.reject(closed(4503, 1)) : Promise.resolve();
        ready.catch(() => {});
        const onFailed: Launched["onFailed"] = (heard) => {
          if (away) drop = (error) => heard(error.message, error);
          else crash = heard;
        };
        return { channel: host, ready, refused: [], stop: () => {}, onFailed };
      };
      const start = (away: boolean) => () => {
        asked[away ? "away" : "here"]++;
        return worker(away);
      };
      const engine = new Engine({
        manifest: split(true),
        base,
        fetch: fetchRole,
        missing: () => [],
        launch: async () => ({ start: start(false), close: () => {} }),
        remote: {
          name: "run",
          host: "run.example.org",
          prefer: "local",
          roles: ["lsp"],
          allowed: () => true,
          launcher: async () => ({ start: start(true), close: () => {} }),
        },
      });
      await engine.activate(["outputs", "lsp"]);
      await engine.initialize({ capabilities: {} });
      // The first fault: the remote closes, and refuses the restart. The page's attempt is to come.
      now.refuses = true;
      drop(closed(4512, 1));
      await vi.advanceTimersByTimeAsync(0);
      expect(engine.remoteAgain).toBeDefined();
      // The second: the worker here crashes, and the restart's `initialize` is not answered. The attempt's time comes, and it waits.
      now.silent = true;
      crash("out of memory");
      await wait(1);
      expect(engine.state.kind).toBe("restarting");
      const before = { ...asked };
      // The third pauses the restarts until somebody runs: the attempt that waits is nobody.
      crash("out of memory");
      await wait(1);
      expect([engine.state.kind, asked]).toEqual(["failed", before]);
      said.mockRestore();
    });

    it.each([
      ["a limit ended the session", closed(4507), closed(4507)],
      ["the connection broke", closed(1006), closed(4507)],
      ["it said to wait for hours", closed(4503, 36_000), closed(4507)],
      ["it said so last", closed(4512, 5), closed(4503, 36_000)],
    ])("is not asked again by itself where that may not help: %s", async (_, error, refusal) => {
      const { engine, away, over, drop } = await running(["outputs", "lsp"]);
      over.fails = refusal;
      drop(error);
      await vi.advanceTimersByTimeAsync(0);
      const asked = away.length;
      expect(engine.remoteAgain).toBeUndefined();
      await wait(36_000);
      expect(away).toHaveLength(asked);
    });

    describe("a worker that nobody used (D240)", () => {
      const open = { textDocument: { uri, languageId: "toy", version: 1, text: "a" } };
      const change = (version: number, text: string) => ({
        textDocument: { uri, version },
        contentChanges: [{ text }],
      });

      it("sleeps once the remote ended it as idle, and is no fault, until the reader is back", async () => {
        const said = vi.spyOn(console, "error").mockImplementation(() => {});
        const { engine, away, drop, state } = await running(["outputs", "lsp"]);
        await engine.initialize({ capabilities: {} });
        engine.sync(METHOD.didOpen, open);
        const states: string[] = [];
        engine.onState(({ kind }) => states.push(kind));
        for (let version = 2; version < 8; version++) {
          const before = away.length;
          drop(closed(4507, undefined, "idle"));
          expect(engine.resting()).toBe("asleep");
          await wait(3_600);
          // A question of the editor's own is none of the reader's.
          await expect(
            engine.call(METHOD.hover, {
              textDocument: { uri },
              position: { line: 0, character: 0 },
            }),
          ).rejects.toThrow(/no worker of its role runs/);
          expect(away).toHaveLength(before);
          // The same text again is no change either.
          if (version % 2) engine.wake();
          else engine.sync(METHOD.didChange, change(version, `a${version}`));
          await vi.advanceTimersByTimeAsync(0);
          expect(away).toHaveLength(before + 1);
          expect(engine.resting()).toBeUndefined();
        }
        // The agreement is gone: nothing is sent, and the page says nothing.
        drop(closed(4507, undefined, "idle"));
        state.agreed = false;
        engine.wake();
        await wait(1);
        expect([away.length, states, said.mock.calls]).toEqual([7, [], []]);
        said.mockRestore();
      });

      it("ends a run that waited for it with the remote's own error", async () => {
        const over = { roles: undefined, native: true, hangsAway: true };
        const { engine, state, drop } = rig(over);
        state.agreed = true;
        await engine.activate(["outputs", "lsp"]);
        await engine.initialize({ capabilities: {} });
        engine.sync(METHOD.didOpen, open);
        const ran = engine.produce({ output: "run", textDocument: { uri }, trigger: "run" });
        await vi.advanceTimersByTimeAsync(0);
        const fault = closed(4507, undefined, "idle");
        drop(fault, "out");
        await expect(ran).rejects.toBe(fault);
        expect([engine.state.kind, engine.resting("outputs")]).toEqual(["ready", "asleep"]);
      });

      it("is in use by the reader's run whatever other worker started since", async () => {
        const word = async (server: "before" | "after") => {
          const { engine, state, drop } = rig({ roles: undefined, native: true });
          state.agreed = true;
          await engine.activate(server === "before" ? ["outputs", "lsp"] : ["outputs"]);
          await engine.initialize({ capabilities: {} });
          engine.sync(METHOD.didOpen, open);
          await engine.produce({ output: "run", textDocument: { uri }, trigger: "run" });
          if (server === "after") await engine.activate(["lsp"]);
          const states: string[] = [];
          engine.onState(({ kind }) => states.push(kind));
          drop(closed(4507, undefined, "time"), "out");
          await vi.advanceTimersByTimeAsync(0);
          return [states, engine.resting("outputs")];
        };
        expect(await word("before")).toEqual([["restarting", "ready"], undefined]);
        expect(await word("after")).toEqual([["restarting", "ready"], undefined]);
      });

      it("has the editor's questions wait while it wakes for a reader who is back", async () => {
        const { engine, drop, over } = await running(["outputs", "lsp"]);
        await engine.initialize({ capabilities: {} });
        engine.sync(METHOD.didOpen, open);
        drop(closed(4507, undefined, "idle"));
        let ready = () => {};
        over.ready = new Promise<void>((resolve) => {
          ready = resolve;
        });
        engine.wake();
        const asked = engine
          .call(METHOD.hover, { textDocument: { uri }, position: { line: 0, character: 0 } })
          .then(
            () => "answered",
            ({ code }) => code,
          );
        await vi.advanceTimersByTimeAsync(100);
        ready();
        // This server has no hovers: it says so itself.
        expect(await asked).toBe(ErrorCodes.MethodNotFound);
      });

      it("holds a text back whose check `time` ended", async () => {
        const { engine, drop } = await running(["outputs", "lsp"]);
        await engine.initialize({ capabilities: {} });
        engine.sync(METHOD.didOpen, open);
        drop(closed(4507, undefined, "time"));
        expect([engine.resting("lsp"), engine.stuck(uri)]).toEqual(["asleep", true]);
      });

      it("says that it sleeps again where a start that somebody asked for came to nothing", async () => {
        const { engine, drop, over } = await running(["outputs", "lsp"]);
        const said: (string | undefined)[] = [];
        drop(closed(4507, undefined, "idle"));
        engine.onArriving(() => said.push(engine.resting("lsp")));
        over.fails = new Error("no such thing");
        await expect(engine.activate(["lsp"])).rejects.toThrow();
        expect(said).toEqual(["waking", "asleep"]);
      });

      it("sleeps after `time` unless the reader changed something since it started", async () => {
        const { engine, away, drop } = await running(["outputs", "lsp"]);
        await engine.initialize({ capabilities: {} });
        engine.sync(METHOD.didOpen, open);
        engine.sync(METHOD.didChange, change(2, "b"));
        drop(closed(4507, undefined, "time"));
        await vi.advanceTimersByTimeAsync(0);
        expect(away).toHaveLength(2);
        drop(closed(4507, undefined, "time"));
        await wait(3_600);
        expect([away.length, engine.resting("lsp")]).toEqual([2, "asleep"]);
      });
    });

    it("ends the runs it went away under with its own error, also at the fault that pauses the restarts", async () => {
      const { engine, over, drop } = await running(["outputs", "lsp"]);
      const said = vi.spyOn(console, "error").mockImplementation(() => {});
      await engine.initialize({ capabilities: {} });
      engine.sync(METHOD.didOpen, {
        textDocument: { uri, languageId: "toy", version: 1, text: "" },
      });
      over.hangs = true;
      let gone = closed(4512, 5);
      for (let fault = 1; fault <= FAILURES_BEFORE_PAUSE; fault++) {
        gone = closed(4512, 5);
        const ran = engine.produce({ output: "run", textDocument: { uri }, trigger: "run" });
        const over = expect(ran).rejects.toBe(gone);
        await vi.advanceTimersByTimeAsync(0);
        drop(gone);
        await over;
        await vi.advanceTimersByTimeAsync(0);
      }
      // The error is the remote's, in its words: that the restarts ended is for the console.
      expect([engine.state.kind, engine.failure]).toEqual(["failed", gone]);
      expect(said.mock.calls).toEqual([
        [
          expect.stringMatching(
            /^closed 4512; it failed 3 times .* not restarted until the next run$/,
          ),
        ],
      ]);
      said.mockRestore();
    });

    it("is asked nothing without the reader's agreement, nor for an engine that ended", async () => {
      for (const gone of ["agreement", "engine"]) {
        const { engine, away, over, drop, state } = await running(["outputs", "lsp"]);
        over.fails = closed(4503, 1);
        drop(closed(4512, 1));
        await vi.advanceTimersByTimeAsync(0);
        expect(engine.remoteAgain).toBeDefined();
        if (gone === "engine") engine.close();
        else state.agreed = false;
        // The state is told that nothing comes any more: it said that the page would ask.
        const told: (number | undefined)[] = [];
        engine.onState(() => told.push(engine.remoteAgain));
        await wait(20);
        expect(away).toEqual(["lsp", "lsp"]);
        expect(told).toEqual(gone === "engine" ? [] : [undefined]);
      }
    });
  });

  it("keeps a role the remote does not take in the browser when it does not start there", async () => {
    const { engine, away, state } = rig({ broken: ["out.js"] });
    state.agreed = true;
    for (const _press of [1, 2]) {
      await expect(engine.activate(["outputs"])).rejects.toThrow("no gc here");
      expect(engine.state).toEqual({ kind: "failed", reason: "no gc here" });
      expect(engine.remoteWorkers).toEqual(["lsp"]);
    }
    expect(away).toEqual([]);
  });

  it("offers a remote without roles every worker once the browser starts none, and asks first", async () => {
    const { engine, away, state } = rig({ roles: undefined, prefer: "local", broken: ["out.js"] });
    expect(engine.remoteWorkers).toEqual([]);
    await expect(engine.activate(["outputs"])).rejects.toThrow("no gc here");
    expect(engine.remoteWorkers).toEqual(["out", "lsp"]);
    await expect(engine.activate(["outputs"])).rejects.toMatchObject({ code: "remote-consent" });
    expect(away).toEqual([]);
    state.agreed = true;
    await engine.activate(["outputs"]);
    expect(away).toEqual(["out"]);
  });
});

describe("a run that is stopped, and those behind it (D180)", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const produce = METHOD.produce.name;
  const loop = "playground:///loop/main.toy";
  const params = (uri: string, more: object = {}) => ({
    output: "run",
    textDocument: { uri },
    trigger: "run" as const,
    ...more,
  });
  const text = (data: string): Item => ({ kind: "text/plain", data });
  const stopped = () => new PlaygroundError("cancelled", "the run was stopped");

  /**
   * A worker that takes its messages up one after the other: a run of a document that says `loop`
   * has no end; one that says `loop loudly` prints once more each 100 ms, and `loop at length` too
   * much after 100 ms. Every other says its text.
   */
  async function inTurn(options: Parameters<typeof spoken>[2] = {}) {
    const toy = manifest();
    const outputs = toy.outputs.map((output) => ({ ...output, session: true as const }));
    const texts = new Map<string, string>();
    let busy = false;
    let printing: ReturnType<typeof setInterval> | undefined;
    const rig = spoken(
      (message, say) => {
        const { id, method } = message;
        if (method === "initialize") {
          busy = false;
          clearInterval(printing);
          return say({ id, result: { capabilities: {} } });
        }
        const { textDocument, contentChanges } = Object(message.params) as {
          textDocument: { uri: string; text: string };
          contentChanges: { text: string }[];
        };
        if (method === "textDocument/didOpen") texts.set(textDocument.uri, textDocument.text);
        if (method === "textDocument/didChange")
          texts.set(textDocument.uri, contentChanges[0]?.text ?? "");
        if (busy || (method !== produce && method !== METHOD.action.name)) return;
        const said = texts.get(textDocument.uri) ?? "";
        busy = said.startsWith("loop");
        const length = said === "loop at length" ? METHOD.produce.limits.runItems + 1 : 1;
        const items = Array.from({ length }, () => text(said));
        const print = { method: "playground/items", params: { request: id, items } };
        if (said === "loop loudly") printing = setInterval(() => say(print), 100);
        if (length > 1) printing = setTimeout(() => say(print), 100);
        if (!busy) say({ id, result: { status: "ok", items: [text(said)] } });
      },
      { ...toy, outputs },
      options,
    );
    const { engine } = rig;
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    const open = (its: string, text: string) =>
      engine.sync(METHOD.didOpen, {
        textDocument: { uri: its, languageId: "toy", version: 1, text },
      });
    open(loop, "loop");
    open(uri, "fine");
    /** The runs the workers were sent of a document, as each worker was. */
    const sent = (its: string) =>
      rig.heard.filter(
        (m) => m.method === produce && (m.params as typeof start).textDocument.uri === its,
      );
    return { ...rig, open, sent };
  }
  /** Runs the loop, which the worker then has first. */
  const looping = async (engine: Engine, timeoutMs = 60_000) => {
    const stop = new AbortController();
    const run = engine.call(METHOD.produce, params(loop), { signal: stop.signal, timeoutMs });
    const over = run.then(
      () => "ok",
      (error: Error) => error.name,
    );
    await vi.advanceTimersByTimeAsync(0);
    return { stop: (why: Error = stopped()) => stop.abort(why), over };
  };

  it.each([
    ["Stop", stopped()],
    ["the site's ceiling", new PlaygroundError("timeout", "the run took longer than 500 ms")],
    ["a signal of the page's", new DOMException("", "AbortError")],
  ])(
    "restarts the workers a second after %s, sends again what waited, and counts no fault",
    async (_, why) => {
      const { engine, log, sent } = await inTurn();
      for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
        const { stop, over } = await looping(engine);
        const admit = vi.fn();
        const other = engine.call(METHOD.produce, params(uri, { args: { round } }), {
          timeoutMs: 100,
          admit,
        });
        // It waits its turn: its limit has not begun.
        await vi.advanceTimersByTimeAsync(5000);
        stop(why);
        expect(await over).toBe("AbortError");
        await vi.advanceTimersByTimeAsync(STOP_MS - 1);
        expect(log).toHaveLength(round);
        await vi.advanceTimersByTimeAsync(1);
        expect(await other).toEqual({ status: "ok", items: [text("fine")] });
        const [first, again] = sent(uri).slice(-2);
        expect(again?.params).toEqual(first?.params);
        // Judged again as it is sent.
        expect(admit).toHaveBeenCalledTimes(2);
      }
      // In the same frame, with what it compiled: the loop said nothing.
      expect(new Set(log)).toEqual(new Set(["start"]));
      expect(engine.state.kind).toBe("ready");
      engine.close();
    },
  );

  it.each([
    ["one that somebody asked for", {}, {}, {}, GRACE_MS, "ok"],
    ["one that nobody asked for", { anew: false }, {}, {}, STOP_MS, "ok"],
    ["one that names a session", {}, { session: "main" }, {}, STOP_MS, "engine-restarted"],
    ["one that may reach a network", {}, {}, { network: true }, STOP_MS, "engine-restarted"],
    ["one on a remote", {}, {}, { away: true }, STOP_MS, "ok"],
  ])("restarts the workers for %s, behind a stopped run, once its time is up", async (...row) => {
    const [, asking, more, options, ms, becomes] = row;
    const { engine, log } = await inTurn(options);
    const { stop } = await looping(engine);
    await vi.advanceTimersByTimeAsync(STOP_MS);
    stop();
    const other = engine.call(METHOD.produce, params(uri, more), { anew: true, ...asking });
    const over = other.then(
      ({ status }) => status,
      ({ code }) => code,
    );
    await vi.advanceTimersByTimeAsync(ms - 1);
    expect(log).toEqual(["start"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(log).toEqual(["start", "start"]);
    expect(await over).toBe(becomes);
    engine.close();
  });

  it.each([
    ["reached its limit", "loop", "Timeout"],
    ["printed too much", "loop at length", "PlaygroundError"],
  ])(
    "sends again what waited behind a run that %s, also at the fault that pauses the workers",
    async (_, program, error) => {
      const { engine, log, open, sent } = await inTurn();
      open(loop, program);
      for (let round = 1; round <= FAILURES_BEFORE_PAUSE; round++) {
        const { over } = await looping(engine, 200);
        const other = engine.call(METHOD.produce, params(uri), { timeoutMs: 100 });
        await vi.advanceTimersByTimeAsync(100 + STOP_MS);
        expect(await over).toBe(error);
        expect(await other).toEqual({ status: "ok", items: [text("fine")] });
        expect(sent(uri)).toHaveLength(2 * round);
      }
      // In the same frame, as the loop said nothing past its end.
      expect(log.slice(0, 2)).toEqual(["start", "start"]);
      expect(log.filter((line) => line === "start")).toHaveLength(FAILURES_BEFORE_PAUSE + 1);
      engine.close();
    },
  );

  it("sends again what waited behind a stopped run that prints on, in a new frame", async () => {
    const { engine, log, open } = await inTurn();
    open(loop, "loop loudly");
    const { stop } = await looping(engine);
    const other = engine.call(METHOD.produce, params(uri), {});
    await vi.advanceTimersByTimeAsync(500);
    // The same text told again, as when a language server joins (D178), is no change.
    engine.sync(METHOD.didChange, {
      textDocument: { uri, version: 2 },
      contentChanges: [{ text: "fine" }],
    });
    stop();
    await vi.advanceTimersByTimeAsync(STOP_MS);
    expect(await other).toMatchObject({ status: "ok" });
    expect(log).toEqual(["start", "close", "start"]);
    engine.close();
  });

  it("sends again what waited behind a stopped run whose worker the frame ends for what it sends", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { engine, sent, fail } = await inTurn();
    for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
      const { stop } = await looping(engine);
      stop();
      const other = engine.call(METHOD.produce, params(uri), {});
      await vi.advanceTimersByTimeAsync(0);
      const much = "it sent more than 1000 messages in a second";
      fail(much, new PlaygroundError("output-too-long", much));
      await vi.advanceTimersByTimeAsync(0);
      expect(await other).toEqual({ status: "ok", items: [text("fine")] });
      expect(sent(uri)).toHaveLength(2 * round);
    }
    // Who stops a run is no reason to pause the workers.
    expect(engine.state.kind).toBe("ready");
    engine.close();
  });

  it("ends a stopped run beside one that waits in silence, since the library says that each began", async () => {
    // Every program waits for ever and says nothing, not even that it was cancelled.
    const { log, launch } = launcher(() => ({
      name: "toy",
      sideBySide: ["run"],
      produce: { run: () => new Promise<never>(() => {}) },
    }));
    const engine = new Engine({ manifest: manifest(), base, launch, fetch: fetchFiles });
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    for (const its of [uri, loop])
      engine.sync(METHOD.didOpen, {
        textDocument: { uri: its, languageId: "toy", version: 1, text: "" },
      });
    const waits = engine.call(METHOD.produce, params(uri), { timeoutMs: 60_000 });
    const over = expect(waits).rejects.toMatchObject({ code: "engine-restarted" });
    const { stop } = await looping(engine);
    stop();
    const starts = () => log.filter((line) => line.startsWith("start"));
    await vi.advanceTimersByTimeAsync(STOP_MS - 1);
    expect(starts()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await over;
    expect(starts()).toHaveLength(2);
    engine.close();
  });

  it.each([false, true])(
    "ends a run that crashes with the worker's words, also while an earlier question waits: %s (D233)",
    async (waits) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      let crash: (message: string) => void = () => {};
      const { log, launch } = launcher(() => ({
        name: "toy",
        diagnose: () => [],
        hover: () => new Promise<never>(() => {}),
        produce: {
          run: () => {
            crash("RuntimeError: program");
            return new Promise<never>(() => {});
          },
        },
      }));
      const starts = async (...given: Parameters<typeof launch>) => {
        const it = await launch(...given);
        const start: Launcher["start"] = (...its) => {
          const launched = it.start(...its);
          const onFailed: Launched["onFailed"] = (handler) => {
            // In a task of its own, after what the run said.
            crash = (message) => void setTimeout(() => handler(message));
          };
          return { ...launched, onFailed };
        };
        return { ...it, start };
      };
      const engine = new Engine({ manifest: manifest(), base, launch: starts, fetch: fetchFiles });
      await engine.activate();
      await engine.initialize({ capabilities: {} });
      for (const its of [uri, loop])
        engine.sync(METHOD.didOpen, {
          textDocument: { uri: its, languageId: "toy", version: 1, text: "" },
        });
      await vi.advanceTimersByTimeAsync(10);
      if (waits)
        void engine.call(METHOD.hover, { ...start, textDocument: { uri } }).catch(() => {});
      const failed = expect(engine.call(METHOD.produce, params(loop), {})).rejects.toMatchObject({
        code: "worker-failed",
        message: "a worker failed: RuntimeError: program",
      });
      await vi.advanceTimersByTimeAsync(10);
      await failed;
      expect([engine.stuck(uri), engine.stuck(loop)]).toEqual([false, false]);
      expect(log.filter((line) => line.startsWith("start"))).toHaveLength(2);
      engine.close();
    },
  );

  it("stops a worker that sends too much that belongs to no run, and says so to the run and the console (D240)", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const rig = spoken((message, say) => {
      if (message.method === "initialize") say({ id: message.id, result: { capabilities: {} } });
      const long = { method: "x/none", params: "x".repeat(12 * 1024 * 1024) };
      if (message.method === "playground/produce") for (let i = 0; i < 4; i++) say(long);
    });
    const { engine, log } = rig;
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    const run = engine.produce({ output: "run", textDocument: { uri }, trigger: "run" });
    await expect(run).rejects.toMatchObject({ code: "output-too-long" });
    await vi.waitFor(() => expect(engine.state.kind).toBe("ready"));
    expect(log).toEqual(["start", "start"]);
    expect(error.mock.calls.flat().map(String)).toEqual([
      expect.stringMatching(/^paidia: Toy: its worker server was stopped: it sent more than/),
    ]);
    error.mockRestore();
  });

  it("ends a run whose answer is longer than a message may be, at once and in the same worker (D240)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { engine, log } = spoken((message, say) => {
      if (message.method === "initialize") say({ id: message.id, result: { capabilities: {} } });
      const items = [{ kind: "text/plain", data: "x".repeat(17 * 1024 * 1024) }];
      if (message.method === "playground/produce")
        say({ id: message.id, result: { status: "ok", items } });
    });
    vi.useFakeTimers();
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    for (let i = 0; i < 4; i++) {
      const run = engine.produce({ output: "run", textDocument: { uri }, trigger: "run" });
      await expect(run).rejects.toMatchObject({ code: "output-too-long" });
      await vi.advanceTimersByTimeAsync(0);
    }
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    expect([engine.state.kind, log]).toEqual(["ready", ["start"]]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it.each(["loops", "waits, and answers all but a run, which has its turn after that one"])(
    "restarts a worker whose program goes on after a message that is too long, and the next run pays nothing for it: it %s (D240)",
    async (way) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.useFakeTimers();
      let runs = 0;
      let loops = false;
      const { engine, log } = spoken((message, say) => {
        const { id, method } = message;
        if (method === "initialize") {
          loops = false;
          return say({ id, result: { capabilities: {} } });
        }
        if (loops && way !== "loops" && id !== undefined && method !== "playground/produce")
          return say({ id, error: { code: -32601, message: "" } });
        if (loops || method !== "playground/produce") return;
        if (++runs > 1) return say({ id, result: { status: "ok", items: [] } });
        loops = true;
        say({ method: "x/none", params: "x".repeat(17 * 1024 * 1024) });
      });
      await engine.activate();
      await engine.initialize({ capabilities: {} });
      const produce = () =>
        engine.produce({ output: "run", textDocument: { uri }, trigger: "run" }).then(
          ({ status }) => status,
          ({ code }) => code,
        );
      const began = performance.now();
      // The reader hears at once; the worker has its second, as after any other output that is too long.
      expect(await produce()).toBe("output-too-long");
      expect(performance.now() - began).toBe(0);
      const next = produce();
      await vi.advanceTimersByTimeAsync(900);
      expect(log).toEqual(["start"]);
      await vi.advanceTimersByTimeAsync(200);
      expect(await next).toBe("ok");
      expect([engine.state.kind, log]).toEqual(["ready", ["start", "start"]]);
      vi.useRealTimers();
      warn.mockRestore();
    },
  );

  it("watches a request that is no run on, after a message that is too long: 60 s, as at its limit (D240)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers();
    const { engine, log } = spoken(({ id, method }, say) => {
      if (method === "initialize") say({ id, result: { capabilities: {} } });
      if (method === "textDocument/hover")
        say({ method: "x/none", params: "x".repeat(17 * 1024 * 1024) });
    });
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    await expect(engine.call(METHOD.hover, start)).rejects.toThrow(/is longer than/);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(log).toEqual(["start"]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(log).toEqual(["start", "start"]);
    vi.useRealTimers();
    warn.mockRestore();
    error.mockRestore();
  });

  it("sends nothing again after a crash at a run", async () => {
    const { engine, sent, say, fail } = await inTurn();
    // The texts were checked: the worker is at the run.
    for (const checked of [loop, uri])
      say({
        method: "textDocument/publishDiagnostics",
        params: { uri: checked, version: 1, diagnostics: [] },
      });
    const { over } = await looping(engine);
    const other = engine.call(METHOD.produce, params(uri), {});
    // What the worker said, as a worker's words: nothing of the kernel's beside it (D226).
    const failed = expect(other).rejects.toMatchObject({
      code: "worker-failed",
      message: "a worker failed: out of memory",
    });
    await vi.advanceTimersByTimeAsync(100);
    fail("out of memory");
    await vi.advanceTimersByTimeAsync(STOP_MS);
    await failed;
    expect(await over).not.toBe("ok");
    expect(sent(uri)).toHaveLength(1);
    engine.close();
  });

  it.each([
    ["one the worker took up", {}],
    ["one behind which the worker answered another", {}],
    ["one that names a session", { session: "main" }],
    ["one whose document changed since", {}],
    ["one with a file beside its text that changed", {}],
    ["an item's action", { item: "i", action: "a" }],
    ["one whose program may reach a network", {}],
  ])("sends nothing again of %s", async (what, more) => {
    const network = what === "one whose program may reach a network";
    const { engine, open, say, heard } = await inTurn({ network });
    const { stop } = await looping(engine);
    const row = "action" in more ? METHOD.action : METHOD.produce;
    const sent = () =>
      heard.filter((m) => m.method === row.name).slice(row === METHOD.action ? 0 : 1);
    const other = engine.call<unknown, unknown>(row as Method, params(uri, more), {
      timeoutMs: 60_000,
    });
    const over = expect(other).rejects.toMatchObject({ code: "engine-restarted", output: "run" });
    await vi.advanceTimersByTimeAsync(100);
    // A worker that yields may take a run up while the one before it goes on.
    if (what === "one the worker took up")
      say({
        method: "playground/items",
        params: { request: sent()[0]?.id, items: [text("begun")] },
      });
    if (what === "one behind which the worker answered another") {
      const last = engine.call(METHOD.produce, params(uri, { args: { last: true } }), {});
      await vi.advanceTimersByTimeAsync(0);
      say({ id: sent().pop()?.id, result: { status: "ok", items: [text("done")] } });
      expect(await last).toMatchObject({ status: "ok" });
    }
    if (what === "one whose document changed since") open(uri, "other");
    // The page tells the same text again with it (D179).
    if (what === "one with a file beside its text that changed")
      engine.sync(
        METHOD.didChange,
        { textDocument: { uri, version: 2 }, contentChanges: [{ text: "fine" }] },
        undefined,
        { firstLine: 0, codeStart: 0, afterLength: 0, files: [{ name: "lib/x", text: "new" }] },
      );
    stop();
    await vi.advanceTimersByTimeAsync(STOP_MS);
    await over;
    const last = what === "one behind which the worker answered another" ? 1 : 0;
    expect(sent()).toHaveLength(1 + last);
    expect(engine.state.kind).toBe("ready");
    engine.close();
  });
});

describe("a text its language does not come out of (D208)", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const slow = "playground:///slow/main.toy";

  /**
   * Workers that take their messages up one after the other. The one that checks computes a text for
   * as many ms as it says (`endless`: for ever; `crash …`: it dies of it), then gives its diagnostics. A
   * run says the text; that of `loop` has no end, nor has a question, and that of `dies` ends the worker. `apart`: the outputs have a worker of their own, which
   * checks nothing. `early`: each asks for an edit before it is initialized. `late`: it checks a text 250 ms after
   * the last edit (`diagnoseAfter`), and answers a question at once.
   */
  async function checking(apart = false, early = false, late = false) {
    const one = manifest();
    const [server] = one.workers as [Manifest["workers"][number]];
    const out = { ...server, id: "out", serves: ["outputs" as const] };
    const workers = apart ? [out, { ...server, serves: ["lsp" as const] }] : [server];
    /** The documents each worker was told of since the last look, and how. */
    let told: string[] = [];
    interface Its {
      texts: Map<string, string>;
      queue: Heard[];
      busy: boolean;
    }
    const its = new Map<string, Its>();
    const next = (id: string, mine: Its, say: (message: object) => void): void => {
      const message = mine.busy ? undefined : mine.queue.shift();
      if (!message) return;
      const { textDocument, contentChanges } = Object(message.params) as {
        textDocument: { uri: string; version: number; text: string };
        contentChanges: { text: string }[];
      };
      const answer = (items: Item[]) => say({ id: message.id, result: { status: "ok", items } });
      if (message.method?.startsWith("textDocument/did")) {
        const said = textDocument.text ?? contentChanges[0]?.text;
        mine.texts.set(textDocument.uri, said);
        const done = () => {
          mine.busy = false;
          const { uri, version } = textDocument;
          const params = { uri, version, diagnostics: [] };
          say({ method: "textDocument/publishDiagnostics", params });
          next(id, mine, say);
        };
        const check = () => {
          const ms = said === "endless" || said.startsWith("crash") ? Infinity : Number(said) || 0;
          if (said.startsWith("crash")) rig.fail("RuntimeError: unreachable");
          mine.busy = ms > 0;
          if (ms === 0) done();
          else if (ms < Infinity) setTimeout(done, ms);
        };
        const { uri } = textDocument;
        const pause = () => {
          if (its.get(id) === mine && !mine.busy && mine.texts.get(uri) === said) check();
        };
        if (id !== "out") late ? setTimeout(pause, 250) : check();
      } else if (message.method === METHOD.produce.name) {
        const data = mine.texts.get(textDocument.uri) ?? "unknown";
        mine.busy = data === "loop" || data === "dies";
        if (mine.busy)
          say({ method: METHOD.items.name, params: { request: message.id, items: [] } });
        if (data === "dies") rig.fail("RuntimeError: unreachable");
        if (!mine.busy) answer([{ kind: "text/plain", data }]);
      } else if (message.method === METHOD.hover.name) {
        mine.busy = !late;
        if (late) say({ id: message.id, result: null });
      }
      next(id, mine, say);
    };
    const rig = spoken(
      (message, say, id) => {
        const { method } = message;
        if (method === "initialize") {
          its.set(id, { texts: new Map(), queue: [], busy: false });
          if (early)
            say({ id: 1, method: "workspace/applyEdit", params: { edit: { changes: {} } } });
          return say({ id: message.id, result: { capabilities: {} } });
        }
        if (method?.startsWith("textDocument/did")) {
          const { uri } = (message.params as typeof start).textDocument;
          told.push(`${id} ${method.slice(16)} ${uri === slow ? "slow" : "other"}`);
        }
        const mine = its.get(id) as Its;
        mine.queue.push(message);
        next(id, mine, say);
      },
      { ...one, workers, outputs: one.outputs.map((o) => ({ ...o, session: true as const })) },
    );
    const { engine } = rig;
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    const open = (uri: string, text: string) =>
      engine.sync(METHOD.didOpen, {
        textDocument: { uri, languageId: "toy", version: 1, text },
      });
    const change = (uri: string, version: number, text: string) =>
      engine.sync(METHOD.didChange, {
        textDocument: { uri, version },
        contentChanges: [{ text }],
      });
    /** What a run of the document says, or how it ended. */
    const run = (uri: string, more: Partial<Asking> = {}) =>
      engine
        .call(
          METHOD.produce,
          { output: "run", textDocument: { uri }, trigger: "run" },
          { timeoutMs: 100, ...more },
        )
        .then(
          ({ items }) => items?.[0]?.data,
          (error: Error) => error.name,
        );
    const hover = (uri: string) =>
      engine.call(METHOD.hover, { ...start, textDocument: { uri } }).then(
        () => "answered",
        (error: { code: number }) => error.code,
      );
    const news = async () => {
      await vi.advanceTimersByTimeAsync(0);
      const last = told;
      told = [];
      return last;
    };
    return { ...rig, open, change, run, hover, news };
  }

  it("is kept from the next worker, which serves the others at once, until it changes", async () => {
    const { engine, log, open, change, run, hover, news } = await checking();
    open(uri, "fine");
    open(slow, "fine");
    await vi.advanceTimersByTimeAsync(0);
    for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
      change(slow, 2 * round, "endless");
      const other = run(uri);
      // Its limit was over long before, but the worker did not come to it.
      await vi.advanceTimersByTimeAsync(CHECK_MS);
      expect(log).toHaveLength(round);
      await news();
      await vi.advanceTimersByTimeAsync(GRACE_MS);
      expect(await other).toBe("fine");
      expect(log).toHaveLength(round + 1);
      expect([engine.stuck(slow), engine.stuck(uri)]).toEqual([true, false]);
      expect(await run(uri)).toBe("fine");
      expect(await hover(slow)).toBe(ErrorCodes.ContentModified);
      // The same text told again is no change.
      change(slow, 2 * round, "endless");
      expect(await news()).toEqual(["server Open other"]);

      const read = vi.fn();
      const off = engine.onArriving(read);
      change(slow, 2 * round + 1, "changed");
      expect(engine.stuck(slow)).toBe(false);
      const own = run(slow);
      await vi.advanceTimersByTimeAsync(0);
      off();
      expect(read).toHaveBeenCalled();
      expect(await own).toBe("changed");
      expect(await news()).toEqual(["server Open slow"]);
    }
    // No fault of the workers: it does not happen again by itself (D147).
    expect(engine.state.kind).toBe("ready");
    engine.close();
  });

  it("is told as it is now if it changed meanwhile, and a run that waited behind it is sent again", async () => {
    const { engine, log, open, change, run } = await checking();
    open(uri, "fine");
    open(slow, "fine");
    await vi.advanceTimersByTimeAsync(0);
    for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
      change(slow, 2 * round, "endless");
      const other = run(uri);
      change(slow, 2 * round + 1, "typed on");
      await vi.advanceTimersByTimeAsync(CHECK_MS + GRACE_MS);
      expect(await other).toBe("fine");
      expect(log).toHaveLength(round + 1);
      expect(engine.stuck(slow)).toBe(false);
      expect(await run(slow)).toBe("typed on");
    }
    expect(engine.state.kind).toBe("ready");
    engine.close();
  });

  it("is no fault of a run that was asked for once it changed: that is sent again, unless its own program hangs", async () => {
    const { engine, log, open, change, run } = await checking();
    open(slow, "fine");
    await vi.advanceTimersByTimeAsync(0);
    for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
      change(slow, 2 * round, "endless");
      await vi.advanceTimersByTimeAsync(3000);
      change(slow, 2 * round + 1, "mended");
      const own = run(slow);
      await vi.advanceTimersByTimeAsync(CHECK_MS + GRACE_MS);
      expect(await own).toBe("mended");
      expect(log).toHaveLength(round + 1);
    }
    expect(engine.state.kind).toBe("ready");
    // The mended text runs for ever: sent again it is under way, so it ends at its limit and counts.
    change(slow, 20, "endless");
    change(slow, 21, "loop");
    for (let fault = 1; fault <= FAILURES_BEFORE_PAUSE; fault++) {
      expect(engine.state.kind).toBe("ready");
      const loop = run(slow);
      await vi.advanceTimersByTimeAsync((fault === 1 ? CHECK_MS : 0) + 100 + 2 * GRACE_MS);
      expect(await loop).toBe("Timeout");
    }
    expect(engine.state.kind).toBe("failed");
    engine.close();
  });

  it("is the old one too where the check began after a pause in which the worker answered a question", async () => {
    const { engine, log, open, change, run, hover } = await checking(false, false, true);
    open(slow, "fine");
    open(uri, "fine");
    await vi.advanceTimersByTimeAsync(1000);
    for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
      change(slow, 2 * round, "endless");
      expect(await hover(slow)).toBe("answered");
      await vi.advanceTimersByTimeAsync(3000);
      change(slow, 2 * round + 1, "mended");
      // Its own run, or first that of another playground: the mended text is not held back.
      const runs = round % 2 ? [run(slow)] : [run(uri), run(slow)];
      await vi.advanceTimersByTimeAsync(CHECK_MS + GRACE_MS);
      expect(await Promise.all(runs)).toEqual(round % 2 ? ["mended"] : ["fine", "mended"]);
      expect([engine.stuck(slow), engine.state.kind]).toEqual([false, "ready"]);
      expect(log).toHaveLength(round + 1);
      await vi.advanceTimersByTimeAsync(1000);
    }
    engine.close();
  });

  it("is found at the second crash where an older one was left: the first may have been that one's", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { engine, log, open, change, hover } = await checking(false, false, true);
    open(slow, "fine");
    await vi.advanceTimersByTimeAsync(1000);
    for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
      change(slow, 2 * round, "typed");
      expect(await hover(slow)).toBe("answered");
      change(slow, 2 * round + 1, `crash ${round}`);
      await vi.advanceTimersByTimeAsync(2000);
      expect([engine.stuck(slow), engine.state.kind]).toEqual([true, "ready"]);
      expect(log).toHaveLength(2 * round + 1);
    }
    engine.close();
  });

  it("is none of the document that is opened again under the same name", async () => {
    const { engine, log, open, run } = await checking();
    open(slow, "endless");
    await vi.advanceTimersByTimeAsync(3000);
    engine.sync(METHOD.didClose, { textDocument: { uri: slow } });
    open(slow, "mended");
    const own = run(slow);
    await vi.advanceTimersByTimeAsync(CHECK_MS + GRACE_MS);
    expect([await own, engine.stuck(slow)]).toEqual(["mended", false]);
    expect(log).toHaveLength(2);
    engine.close();
  });

  it("is not what a run waited behind once the worker checked the new text: that run is not sent again", async () => {
    // Its question about the old text has no end, and it says nothing of a run.
    const { engine, heard } = spoken(({ id, method, params }, say) => {
      if (method === "initialize") say({ id, result: { capabilities: {} } });
      if (!method?.startsWith("textDocument/did")) return;
      const { uri, version } = (params as { textDocument: { uri: string; version: number } })
        .textDocument;
      say({
        method: "textDocument/publishDiagnostics",
        params: { uri, version, diagnostics: [] },
      });
    });
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    engine.sync(METHOD.didOpen, {
      textDocument: { uri, languageId: "toy", version: 1, text: "old" },
    });
    engine.call(METHOD.hover, start).catch(() => {});
    engine.sync(METHOD.didChange, {
      textDocument: { uri, version: 2 },
      contentChanges: [{ text: "new" }],
    });
    const over = expect(
      engine.call(
        METHOD.produce,
        { output: "run", textDocument: { uri }, trigger: "run" },
        { timeoutMs: CHECK_MS },
      ),
    ).rejects.toThrow(Timeout);
    await vi.advanceTimersByTimeAsync(2 * CHECK_MS);
    await over;
    expect(heard.filter(({ method }) => method === METHOD.produce.name)).toHaveLength(1);
    engine.close();
  });

  it("is given once more for a run that somebody asks for, and none that follows the code", async () => {
    const { engine, open, run, news } = await checking();
    open(slow, "endless");
    open(uri, "fine");
    const own = run(slow, { timeoutMs: CHECK_MS });
    await vi.advanceTimersByTimeAsync(CHECK_MS + GRACE_MS);
    expect(await own).toBe("Timeout");
    expect(engine.stuck(slow)).toBe(true);
    await news();
    expect(await run(slow)).toBe("Timeout");
    expect(await news()).toEqual([]);

    const again = run(slow, { anew: true });
    const other = run(uri);
    await vi.advanceTimersByTimeAsync(0);
    expect(await news()).toEqual(["server Open slow"]);
    expect(engine.stuck(slow)).toBe(false);
    // It is known now: the run's own limit is enough.
    await vi.advanceTimersByTimeAsync(100 + GRACE_MS);
    expect([await again, await other]).toEqual(["Timeout", "fine"]);
    expect(engine.stuck(slow)).toBe(true);
    expect(await news()).toEqual(["server Open other"]);
    engine.close();
  });

  it("is none that a slow machine takes its time for, that a stopped run waited behind, or whose program loops", async () => {
    const { engine, log, open, change, run, news } = await checking();
    open(slow, String(CHECK_MS - 1000));
    open(uri, "fine");
    const other = run(uri);
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(await other).toBe("fine");
    expect(log).toHaveLength(1);

    change(slow, 2, "endless");
    const stop = new AbortController();
    const stopped = run(uri, { signal: stop.signal });
    await vi.advanceTimersByTimeAsync(CHECK_MS / 2);
    stop.abort(new PlaygroundError("cancelled", "the run was stopped"));
    await news();
    await vi.advanceTimersByTimeAsync(STOP_MS);
    expect(await stopped).toBe("AbortError");
    expect(await news()).toEqual(["server Open slow", "server Open other"]);

    change(slow, 3, "loop");
    await engine.restart("again");
    await vi.advanceTimersByTimeAsync(0);
    const loop = run(slow, { timeoutMs: 2 * CHECK_MS });
    await vi.advanceTimersByTimeAsync(2 * CHECK_MS + GRACE_MS);
    expect(await loop).toBe("Timeout");
    expect(engine.stuck(slow)).toBe(false);
    engine.close();
  });

  it("is found by a question of the editor's too, and still runs in a worker that checks nothing", async () => {
    const { engine, log, open, change, run, hover, news } = await checking(true);
    open(slow, "endless");
    open(uri, "fine");
    const asked = hover(slow);
    await news();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await asked).toBe(ErrorCodes.ContentModified);
    expect(log).toHaveLength(4);
    expect(engine.stuck(slow)).toBe(true);
    expect(await news()).toEqual(["out Open slow", "out Open other", "server Open other"]);
    expect(await run(slow)).toBe("endless");
    change(slow, 2, "changed");
    expect(await run(slow)).toBe("changed");
    expect(await news()).toEqual(["out Change slow", "server Open slow"]);
    // The text is checked, and the answer has no end.
    const next = hover(slow);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await next).toBe(ErrorCodes.ContentModified);
    expect(engine.stuck(slow)).toBe(true);
    engine.close();
  });

  it("is kept too where the worker crashed at it, from the first crash on, and its own run says why (D233)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { engine, log, open, change, run, hover, news } = await checking();
    const produce = { output: "run", textDocument: { uri: slow }, trigger: "run" } as const;
    open(uri, "fine");
    open(slow, "fine");
    await vi.advanceTimersByTimeAsync(0);
    for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
      change(slow, 2 * round, `crash ${round}`);
      const other = run(uri);
      const own = [{}, { session: "main" }].map((more) =>
        expect(engine.call(METHOD.produce, { ...produce, ...more })).rejects.toMatchObject({
          code: "worker-failed",
          message: "a worker failed: RuntimeError: unreachable",
        }),
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(await other).toBe("fine");
      await Promise.all(own);
      expect(log).toHaveLength(round + 1);
      expect([engine.stuck(slow), engine.stuck(uri)]).toEqual([true, false]);
      expect(await hover(slow)).toBe(ErrorCodes.ContentModified);
      await news();
      // An innocent one is given again by an edit, or by a run that somebody asks for.
      if (round % 2) change(slow, 2 * round + 1, "changed");
      expect(await run(slow, { anew: true })).toBe(round % 2 ? "changed" : "PlaygroundError");
      expect(engine.stuck(slow)).toBe(round % 2 === 0);
      await vi.advanceTimersByTimeAsync(0);
      expect(log.splice(round + 1)).toHaveLength(round % 2 ? 0 : 1);
    }
    // No fault of the workers.
    expect(engine.state.kind).toBe("ready");
    engine.close();
  });

  /** An engine on the workers of `serve()`, of which the one that checks dies as `server` calls `crash`. */
  async function dying(server: (crash: () => void) => Server, workers = manifest().workers) {
    let crash = () => {};
    const { log, launch } = launcher(() => server(() => crash()));
    const engine = new Engine({
      manifest: { ...manifest(), workers },
      base,
      fetch: fetchFiles,
      launch: async (given) => {
        const launcher = await launch(given);
        return {
          ...launcher,
          start: (...its) => ({
            ...launcher.start(...its),
            onFailed: (handler) => {
              if (its[0] === "server")
                crash = () => void setTimeout(() => handler("RuntimeError: unreachable"));
            },
          }),
        };
      },
    });
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    return { engine, log, crash: () => crash() };
  }

  it.each([0, 250])(
    "is kept from the first crash on where the check begins after %i ms and the worker answers meanwhile (D233)",
    async (diagnoseAfter) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { engine, log } = await dying((crash) => ({
        name: "toy",
        diagnoseAfter,
        diagnose({ text }) {
          if (!text.startsWith("crash")) return [];
          crash();
          return new Promise<never>(() => {});
        },
        hover: () => "word",
        produce: { run: () => "ok" },
      }));
      const open = (its: string) =>
        engine.sync(METHOD.didOpen, {
          textDocument: { uri: its, languageId: "toy", version: 1, text: "fine" },
        });
      open(uri);
      open(slow);
      await vi.advanceTimersByTimeAsync(10);
      for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
        const change = (version: number, text: string) =>
          engine.sync(METHOD.didChange, {
            textDocument: { uri: slow, version },
            contentChanges: [{ text }],
          });
        change(2 * round, `crash ${round}`);
        const hover = engine.call(METHOD.hover, { ...start, textDocument: { uri: slow } });
        hover.catch(() => {});
        await vi.advanceTimersByTimeAsync(50);
        const run = { output: "run", textDocument: { uri }, trigger: "run" } as const;
        expect(await engine.call(METHOD.produce, run)).toMatchObject({ status: "ok" });
        await vi.advanceTimersByTimeAsync(1000);
        expect(log.filter((line) => line.startsWith("start"))).toHaveLength(round + 1);
        expect([engine.stuck(slow), engine.state.kind]).toEqual([true, "ready"]);
        change(2 * round + 1, "fine");
        await vi.advanceTimersByTimeAsync(1000);
        expect(engine.stuck(slow)).toBe(false);
      }
      engine.close();
    },
  );

  it.each([false, true])(
    "is at fault alone where a server that finds no errors dies at a question; outputs apart: %s",
    async (apart) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const [server] = manifest().workers as [Manifest["workers"][number]];
      const workers = apart
        ? [
            { ...server, serves: ["lsp" as const] },
            { ...server, id: "out", serves: ["outputs" as const] },
          ]
        : [server];
      const { engine, crash } = await dying(
        (crash) => ({
          name: "toy",
          hover({ text }) {
            if (!text.startsWith("crash")) return "word";
            crash();
            return new Promise<never>(() => {});
          },
          produce: { run: () => "ok" },
        }),
        workers,
      );
      const change = (version: number, text: string) =>
        engine.sync(METHOD.didChange, {
          textDocument: { uri: slow, version },
          contentChanges: [{ text }],
        });
      const hover = async () => {
        const answer = engine.call(METHOD.hover, { ...start, textDocument: { uri: slow } }).then(
          () => "answered",
          (error: { code: number }) => error.code,
        );
        await vi.advanceTimersByTimeAsync(1000);
        return answer;
      };
      for (const its of [slow, uri])
        engine.sync(METHOD.didOpen, {
          textDocument: { uri: its, languageId: "toy", version: 1, text: "fine" },
        });
      expect(await hover()).toBe("answered");
      for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
        change(2 * round, `crash ${round}`);
        expect(await hover()).toBe(ErrorCodes.ContentModified);
        expect([engine.stuck(slow), engine.state.kind]).toEqual([true, "ready"]);
        change(2 * round + 1, "fine");
        expect(await hover()).toBe("answered");
      }
      // One that dies while nothing is asked of it is at no text.
      crash();
      await vi.advanceTimersByTimeAsync(1000);
      expect([engine.stuck(slow), engine.stuck(uri), engine.state.kind]).toEqual([
        false,
        false,
        "ready",
      ]);
      engine.close();
    },
  );

  it("counts no fault where the reader typed on before the crash was known (D233)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { engine, log, open, change, run } = await checking();
    open(uri, "fine");
    open(slow, "fine");
    await vi.advanceTimersByTimeAsync(0);
    for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
      change(slow, 2 * round, "crash");
      change(slow, 2 * round + 1, "typed on");
      expect(await run(uri)).toBe("fine");
      expect(log).toHaveLength(round + 1);
      expect(engine.stuck(slow)).toBe(false);
    }
    expect(engine.state.kind).toBe("ready");
    engine.close();
  });

  it("is a fault where the worker asked for an edit of its own: it restarts no more than for any (D233)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { engine, log, say, open, change } = await checking();
    open(uri, "fine");
    open(slow, "fine");
    await vi.advanceTimersByTimeAsync(0);
    // The page applies what each worker asks for before it crashes, as it would for ever.
    let version = 1;
    for (let round = 0; round < 20; round++) {
      say({ id: 1000 + round, method: "workspace/applyEdit", params: { edit: { changes: {} } } });
      change(slow, ++version, `crash ${version}`);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(log).toHaveLength(FAILURES_BEFORE_PAUSE);
    expect(engine.state.kind).toBe("failed");
    engine.close();
  });

  it("is none where that was refused, for the worker asked before it answered initialize (D233)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { engine, open, change, run } = await checking(false, true);
    open(uri, "fine");
    open(slow, "fine");
    await vi.advanceTimersByTimeAsync(0);
    for (let round = 1; round <= FAILURES_BEFORE_PAUSE + 1; round++) {
      change(slow, 2 * round, `crash ${round}`);
      expect(await run(uri)).toBe("fine");
    }
    expect(engine.state.kind).toBe("ready");
    engine.close();
  });

  it("is a fault as long as the workers got through nothing; a run that waited still gets its answer (D233)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { engine, log, open, change, run } = await checking();
    const crashing = (n: number) => `playground:///d${n}/main.toy`;
    for (let n = 0; n < 12; n++) open(crashing(n), `crash ${n}`);
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toHaveLength(FAILURES_BEFORE_PAUSE);
    expect(engine.state.kind).toBe("failed");
    // No key starts them again.
    for (let version = 2; version < 22; version++) change(crashing(0), version, `crash ${version}`);
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toHaveLength(FAILURES_BEFORE_PAUSE);
    // A run of another text does, until they came to that one.
    open(uri, "fine");
    expect(await run(uri)).toBe("fine");
    // From then on it is the texts, not the workers.
    const starts = log.length;
    for (let version = 22; version < 28; version++) {
      change(crashing(0), version, `crash ${version}`);
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(log).toHaveLength(starts + 6);
    expect(engine.state.kind).toBe("ready");
    engine.close();
  });

  it.each([
    ["memory", true],
    ["time", true],
    ["cpu", false],
    ["output", false],
  ] as const)("on a remote that ended the worker for its %s: %s (D233)", async (word, held) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { engine, open, change, fail } = await checking();
    open(slow, "fine");
    await vi.advanceTimersByTimeAsync(0);
    change(slow, 2, "endless");
    const said = Object.assign(new PlaygroundError("remote-failed", "the remote ended it"), {
      word,
    });
    fail(said.message, said);
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.stuck(slow)).toBe(held);
    engine.close();
  });

  it("is none where the worker crashed at a run: that is a fault (D147)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { engine, open, run } = await checking();
    open(slow, "dies");
    open(uri, "fine");
    for (let fault = 1; fault <= FAILURES_BEFORE_PAUSE; fault++) {
      expect(engine.state.kind).toBe("ready");
      expect(await run(slow)).toBe("PlaygroundError");
      expect(engine.stuck(slow)).toBe(false);
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(engine.state.kind).toBe("failed");
    engine.close();
  });
});

describe("a worker's faults and the restarts (D147)", () => {
  /** Until what the workers say and the restarts it causes have happened. */
  const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
  const answering = () => {
    const rig = { answers: true };
    const spoke = spoken(({ id, method }, say) => {
      if (method === "initialize" && rig.answers) say({ id, result: { capabilities: {} } });
    });
    return Object.assign(spoke, { rig });
  };

  /** Workers that fail `after` ms after they start while `dies` says so; `starts` counts the starts. */
  function dying(after = 0) {
    const state = { dies: true, starts: 0, after };
    const launch = async (): Promise<Launcher> => ({
      start() {
        state.starts++;
        const [host, worker] = pair();
        let stopped = false;
        serve(
          { name: "toy", produce: { run: async () => "ok" as const } },
          {
            post: (m) => stopped || worker.send(m),
            listen: (h) => worker.subscribe((m) => stopped || h(m)),
          },
        );
        const dies = state.dies;
        return {
          channel: host,
          ready: Promise.resolve(),
          onFailed: (handler) => {
            if (dies) setTimeout(() => stopped || handler("out of memory"), state.after);
          },
          refused: [],
          stop: () => {
            stopped = true;
          },
        };
      },
      close: () => {},
    });
    const engine = new Engine({
      manifest: manifest(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
    });
    return { engine, state };
  }

  it("says a dropped message once per worker and reason, with its role and nothing of the message", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { engine, say } = answering();
      await engine.activate();
      await engine.initialize({ capabilities: {} });
      const notRpc = { secret: "SECRET" };
      const badParams = {
        method: "textDocument/publishDiagnostics",
        params: { uri: "SECRET", diagnostics: 5 },
      };
      for (const message of [notRpc, notRpc, badParams, badParams]) say(message);
      await settled();
      const lines = warn.mock.calls.map(([line]) => String(line));
      expect(lines).toEqual([
        "paidia: toy: a message from its worker server (lsp, outputs) was dropped: message is not a JSON-RPC 2.0 request, notification or response",
        expect.stringContaining(
          "its worker server (lsp, outputs) was dropped: textDocument/publishDiagnostics: diagnostics:",
        ),
      ]);
      expect(lines.join()).not.toContain("SECRET");
      // A worker that finds ever new reasons cannot fill the console.
      for (let i = 0; i < 3 * MALFORMED_WARNINGS; i++) engine.onMalformed(`reason ${i}`, "server");
      expect(warn).toHaveBeenCalledTimes(MALFORMED_WARNINGS + 1);
      expect(String(warn.mock.calls.at(-1)?.[0])).toMatch(/sent more messages that were dropped/);
    } finally {
      warn.mockRestore();
    }
  });

  it("stops restarting a worker that fails at each start, and starts it again at the next press", async () => {
    const { engine, state } = dying();
    await engine.activate();
    await vi.waitFor(() => expect(engine.state.kind).toBe("failed"));
    await settled();
    expect(state.starts).toBe(FAILURES_BEFORE_PAUSE);
    expect(engine.state).toMatchObject({ reason: expect.stringContaining("out of memory") });
    expect(engine.failure).toMatchObject({ code: "worker-failed" });
    state.dies = false;
    await engine.activate();
    expect(engine.state.kind).toBe("ready");
    expect(state.starts).toBe(FAILURES_BEFORE_PAUSE + 1);
  });

  it("stops restarting a worker that fails a while after each start: only running a while clears the count", async () => {
    vi.useFakeTimers();
    try {
      // A failure 6 s after each start: never three within any 10 s, yet a loop with no press.
      const { engine, state } = dying(6000);
      await engine.activate();
      for (const started of [1, 2, 3]) {
        await vi.waitUntil(() => state.starts === started && engine.state.kind === "ready");
        await vi.advanceTimersByTimeAsync(6000);
      }
      await vi.waitUntil(() => engine.state.kind === "failed");
      expect(state.starts).toBe(FAILURES_BEFORE_PAUSE);
      // Workers that ran long enough before each fault start the count again: no pause.
      state.after = STAYED_UP_MS;
      await engine.activate();
      for (const started of [4, 5, 6, 7]) {
        await vi.waitUntil(() => state.starts === started && engine.state.kind === "ready");
        await vi.advanceTimersByTimeAsync(STAYED_UP_MS);
      }
      await vi.waitUntil(() => state.starts === 8 && engine.state.kind === "ready");
      engine.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts an engine that stopped restarting only as admission lets a run start: foreign code waits for the reader", async () => {
    const { engine, state } = dying();
    const language = fakeLanguage({ manifest: manifest(), engine });
    fakes.set(
      "paused",
      fakeRegistry(async () => language),
    );
    // A foreign document's connection: the same fake engine, in a registry of its own.
    const conn = await open("toy", {
      scope: "paused",
      uri: () => "playground:///1/main.toy",
      trust: "foreign",
    });
    const document = { provenance: "site" as const, since: 0, text: "a" };
    await conn.start("run", { by: "site", document });
    await vi.waitFor(() => expect(engine.state.kind).toBe("failed"));
    await settled();
    const starts = state.starts;
    state.dies = false;
    const foreign = { ...document, provenance: "foreign" as const, text: "evil()" };
    await expect(conn.start("run", { by: "site", document: foreign })).rejects.toMatchObject({
      code: "foreign-code",
    });
    expect(state.starts).toBe(starts);
    await conn.start("run", { by: readerToken(), document: foreign });
    expect(engine.state.kind).toBe("ready");
    expect(state.starts).toBe(starts + 1);
    conn.close();
  });

  it("admits for a run the text the workers hold when the request goes, not only at the call", async () => {
    let release = () => {};
    const { engine, heard, starting } = spoken((message, say) => {
      if (message.method === "playground/produce")
        say({ id: message.id, result: { status: "ok", items: [] } });
    });
    starting.ready = () => new Promise<void>((resolve) => (release = resolve));
    fakes.set(
      "held",
      fakeRegistry(async () => fakeLanguage({ manifest: manifest(), engine })),
    );
    const uri = "playground:///1/main.toy";
    const conn = await open("toy", { scope: "held", uri: () => uri, trust: "foreign" });
    const reader = readerToken();
    const doc = (text: string) => ({ provenance: "foreign" as const, since: 0, text });
    conn.admission.admit({ by: reader, document: doc("a()") });
    conn.sync(
      {
        method: "textDocument/didOpen",
        params: { textDocument: { uri, languageId: "toy", version: 1, text: "a()" } },
      },
      { by: "site", document: doc("a()") },
    );
    const run = conn.call(
      METHOD.produce,
      { output: "run", textDocument: { uri }, trigger: "run" },
      { why: { by: "site", document: doc("a()") } },
    );
    // While the workers start, another text is synced, admitted for a check alone.
    await vi.waitFor(() => expect(engine.state.kind).toBe("starting"));
    conn.sync(
      {
        method: "textDocument/didChange",
        params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: "b()" }] },
      },
      { by: reader, document: doc("b()") },
    );
    release();
    await expect(run).rejects.toMatchObject({ code: "foreign-code" });
    expect(heard.some((m) => m.method === "playground/produce")).toBe(false);
    conn.close();

    // A foreign package's engine: the call's document is the page's, the text the workers then
    // hold is a foreign one admitted for a check alone.
    const other = spoken((message, say) => {
      if (message.method === "playground/produce")
        say({ id: message.id, result: { status: "ok", items: [] } });
    });
    other.starting.ready = () => new Promise<void>((resolve) => (release = resolve));
    fakes.set(
      "held-package",
      fakeRegistry(async () =>
        fakeLanguage({ manifest: manifest(), engine: other.engine, provenance: "foreign" }),
      ),
    );
    const alien = await open("toy", { scope: "held-package", uri: () => uri });
    const page = { provenance: "site" as const, since: 0, text: "a()" };
    alien.sync(
      {
        method: "textDocument/didOpen",
        params: { textDocument: { uri, languageId: "toy", version: 1, text: "a()" } },
      },
      { by: "site", document: page },
    );
    const paged = alien.call(
      METHOD.produce,
      { output: "run", textDocument: { uri }, trigger: "run" },
      { why: { by: "site", document: page } },
    );
    await vi.waitFor(() => expect(other.engine.state.kind).toBe("starting"));
    alien.sync(
      {
        method: "textDocument/didChange",
        params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: "b()" }] },
      },
      { by: reader, document: doc("b()") },
    );
    release();
    await expect(paged).rejects.toMatchObject({ code: "foreign-code" });
    expect(other.heard.some((m) => m.method === "playground/produce")).toBe(false);
    alien.close();
  });

  it("ends a restart that a state listener closes the engine at: no worker starts, and no old one is written to", async () => {
    const { engine, log, heard } = answering();
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    engine.onState(({ kind }) => kind === "restarting" && engine.close());
    const before = heard.length;
    await engine.restart("a worker failed");
    engine.sync(METHOD.didOpen, {
      textDocument: { uri, languageId: "toy", version: 1, text: "x" },
    });
    await expect(engine.call(METHOD.hover, start)).rejects.toMatchObject({ code: -32002 });
    await settled();
    expect(engine.state.kind).toBe("idle");
    expect(log).toEqual(["start", "close"]);
    expect(heard).toHaveLength(before);
  });

  it("fails a restart whose replayed initialize gets no answer within the limit the page gave its own", async () => {
    vi.useFakeTimers();
    try {
      const { engine, rig } = answering();
      await engine.activate();
      await engine.initialize({ capabilities: {} }, 5_000);
      rig.answers = false;
      void engine.restart("a worker failed");
      await vi.advanceTimersByTimeAsync(5_000);
      expect(engine.state).toMatchObject({ kind: "failed" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("is failed with the reason, not ready without a worker, when each worker ends as it is told the documents", async () => {
    let starts = 0;
    const launch = async (): Promise<Launcher> => ({
      start() {
        starts++;
        const [host, worker] = pair();
        let fail = (_message: string) => {};
        serve({ name: "toy" }, { post: worker.send, listen: worker.subscribe });
        // As a remote's channel does with a message over its limit.
        const send = (message: string) =>
          message.includes("didOpen") ? fail("over its limit") : host.send(message);
        return {
          channel: { ...host, send },
          ready: Promise.resolve(),
          onFailed: (handler) => {
            fail = handler;
          },
          refused: [],
          stop: () => {},
        };
      },
      close: () => {},
    });
    const missing = () => [];
    const engine = new Engine({ manifest: manifest(), base, launch, fetch: fetchFiles, missing });
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    const document = { uri, languageId: "toy", version: 1, text: "a" };
    engine.sync(METHOD.didOpen, { textDocument: document });
    await vi.waitFor(() => expect(starts).toBe(FAILURES_BEFORE_PAUSE));
    await settled();
    expect(engine.state).toMatchObject({
      kind: "failed",
      reason: expect.stringContaining("over its limit"),
    });
  });

  it("restarts again when a worker fails during a restart's replay", async () => {
    const { engine, log, rig, fail } = answering();
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    rig.answers = false;
    void engine.restart("a worker failed");
    await settled();
    expect(engine.state.kind).toBe("restarting");
    rig.answers = true;
    fail("out of memory");
    await vi.waitFor(() => expect(engine.state.kind).toBe("ready"));
    // The second start never got ready: the third has a new frame, and one only.
    expect(log).toEqual(["start", "start", "close", "start"]);
  });

  it("holds a query asked during a restart until the replay, then sends it to the new worker, or fails it with the restart's failure", async () => {
    const { engine, heard, say, rig } = answering();
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    engine.sync(METHOD.didOpen, {
      textDocument: { uri, languageId: "toy", version: 1, text: "x" },
    });
    const replay = async (answer: object) => {
      rig.answers = false;
      const restarted = engine.restart("a worker failed");
      const hover = engine.call(METHOD.hover, start);
      hover.catch(() => {});
      await settled();
      const at = heard.findLastIndex((m) => m.method === "initialize");
      expect(heard.slice(at).map((m) => m.method)).toEqual(["initialize"]);
      say({ id: heard[at]?.id, ...answer });
      await restarted;
      await settled();
      return { hover, after: heard.slice(at).map((m) => m.method) };
    };
    const ok = await replay({ result: { capabilities: {} } });
    expect(ok.after).toEqual([
      "initialize",
      "initialized",
      "textDocument/didOpen",
      "textDocument/hover",
    ]);
    say({ id: heard.at(-1)?.id, result: null });
    expect((await ok.hover).validate(unknown())).toMatchObject({ value: null });
    const refused = await replay({ error: { code: -32603, message: "no memory left" } });
    expect(refused.after).toEqual(["initialize"]);
    await expect(refused.hover).rejects.toThrow(/no memory left/);
  });

  it("fails a held query whose document changes before the replay ends, as LSP says: ContentModified", async () => {
    const { engine, heard, say, rig } = answering();
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    engine.sync(METHOD.didOpen, {
      textDocument: { uri, languageId: "toy", version: 1, text: "x" },
    });
    rig.answers = false;
    const restarted = engine.restart("a worker failed");
    const hover = engine.call(METHOD.hover, start);
    hover.catch(() => {});
    await settled();
    engine.sync(METHOD.didChange, {
      textDocument: { uri, version: 2 },
      contentChanges: [{ text: "x2" }],
    });
    const at = heard.findLastIndex((m) => m.method === "initialize");
    say({ id: heard[at]?.id, result: { capabilities: {} } });
    await restarted;
    await expect(hover).rejects.toMatchObject({ code: -32801 });
    await settled();
    // The replay told the newer text, and the query never went.
    expect(heard.slice(at).map((m) => m.method)).toEqual([
      "initialize",
      "initialized",
      "textDocument/didOpen",
    ]);
    expect(heard.at(-1)?.params).toMatchObject({ textDocument: { text: "x2", version: 2 } });
  });

  it("fails a held query by its own limit, or its signal, when the new workers never get ready", async () => {
    const { engine, starting } = answering();
    await engine.activate();
    await engine.initialize({ capabilities: {} });
    starting.ready = () => new Promise<void>(() => {});
    void engine.restart("a worker failed");
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const late = expect(engine.call(METHOD.hover, start, { timeoutMs: 300 })).rejects;
    const failed = late.toBeInstanceOf(Timeout);
    await vi.advanceTimersByTimeAsync(300);
    await failed;
    const stop = new AbortController();
    const given = engine.call(METHOD.hover, start, { signal: stop.signal });
    stop.abort();
    await expect(given).rejects.toThrow();
    expect(engine.state.kind).toBe("restarting");
    engine.close();
  });

  it("refuses a channel client's request during a restart, and holds its changes for the replay: nothing reaches the new worker before initialize", async () => {
    const { engine, heard, say, rig } = answering();
    const got: { id?: unknown; error?: { code: number; message: string } }[] = [];
    engine.channel.subscribe((text) => got.push(JSON.parse(text)));
    const client = (message: object) =>
      engine.channel.send(JSON.stringify({ jsonrpc: "2.0", ...message }));
    await engine.activate();
    client({ id: 1, method: "initialize", params: { capabilities: {} } });
    await settled();
    client({ method: "initialized", params: {} });
    client({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "toy", version: 1, text: "x" } },
    });
    rig.answers = false;
    const restarted = engine.restart("a worker failed");
    // Before the new workers run, and once they wait for the replayed initialize.
    client({ id: 2, method: "textDocument/hover", params: start });
    await settled();
    client({ id: 3, method: "textDocument/hover", params: start });
    client({
      method: "textDocument/didChange",
      params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: "x2" }] },
    });
    await settled();
    const at = heard.findLastIndex((m) => m.method === "initialize");
    expect(heard.slice(at).map((m) => m.method)).toEqual(["initialize"]);
    say({ id: heard[at]?.id, result: { capabilities: {} } });
    await restarted;
    await settled();
    expect(heard.slice(at).map((m) => m.method)).toEqual([
      "initialize",
      "initialized",
      "textDocument/didOpen",
    ]);
    expect(heard.at(-1)?.params).toMatchObject({ textDocument: { text: "x2" } });
    for (const id of [2, 3])
      expect(got.find((m) => m.id === id)?.error).toEqual({
        code: -32801,
        message: "the workers restart",
      });
  });
});

describe("a variant chosen by requirement (D160)", () => {
  /** The toy with its first variant needing threads, or alone. */
  const threaded = (alone = false): Manifest => {
    const m = manifest();
    const [first, plain] = m.workers[0]?.variants ?? [];
    if (!first || !plain) throw new Error("the toy has two variants");
    const needs = { ...first, probes: [], requires: ["threads" as const] };
    (m.workers[0] as { variants: unknown[] }).variants = alone ? [needs] : [needs, plain];
    return m;
  };

  /** Workers whose last start fails when `crash()` is called; the log says each start's entry. */
  function crashing() {
    const log: string[] = [];
    let crash: (message: string) => void = () => {};
    const launch = async (): Promise<Launcher> => ({
      start(_id, entry) {
        log.push(`start ${entry}`);
        const [host, worker] = pair();
        let stopped = false;
        serve(
          { name: "toy", produce: { run: async () => "ok" as const } },
          {
            post: (m) => stopped || worker.send(m),
            listen: (h) => worker.subscribe((m) => stopped || h(m)),
          },
        );
        return {
          channel: host,
          ready: Promise.resolve(),
          onFailed: (handler) => {
            crash = (message) => stopped || handler(message);
          },
          refused: [],
          stop: () => {
            stopped = true;
          },
        };
      },
      close: () => {},
    });
    return { log, launch, crash: (message: string) => crash(message) };
  }

  it("runs the next variant when this page cannot give threads, and says the one it passed over", async () => {
    const { log, launch } = launcher(() => ({ name: "toy" }));
    const engine = new Engine({
      manifest: threaded(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
    });
    // Run's label says the variant that will run before anything is fetched.
    expect(engine.download).toMatchObject({ variant: 1, runtime: "js" });
    await engine.activate();
    const skipped = { index: 0, kind: "unmet", requires: ["threads"] };
    expect(engine.state).toMatchObject({
      kind: "ready",
      variant: 1,
      fallbackInfo: {
        kind: "unmet",
        requires: ["threads"],
        reason: expect.stringContaining("isolated"),
      },
      skipped: [skipped],
    });
    expect(log).toEqual(["open eval", "start server js/server.js js/server.js"]);
  });

  it.each(["there", "turned off"])(
    "fails with no-variant and names the requirement when no variant runs here, before any fetch or start, with WebAssembly %s",
    async (wasm) => {
      if (wasm === "turned off") vi.stubGlobal("WebAssembly", undefined);
      onTestFinished(() => void vi.unstubAllGlobals());
      const { log, launch } = launcher(() => ({ name: "toy" }));
      const fetched: string[] = [];
      const engine = new Engine({
        manifest: threaded(true),
        base,
        launch,
        fetch: async (url: URL) => {
          fetched.push(url.pathname);
          return fetchFiles(url);
        },
        missing: () => [],
      });
      // Known before a start, as the page said it (D141): nothing to download.
      expect(engine.download.bytes).toBe(0);
      await expect(engine.activate()).rejects.toMatchObject({
        code: "no-variant",
        requires: ["threads"],
      });
      expect(engine.state.kind).toBe("failed");
      expect(engine.failure).toMatchObject({ code: "no-variant" });
      expect(fetched).toEqual([]);
      expect(log).toEqual([]);
    },
  );

  it("fetches nothing where WebAssembly is turned off and the code's worker is WebAssembly (D247)", async () => {
    vi.stubGlobal("WebAssembly", undefined);
    onTestFinished(() => void vi.unstubAllGlobals());
    const { log, launch } = launcher(() => ({ name: "toy" }));
    const fetched: string[] = [];
    const only = manifest();
    for (const worker of only.workers)
      Object.assign(worker, { variants: worker.variants.filter((v) => v.runtime === "wasm") });
    const engine = new Engine({
      manifest: only,
      base,
      launch,
      fetch: async (url: URL) => {
        fetched.push(url.pathname);
        return fetchFiles(url);
      },
    });
    expect(engine.download.bytes).toBe(0);
    await expect(engine.activate()).rejects.toMatchObject({ code: "no-webassembly" });
    expect([fetched, log]).toEqual([[], []]);
  });

  it("passes a WebAssembly variant that names no probe over where WebAssembly is turned off (D247)", async () => {
    vi.stubGlobal("WebAssembly", undefined);
    onTestFinished(() => void vi.unstubAllGlobals());
    const { launch } = launcher(() => ({ name: "toy" }));
    const fetched: string[] = [];
    const unprobed = manifest();
    Object.assign(unprobed.workers[0]?.variants[0] ?? {}, { probes: [] });
    const engine = new Engine({
      manifest: unprobed,
      base,
      launch,
      fetch: async (url: URL) => {
        fetched.push(url.pathname);
        return fetchFiles(url);
      },
    });
    await engine.activate();
    expect(engine.state).toMatchObject({
      variant: 1,
      skipped: [{ index: 0, kind: "unmet", reason: "WebAssembly is turned off or missing" }],
    });
    expect(fetched.filter((path) => path.includes("wasm"))).toEqual([]);
  });

  it("says that a package none of whose variants it can read needs a newer Paidia (D209)", async () => {
    const later = manifest();
    for (const variant of later.workers[0]?.variants ?? [])
      Object.assign(variant, { policy: "wasm-gpu" });
    const read = readManifest(later);
    if (!read.ok) throw new Error("not read");
    const { log, launch } = launcher(() => ({ name: "toy" }));
    const engine = new Engine({ manifest: read.value, base, launch, missing: () => [] });
    await expect(engine.activate()).rejects.toMatchObject({
      code: "no-variant",
      message: expect.stringContaining("Toy needs a newer Paidia: no variant of Toy runs here"),
      requires: ['policy "wasm-gpu"'],
    });
    expect(log).toEqual([]);
  });

  it("never runs a variant it cannot read, also where its word is a requirement's that holds (D209)", async () => {
    for (const later of [{ probes: ["threads"] }, { policy: "threads" }, { runtime: "threads" }]) {
      const written = manifest();
      Object.assign(written.workers[0]?.variants[0] ?? {}, later);
      const read = readManifest(written);
      if (!read.ok) throw new Error("not read");
      const { log, launch } = launcher(() => ({ name: "toy" }));
      const asked: boolean[] = [];
      const engine = new Engine({
        manifest: read.value,
        base,
        launch: async (policy, isolated) => {
          asked.push(isolated);
          return launch(policy);
        },
        fetch: fetchFiles,
        missing: () => [],
        isolation: { refused: () => undefined, probe: async () => undefined },
      });
      await engine.activate();
      expect(engine.state).toMatchObject({
        kind: "ready",
        variant: 1,
        skipped: [{ kind: "unmet" }],
      });
      expect(asked).toEqual([false]);
      expect(log).toEqual(["open eval", "start server js/server.js js/server.js"]);
    }
  });

  it("runs the first variant where every requirement holds (as under Node)", async () => {
    const { log, launch } = launcher(() => ({ name: "toy" }));
    const engine = new Engine({
      manifest: threaded(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
      requirements: NODE_REQUIREMENTS,
    });
    await engine.activate();
    expect(engine.state).toMatchObject({ kind: "ready", variant: 0 });
    expect(engine.state).not.toHaveProperty("skipped");
    expect(log).toEqual(["open wasm", "start server wasm/server.js wasm/server.js"]);
  });

  /** An engine on the threaded toy, whose frames are isolated as `isolation` says; each frame asked for. */
  const isolating = (probe: string | undefined, extra: object = {}, isolatedFails = false) => {
    const { log, launch } = launcher(() => ({ name: "toy" }));
    const asked: boolean[] = [];
    const engine = new Engine({
      manifest: threaded(),
      base,
      launch: async (policy, isolated) => {
        asked.push(isolated);
        if (isolated && isolatedFails) throw new Error("its workers share no memory");
        return launch(policy);
      },
      fetch: fetchFiles,
      missing: () => [],
      isolation: { refused: () => undefined, probe: async () => probe },
      ...extra,
    });
    return { engine, asked, log };
  };

  it("runs the threaded variant in an isolated frame, and every other in the default's", async () => {
    const shares = isolating(undefined);
    await shares.engine.activate();
    expect(shares.engine.state).toMatchObject({ kind: "ready", variant: 0 });
    expect(shares.asked).toEqual([true]);
    const none = isolating("this browser has none");
    await none.engine.activate();
    expect(none.engine.state).toMatchObject({
      variant: 1,
      skipped: [{ index: 0, kind: "unmet", reason: "threads: this browser has none" }],
    });
    expect(none.asked).toEqual([false]);
  });

  it("asks for an interrupt word where a variant names one and its frame is isolated, only there (D165)", async () => {
    const manifest = threaded();
    for (const variant of manifest.workers[0]?.variants ?? []) variant.features = ["interrupt"];
    const isolation = { refused: () => undefined, probe: async () => undefined };
    for (const [probe, extra, word] of [
      [undefined, {}, true],
      ["this browser has none", {}, false],
      [undefined, { foreign: true, isolation }, false],
    ] as const) {
      const { engine, log } = isolating(probe, { manifest, ...extra });
      await engine.activate();
      expect(log.at(-1)?.endsWith("with an interrupt word")).toBe(word);
    }
    // One that names none gets none.
    const { engine, log } = isolating(undefined);
    await engine.activate();
    expect(log.at(-1)).toBe("start server wasm/server.js wasm/server.js");
  });

  it("falls to the next variant, in the default's frame, when the isolated one gives no shared memory", async () => {
    const { engine, asked } = isolating(undefined, {}, true);
    await engine.activate();
    expect(engine.state).toMatchObject({ kind: "ready", variant: 1 });
    expect(asked).toEqual([true, false]);
  });

  it("replaces a frame that died, and keeps one that works through a restart", async () => {
    const { launch, log } = launcher(() => ({ name: "toy" }));
    /** The frames opened: a dead one's workers never say they started. */
    const frames: { dead: boolean; closed: boolean }[] = [];
    const { engine } = isolating(undefined, {
      launch: async (policy: Policy) => {
        const inner = await launch(policy);
        const frame = { dead: false, closed: false };
        frames.push(frame);
        return {
          start: (...args: Parameters<Launcher["start"]>) => {
            const started = inner.start(...args);
            return frame.dead ? { ...started, ready: new Promise<void>(() => {}) } : started;
          },
          close: () => {
            frame.closed = true;
            inner.close();
          },
        };
      },
    });
    await engine.activate();
    await engine.restart("asked");
    expect([engine.state.kind, frames.length]).toEqual(["ready", 1]);
    (frames[0] as { dead: boolean }).dead = true;
    vi.useFakeTimers();
    try {
      const starts = log.length;
      const restart = engine.restart("no answer");
      await vi.waitUntil(() => log.length > starts + 1);
      await vi.advanceTimersByTimeAsync(WORKER_START_MS);
      await restart;
    } finally {
      vi.useRealTimers();
    }
    expect(engine.state.kind).toBe("failed");
    await engine.activate();
    expect(engine.state).toMatchObject({ kind: "ready", variant: 0 });
    expect(frames).toEqual([
      { dead: true, closed: true },
      { dead: false, closed: false },
    ]);
  });

  it("never asks for an isolated frame for foreign code, nor probes one", async () => {
    let probed = 0;
    const isolation = { refused: () => undefined, probe: async () => void probed++ };
    const { engine, asked } = isolating(undefined, { foreign: true, isolation });
    await engine.activate();
    expect(engine.state).toMatchObject({
      variant: 1,
      fallbackInfo: { reason: expect.stringContaining("foreign code") },
    });
    expect([asked, probed]).toEqual([[false], 0]);
  });

  it("runs a variant the site lets run, and never one in its place (D160)", async () => {
    const only = (...indices: number[]) => ({ variants: { indices, said: "the option" } });
    const single = isolating(undefined, only(1));
    expect(single.engine.download).toMatchObject({ variant: 1 });
    await single.engine.activate();
    expect(single.engine.state).toMatchObject({
      variant: 1,
      skipped: [{ index: 0, kind: "excluded" }],
    });
    expect(single.asked).toEqual([false]);
    // One that must have threads, for foreign code: unmet, not forced, and nothing opens.
    const foreign = isolating(undefined, { ...only(0), foreign: true });
    await expect(foreign.engine.activate()).rejects.toMatchObject({
      code: "no-variant",
      requires: ["threads"],
      message: expect.stringMatching(/foreign code.*variant 1: left out by the option\)/),
    });
    // One that fails as it starts does not fall to a variant the site left out.
    const failing = isolating(undefined, only(0), true);
    await expect(failing.engine.activate()).rejects.toThrow(/share no memory/);
    expect([foreign.asked, failing.asked]).toEqual([[], [true]]);
    // Found out only by the start: what was a download is none.
    const alone = isolating("this browser has none", only(0));
    expect(alone.engine.download.bytes).toBeGreaterThan(0);
    await expect(alone.engine.activate()).rejects.toMatchObject({ code: "no-variant" });
    expect(alone.engine.download.bytes).toBe(0);
  });

  it("gives the workers to the site's remote when the site left every variant out, once the reader agrees", async () => {
    const remote = launcher(() => ({ name: "toy" }));
    let agreed = false;
    const { engine, asked, log } = isolating(undefined, {
      variants: { indices: [], said: "the option" },
      remote: {
        ...{ name: "run", host: "run.example.org", prefer: "local", allowed: () => agreed },
        launcher: () => remote.launch("wasm"),
      },
    });
    expect([engine.remoteWorkers, engine.download.bytes]).toEqual([["server"], 0]);
    await expect(engine.activate()).rejects.toMatchObject({ code: "remote-consent" });
    expect(remote.log).toEqual([]);
    agreed = true;
    await engine.activate();
    expect(engine.state).toMatchObject({
      kind: "ready",
      skipped: [
        { index: 0, kind: "excluded" },
        { index: 1, kind: "excluded" },
      ],
    });
    expect([remote.log.length, asked, log]).toEqual([2, [], []]);
  });

  it("detects once, at the first start; a worker that crashes restarts on the variant it ran", async () => {
    let asked = 0;
    const requirements: RequirementRows = {
      threads: {
        known: () => undefined,
        detect: async () => {
          asked++;
          return "no SharedArrayBuffer";
        },
      },
    };
    const { log, launch, crash } = crashing();
    const engine = new Engine({
      manifest: threaded(),
      base,
      launch,
      fetch: fetchFiles,
      missing: () => [],
      requirements,
    });
    // Before the start, nothing is detected: the first variant is the estimate.
    expect(engine.download).toMatchObject({ variant: 0 });
    await engine.activate();
    expect(engine.state).toMatchObject({
      kind: "ready",
      variant: 1,
      skipped: [{ index: 0, kind: "unmet", reason: "threads: no SharedArrayBuffer" }],
    });
    crash("out of memory");
    await vi.waitFor(() => expect(log).toHaveLength(2));
    await vi.waitFor(() => expect(engine.state.kind).toBe("ready"));
    expect(log).toEqual(["start js/server.js", "start js/server.js"]);
    expect(engine.state).toMatchObject({ variant: 1 });
    expect(asked).toBe(1);
  });
});
