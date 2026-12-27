/**
 * A package made ready ahead of the reader (D175), through the engine's handle: what an engine that
 * waits is told and gives (nothing), who refuses it, how many wait, and what becomes of it.
 */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Protocol from "../../protocol/index.ts";
import type { Manifest, Role } from "../../protocol/index.ts";
import { pair } from "../channel.ts";
import type * as Config from "../config.ts";
import type { EngineState } from "../engine.ts";
import type { Launcher } from "../sandbox.ts";
import type * as Switches from "../switches.ts";
import type * as EarlyModule from "./early.ts";
import type * as Handle from "./handle.ts";
import type { Isolation } from "./requirements.ts";

let kernel: typeof Config & typeof Handle & typeof Switches & typeof EarlyModule;
let METHOD: typeof Protocol.METHOD;
/** The files asked for, by name. */
let fetched: string[];
let warned: ReturnType<typeof vi.spyOn>;

/** A page with a document whose visibility the test sets. */
let page: EventTarget & { visibilityState: string };
function show(state: "visible" | "hidden") {
  page.visibilityState = state;
  page.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(async () => {
  vi.resetModules();
  page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("document", page);
  vi.stubGlobal("addEventListener", (_type: "pagehide", then: () => void) => (leave = then));
  ({ METHOD } = await import("../../protocol/index.ts"));
  kernel = {
    ...(await import("../config.ts")),
    ...(await import("./handle.ts")),
    ...(await import("../switches.ts")),
    ...(await import("./early.ts")),
  };
  fetched = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    fetched.push(url.pathname.slice(1));
    return new Response(url.pathname.slice(1));
  });
  warned = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** A package `id` with a worker for each role; its file holds its name. */
const manifest = (id: string, first: object = {}): Manifest => {
  const worker = (role: Role) => {
    const path = `${id}-${role}.js`;
    const hash = createHash("sha256").update(path).digest("hex");
    const files = [{ path, hash, bytes: 1, compressed: 10 }];
    const variant = { runtime: "wasm" as const, entry: path, files, policy: "wasm" as const };
    return { id: role, serves: [role], variants: [{ ...variant, ...first }] };
  };
  return {
    manifest: 1,
    id,
    name: id,
    version: "1",
    aliases: [],
    extensions: [".toy"],
    grammar: { scopeName: "source.toy", path: "g.json" },
    workers: [worker("outputs"), worker("lsp")],
    outputs: [{ id: "run", title: "Run", triggers: ["run"], kinds: ["text/plain"] }],
    examples: [],
    license: "MIT",
  };
};

/** A handle on a package whose workers the test speaks for. */
function handle(
  id = "toy",
  given: Partial<Pick<Handle.HandleOptions, "manifest" | "remote" | "foreign">> & {
    isolation?: Isolation;
  } = {},
) {
  /** What the launcher did, and each message a worker heard. */
  const log: string[] = [];
  const heard: string[] = [];
  const says: ((message: object) => void)[] = [];
  const fails: ((message: string) => void)[] = [];
  /** What each worker's start waits for; `refuse` fails it. */
  const start = { ready: async () => {} };
  const launch = async (): Promise<Launcher> => ({
    start: (worker) => {
      log.push(`start ${worker}`);
      const [host, there] = pair();
      there.subscribe((text) => heard.push(text));
      says.push((message) => there.send(JSON.stringify({ jsonrpc: "2.0", ...message })));
      return {
        channel: host,
        ready: start.ready(),
        onFailed: (handler) => void fails.push(handler),
        refused: [],
        stop: () => {},
      };
    },
    unpack: () => {
      log.push("unpack");
      return new Promise(() => {});
    },
    close: () => void log.push("close"),
  });
  const base = new URL("https://packages.invalid/");
  const { remote, isolation } = given;
  const options = { manifest: manifest(id), base, ...given };
  const h = new kernel.EngineHandle({
    ...options,
    refused: () => kernel.unaskedRefused(),
    make: (code, ahead) => {
      // The page's settings are read as the engine is made, so they are frozen by then (D105).
      expect(frozen()).toBe(true);
      return new code.Engine({
        manifest: options.manifest,
        base,
        ahead,
        isolation,
        launch,
        // The site's `consent: "site"`: nothing but the engine's own care keeps it from the remote.
        ...(remote ? { remote: { ...remote, launcher: launch, allowed: () => true } } : {}),
      });
    },
  });
  const states: EngineState["kind"][] = [];
  h.onState(({ kind }) => states.push(kind));
  return { h, log, heard, says, fails, start, states };
}

/** `configure()`, as where there is no document: a page's own takes one copy of the framework. */
function configure(options: Config.ConfigureOptions) {
  vi.stubGlobal("document", undefined);
  try {
    kernel.configure(options);
  } finally {
    vi.stubGlobal("document", page);
  }
}
/** Whether the settings are frozen: a value not set before, for one set already stays allowed. */
let probes = 0;
const frozen = () => {
  try {
    configure({ variants: { [`probe${probes++}`]: "single" } });
    return false;
  } catch (error) {
    // Not another refusal: the freeze itself.
    expect(error).toMatchObject({ code: "sandbox-frozen" });
    return true;
  }
};
/** Whether the page keeps no file: only then is a package fetched that is larger than its room. */
async function nothingKept(): Promise<boolean> {
  const large = manifest("large");
  for (const v of large.workers[0]?.variants ?? [])
    for (const f of v.files) Object.assign(f, { bytes: 2 ** 40 });
  return (await handle("large", { manifest: large }).h.preload("files", ["outputs"])).ready;
}
const settled = () => new Promise((r) => setTimeout(r, 20));
/** The page goes away: its own `pagehide`. */
let leave = () => {};
const uri = "playground:///1/main.toy";

describe("a package made ready ahead of the reader (D175)", () => {
  it("downloads the files alone, says so where the size is read, and leaves the page's settings open", async () => {
    const { h, log } = handle();
    const told = vi.fn();
    h.onDownload(told);
    expect(await h.preload("files", ["outputs"])).toMatchObject({ ready: true });
    expect(fetched).toEqual(["toy-outputs.js"]);
    expect(told).toHaveBeenCalled();
    // For both roles the server's file is what is left.
    expect([h.downloadOf(["outputs"]).bytes, h.download.bytes]).toEqual([0, 10]);
    expect(log).toEqual([]);
    expect(frozen()).toBe(false);
    // The reader's start fetches the rest.
    await h.activate();
    expect(fetched).toEqual(["toy-outputs.js", "toy-lsp.js"]);
    expect(h.downloadOf(["outputs"]).bytes).toBe(0);
    // What no start took is let go as the engine closes: its room is others'.
    const part = handle("part").h;
    await part.preload("files", ["outputs", "lsp"]);
    await part.activate(["outputs"]);
    expect(part.downloadOf(["lsp"]).bytes).toBe(0);
    part.close();
    expect(part.downloadOf(["lsp"]).bytes).toBe(10);
  });

  it("gives a start in the middle of the download what is on its way, and the start fetches again what does not come", async () => {
    let cut = (_: Error) => {};
    const get = globalThis.fetch;
    vi.stubGlobal("fetch", (url: URL) => {
      if (fetched.length > 0) return get(url);
      fetched.push("cut");
      return new Promise((_, reject) => (cut = reject));
    });
    const { h } = handle();
    const early = h.preload("files", ["outputs"]);
    await vi.waitFor(() => expect(fetched).toEqual(["cut"]));
    const pressed = h.activate(["outputs"]);
    await settled();
    expect(fetched).toEqual(["cut"]);
    cut(new Error("the line was cut"));
    await pressed;
    expect(fetched).toEqual(["cut", "toy-outputs.js"]);
    expect(await early).toEqual({ ready: true });
    // Without a press nothing asks for it again, and no engine starts to do so.
    const asks = vi.fn(() => Promise.reject(new Error("the line was cut")));
    vi.stubGlobal("fetch", asks);
    expect(await handle("other").h.preload("engine", ["outputs"])).toEqual({ ready: false });
    expect(asks).toHaveBeenCalledTimes(1);
  });

  it("fetches nothing more ahead once a start took over: each file comes once", async () => {
    let come = () => {};
    const get = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: URL) => {
      const answer = await get(url);
      if (fetched.length === 1) await new Promise<void>((resolve) => (come = resolve));
      return answer;
    });
    const { h } = handle();
    const early = h.preload("files", ["outputs", "lsp"]);
    await vi.waitFor(() => expect(fetched).toEqual(["toy-outputs.js"]));
    const pressed = h.activate();
    await settled();
    come();
    await pressed;
    expect(await early).toEqual({ ready: true });
    expect(fetched).toEqual(["toy-outputs.js", "toy-lsp.js"]);
  });

  it("tells an engine that waits nothing and hands on nothing it says; the first start takes it", async () => {
    const { h, log, heard, says, states } = handle();
    const given = vi.fn();
    h.serve(METHOD.diagnostics, given, { uri });
    h.serve(METHOD.input, given as never, { uri });
    expect(await h.preload("engine", ["outputs", "lsp"])).toMatchObject({ ready: true });
    expect(log).toEqual(["start outputs", "start lsp"]);
    expect(frozen()).toBe(true);
    // To everything outside it has not started.
    expect(h.state).toEqual({ kind: "idle" });
    h.sync(METHOD.didOpen, {
      textDocument: { uri, languageId: "toy", version: 1, text: "the reader's own" },
    });
    h.tell(METHOD.release, { refs: ["r"] });
    await expect(h.call(METHOD.hover, {} as never)).rejects.toThrow(/no worker/);
    for (const say of says) {
      say({ method: "textDocument/publishDiagnostics", params: { uri, diagnostics: [] } });
      say({ id: 1, method: "playground/input", params: {} });
    }
    await settled();
    // The answer that the kernel refuses a request with is all a worker heard.
    expect(heard.filter((text) => !text.includes('"error"'))).toEqual([]);
    expect(given).not.toHaveBeenCalled();
    expect(states).toEqual([]);

    await h.activate(["outputs", "lsp"]);
    expect(states).toEqual(["ready"]);
    expect(h.text(uri)).toBe("the reader's own");
    expect(log).toEqual(["start outputs", "start lsp"]);
    // `initialize` is still the page's to send, and the first thing the workers hear.
    expect(heard.filter((text) => !text.includes('"error"'))).toEqual([]);
  });

  it("gives a start in the middle to the press, which waits for it as for any", async () => {
    const { h, log, start, states } = handle();
    let ready = () => {};
    start.ready = () => new Promise((resolve) => (ready = resolve));
    const early = h.preload("engine", ["outputs"]);
    await vi.waitFor(() => expect(log).toEqual(["start outputs"]));
    const pressed = h.activate(["outputs"]);
    await vi.waitFor(() => expect(states).toEqual(["starting"]));
    ready();
    await pressed;
    expect(await early).toEqual({ ready: true });
    expect(states).toEqual(["starting", "ready"]);
    expect(log).toEqual(["start outputs"]);
    // Asked for right after a press, there is nothing left to do: no file comes twice.
    const other = handle("other");
    const pressing = other.h.activate(["outputs"]);
    expect(await other.h.preload("engine", ["outputs"])).toEqual({ ready: true });
    await pressing;
    expect(other.log).toEqual(["start outputs"]);
    expect(fetched).toEqual(["toy-outputs.js", "other-outputs.js"]);
  });

  it("starts nothing where the page's autorun switch is off, downloads the files, and says why once", async () => {
    configure({ sandbox: { autorun: "off" } });
    const { h, log } = handle();
    expect(await h.preload("engine", ["outputs"])).toMatchObject({ ready: false });
    expect(await handle("other").h.preload("engine", ["outputs"])).toMatchObject({ ready: false });
    expect(log).toEqual([]);
    expect(fetched).toEqual(["toy-outputs.js", "other-outputs.js"]);
    expect(warned.mock.calls).toEqual([[expect.stringMatching(/sandbox\.autorun is off/)]]);
  });

  it.each([
    ["another language starts", true],
    ["the page is hidden", false],
  ])(
    "starts nothing where the switch went off while the start waited: %s",
    async (_name, starts) => {
      const { startGoes } = await import("./starts.ts");
      const { h, log } = handle();
      let go = () => {};
      const get = globalThis.fetch;
      vi.stubGlobal("fetch", (url: URL) => {
        if (starts) startGoes({}, new Promise<void>((resolve) => (go = resolve)));
        else page.visibilityState = "hidden";
        return get(url);
      });
      const early = h.preload("engine", ["outputs"]);
      await settled();
      expect(fetched).toEqual(["toy-outputs.js"]);
      configure({ sandbox: { autorun: "off" } });
      go();
      show("visible");
      expect(await early).toEqual({ ready: false });
      expect(log).toEqual([]);
    },
  );

  it("does nothing for foreign code nor with Save-Data or on 2G, and in a hidden document only once it is shown", async () => {
    expect(await handle("a", { foreign: true }).h.preload("engine", ["outputs"])).toMatchObject({
      ready: false,
    });
    vi.stubGlobal("navigator", { connection: { saveData: true } });
    expect(await handle("b").h.preload("files", ["outputs"])).toMatchObject({ ready: false });
    vi.stubGlobal("navigator", { connection: { saveData: false, effectiveType: "slow-2g" } });
    expect(await handle("b").h.preload("files", ["outputs"])).toMatchObject({ ready: false });
    vi.stubGlobal("navigator", { connection: { saveData: false, effectiveType: "3g" } });
    show("hidden");
    const shown = handle("c").h.preload("files", ["outputs"]);
    await settled();
    expect(fetched).toEqual([]);
    show("visible");
    expect(await shown).toEqual({ ready: true });
    expect(fetched).toEqual(["c-outputs.js"]);
  });

  it("prepares nothing that runs on the site's remote, whoever agreed", async () => {
    const roles = ["outputs", "lsp"] as const;
    const lsp = handle("a", {
      remote: { name: "r", host: "r.example", prefer: "remote", roles: ["lsp"] },
    });
    expect(await lsp.h.preload("engine", roles)).toMatchObject({ ready: true });
    expect(lsp.log).toEqual(["start outputs"]);
    lsp.h.close();
    const all = handle("b", { remote: { name: "r", host: "r.example", prefer: "remote" } });
    expect(await all.h.preload("engine", roles)).toMatchObject({ ready: false });
    expect(all.log).toEqual([]);
    expect(fetched).toEqual(["a-outputs.js"]);
  });

  it("asks a frame for threads as a first start does, and prepares the variant that a Run would get", async () => {
    const probe = vi.fn(async () => "no frame here shares memory");
    const isolation: Isolation = { refused: () => undefined, probe };
    const threaded = manifest("toy", { requires: ["threads"] });
    const plain = manifest("plain");
    for (const [i, w] of threaded.workers.entries())
      w.variants.push(...(plain.workers[i]?.variants ?? []));
    const { h } = handle("toy", { manifest: threaded, isolation });
    expect(h.downloadOf(["outputs"])).toMatchObject({ variant: 0, bytes: 10 });
    expect(await h.preload("files", ["outputs"])).toMatchObject({ ready: true });
    expect(fetched).toEqual(["plain-outputs.js"]);
    expect(h.downloadOf(["outputs"])).toMatchObject({ variant: 1, bytes: 0 });
    expect(frozen()).toBe(true);
  });

  it("downloads for a second playground what the engine that waits does not have, and says so where the size is read", async () => {
    const { h, log } = handle();
    await h.preload("engine", ["outputs"]);
    expect(await h.preload("files", ["outputs", "lsp"])).toMatchObject({ ready: true });
    expect(fetched).toEqual(["toy-outputs.js", "toy-lsp.js"]);
    expect(h.download.bytes).toBe(0);
    // The engine is given back: the files stay, also those that it did not take.
    configure({ sandbox: { network: [] } });
    expect(log).toEqual(["start outputs", "close"]);
    expect(h.download.bytes).toBe(0);
  });

  it("given back while it unpacks, keeps the files as they are stored: Run downloads nothing", async () => {
    const m = manifest("toy", { policy: "wasm" });
    const file = m.workers[0]?.variants[0]?.files[0];
    Object.assign(file ?? {}, { encoding: "brotli", decoded: 4 });
    const { h, log } = handle("toy", { manifest: m });
    void h.preload("engine", ["outputs"]);
    await vi.waitFor(() => expect(log).toEqual(["unpack"]));
    configure({ sandbox: { network: [] } });
    expect(log).toEqual(["unpack", "close"]);
    expect(h.downloadOf(["outputs"]).bytes).toBe(0);
    h.activate(["outputs"]).catch(() => {});
    await vi.waitFor(() => expect(log).toEqual(["unpack", "close", "unpack"]));
    expect(fetched).toEqual(["toy-outputs.js"]);
    h.close();
  });

  it("keeps nothing of what a second playground had come while the engine failed, and says so", async () => {
    const { h, log, start } = handle();
    let [fail, come] = [(_: Error) => {}, () => {}];
    start.ready = () => new Promise((_, reject) => (fail = reject));
    const get = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: URL) => {
      const answer = await get(url);
      if (url.pathname === "/toy-lsp.js") await new Promise<void>((resolve) => (come = resolve));
      return answer;
    });
    const engine = h.preload("engine", ["outputs"]);
    const files = h.preload("files", ["outputs", "lsp"]);
    await vi.waitFor(() => expect([log.length, fetched.length]).toEqual([1, 2]));
    fail(new Error("no such thing"));
    expect(await engine).toEqual({ ready: false });
    come();
    expect(await files).toEqual({ ready: false });
    // Nothing is kept of it: the room is another's.
    expect(await nothingKept()).toBe(true);
  });

  it("keeps one engine waiting on the page, and says when the place is free: once the reader started that one", async () => {
    const [first, second] = [handle("a"), handle("b")];
    expect(await first.h.preload("engine", ["outputs"])).toMatchObject({ ready: true });
    const { ready, again } = await second.h.preload("engine", ["outputs"]);
    expect(ready).toBe(false);
    expect(second.log).toEqual([]);
    expect(fetched).toEqual(["a-outputs.js", "b-outputs.js"]);
    await first.h.activate(["outputs"]);
    expect(again).toBeInstanceOf(Promise);
    await again;
    expect(await second.h.preload("engine", ["outputs"])).toMatchObject({ ready: true });
    expect(second.log).toEqual(["start outputs"]);
  });

  it("gives the place of an engine whose playgrounds all left the page to another at once", async () => {
    const [first, second] = [handle("a"), handle("b")];
    let there = true;
    await first.h.preload("engine", ["outputs"], () => false);
    await first.h.preload("engine", ["outputs"], () => there);
    expect(await second.h.preload("engine", ["outputs"])).toMatchObject({ ready: false });
    there = false;
    expect(await second.h.preload("engine", ["outputs"])).toMatchObject({ ready: true });
    expect([first.log, second.log]).toEqual([["start outputs", "close"], ["start outputs"]]);
  });

  it("gives way to the start of another language while it is not ready itself, and starts once that is over", async () => {
    const [ahead, other] = [handle("a"), handle("b")];
    ahead.start.ready = () => new Promise(() => {});
    const early = ahead.h.preload("engine", ["outputs"]);
    await vi.waitFor(() => expect(ahead.log).toEqual(["start outputs"]));
    let ready = () => {};
    other.start.ready = () => new Promise((resolve) => (ready = resolve));
    const pressed = other.h.activate(["outputs"]);
    const { ready: is, again } = await early;
    expect(is).toBe(false);
    expect(ahead.log).toEqual(["start outputs", "close"]);
    expect(again).toBeInstanceOf(Promise);
    await again;
    ahead.start.ready = async () => {};
    const next = ahead.h.preload("engine", ["outputs"]);
    await settled();
    expect(ahead.log).toHaveLength(2);
    ready();
    await pressed;
    expect(await next).toMatchObject({ ready: true });
    // Once it waits, another start takes nothing from it.
    other.start.ready = async () => {};
    await other.h.activate(["lsp"]);
    expect(ahead.log).toEqual(["start outputs", "close", "start outputs"]);
  });

  it.each([
    ["network", { network: [] }],
    ["threads", { threads: "off" }],
    ["autorun", { autorun: "off" }],
  ] as const)(
    "gives the engine back when the site sets %s after it started, and starts none under the old setting",
    async (_name, sandbox) => {
      const { h, log } = handle();
      const { again } = await h.preload("engine", ["outputs"]);
      configure({ sandbox });
      expect(log).toEqual(["start outputs", "close"]);
      expect(again).toBeInstanceOf(Promise);
      await again;
      const off = "autorun" in sandbox;
      expect(await h.preload("engine", ["outputs"])).toMatchObject({ ready: !off });
      expect(log).toHaveLength(off ? 2 : 3);
      expect(fetched).toEqual(["toy-outputs.js"]);
    },
  );

  it("starts no engine in a page that was hidden while the files came, and gives it back when the page goes away", async () => {
    const { h, log } = handle();
    const get = globalThis.fetch;
    vi.stubGlobal("fetch", (url: URL) => {
      page.visibilityState = "hidden";
      return get(url);
    });
    const early = h.preload("engine", ["outputs"]);
    await settled();
    expect([fetched, log]).toEqual([["toy-outputs.js"], []]);
    show("visible");
    expect(await early).toMatchObject({ ready: true });
    leave();
    expect(log).toEqual(["start outputs", "close"]);
  });

  it("gives the engine back once the document was hidden for five minutes, and keeps its files", async () => {
    const { h, log } = handle();
    await h.preload("engine", ["outputs"]);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    show("hidden");
    vi.advanceTimersByTime(kernel.HIDDEN_MS - 1);
    show("visible");
    vi.advanceTimersByTime(kernel.HIDDEN_MS);
    expect(log).toEqual(["start outputs"]);
    show("hidden");
    vi.advanceTimersByTime(kernel.HIDDEN_MS);
    expect(log).toEqual(["start outputs", "close"]);
    vi.useRealTimers();
    show("visible");
    await h.activate(["outputs"]);
    expect(log).toEqual(["start outputs", "close", "start outputs"]);
    expect(fetched).toEqual(["toy-outputs.js"]);
  });

  it("drops one that crashes or does not start without a word, and the reader's start makes a fresh one", async () => {
    const crashed = handle("a");
    await crashed.h.preload("engine", ["outputs"]);
    crashed.fails[0]?.("out of memory");
    expect(crashed.log).toEqual(["start outputs", "close"]);
    // Not tried again behind the reader's back.
    expect(await crashed.h.preload("engine", ["outputs"])).toMatchObject({ ready: false });
    const broken = handle("b");
    broken.start.ready = () => Promise.reject(new Error("no such thing"));
    expect(await broken.h.preload("engine", ["outputs"])).toMatchObject({ ready: false });
    expect([crashed.states, broken.states]).toEqual([[], []]);
    expect(broken.h.downloadOf(["outputs"]).bytes).toBe(10);
    broken.start.ready = async () => {};
    await crashed.h.activate(["outputs"]);
    await broken.h.activate(["outputs"]);
    expect([crashed.h.state.kind, broken.h.state.kind]).toEqual(["ready", "ready"]);
    // A start that took over is what it answers of from then on.
    expect(await crashed.h.preload("engine", ["outputs"])).toEqual({ ready: true });
    const failed = handle("c");
    failed.start.ready = () => Promise.reject(new Error("no such thing"));
    const pressed = failed.h.activate(["outputs"]);
    const meanwhile = failed.h.preload("files", ["outputs"]);
    await expect(pressed).rejects.toThrow("no such thing");
    expect(await meanwhile).toEqual({ ready: true });
    expect(await failed.h.preload("files", ["outputs"])).toEqual({ ready: false });
    expect(warned).not.toHaveBeenCalled();
  });

  it("downloads nothing of a package that needs WebAssembly where that is turned off (D247)", async () => {
    vi.stubGlobal("WebAssembly", undefined);
    const { h } = handle();
    expect(h.downloadOf(["outputs"]).bytes).toBe(0);
    expect(await h.preload("files", ["outputs"])).toEqual({ ready: false });
    expect(fetched).toEqual([]);
  });

  it("ends the engine that waits, and lets its files go, when its last playground left", async () => {
    const { h, log } = handle();
    await h.preload("engine", ["outputs"]);
    h.close();
    expect(log).toEqual(["start outputs", "close"]);
    expect(h.downloadOf(["outputs"]).bytes).toBe(10);
    expect(await handle("next").h.preload("engine", ["outputs"])).toMatchObject({ ready: true });
    // So do those of a package that was only downloaded: a large one has the page's room again.
    const only = handle("only").h;
    await only.preload("files", ["outputs"]);
    only.close();
    expect(await nothingKept()).toBe(true);
  });
});
