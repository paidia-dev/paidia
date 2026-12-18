/**
 * The world a package's worker runs in (docs/protocol.md §3.1), installed
 * before its entry: `fetch` of its own files and nothing else, `importScripts`
 * of its own scripts, `self.playground.{files,url,starting}`, its first
 * messages kept until it listens, and, in the sandbox frame, the frame's
 * compiled WebAssembly for the package's files (docs/plan.md D161). Shared by the sandbox frame's bootstrap (a blob:
 * worker in the browser) and the conformance kit (a Node worker thread), so
 * that the kit checks a package in the world it will have.
 *
 * This file is put into the worker as source (`installWorld.toString()`), so
 * it uses nothing from outside its own body.
 */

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
  importScripts?: (...urls: string[]) => void;
  addEventListener(type: string, listener: unknown, options?: unknown): void;
  removeEventListener(type: string, listener: unknown, options?: unknown): void;
  onmessage: unknown;
  playground?: {
    files: readonly string[];
    url(path: string): string;
    starting(promise: PromiseLike<unknown>): void;
    /** Only in the conformance kit's Node world (docs/protocol.md §3.1). */
    node?: { getBuiltinModule(id: string): unknown };
  };
}

export interface WorldOptions {
  /** The package's files, by path. */
  files: Map<string, Blob>;
  /** A URL a loader may fetch or import for a file: a blob: URL in the browser. */
  url(path: string): string;
  /** The platform's own importScripts, for URLs from `url`. */
  importScripts?: (url: string) => void;
  /** A fetch the worker attempted that the world refused: the kit fails on it. */
  refused(what: string): void;
  /** Node's module loader, under the conformance kit only: `self.playground.node`. */
  node?: { getBuiltinModule(id: string): unknown };
  /**
   * Origins `fetch` may reach besides the package's files (`sandbox.network`, D105): exact
   * origins, as the frame's policy lists them. None by default. The browser's policy
   * (`connect-src`) is what holds the line; the world only passes a listed origin on.
   */
  network?: readonly string[];
  /**
   * The frame's compilation of bytes that may be one of the package's files (D161): the bytes go
   * to the frame (transferred) with the compile options, and come back with its Module for them,
   * if it has one. Absent where the frame compiles nothing: the `plain` policy, the conformance kit.
   */
  compiled?: (
    bytes: ArrayBuffer,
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
    return files.has(path) ? path : undefined;
  };

  const types: Record<string, string> = {
    wasm: "application/wasm",
    js: "text/javascript",
    mjs: "text/javascript",
    json: "application/json",
  };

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

  scope.fetch = (input: unknown, init?: unknown) => {
    const path = resolve(input);
    const blob = path === undefined ? undefined : files.get(path);
    if (path === undefined || blob === undefined) {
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
      return Promise.reject(new TypeError("a playground's worker fetches only its own files"));
    }
    const type = types[path.slice(path.lastIndexOf(".") + 1)] ?? "application/octet-stream";
    return Promise.resolve(new Response(blob, { headers: { "Content-Type": type } }));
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
        platformImport(urlOf(path));
      }
    };
  }

  scope.playground = Object.freeze({
    files: Object.freeze([...files.keys()]),
    url: (path: string) => {
      if (!files.has(path)) throw new TypeError(`${path} is not one of the package's files`);
      return urlOf(path);
    },
    starting: (promise: PromiseLike<unknown>) => {
      starting.push(promise);
    },
    ...(options.node ? { node: options.node } : {}),
  });

  // WebAssembly (D161): bytes that are one of the package's files come compiled from the frame,
  // which compiled them from the file it holds and keeps the Module for as long as it lives, so a
  // worker started again compiles nothing twice. Other bytes compile here, as does
  // `new WebAssembly.Module`, which cannot wait for the frame. The frame tells them apart by
  // their sha256.
  const wasm = scope.WebAssembly;
  const ask = options.compiled;
  if (wasm !== undefined && ask !== undefined) {
    const platform = {
      Module: wasm.Module,
      compile: wasm.compile,
      instantiate: wasm.instantiate,
      compileStreaming: wasm.compileStreaming,
    };
    const sizes = new Set([...files.values()].map((blob) => blob.size));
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
      const answer = await ask(bytes.buffer, opts);
      if (answer.module !== undefined) return answer.module;
      if (answer.bytes === undefined) throw new TypeError("the frame did not give the bytes back");
      return platform.compile(answer.bytes, opts);
    };
    const compile = (source: BufferSource, given?: CompileOptions) => {
      let bytes: Uint8Array<ArrayBuffer> | undefined;
      let opts: CompileOptions | undefined;
      try {
        bytes = copy(source);
        opts = read(given);
      } catch {
        bytes = undefined;
      }
      // Not bytes, or options the platform refuses: its own answer, its own error.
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
    if (streamed !== undefined) {
      const fromResponse = async (
        source: Response | PromiseLike<Response>,
        given?: CompileOptions,
      ) => {
        const response = await source;
        const type = response instanceof Response ? response.headers.get("Content-Type") : null;
        let opts: CompileOptions | undefined;
        try {
          opts = read(given);
        } catch {
          return streamed(response, given);
        }
        // Bytes in memory (a Response the worker made, or `fetch` of a package file) can be one of
        // the package's files; one from the network streams into the platform's own compiler, as
        // does one the platform refuses, for its own error.
        return response instanceof Response &&
          response.url === "" &&
          response.ok &&
          !response.bodyUsed &&
          /^application\/wasm\s*(;|$)/i.test(type ?? "")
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
