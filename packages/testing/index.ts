/**
 * `@paidia/core/testing` (docs/plan.md D69): what a project needs to test, in
 * a real browser, a page that has playgrounds, without knowing how the
 * elements work inside. A language package's own repository uses it the same
 * way as this one:
 *
 *   import { openPage, playground, startTestServer } from "@paidia/core/testing";
 *
 *   const server = await startTestServer({ dir: "dist" });        // a built directory
 *   await openPage(page, `${server.url}/index.html`);             // not `page.goto`: see `openPage`
 *   const p = playground(page);                                   // the first <paidia-playground>
 *   await p.ready();
 *   await p.setCode('print "hi"');
 *   const run = await p.run("run");
 *   expect(run.status).toBe("ok");
 *
 * It drives the elements only through their public API (`docs/elements.md`):
 * the element's `value` and `ready`, and the model `ready` resolves with
 * (D137); it reads nothing but the directory the server serves. `page` is a
 * Playwright `Page`, or anything with `evaluate` and `waitForFunction`
 * (`openPage`: with the members of `OpeningPage`).
 */
import type { OutputSnapshot, PlaygroundModel, PlaygroundState } from "../core/facade.ts";

export {
  type Mode,
  startTestServer,
  type TestServer,
  type TestServerOptions,
} from "./serve.ts";

/** The part of a Playwright `Page` this module uses. */
export interface BrowserPage {
  evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
  waitForFunction<A>(
    fn: (arg: A) => unknown,
    arg: A,
    options?: { timeout?: number },
  ): Promise<unknown>;
}

/** The part of a Playwright `Page` that `openPage` uses. */
export interface OpeningPage {
  goto(url: string, options: { waitUntil: "commit" }): Promise<unknown>;
  route(url: string, handler: (route: OpeningRoute) => Promise<void>): Promise<unknown>;
  unroute(url: string, handler: (route: OpeningRoute) => Promise<void>): Promise<void>;
  waitForLoadState(): Promise<void>;
}

/** The part of a Playwright `Route` that `openPage` uses. */
export interface OpeningRoute {
  fallback(): Promise<void>;
}

/**
 * Opens `url` in place of `page.goto`, which can wait for ever in WebKit: a page with
 * `Cross-Origin-Opener-Policy`, as the test server sends it, moves the tab to a new process, and on a
 * loaded machine the answer can come before the old process has reported the request; it then drops
 * the navigation, and Playwright does not hear of it. Here the request is reported before it is sent.
 * It is held only until the page commits, since a page with a route has no HTTP cache. Resolves once
 * the page has loaded, or with `until: "commit"` as soon as its document arrives.
 */
export async function openPage(
  page: OpeningPage,
  url: string,
  until: "load" | "commit" = "load",
): Promise<void> {
  const document = new URL(url);
  document.hash = "";
  const reported = (route: OpeningRoute): Promise<void> => route.fallback();
  await page.route(document.href, reported);
  try {
    await page.goto(url, { waitUntil: "commit" });
  } finally {
    await page.unroute(document.href, reported);
  }
  if (until === "load") await page.waitForLoadState();
}

interface Host extends HTMLElement {
  [member: string]: unknown;
}

export interface PlaygroundHandle {
  /** Waits until the element has made its model and drawn its editor. */
  ready(options?: { timeoutMs?: number }): Promise<void>;
  code(): Promise<string>;
  /** Replaces the code, as a page's script would (`element.code = …`). */
  setCode(code: string): Promise<void>;
  /** Runs; resolves with the output's snapshot once the run is done. */
  run(output?: string, options?: { args?: unknown }): Promise<OutputSnapshot>;
  /** An output's current snapshot (`idle` before it ran). */
  output(id: string): Promise<OutputSnapshot>;
  /** Waits until an output has a status other than `idle` and `running`. */
  settled(id: string, options?: { timeoutMs?: number }): Promise<OutputSnapshot>;
  /** The model's `state`. */
  state(): Promise<PlaygroundState>;
  /**
   * The language server's diagnostics for the code as it is now: `diagnosticsSettled()` of the model's
   * `lsp` feature. After a run it starts a server that waits for the reader (D178), and waits for its
   * answer. Before a run it is empty, and so it is below the editor's rung `full`.
   */
  diagnostics(): Promise<unknown[]>;
  /** Any method of the model (`await element.ready`), by name; what it returns crosses to the test as data. */
  call(method: string, ...args: unknown[]): Promise<unknown>;
  /** Any property of the model (`await element.ready`), as data: `get("code")`, `get("snapshot")`. */
  get(property: string): Promise<unknown>;
  /** Events of one type fired on the element so far, from `listen()` on. */
  listen(type: string): Promise<void>;
  events(type: string): Promise<unknown[]>;
}

const DEFAULT_TIMEOUT = 30_000;

/** A handle on the `<paidia-playground>` that `selector` finds first (default: the page's first). */
export function playground(page: BrowserPage, selector = "paidia-playground"): PlaygroundHandle {
  const call = (method: string, ...args: unknown[]) =>
    page.evaluate(
      async ([sel, name, rest]: [string, string, unknown[]]) => {
        const el = document.querySelector(sel) as Host | null;
        if (!el) throw new Error(`no element matches ${sel}`);
        const model = (await el["ready"]) as Record<string, unknown>;
        return await (model[name] as (...a: unknown[]) => unknown).apply(model, rest);
      },
      [selector, method, args] as [string, string, unknown[]],
    );
  const get = (property: string) =>
    page.evaluate(
      async ([sel, name]: [string, string]) => {
        const el = document.querySelector(sel) as Host | null;
        if (!el) throw new Error(`no element matches ${sel}`);
        return ((await el["ready"]) as Record<string, unknown>)[name];
      },
      [selector, property] as [string, string],
    );
  const ready = async (options?: { timeoutMs?: number }) => {
    await page.waitForFunction(
      (sel: string) => {
        const el = document.querySelector(sel) as Host | null;
        const model = el?.["playground"] as { state: { editorReady?: boolean } } | undefined;
        return model?.state.editorReady === true;
      },
      selector,
      { timeout: options?.timeoutMs ?? DEFAULT_TIMEOUT },
    );
  };
  const settled = async (id: string, options?: { timeoutMs?: number }) => {
    await page.waitForFunction(
      ([sel, output]: [string, string]) => {
        const el = document.querySelector(sel) as Host | null;
        const model = el?.["playground"] as { output(id: string): { status: string } } | undefined;
        const snapshot = model?.output(output);
        return (
          snapshot !== undefined && snapshot.status !== "idle" && snapshot.status !== "running"
        );
      },
      [selector, id] as [string, string],
      { timeout: options?.timeoutMs ?? DEFAULT_TIMEOUT },
    );
    return (await call("output", id)) as OutputSnapshot;
  };
  return {
    ready,
    code: () =>
      page.evaluate((sel: string) => {
        const el = document.querySelector(sel) as Host | null;
        if (!el) throw new Error(`no element matches ${sel}`);
        return el["value"] as string;
      }, selector),
    setCode: async (code) => {
      await page.evaluate(
        ([sel, text]: [string, string]) => {
          (document.querySelector(sel) as Host)["value"] = text;
        },
        [selector, code] as [string, string],
      );
    },
    run: async (output, options) => {
      await call("run", ...(output === undefined ? [] : [output, options ?? {}]));
      return settled(output ?? "run");
    },
    output: async (id) => (await call("output", id)) as OutputSnapshot,
    settled,
    state: async () => (await get("state")) as PlaygroundState,
    diagnostics: () =>
      page.evaluate(async (sel: string) => {
        const el = document.querySelector(sel) as Host | null;
        if (!el) throw new Error(`no element matches ${sel}`);
        const lsp = await ((await el["ready"]) as PlaygroundModel).feature("lsp");
        return [...(await lsp.diagnosticsSettled())];
      }, selector),
    call,
    get,
    listen: (type) =>
      page.evaluate(
        ([sel, name]: [string, string]) => {
          const el = document.querySelector(sel) as Host;
          const store = window as unknown as Record<string, unknown[] | undefined>;
          const log = store["__pgEvents"] ?? [];
          store["__pgEvents"] = log;
          el.addEventListener(name, (event) =>
            log.push({ type: name, detail: (event as CustomEvent).detail }),
          );
        },
        [selector, type] as [string, string],
      ),
    events: (type) =>
      page.evaluate(
        (name: string) =>
          (
            (window as unknown as Record<string, { type: string; detail: unknown }[]>)[
              "__pgEvents"
            ] ?? []
          )
            .filter((e) => e.type === name)
            .map((e) => e.detail),
        type,
      ),
  };
}

/** What the sandbox fetched: the test server's log, for a test of containment. */
export async function requestsOf(url: string): Promise<string[]> {
  return (await (await fetch(`${url}/__requests`)).json()) as string[];
}
