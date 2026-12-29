/**
 * The world a package's worker runs in (docs/protocol.md §3.1), installed
 * before its entry: `fetch` of its own files and nothing else, a lazy one once
 * it is asked for (docs/plan.md D189), `importScripts` of its own scripts, `self.playground.{files,url,starting}`, its first
 * messages kept until it listens, and, in the sandbox frame, the frame's
 * compiled WebAssembly for the package's files (docs/plan.md D161); where
 * workers share memory, what an Emscripten `-pthread` build starts its threads
 * with (D160). Shared by
 * the sandbox frame's bootstrap (a blob: worker in the browser) and the
 * conformance kit (a Node worker thread), so that the kit checks a package in
 * the world it will have.
 *
 * This file is put into the worker as source (`installWorld.toString()`), so
 * it uses nothing from outside its own body.
 */
import type { World } from "../protocol/world.ts";

/** The asynchronous half of the `WebAssembly` namespace, as the world replaces it. */
export interface WorldWasm {
  Module: typeof WebAssembly.Module;
  compile(bytes: BufferSource, options?: CompileOptions): Promise<WebAssembly.Module>;
  instantiate(
    source: BufferSource | WebAssembly.Module,
    imports?: WebAssembly.Imports,
    options?: CompileOptions,
  ): Promise<WebAssembly.WebAssemblyInstantiatedSource | WebAssembly.Instance>;
  compileStreaming?(
    source: Response | PromiseLike<Response>,
    options?: CompileOptions,
  ): Promise<WebAssembly.Module>;
  instantiateStreaming?(
    source: Response | PromiseLike<Response>,
    imports?: WebAssembly.Imports,
    options?: CompileOptions,
  ): Promise<WebAssembly.WebAssemblyInstantiatedSource>;
}

type CompileOptions = WebAssembly.WebAssemblyCompileOptions;

export interface WorldScope {
  fetch: (input: unknown, init?: unknown) => Promise<Response>;
  WebAssembly?: WorldWasm;
  Response?: typeof Response;
  URL?: typeof URL;
  Worker?: typeof Worker;
  importScripts?: (...urls: string[]) => void;
  addEventListener(type: string, listener: unknown, options?: unknown): void;
  removeEventListener(type: string, listener: unknown, options?: unknown): void;
  onmessage: unknown;
  playground?: World;
}

export interface WorldOptions {
  /** The package's files, by path; a lazy one from when it came. */
  files: Map<string, Blob>;
  /**
   * The files that come when the worker first fetches them (D189): their paths, and what gets
   * one. `get` rejects with why it did not come; the next `fetch` asks again.
   */
  lazy?: { readonly paths: readonly string[]; get(path: string): Promise<Blob> };
  /** A URL a loader may fetch or import for a file: a blob: URL in the browser. */
  url(path: string): string;
  /** The platform's own importScripts, for URLs from `url`. */
  importScripts?: (url: string) => void;
  /** A fetch the worker attempted that the world refused: the kit fails on it. */
  refused(what: string): void;
  /**
   * Origins `fetch` may reach besides the package's files (`sandbox.network`, D105): exact
   * origins, as the frame's policy lists them. None by default. The browser's policy
   * (`connect-src`) is what holds the line; the world only passes a listed origin on.
   */
  network?: readonly string[];
  /**
   * The workers here share memory (an isolated frame, D160): module workers start from the
   * package's files, and `new URL(path, import.meta.url)` finds a file beside the module.
   */
  threads?: boolean;
  /** The word the frame writes to interrupt this worker (D165). */
  interrupt?: Int32Array;
  /** The canvas that the page hands over for a run (D203). */
  canvas?: (request: number) => Promise<OffscreenCanvas>;
  /** Hands over the last picture of that canvas (D203): once for a run, before its answer. */
  picture?: (request: number, picture: ImageBitmap) => void;
  /**
   * The frame's compilation of one of the package's files (D161), named by its path or by bytes
   * that may be one (transferred to the frame, and given back), with the compile options: its
   * Module, if it has one. Absent where the frame compiles nothing: the `plain` policy, the
   * conformance kit.
   */
  compiled?: (
    of: { file: string } | { bytes: ArrayBuffer },
    options: CompileOptions | undefined,
  ) => Promise<{ module?: WebAssembly.Module; bytes?: ArrayBuffer }>;
}

/**
 * Installs the world. Answers a function that resolves once every promise the
 * entry passed to `self.playground.starting` has: the worker is not ready
 * before, and a rejection makes it unavailable (docs/protocol.md §3.1).
 */
export function installWorld(scope: WorldScope, options: WorldOptions): () => Promise<void> {
  const { files } = options;
  const starting: PromiseLike<unknown>[] = [];
  const urls = new Map<string, string>();
  const urlOf = (path: string): string => {
    let url = urls.get(path);
    if (url === undefined) {
      url = options.url(path);
      urls.set(path, url);
    }
    return url;
  };
  const byUrl = new Map<string, string>();
  for (const path of files.keys()) byUrl.set(urlOf(path), path);
  /** The sizes of the files that are here: only bytes of one are asked of the frame (below). */
  const sizes = new Set([...files.values()].map((blob) => blob.size));

  const lazy = new Set(options.lazy?.paths);
  /** The lazy files on their way: whoever asks for one meanwhile waits for the same. */
  const coming = new Map<string, Promise<Blob>>();
  const come = (path: string): Promise<Blob> => {
    let file = coming.get(path);
    if (file === undefined) {
      file = (options.lazy as NonNullable<WorldOptions["lazy"]>).get(path).then(
        (blob) => {
          coming.delete(path);
          files.set(path, blob);
          sizes.add(blob.size);
          byUrl.set(urlOf(path), path);
          return blob;
        },
        (error: unknown) => {
          coming.delete(path);
          // As a request that failed: the platform's `fetch` rejects with a TypeError.
          throw new TypeError(error instanceof Error ? error.message : String(error));
        },
      );
      coming.set(path, file);
    }
    return file;
  };
  /** What a file that is not here is not good for: `use` cannot wait for it. */
  const notHere = (use: string, path: string) =>
    new TypeError(
      `${use}: ${path} is a lazy file, which is there once \`fetch("${path}")\` resolved`,
    );

  /** A package path for whatever the worker asked for, or undefined. */
  const resolve = (input: unknown): string | undefined => {
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : typeof input === "object" && input !== null && "url" in input
            ? String((input as { url: unknown }).url)
            : String(input);
    const known = byUrl.get(raw);
    if (known !== undefined) return known;
    const path = raw.replace(/^\.\//, "");
    return files.has(path) || lazy.has(path) ? path : undefined;
  };

  const types: Record<string, string> = {
    wasm: "application/wasm",
    js: "text/javascript",
    mjs: "text/javascript",
    json: "application/json",
  };

  /**
   * The package file a Response or Blob holds as it is: a Response `fetch` made for one, and,
   * where the frame compiles (below), what `blob()` and `clone()` make of such a Response and a
   * Response made of such a Blob. A Blob does not change, so neither does what it holds.
   */
  const held = new WeakMap<object, string>();
  const Made = scope.Response ?? Response;

  const listed = new Set(options.network ?? []);
  const platformFetch = scope.fetch?.bind(scope);
  /** The request for a listed origin, or undefined for any other. */
  const remote = (input: unknown): string | undefined => {
    if (listed.size === 0 || platformFetch === undefined) return undefined;
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : typeof input === "object" && input !== null && "url" in input
            ? String((input as { url: unknown }).url)
            : undefined;
    if (raw === undefined) return undefined;
    try {
      const url = new URL(raw);
      return listed.has(url.origin) ? url.href : undefined;
    } catch {
      return undefined;
    }
  };

  const answer = (path: string, blob: Blob): Response => {
    const type = types[path.slice(path.lastIndexOf(".") + 1)] ?? "application/octet-stream";
    const response = new Made(blob, { headers: { "Content-Type": type } });
    held.set(response, path);
    return response;
  };

  scope.fetch = (input: unknown, init?: unknown) => {
    const path = resolve(input);
    if (path === undefined) {
      const href = remote(input);
      if (href !== undefined) {
        // No cookies, no referrer, whatever the program asked: the origin gets the request alone.
        const safe: RequestInit = { credentials: "omit", referrerPolicy: "no-referrer" };
        return typeof input === "object" &&
          input !== null &&
          "url" in input &&
          !(input instanceof URL)
          ? platformFetch(new Request(input as Request, { ...(init as object), ...safe }))
          : platformFetch(href, { ...(init as object), ...safe });
      }
      options.refused(String(input instanceof URL ? input.href : input));
      return Promise.reject(
        new TypeError(
          "no network: a program here can fetch only the files that came with its language",
        ),
      );
    }
    const blob = files.get(path);
    return blob === undefined
      ? come(path).then((file) => answer(path, file))
      : Promise.resolve(answer(path, blob));
  };

  const platformImport = options.importScripts;
  if (platformImport) {
    scope.importScripts = (...requested: string[]) => {
      for (const r of requested) {
        const path = resolve(r);
        if (path === undefined) {
          options.refused(r);
          throw new TypeError(`importScripts: ${r} is not one of the package's files`);
        }
        if (!files.has(path)) throw notHere("importScripts", path);
        platformImport(urlOf(path));
      }
    };
  }

  scope.playground = Object.freeze({
    files: Object.freeze([...files.keys(), ...lazy]),
    url: (path: string) => {
      if (!files.has(path)) {
        if (lazy.has(path)) throw notHere("playground.url", path);
        throw new TypeError(`${path} is not one of the package's files`);
      }
      return urlOf(path);
    },
    starting: (promise: PromiseLike<unknown>) => {
      starting.push(promise);
    },
    ...(options.interrupt ? { interrupt: options.interrupt } : {}),
    ...(options.canvas ? { canvas: options.canvas } : {}),
    ...(options.picture ? { picture: options.picture } : {}),
  });

  // Threads (D160): an Emscripten `-pthread` ES module names its own file with
  // `new URL("x.mjs", import.meta.url)` and starts it as module workers. A `blob:` URL is no base for
  // a path, and a browser refuses a module worker from one in an opaque origin: so the path is
  // found beside the module among the package's files, and a classic worker imports the module.
  const PlatformURL = scope.URL;
  const PlatformWorker = scope.Worker;
  if (options.threads && PlatformURL !== undefined && PlatformWorker !== undefined) {
    /**
     * The first code of the classic worker that stands for a module worker, put there as source: it
     * uses nothing from outside its body. It keeps the messages that come while the module loads and
     * gives them to it in their order, as a module worker's own queue does.
     */
    const bootModule = (url: string) => {
      const early: MessageEvent[] = [];
      const keep = (event: MessageEvent) => {
        event.stopImmediatePropagation();
        early.push(event);
      };
      addEventListener("message", keep);
      import(/* @vite-ignore */ url).then(
        () => {
          removeEventListener("message", keep);
          for (const { data, ports } of early)
            dispatchEvent(new MessageEvent("message", { data, ports: [...ports] }));
        },
        // An error of the worker, as a module that does not load is one.
        (error: unknown) => reportError(error),
      );
    };
    /** The URL of the package's file that `path` names beside the file at `base`; undefined for anything else. */
    const beside = (path: unknown, base: unknown): string | undefined => {
      const from = byUrl.get(String(base));
      if (from === undefined || /^[a-z][a-z0-9+.-]*:|^\//i.test(String(path))) return undefined;
      // A host that is never asked: only the path's dots are resolved.
      const { pathname } = new PlatformURL(String(path), `http://package.invalid/${from}`);
      try {
        const file = decodeURIComponent(pathname.slice(1));
        return files.has(file) ? urlOf(file) : undefined;
      } catch {
        // A stray `%`: no file's name, so the platform answers, with its `TypeError`.
        return undefined;
      }
    };
    scope.URL = new Proxy(PlatformURL, {
      construct(target, args, newTarget) {
        const known = args.length > 1 ? beside(args[0], args[1]) : undefined;
        return Reflect.construct(target, known === undefined ? args : [known], newTarget) as URL;
      },
    });
    const boots = new Map<string, string>();
    const bootOf = (url: string): string => {
      let boot = boots.get(url);
      if (boot === undefined) {
        const source = `(${bootModule.toString()})(${JSON.stringify(url)});`;
        boot = PlatformURL.createObjectURL(new Blob([source], { type: "text/javascript" }));
        boots.set(url, boot);
      }
      return boot;
    };
    scope.Worker = new Proxy(PlatformWorker, {
      construct(target, args, newTarget) {
        const [input, given] = args as [unknown, WorkerOptions | undefined];
        const path = resolve(input);
        if (path !== undefined && !files.has(path)) throw notHere("new Worker", path);
        const url = path === undefined ? String(input) : urlOf(path);
        // Only a `blob:` URL: the frame's policy refuses any other, as it did.
        const booted = given?.type === "module" && url.startsWith("blob:");
        const started = booted ? [bootOf(url), { ...given, type: "classic" }] : [url, given];
        return Reflect.construct(target, started, newTarget) as Worker;
      },
    });
  }

  // WebAssembly (D161): one of the package's files comes compiled from the frame, which compiled
  // it from the file it holds and keeps the Module for as long as it lives, so a worker started
  // again compiles nothing twice. A Response that holds a package file asks for it by its path and
  // is never read; other bytes the size of a file go to the frame, which tells them apart by their
  // sha256. Anything else compiles here, as does `new WebAssembly.Module`, which cannot wait.
  const wasm = scope.WebAssembly;
  const ask = options.compiled;
  if (wasm !== undefined && ask !== undefined) {
    const platform = {
      Module: wasm.Module,
      compile: wasm.compile,
      instantiate: wasm.instantiate,
      compileStreaming: wasm.compileStreaming,
      Response: scope.Response,
      /** Every Response's class, `clone()`'s too: a subclass's instances are its instances. */
      AnyResponse: Response,
      Blob,
    };
    if (platform.Response !== undefined) {
      // A WeakMap holds no primitive: `get` of one is undefined.
      const kept = (from: unknown, made: object) => {
        const path = held.get(from as object);
        if (path !== undefined) held.set(made, path);
      };
      const { blob, clone } = platform.Response.prototype;
      platform.Response.prototype.blob = function (this: Response) {
        return blob.call(this).then((made) => {
          kept(this, made);
          return made;
        });
      };
      platform.Response.prototype.clone = function (this: Response) {
        const made = clone.call(this);
        kept(this, made);
        return made;
      };
      // A Proxy, so that every Response the worker makes of a package file's Blob is known.
      // `Response.prototype.constructor` stays the platform's class: no package was seen to care.
      scope.Response = new Proxy(platform.Response, {
        construct(target, args, newTarget) {
          const made = Reflect.construct(target, args, newTarget) as Response;
          // Only a Blob holds the file's bytes as they are; a Response body is its text.
          if (args[0] instanceof platform.Blob) kept(args[0], made);
          return made;
        },
      });
    }
    /** The options as the platform reads them (a WebIDL dictionary); throws where it would. */
    const read = (given: unknown): CompileOptions | undefined => {
      if (given === undefined || given === null) return undefined;
      if (Object(given) !== given) throw new TypeError("the compile options are not an object");
      const { builtins, importedStringConstants: constants } = given as CompileOptions;
      return {
        ...(builtins === undefined ? {} : { builtins: Array.from(builtins, String) }),
        ...(constants === undefined
          ? {}
          : { importedStringConstants: constants === null ? null : String(constants) }),
      };
    };
    /** A copy of a BufferSource's bytes, taken at the call as the platform takes its own. */
    const copy = (source: unknown): Uint8Array<ArrayBuffer> | undefined =>
      source instanceof ArrayBuffer
        ? new Uint8Array(source).slice()
        : ArrayBuffer.isView(source)
          ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice()
          : undefined;
    /**
     * The frame's Module for `bytes` if they are a file it holds, else the platform's. `bytes` is
     * the world's own copy, whole: it goes to the frame and comes back.
     */
    const moduleOf = async (bytes: Uint8Array<ArrayBuffer>, opts: CompileOptions | undefined) => {
      if (!sizes.has(bytes.byteLength)) return platform.compile(bytes, opts);
      const answer = await ask({ bytes: bytes.buffer }, opts);
      if (answer.module !== undefined) return answer.module;
      if (answer.bytes === undefined) throw new TypeError("the frame did not give the bytes back");
      return platform.compile(answer.bytes, opts);
    };
    const compile = (source: BufferSource, given?: CompileOptions) => {
      let bytes: Uint8Array<ArrayBuffer> | undefined;
      let opts: CompileOptions | undefined;
      try {
        // Only bytes of a file's size are copied: a program compiled at each Run is not.
        const size = (source as { byteLength?: unknown } | null)?.byteLength;
        bytes = typeof size === "number" && sizes.has(size) ? copy(source) : undefined;
        opts = read(given);
      } catch {
        bytes = undefined;
      }
      // Not bytes of a file's size, or options the platform refuses: its own answer and error.
      return bytes === undefined ? platform.compile(source, given) : moduleOf(bytes, opts);
    };
    const instantiated = async (module: WebAssembly.Module, imports?: WebAssembly.Imports) => ({
      module,
      instance: (await platform.instantiate(module, imports)) as WebAssembly.Instance,
    });
    wasm.compile = compile;
    wasm.instantiate = (source, imports, given) =>
      source instanceof platform.Module
        ? platform.instantiate(source, imports)
        : compile(source, given).then((module) => instantiated(module, imports));
    const streamed = platform.compileStreaming;
    const Platform = platform.Response === undefined ? undefined : platform.AnyResponse;
    if (streamed !== undefined && Platform !== undefined) {
      const fromResponse = async (
        source: Response | PromiseLike<Response>,
        given?: CompileOptions,
      ) => {
        const response = await source;
        let opts: CompileOptions | undefined;
        try {
          opts = read(given);
        } catch {
          return streamed(response, given);
        }
        // Only a Response the platform would compile (a type of exactly `application/wasm`, in
        // any case; a body neither read nor locked); any other streams into it, for its error.
        if (
          !(response instanceof Platform) ||
          !response.ok ||
          response.bodyUsed ||
          response.body?.locked === true ||
          !/^application\/wasm$/i.test(response.headers.get("Content-Type") ?? "")
        )
          return streamed(response, given);
        const file = held.get(response);
        if (file !== undefined) {
          const answer = await ask({ file }, opts);
          if (answer.module === undefined) return streamed(response, given);
          // Used, as the platform leaves it, but never read.
          void response.body?.cancel().catch(() => {});
          return answer.module;
        }
        // Bytes in memory (a Response the worker made) can be one of the package's files; one
        // from the network streams into the platform's own compiler.
        return response.url === ""
          ? moduleOf(new Uint8Array(await response.arrayBuffer()), opts)
          : streamed(response, given);
      };
      wasm.compileStreaming = fromResponse;
      wasm.instantiateStreaming = (source, imports, given) =>
        fromResponse(source, given).then((module) => instantiated(module, imports));
    }
  }

  // Messages: only strings (JSON-RPC) reach the worker's listeners, and those
  // that arrive before it listens wait for it.
  const listeners = new Set<(event: MessageEvent) => void>();
  let handler: ((event: MessageEvent) => void) | null = null;
  const queue: MessageEvent[] = [];
  const deliver = (event: MessageEvent) => {
    for (const listener of [...listeners]) listener.call(scope, event);
    handler?.call(scope, event);
  };
  const listening = () => listeners.size > 0 || handler !== null;
  const flush = () =>
    queueMicrotask(() => {
      while (listening() && queue.length > 0) deliver(queue.shift() as MessageEvent);
    });
  const nativeAdd = scope.addEventListener.bind(scope);
  const nativeRemove = scope.removeEventListener.bind(scope);
  nativeAdd("message", (event: MessageEvent) => {
    if (typeof event.data !== "string") return;
    if (listening()) deliver(event);
    else queue.push(event);
  });
  scope.addEventListener = (type: string, listener: unknown, opts?: unknown) => {
    if (type !== "message") return nativeAdd(type, listener, opts);
    if (typeof listener === "function") listeners.add(listener as (e: MessageEvent) => void);
    else if (typeof listener === "object" && listener !== null && "handleEvent" in listener) {
      const object = listener as { handleEvent(e: MessageEvent): void };
      listeners.add((e) => object.handleEvent(e));
    }
    flush();
  };
  scope.removeEventListener = (type: string, listener: unknown, opts?: unknown) => {
    if (type !== "message") return nativeRemove(type, listener, opts);
    listeners.delete(listener as (e: MessageEvent) => void);
  };
  Object.defineProperty(scope, "onmessage", {
    configurable: true,
    get: () => handler,
    set: (value: unknown) => {
      handler = typeof value === "function" ? (value as (e: MessageEvent) => void) : null;
      flush();
    },
  });

  return async () => {
    // Promises the entry adds while it waits count too.
    for (let i = 0; i < starting.length; i++) await starting[i];
  };
}
