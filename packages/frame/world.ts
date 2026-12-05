/**
 * The world a package's worker runs in (docs/protocol.md §3.1), installed
 * before its entry: `fetch` of its own files and nothing else, `importScripts`
 * of its own scripts, `self.playground.{files,url,starting}`, and its first
 * messages kept until it listens. Shared by the sandbox frame's bootstrap (a blob:
 * worker in the browser) and the conformance kit (a Node worker thread), so
 * that the kit checks a package in the world it will have.
 *
 * This file is put into the worker as source (`installWorld.toString()`), so
 * it uses nothing from outside its own body.
 */

export interface WorldScope {
  fetch: (input: unknown, init?: unknown) => Promise<Response>;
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
