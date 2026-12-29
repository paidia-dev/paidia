/**
 * What reaches the site's remote of a page with several playgrounds (D249): a playground's text goes
 * there once the reader turned to it. Two connections or three on one engine, with the real registry
 * and engine; the test stands in for the workers, in the browser and on the remote, and keeps what
 * each was told.
 */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fileKey,
  MAX_MESSAGE_LENGTH,
  METHOD,
  PlaygroundError,
  type Role,
} from "../protocol/index.ts";
import { type By, mintAutorun, type Why } from "./admit.ts";
import { pair } from "./channel.ts";
import { configure } from "./config.ts";
import { type Connection, open } from "./connection.ts";
import type { EngineOptions } from "./engine.ts";
import { readerToken } from "./node.ts";
import type * as Reader from "./reader.ts";
import type { Launched, Launcher } from "./sandbox.ts";

/** The reader's presses, and the events of theirs in an editor (`turnsTo`), as a test made them. */
const made = vi.hoisted(() => ({
  presses: new Map<unknown, unknown>(),
  turns: new Set<unknown>(),
}));
vi.mock("./reader.ts", async (original) => {
  const real = await original<typeof Reader>();
  return {
    ...real,
    inspect: (by: unknown, now?: number) => made.presses.get(by) ?? real.inspect(by, now),
    turnsTo: (by: unknown) => made.turns.has(by),
  };
});

/** The engine's own code, with workers that the test speaks for. */
const standIn = vi.hoisted(() => ({
  over: (options: unknown): unknown => options,
  /** The workers that moved to the remote since, in place of those that the engine says. */
  moved: undefined as string[] | undefined,
}));
vi.mock("./engine/load.ts", async (original) => {
  const { ENGINE_CODE, ...rest } = await original<typeof import("./engine/load.ts")>();
  return {
    ...rest,
    ENGINE_CODE: {
      load: async () => {
        const code = await ENGINE_CODE.load();
        const Real = code.Engine as unknown as new (
          options: unknown,
        ) => InstanceType<typeof code.Engine>;
        return {
          ...code,
          Engine: class extends Real {
            constructor(options: unknown) {
              super(standIn.over(options));
            }
            override get remoteWorkers(): string[] {
              return standIn.moved ?? super.remoteWorkers;
            }
          },
        };
      },
    },
  };
});

const BODY = "x";
const hash = createHash("sha256").update(BODY).digest("hex");
const worker = (id: string, role: Role) => ({
  id,
  serves: [role],
  variants: [
    {
      runtime: "js",
      entry: `${id}.js`,
      files: [{ path: `${id}.js`, hash, bytes: 1, compressed: 1 }],
      policy: "wasm",
    },
  ],
});
const MANIFEST = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json", hash },
  workers: [worker("out", "outputs"), worker("lsp", "lsp")],
  outputs: [
    {
      id: "run",
      title: "Run",
      triggers: ["run"],
      timeoutMs: 1000,
      kinds: ["text/plain"],
      session: true,
    },
    {
      id: "goals",
      title: "Goals",
      triggers: ["demand"],
      follow: "cursor",
      needs: "position",
      timeoutMs: 1000,
      kinds: ["text/plain"],
      takes: ["stdin", "argv"],
      options: [
        {
          id: "mode",
          title: "Mode",
          values: [
            { id: "one", title: "One" },
            { id: "all", title: "All" },
          ],
        },
      ],
      params: [{ id: "depth", title: "Depth", type: "integer", default: 1 }],
    },
  ],
  examples: [],
  license: "MIT",
};
const INDEX = {
  paidia: 2,
  blobs: "blobs/",
  packages: [
    { id: "toy", name: "Toy", aliases: [], path: "toy", license: "MIT", outputs: [], variants: [] },
  ],
  frames: {
    wasm: "frame/w.html",
    eval: "frame/e.html",
    plain: "frame/p.html",
    render: "frame/r.html",
  },
};

/** Where the site's workers run, by the name of its remote. The first engine fixes both: a site only gets stricter. */
const url = "wss://run.example/";
configure({
  base: "https://example.test/pg/",
  sandbox: { consent: "site" },
  remotes: {
    every: { url, prefer: "remote" },
    lsp: { url, prefer: "remote", roles: ["lsp"] },
    outputs: { url, prefer: "remote", roles: ["outputs"] },
  },
});

let scopes = 0;
beforeEach(() => {
  vi.stubGlobal("fetch", async (url: URL) => {
    if (url.pathname.endsWith("index.json")) return Response.json(INDEX);
    if (url.pathname.endsWith("manifest.json")) return Response.json(MANIFEST);
    return new Response(BODY);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  made.presses.clear();
  made.turns.clear();
  standIn.moved = undefined;
});

/** What a worker was told: its method, and all of it as a text. */
type Told = { worker: string; method: string; text: string };

/**
 * A page with the site's remote of this name, and the workers that do not run there in the browser: what was
 * told on each side, and `drop`, which ends the remote's workers as a lost socket does.
 */
function page(remote: "every" | "lsp" | "outputs" = "every") {
  const away: Told[] = [];
  const here: Told[] = [];
  const drops: (() => void)[] = [];
  const launcher = (heard: Told[]): Launcher => ({
    start: (worker) => {
      const [host, far] = pair();
      far.subscribe((text) => {
        const { id, method } = JSON.parse(text) as { id?: number; method: string };
        // What every worker is told counts once.
        const last = heard.at(-1);
        if (last?.text !== text || last.worker === worker) heard.push({ worker, method, text });
        const results: Record<string, unknown> = {
          initialize: {
            capabilities: {},
            playground: { features: ["viewRange", "documentContext"] },
          },
          [METHOD.produce.name]: { status: "ok", items: [] },
        };
        const result = results[method] ?? null;
        if (id !== undefined) far.send(JSON.stringify({ jsonrpc: "2.0", id, result }));
      });
      return {
        channel: host,
        ready: Promise.resolve(),
        refused: [],
        stop: () => {},
        onFailed: (fail) => {
          const gone = new PlaygroundError("remote-refused", "the socket closed");
          if (heard === away) drops.push(() => fail(gone.message, gone));
        },
      } satisfies Launched;
    },
    close: () => {},
  });
  standIn.over = (given) => {
    const options = given as EngineOptions;
    return {
      ...options,
      launch: async () => launcher(here),
      missing: () => [],
      remote: { ...options.remote, launcher: async () => launcher(away) },
    };
  };
  const scope = `turned-${++scopes}`;
  /** A playground of the page that holds `text`. */
  const playground = async (name: string, text: string, files?: { name: string; text: string }) => {
    const uri = `playground:///${name}/main.toy`;
    const conn = await open("toy", { scope, uri, remote });
    let version = 0;
    const why = (by: By, now = text): Why => ({
      by,
      document: {
        provenance: "site",
        since: 0,
        text: now,
        ...(files && { context: [fileKey(files)] }),
      },
    });
    const context = files && { firstLine: 0, codeStart: 0, afterLength: 0, files: [files] };
    const its = {
      conn,
      uri,
      why,
      /** What the model does once the workers run: it opens the document. */
      async connect(at: readonly Role[] = ["lsp"]) {
        await conn.initialize({ processId: null, capabilities: {} }, why("site"), { roles: at });
        its.open();
      },
      open() {
        const textDocument = { uri, languageId: "toy", version: ++version, text };
        conn.sync(
          { method: "textDocument/didOpen", params: { textDocument } },
          why("site"),
          context,
        );
      },
      type(now: string) {
        text = now;
        const textDocument = { uri, version: ++version };
        const params = { textDocument, contentChanges: [{ text }] };
        conn.sync({ method: "textDocument/didChange", params }, why("site"), context);
      },
      run: (by: By, more: object = {}, guard?: () => void) =>
        conn.call(
          METHOD.produce,
          { output: "run", textDocument: { uri, version }, trigger: "run", ...more } as never,
          { why: why(by), ...(guard && { guard }) },
        ),
    };
    return its;
  };
  type Playground = Awaited<ReturnType<typeof playground>>;
  /** The reader's Run in `its`, on a button that names the host: the first agreement, or a later run. */
  const run = async (its: Playground) => {
    const click = press();
    its.conn.admission.admit(its.why(click));
    if (!its.conn.remote.consented || !its.conn.remote.agreedToRun)
      expect(its.conn.remote.allow(click)).toBe(true);
    await its.conn.start("run", its.why(click), { roles: ["lsp", "outputs"] });
    await its.connect(["lsp", "outputs"]);
    await its.run(click);
  };
  /** What was sent is there a moment later. */
  const names = async (told: Told[], what: string) => {
    await new Promise((resolve) => setTimeout(resolve));
    return told.filter(({ text }) => text.includes(what)).map(({ method }) => method);
  };
  return {
    playground,
    run,
    /** The methods of what the remote was told with `what` in it, and the browser's workers. */
    away: (what: string) => names(away, what),
    here: (what: string) => names(here, what),
    drop: () => {
      for (const fail of drops.splice(0)) fail();
    },
  };
}

/** A press of the reader's on a Run button that names the host. */
function press(hosts = new Set(["run.example"])): Event {
  const click = new Event("click");
  const stamp = performance.now();
  made.presses.set(click, {
    event: click,
    stamp,
    acts: new Set(["run"]),
    chord: false,
    hosts,
    asked: hosts,
  });
  return click;
}

/** A key or a press of the reader's in an editor. */
function key(): Event {
  const down = new Event("keydown");
  made.turns.add(down);
  return down;
}

const DID_OPEN = "textDocument/didOpen";
const DID_CHANGE = "textDocument/didChange";
const HOVER = "textDocument/hover";
const refused = { code: "remote-consent" };

describe("a playground's text and the site's remote (D249)", () => {
  // First: a page's setting gets only stricter.
  it("sends every text where the site agreed for its readers", async () => {
    const its = page();
    const b = await its.playground("b", "second()");
    expect([b.conn.remote.agreed, b.conn.remote.consented, b.conn.remote.namesHost]).toEqual([
      true,
      true,
      false,
    ]);
    await b.connect();
    b.type("second(2)");
    expect([await its.away("second()"), await its.away("second(2)")]).toEqual([
      [DID_OPEN],
      [DID_CHANGE],
    ]);
    configure({ sandbox: { consent: "ask" } });
  });

  it.each<["every" | "lsp" | "outputs", Role[]]>([
    ["every", []],
    ["lsp", ["outputs"]],
    ["outputs", ["lsp"]],
  ])(
    "sends a playground's text once the reader turned to it, and nothing about it before (on the remote: %s)",
    async (remote, browser) => {
      const its = page(remote);
      const a = await its.playground("a", "first()");
      const b = await its.playground("b", "second()", { name: "data.txt", text: "beside" });
      const states = () => [b.conn.remote.agreed, b.conn.remote.consented, b.conn.remote.namesHost];
      expect(states()).toEqual([false, false, true]);
      await its.run(a);
      expect(await its.away("first()")).toContain(DID_OPEN);
      expect(a.conn.remote.namesHost).toBe(false);
      // Nobody is asked again, and the button still says where a run of this one goes.
      expect(states()).toEqual([true, false, true]);

      // What the page does by itself, and what the reader does beside the editor.
      if (browser.includes("lsp")) await b.connect();
      else await expect(b.connect()).rejects.toMatchObject(refused);
      b.open();
      b.type("second(2)");
      b.conn.tell(METHOD.viewRange, {
        textDocument: { uri: b.uri },
        range: { start: { line: 0, character: 0 }, end: { line: 1, character: 0 } },
      });
      const position = { textDocument: { uri: b.uri }, position: { line: 0, character: 0 } };
      const hover = () => b.conn.call(METHOD.hover, position).catch(() => "refused");
      await hover();
      b.conn.tell(METHOD.release, { refs: ["b-ref"] });
      b.conn.tell(METHOD.release, { refs: [], sessions: ["b-session"] });
      if (browser.includes("outputs")) await b.run("site");
      else await expect(b.run("site")).rejects.toMatchObject(refused);
      // A focus that a script gave, an event that is nobody's.
      expect(b.conn.wake(new Event("focusin"))).toBe(false);
      // The remote comes back after its socket was lost, and is told every document it may have.
      its.drop();
      await vi.waitFor(async () =>
        expect((await its.away("first()")).filter((m) => m === DID_OPEN)).toHaveLength(2),
      );
      for (const said of ["playground:///b/", "second", "beside", "data.txt", "b-ref", "b-session"])
        expect(await its.away(said), said).toEqual([]);
      if (browser.length > 0) {
        expect(await its.here("second()")).toContain(DID_OPEN);
        expect(await its.here("second(2)")).toContain(DID_CHANGE);
        expect((await its.here("beside")).length).toBeGreaterThan(0);
      }

      // The reader goes into its editor: it goes there as it is now, with its files, and so does what they type.
      expect(b.conn.wake(key())).toBe(true);
      expect(b.conn.wake(key())).toBe(false);
      expect(await its.away("second(2)")).toEqual([DID_OPEN]);
      expect(await its.away("beside")).toEqual([METHOD.documentContext.name]);
      expect(states()).toEqual([true, true, true]);
      b.type("second(3)");
      expect(await its.away("second(3)")).toEqual([DID_CHANGE]);
      await hover();
      expect(await its.away(HOVER)).toHaveLength(browser.includes("lsp") ? 0 : 1);
      // Until the page unloads: also in what the workers are told as they start again.
      its.drop();
      await vi.waitFor(async () => expect(await its.away("second(3)")).toContain(DID_OPEN));
      // Run is an agreement of the reader's in this playground: its button names the host no more. One in the
      // browser says nothing of the host.
      await its.run(b);
      expect(states()).toEqual([true, true, browser.includes("outputs")]);
    },
  );

  it("sends a playground's text with the reader's Run in it, whatever its button said, and asks nothing", async () => {
    const its = page();
    const a = await its.playground("a", "first()");
    const b = await its.playground("b", "second()");
    await its.run(a);
    // A site's own button, which names no host.
    const click = new Event("click");
    made.presses.set(click, {
      event: click,
      stamp: performance.now(),
      acts: new Set(["run"]),
      chord: false,
      hosts: new Set(),
      asked: new Set(),
    });
    await b.connect(["lsp", "outputs"]).catch(() => {});
    b.open();
    expect(await its.away("second()")).toEqual([]);
    // A click that a label forwards is none of theirs (`Press.emptied`).
    const forwarded = new Event("click");
    made.presses.set(forwarded, { ...(made.presses.get(click) as object), emptied: true });
    b.conn.admission.admit(b.why(forwarded));
    expect([b.conn.remote.allow(forwarded), b.conn.remote.turned]).toEqual([false, false]);
    let turned = 0;
    b.conn.remote.onFollows(() => turned++);
    b.conn.admission.admit(b.why(click));
    b.conn.admission.admit(b.why(click));
    expect([b.conn.remote.turned, turned]).toEqual([true, 1]);
    expect([b.conn.remote.consented, b.conn.remote.namesHost]).toEqual([true, false]);
    await b.run(click);
    expect(await its.away("second()")).toEqual([DID_OPEN]);
    expect(await its.away("playground:///b/")).toContain(METHOD.produce.name);
  });

  it("runs nothing there by a yes to a check, until the reader agrees to a run (D249)", async () => {
    const its = page();
    const a = await its.playground("a", "first()");
    const b = await its.playground("b", "second()");
    const states = (one: typeof a) => {
      const { turned, follows, agreedToRun, namesHost } = one.conn.remote;
      return { turned, follows, agreedToRun, namesHost };
    };
    const checks = { turned: true, follows: false, agreedToRun: false, namesHost: true };
    const click = press();
    a.conn.admission.check(a.why(click));
    expect(a.conn.remote.allow(click, true)).toBe(true);
    expect(states(a)).toEqual(checks);
    await a.connect(["lsp", "outputs"]);
    expect(await its.away("first()")).toEqual([DID_OPEN]);
    // Nor in another one whose editor they go into.
    b.open();
    const c = await its.playground("c", "third()");
    const seen = await its.playground("seen", "seen()");
    seen.open();
    for (const one of [b, c, seen]) {
      expect(one.conn.wake(key())).toBe(true);
      expect(states(one)).toEqual(checks);
    }
    // Not by the site's call, nor by their own press that names no host, whatever admits it.
    const plain = press(new Set());
    a.conn.admission.admit(a.why(plain));
    expect(a.conn.remote.allow(plain)).toBe(false);
    for (const by of ["site", plain] as const)
      await expect(a.run(by)).rejects.toMatchObject(refused);
    expect(states(a)).toEqual(checks);
    // Nor a cell that it builds on: nothing of it goes there.
    const cell = await its.playground("cell", "cell()");
    cell.open();
    const goesWith = (one: typeof a, guard: () => void, taken = cell) =>
      taken.conn.remote.goesWith({ conn: one.conn, guard }, taken.why("site").document);
    const own = () => {};
    a.conn.remote.begins(plain, own);
    expect(() => goesWith(a, own)).toThrow(/^a run goes to .* has not run it$/);
    await expect(cell.run("site", {}, own)).rejects.toMatchObject(refused);
    expect(await its.away("cell")).toEqual([]);
    // What a step shows is of the check: at the cursor, and without what the reader typed for a run.
    const shown = a.conn.admission.shows("site");
    const given = [
      { stdin: "typed" },
      { argv: ["typed"] },
      { options: { mode: "all" } },
      { args: { depth: 2 } },
    ];
    for (const more of [{}, ...given.map((fields) => ({ output: "goals", ...fields }))])
      await expect(a.run(shown, more)).rejects.toMatchObject(refused);
    await a.run(shown, { output: "goals" });
    // It is no Run: it takes no cell along, and stops none.
    const showing = () => {};
    a.conn.remote.begins(a.conn.admission.shows(plain), showing);
    expect(goesWith(a, showing)).toBe(false);
    expect(await its.away(METHOD.produce.name)).toHaveLength(1);
    expect(states(a)).toEqual(checks);
    // A yes to a run in one is enough for the next Run in the other, and brings nothing there by itself.
    await its.run(a);
    expect(states(a)).toEqual({ turned: true, follows: true, agreedToRun: true, namesHost: false });
    expect(states(b)).toEqual({ ...checks, agreedToRun: true });
    await expect(b.run("site")).rejects.toMatchObject(refused);
    await b.run(press(new Set()));
    // It takes a cell along, which is asked again as the cell's run is sent: not after a no in between. So it is of
    // one whose text is there by the reader's key.
    const guard = () => {};
    c.conn.remote.begins(press(new Set()), guard);
    for (const one of [cell, seen]) {
      expect(goesWith(c, guard, one)).toBe(true);
      await one.run("site", {}, guard);
    }
    c.conn.remote.decline();
    for (const one of [cell, seen])
      await expect(one.run("site", {}, guard)).rejects.toMatchObject(refused);
    // A check after it takes nothing back, nor does a no that comes late.
    b.conn.admission.check(b.why(press(new Set())));
    b.conn.remote.decline();
    expect(states(b)).toEqual(states(a));
  });

  it.each([true, false])(
    "runs nothing of a playground where the reader said no to a run, whatever they agree to in another, until they agree there to one (after a yes to a check: %s, D249)",
    async (first) => {
      const its = page();
      const a = await its.playground("a", "first()");
      const b = await its.playground("b", "second()");
      const { remote, admission } = b.conn;
      const yes = (check: boolean) => {
        const click = press();
        if (check) admission.check(b.why(click));
        else admission.admit(b.why(click));
        expect(remote.allow(click, check)).toBe(true);
      };
      if (first) yes(true);
      remote.decline();
      await its.run(a);
      // A yes to a check there, later, is none to the run they said no to.
      if (!first) yes(true);
      b.open();
      // Nor is their key in its editor, or a press of Run that names no host.
      b.conn.wake(key());
      const plain = press(new Set());
      const guard = () => {};
      remote.begins(plain, guard);
      admission.admit(b.why(plain));
      expect(remote.allow(plain)).toBe(false);
      for (const by of [plain, "site"] as const)
        await expect(b.run(by, {}, guard)).rejects.toMatchObject(refused);
      const { turned, follows, agreedToRun, namesHost } = remote;
      expect([turned, follows, agreedToRun, namesHost]).toEqual([true, false, false, true]);
      // Nor does that Run take a cell there: not its program, nor its text.
      const cell = await its.playground("cell", "cell()");
      cell.open();
      const itsOwn = { conn: b.conn, guard };
      expect(() => cell.conn.remote.goesWith(itsOwn, cell.why("site").document)).toThrow(
        /^a run goes to .* has not run it$/,
      );
      await expect(cell.run("site", {}, guard)).rejects.toMatchObject(refused);
      expect(await its.away("cell")).toEqual([]);
      // The check goes on, and a Run that builds on it takes it along.
      expect(await its.away("second()")).toEqual([DID_OPEN]);
      const behind = () => {};
      a.conn.remote.begins(press(), behind);
      expect(remote.goesWith({ conn: a.conn, guard: behind }, b.why("site").document)).toBe(true);
      await b.run("site", {}, behind);
      yes(false);
      await b.run("site");
      expect([remote.follows, remote.agreedToRun]).toEqual([true, true]);
    },
  );

  it("takes no Run in the browser for one there (D249)", async () => {
    const its = page("lsp");
    const a = await its.playground("a", "first()");
    const click = press();
    a.conn.admission.check(a.why(click));
    expect(a.conn.remote.allow(click, true)).toBe(true);
    await a.connect(["lsp", "outputs"]);
    const plain = press(new Set());
    await a.run(plain);
    expect(await its.here(METHOD.produce.name)).toHaveLength(1);
    const { turned, follows, agreedToRun, namesHost } = a.conn.remote;
    expect([turned, follows, agreedToRun, namesHost]).toEqual([true, false, false, true]);
    // The text of a cell that it builds on goes there to be checked, and its program runs here.
    const cell = await its.playground("cell", "cell()");
    cell.open();
    const guard = () => {};
    a.conn.remote.begins(plain, guard);
    const { document } = cell.why("site");
    expect(cell.conn.remote.goesWith({ conn: a.conn, guard }, document)).toBe(true);
    await cell.run("site", {}, guard);
    expect(await its.away("cell()")).toEqual([DID_OPEN]);
    expect(await its.here(METHOD.produce.name)).toHaveLength(2);
    // Run's worker moves there: that Run does not run the cell there, whatever the reader agrees to since.
    standIn.moved = ["out", "lsp"];
    await expect(cell.run("site", {}, guard)).rejects.toMatchObject(refused);
    expect(a.conn.remote.allow(press())).toBe(true);
    await expect(cell.run("site", {}, guard)).rejects.toMatchObject(refused);
  });

  it("takes the cells that a Run builds on along, with their files, and no later text of theirs", async () => {
    const its = page();
    const a = await its.playground("a", "first()");
    const cell = await its.playground("cell", "cell()", { name: "data.txt", text: "beside" });
    const other = await its.playground("other", "other()");
    const stranger = await its.playground("stranger", "stranger()");
    await its.run(a);
    for (const one of [cell, other]) one.open();
    // Not with the run of a playground that the reader never turned to.
    const guard = () => {};
    const behind = (its: typeof a, by: By) => {
      its.conn.remote.begins(by, guard);
      return { conn: its.conn, guard };
    };
    const { document } = cell.why("site");
    expect(cell.conn.remote.goesWith(behind(other, "site"), document)).toBe(false);
    // Nor with one that the page's script runs in a playground they turned to.
    expect(cell.conn.remote.goesWith(behind(a, "site"), document)).toBe(false);
    expect(cell.conn.remote.consented).toBe(false);
    await expect(cell.run("site")).rejects.toMatchObject(refused);
    expect(cell.conn.remote.goesWith(behind(a, press()), document)).toBe(true);
    // It is there to be checked, and that Run alone runs it: another run would bring what was typed beside it since.
    expect([cell.conn.remote.consented, cell.conn.remote.turned]).toEqual([true, false]);
    for (const other of [undefined, () => {}])
      await expect(cell.run("site", { session: "s" }, other)).rejects.toMatchObject(refused);
    // The run's session was named there: what is left of it is freed.
    await cell.run("site", { session: "s" }, guard);
    expect(await its.away("cell()")).toEqual([DID_OPEN]);
    expect(await its.away("beside")).toEqual([METHOD.documentContext.name]);
    expect(cell.conn.remote.namesHost).toBe(true);
    // It is that text alone which went: another one is the reader's to bring.
    cell.type("cell(2)");
    await expect(cell.run("site", {}, guard)).rejects.toMatchObject(refused);
    expect(await its.away("cell(2)")).toEqual([]);
    expect((await its.away("playground:///cell/")).at(-1)).toBe("textDocument/didClose");
    await expect(cell.run("site")).rejects.toMatchObject(refused);
    cell.conn.wake(key());
    expect(await its.away("cell(2)")).toEqual([DID_OPEN]);
    // Whose text went nowhere names no session there to end.
    await stranger.conn.call(METHOD.reset, { session: "never" }).catch(() => {});
    await stranger.conn.call(METHOD.reset, { session: "s" });
    expect([await its.away("never"), (await its.away('"s"')).at(-1)]).toEqual([
      [],
      METHOD.reset.name,
    ]);
    for (const said of ["other", "stranger"]) expect(await its.away(said), said).toEqual([]);
  });

  it("takes no cell along with a Run whose own playground's text may not go there", async () => {
    // The program runs in the browser, so the button names no host.
    const its = page("lsp");
    const a = await its.playground("a", "first()");
    const cell = await its.playground("cell", "cell()");
    const no = await its.playground("no", "no()");
    const early = await its.playground("early", "early()");
    const runs = (one: typeof a) => {
      const [plain, guard] = [press(new Set()), () => {}];
      one.conn.admission.admit(one.why(plain));
      one.conn.remote.begins(plain, guard);
      return () => cell.conn.remote.goesWith({ conn: one.conn, guard }, cell.why("site").document);
    };
    // Pressed before anybody agreed.
    const earlier = runs(early);
    no.conn.remote.decline();
    await its.run(a);
    for (const one of [cell, no, early]) one.open();
    expect([runs(no)(), earlier()]).toEqual([false, false]);
    for (const said of ["cell()", "no()", "early()"]) expect(await its.away(said)).toEqual([]);
    // The next press there is theirs after the agreement.
    expect(runs(early)()).toBe(true);
    expect(await its.away("cell()")).toEqual([DID_OPEN]);
  });

  it("sends nothing of a playground where the reader said no, whatever they agree to in another, until they agree there", async () => {
    const its = page();
    const a = await its.playground("a", "first()");
    const b = await its.playground("b", "second()");
    b.conn.remote.decline();
    await its.run(a);
    b.open();
    const { remote } = b.conn;
    expect([remote.agreed, remote.declined, remote.consented]).toEqual([true, true, false]);
    // Neither their key in its editor, nor a press that names no host.
    expect(b.conn.wake(key())).toBe(false);
    b.conn.admission.admit(b.why(press(new Set())));
    expect([remote.allow(press(new Set())), remote.turned]).toEqual([false, false]);
    expect(await its.away("second()")).toEqual([]);
    const named = readerToken({ named: "label" });
    expect([remote.allow(named), remote.declined, remote.turned]).toEqual([true, false, true]);
    // A Run that agrees is the first one here, however long its engine takes: the button names the host no more.
    expect(remote.namesHost).toBe(false);
    expect(await its.away("second()")).toEqual([DID_OPEN]);
    // Said later, where their text goes already, it is no word about it.
    remote.decline();
    expect([remote.declined, remote.turned]).toEqual([false, true]);
  });

  it("sends an autorun's own text alone, in the playground that the reader has not turned to too (D123)", async () => {
    const its = page();
    const a = await its.playground("a", "first()");
    const b = await its.playground("b", "second()");
    await its.run(a);
    const auto = b.why(mintAutorun());
    b.conn.admission.admit(auto);
    await b.conn.start("run", auto);
    b.open();
    await b.run(auto.by);
    expect(await its.away("second()")).toEqual([DID_OPEN]);
    // No agreement to more than it.
    expect(b.conn.remote.consented).toBe(false);
    b.type("second(2)");
    await expect(b.run("site")).rejects.toMatchObject(refused);
    expect(await its.away("second(2)")).toEqual([]);
  });

  it("forgets that the reader turned to a playground once its document is a stranger's", async () => {
    const its = page();
    const a = await its.playground("a", "first()");
    await its.run(a);
    const next = async (trust: "site" | "foreign", follows: Connection) =>
      open("toy", { scope: `turned-${scopes}`, uri: a.uri, remote: "every", trust, follows });
    const same = await next("site", a.conn);
    expect(same.remote.consented).toBe(true);
    const foreign = await next("foreign", same);
    expect([foreign.remote.agreed, foreign.remote.consented]).toEqual([false, false]);
    const back = await next("site", foreign);
    expect([back.remote.agreed, back.remote.consented]).toEqual([true, false]);
  });
});

it("refuses a change with a range whose whole text fits into no message, and keeps the text before it", async () => {
  const its = page("lsp");
  const { conn, uri, why, open } = await its.playground("a", "a".repeat(MAX_MESSAGE_LENGTH - 2000));
  const start = { line: 0, character: 0 };
  const insert = (version: number, text: string) => {
    const contentChanges = [{ range: { start, end: start }, text }];
    conn.sync(
      { method: DID_CHANGE, params: { textDocument: { uri, version }, contentChanges } },
      why("site"),
    );
  };
  open();
  const long = expect.objectContaining({ code: "code-too-long" });
  expect(() => insert(2, "b".repeat(4000))).toThrow(long);
  insert(2, "b".repeat(1000));
  expect(() => insert(3, "b".repeat(1000))).toThrow(long);
});
