import { describe, expect, it, vi } from "vitest";
import { installWorld, type WorldOptions, type WorldScope } from "./world.ts";

/** A worker scope as `installWorld` sees it, and what the world refused. */
function world(files: Record<string, string> = { "a.txt": "A" }, lazy?: WorldOptions["lazy"]) {
  const refused: string[] = [];
  const scope = {
    addEventListener: () => {},
    removeEventListener: () => {},
    onmessage: null,
  } as unknown as WorldScope;
  const started = installWorld(scope, {
    files: new Map(Object.entries(files).map(([path, text]) => [path, new Blob([text])])),
    url: (path) => `blob:test/${path}`,
    refused: (what) => refused.push(what),
    ...(lazy ? { lazy } : {}),
  });
  return { scope, started, refused };
}

describe("the worker's world", () => {
  it("answers fetch with the package's files and refuses anything else", async () => {
    const { scope, refused } = world();
    expect(await (await scope.fetch("a.txt")).text()).toBe("A");
    expect(await (await scope.fetch("./a.txt")).text()).toBe("A");
    expect(await (await scope.fetch("blob:test/a.txt")).text()).toBe("A");
    await expect(scope.fetch("https://example.org/")).rejects.toThrow(TypeError);
    expect(refused).toEqual(["https://example.org/"]);
  });

  it("gets a lazy file when the worker fetches it, once for all who ask, and asks again after a failure (D189)", async () => {
    const asked: string[] = [];
    let answer: (path: string) => Promise<Blob> = () =>
      Promise.reject(new Error("b.txt: HTTP 500"));
    const { scope, refused } = world(
      { "a.txt": "A" },
      {
        paths: ["b.txt"],
        get: (path) => {
          asked.push(path);
          return answer(path);
        },
      },
    );
    const { playground } = scope;
    expect(playground?.files).toEqual(["a.txt", "b.txt"]);
    expect(() => playground?.url("b.txt")).toThrow(
      'lazy file, which is there once `fetch("b.txt")`',
    );
    expect(asked).toEqual([]);
    const failed = await scope.fetch("b.txt").catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(TypeError);
    expect(String(failed)).toContain("b.txt: HTTP 500");
    answer = async () => new Blob(["B"]);
    const both = await Promise.all([scope.fetch("b.txt"), scope.fetch("./b.txt")]);
    expect(await Promise.all(both.map((r) => r.text()))).toEqual(["B", "B"]);
    // From then on it is a file like any other.
    expect(playground?.url("b.txt")).toBe("blob:test/b.txt");
    expect(await (await scope.fetch("blob:test/b.txt")).text()).toBe("B");
    expect(asked).toEqual(["b.txt", "b.txt"]);
    expect(refused).toEqual([]);
  });

  it("is started at once when the entry waits for nothing", async () => {
    await expect(world().started()).resolves.toBeUndefined();
  });

  it("is not started before the promises the entry gave `starting` resolve", async () => {
    const { scope, started } = world();
    let release = () => {};
    scope.playground?.starting(new Promise<void>((resolve) => (release = resolve)));
    let done = false;
    const waiting = started().then(() => {
      done = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(done).toBe(false);
    release();
    await waiting;
    expect(done).toBe(true);
  });

  it("counts a promise added while it waits, and fails with a rejection", async () => {
    const { scope, started } = world();
    let reject = (_: Error) => {};
    scope.playground?.starting(
      Promise.resolve().then(() =>
        scope.playground?.starting(new Promise<void>((_, r) => (reject = r))),
      ),
    );
    const waiting = started();
    await new Promise((resolve) => setTimeout(resolve, 10));
    reject(new Error("no module"));
    await expect(waiting).rejects.toThrow("no module");
  });
});

describe("the world of a worker that shares memory (D160)", () => {
  /** The world of a package with a threaded ES module, and the workers it starts. */
  function threaded(shares = true) {
    const made: { url: string; options: WorkerOptions | undefined }[] = [];
    class PlatformWorker {
      constructor(url: string, options?: WorkerOptions) {
        made.push({ url, options });
      }
    }
    const scope = {
      addEventListener: () => {},
      removeEventListener: () => {},
      onmessage: null,
      URL,
      Worker: PlatformWorker,
    } as unknown as WorldScope & { URL: typeof URL; Worker: typeof Worker };
    const paths = ["lib/engine.mjs", "lib/engine.worker.mjs"];
    installWorld(scope, {
      files: new Map(paths.map((path) => [path, new Blob([path])])),
      url: (path) => `blob:null/${path.replaceAll("/", "-")}`,
      refused: () => {},
      ...(shares ? { threads: (url: string) => void url } : {}),
    });
    // As a module of the package reads it: the blob: URL it was imported from.
    const meta = (scope as unknown as { playground: { url(path: string): string } }).playground.url(
      "lib/engine.mjs",
    );
    return { scope, made, meta };
  }

  it("finds a file beside the module that names it, and leaves every other URL to the platform", () => {
    const { scope, meta } = threaded();
    const href = (path: string, base?: string) => new scope.URL(path, base).href;
    expect(href("engine.worker.mjs", meta)).toBe("blob:null/lib-engine.worker.mjs");
    expect(href("../lib/engine.mjs", meta)).toBe(meta);
    expect(href("a", "https://example.org/b/")).toBe("https://example.org/b/a");
    expect(href("https://example.org/x", meta)).toBe("https://example.org/x");
    for (const none of ["absent.mjs", "100%.mjs"])
      expect(() => href(none, meta), none).toThrow(TypeError);
    expect(new scope.URL("https://example.org/")).toBeInstanceOf(URL);
  });

  it("starts a module worker as a classic one that imports the module, and a classic one as it is", async () => {
    const { scope, made, meta } = threaded();
    new scope.Worker(new scope.URL("engine.worker.mjs", meta), { type: "module", name: "t" });
    new scope.Worker("lib/engine.worker.mjs");
    expect(made[0]?.options).toEqual({ type: "classic", name: "t" });
    expect(made[0]?.url).toMatch(/^blob:/);
    const source = await (await fetch(made[0]?.url as string)).text();
    expect(source).toContain('("blob:null/lib-engine.worker.mjs")');
    expect(made[1]).toEqual({ url: "blob:null/lib-engine.worker.mjs", options: undefined });
  });

  it("changes neither where workers share no memory", () => {
    const { scope, made } = threaded(false);
    expect(scope.URL).toBe(URL);
    new scope.Worker("x.js", { type: "module" });
    expect(made).toEqual([{ url: "x.js", options: { type: "module" } }]);
  });
});

/** `answer`, a module that returns `value`: 39 bytes whatever the value. */
const answerWasm = (value: number) =>
  new Uint8Array([
    0,
    97,
    115,
    109,
    1,
    0,
    0,
    0,
    1,
    5,
    1,
    96,
    0,
    1,
    127,
    3,
    2,
    1,
    0,
    7,
    10,
    1,
    6,
    97,
    110,
    115,
    119,
    101,
    114,
    0,
    0,
    10,
    6,
    1,
    4,
    0,
    65,
    value,
    11,
  ]);
const answerOf = (instance: WebAssembly.Instance) => (instance.exports["answer"] as () => number)();

/** A worker scope with the platform's WebAssembly, whose own compilations are counted. */
function wasmWorld(frame: WebAssembly.Module | undefined) {
  const platform = {
    Module: WebAssembly.Module,
    compile: vi.fn(WebAssembly.compile),
    instantiate: WebAssembly.instantiate,
    compileStreaming: vi.fn(WebAssembly.compileStreaming),
    instantiateStreaming: WebAssembly.instantiateStreaming,
  };
  const asked: ({ bytes: number[] } | { file: string })[] = [];
  // The world changes its scope's Response: a class of the test's own keeps Node's as it is.
  class Scoped extends Response {}
  const scope = {
    addEventListener: () => {},
    removeEventListener: () => {},
    onmessage: null,
    WebAssembly: { ...platform },
    Response: Scoped,
  } as unknown as WorldScope & { WebAssembly: typeof platform; Response: typeof Response };
  installWorld(scope, {
    files: new Map([["answer.wasm", new Blob([answerWasm(42)])]]),
    url: (path) => `blob:test/${path}`,
    refused: () => {},
    compiled: async (of, options) => {
      const module = frame === undefined ? {} : { module: frame };
      if ("file" in of) {
        asked.push({ file: of.file, ...(options ? { options } : {}) });
        return module;
      }
      // Read after the call returned: the world sends a copy of its own.
      await Promise.resolve();
      asked.push({ bytes: [...new Uint8Array(of.bytes)], ...(options ? { options } : {}) });
      return { ...module, bytes: of.bytes };
    },
  });
  return { scope, platform, asked };
}

const wasmType = { headers: { "Content-Type": "application/wasm" } };

describe("the world's WebAssembly (D161)", () => {
  it("takes the frame's Module for a package file and compiles none itself", async () => {
    const frame = await WebAssembly.compile(answerWasm(42));
    const { scope, platform, asked } = wasmWorld(frame);
    const wasm = scope.WebAssembly;
    const bytes = answerWasm(42);
    const compiled = wasm.compile(bytes, null as unknown as undefined);
    // The bytes as they were at the call, as the platform takes them.
    bytes[37] = 7;
    expect(await compiled).toBe(frame);
    // A file `fetch` gave, with options: asked for by its path, and never read.
    const fetched = await scope.fetch("answer.wasm");
    const options = { builtins: ["js-string"], importedStringConstants: "str" };
    const streamed = await wasm.instantiateStreaming(fetched, {}, options);
    expect(streamed.module).toBe(frame);
    expect(answerOf(streamed.instance)).toBe(42);
    expect(fetched.bodyUsed).toBe(true);
    // Its Blob, in a Response of the worker's, and a clone: the same file.
    const blob = await (await scope.fetch("answer.wasm")).blob();
    expect(await wasm.compileStreaming?.(new scope.Response(blob, wasmType))).toBe(frame);
    const clone = (await scope.fetch("answer.wasm")).clone();
    expect(await wasm.compileStreaming?.(clone)).toBe(frame);
    // A Response of bytes the worker made: asked for by its bytes.
    expect(await wasm.compileStreaming?.(new scope.Response(answerWasm(42), wasmType))).toBe(frame);
    expect(platform.compile).not.toHaveBeenCalled();
    expect(platform.compileStreaming).not.toHaveBeenCalled();
    expect(asked).toEqual([
      { bytes: [...answerWasm(42)] },
      { file: "answer.wasm", options },
      { file: "answer.wasm" },
      { file: "answer.wasm" },
      { bytes: [...answerWasm(42)] },
    ]);
  });

  it("compiles here what the frame does not give, and asks nothing for bytes of no file's size", async () => {
    const { scope, platform, asked } = wasmWorld(undefined);
    const wasm = scope.WebAssembly;
    const own = await wasm.instantiate(answerWasm(7));
    expect(answerOf((own as WebAssembly.WebAssemblyInstantiatedSource).instance)).toBe(7);
    expect(platform.compile).toHaveBeenCalledTimes(1);
    // A file the frame does not give streams, unread, into the platform's compiler.
    expect(await wasm.compileStreaming?.(scope.fetch("answer.wasm"))).toBeInstanceOf(
      WebAssembly.Module,
    );
    expect(platform.compileStreaming).toHaveBeenCalledTimes(1);
    expect(asked).toEqual([{ bytes: [...answerWasm(7)] }, { file: "answer.wasm" }]);
    // A package file in a Response the platform refuses: its own error, nothing asked.
    const file = await (await scope.fetch("answer.wasm")).blob();
    const used = await scope.fetch("answer.wasm");
    await used.arrayBuffer();
    const locked = await scope.fetch("answer.wasm");
    locked.body?.getReader();
    const typed = (type: string) => new scope.Response(file, { headers: { "Content-Type": type } });
    for (const refused of [
      typed("text/plain"),
      typed("application/wasm; charset=utf-8"),
      typed("application/wasm;"),
      new scope.Response(file, { ...wasmType, status: 404 }),
      used,
      locked,
    ])
      await expect(wasm.compileStreaming?.(refused)).rejects.toThrow(TypeError);
    // A Response made of a Response holds its text, not the file.
    const fetched = (await scope.fetch("answer.wasm")) as unknown as BodyInit;
    const wrapped = new scope.Response(fetched, wasmType);
    await expect(wasm.compileStreaming?.(wrapped)).rejects.toThrow(WebAssembly.CompileError);
    expect(asked).toHaveLength(2);
    // Bytes of no file's size go to the platform as they are, not copied.
    const longer = new Uint8Array([...answerWasm(42), 0, 0]);
    await expect(wasm.compile(longer)).rejects.toThrow(WebAssembly.CompileError);
    expect(platform.compile.mock.calls.at(-1)?.[0]).toBe(longer);
    // A Response from the network streams into the platform's compiler.
    const remote = new scope.Response(answerWasm(42), wasmType);
    Object.defineProperty(remote, "url", { value: "https://example.org/a.wasm" });
    await wasm.compileStreaming?.(remote);
    expect(platform.compileStreaming).toHaveBeenCalledTimes(8);
    expect(asked).toHaveLength(2);
  });
});
