import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IndexReader, releaseFrames } from "./package-index.ts";
import { configure, type RemoteSettings } from "./config.ts";
import { Registry } from "./registry.ts";

// An engine that gets as far as its frame opens nothing here: it records the attempt.
const opened = vi.hoisted(() => [] as string[]);
vi.mock("./frames.ts", async (original) => ({
  ...(await original<typeof import("./frames.ts")>()),
  frameSource: async () => ({ srcdoc: "<p>" }),
}));
vi.mock("./sandbox.ts", async (original) => ({
  ...(await original<typeof import("./sandbox.ts")>()),
  openInlineFrame: async () => {
    opened.push("frame");
    throw new Error("a frame was opened");
  },
}));

// The engine's code, with what a test puts in its place.
const replaced = vi.hoisted(() => ({}) as { Engine?: unknown });
vi.mock("./engine/load.ts", async (original) => {
  const { ENGINE_CODE, ...rest } = await original<typeof import("./engine/load.ts")>();
  return {
    ...rest,
    ENGINE_CODE: { load: async () => ({ ...(await ENGINE_CODE.load()), ...replaced }) },
  };
});

afterEach(() => {
  delete replaced.Engine;
  vi.unstubAllGlobals();
});

const FRAMES = {
  wasm: "frame/wasm/w.html",
  eval: "frame/eval/e.html",
  plain: "frame/plain/p.html",
  render: "frame/render/abc.html",
};

type Launch = (policy: string, isolated: boolean) => Promise<unknown>;

/** A valid `index.json` (protocol/directory.ts) listing `toy` at `path`. */
const index = (aliases: string[] = [], path = "toy") => ({
  paidia: 2,
  blobs: "blobs/",
  packages: [{ id: "toy", name: "Toy", aliases, path, license: "MIT", outputs: [], variants: [] }],
  frames: FRAMES,
});

describe("the registry", () => {
  it("asks again for the index after a failed fetch, and not after a good one", async () => {
    const calls: string[] = [];
    let failing = true;
    vi.stubGlobal("fetch", async (url: URL) => {
      calls.push(url.pathname);
      return failing ? new Response("", { status: 503 }) : Response.json(index(["t"]));
    });
    const registry = new Registry("https://example.test/pg/");
    await expect(registry.packages.find("t")).rejects.toThrow(/HTTP 503/);
    failing = false;
    expect(await registry.packages.find("t")).toMatchObject({ id: "toy" });
    expect(await registry.packages.find("toy")).toMatchObject({ id: "toy" });
    expect(calls).toEqual(["/pg/index.json", "/pg/index.json"]);
  });

  it("asks again for the elements' index, with the frame documents, after a failed fetch", async () => {
    let failing = true;
    vi.stubGlobal("fetch", async () =>
      failing ? new Response("", { status: 500 }) : Response.json(index()),
    );
    configure({ base: "https://example.test/pg/" });
    const registry = new Registry("https://example.test/other/");
    await expect(registry.packages.rendererFrameSource()).rejects.toThrow(
      /elements' own directory, https:\/\/example.test\/pg\/index.json .*HTTP 500/,
    );
    failing = false;
    await expect(registry.packages.rendererFrameSource()).resolves.toBeDefined();
    // The elements' own document, never the one of the directory that lists a package.
    const { index: own, root } = await releaseFrames();
    expect(root.href).toBe("https://example.test/pg/index.json");
    expect(new URL(own.frames.render, root).href).toBe(
      "https://example.test/pg/frame/render/abc.html",
    );
  });

  it("refuses an index whose paths leave its directory, or that is not one", async () => {
    for (const odd of [
      { ...index(), blobs: "https://evil.example/blobs/" },
      { ...index(), blobs: "../blobs/" },
      index([], "https://evil.example/toy/"),
      index([], "../toy/"),
      index([], "/toy/"),
      { ...index(), messages: { de: { path: "../de.js", hash: "00" } } },
      { ...index(), paidia: 1 },
      { packages: [{ id: "toy", aliases: [], path: "toy" }] },
    ]) {
      vi.stubGlobal("fetch", async () => Response.json(odd));
      await expect(
        new Registry("https://example.test/pg/").packages.find("toy"),
      ).rejects.toMatchObject({
        code: "package-invalid",
      });
    }
  });

  it("loads a grammar when something first asks for it, whose sha256 the manifest gives, and refuses one that differs (D51, D121)", async () => {
    serve(grammar);
    const entry = await new IndexReader("https://example.test/pg/").language("toy");
    expect(fetched.some((p) => p.endsWith("g.json"))).toBe(false);
    expect((await entry.grammarSource()).grammar.name).toBe("toy");
    expect(await entry.grammarSource()).toBe(await entry.grammarSource());
    serve(grammar.replace("toy", "evil"));
    const other = await new IndexReader("https://example.test/pg/").language("toy");
    await expect(other.grammarSource()).rejects.toThrow(
      /g\.json is not the file the manifest lists \(sha256 differs/,
    );
  });

  it("stops and drops an engine nobody holds, after the grace period (D63)", async () => {
    serve(grammar);
    const registry = new Registry("https://example.test/pg/", { releaseAfterMs: 20 });
    const a = await registry.hold("toy");
    const b = await registry.hold("toy");
    const closed = vi.spyOn(a.language.engine, "close");
    a.release();
    a.release();
    await new Promise((r) => setTimeout(r, 40));
    expect(closed).not.toHaveBeenCalled();
    // Let go, and held again within the grace period: kept.
    b.release();
    const again = await registry.hold("toy");
    await new Promise((r) => setTimeout(r, 40));
    expect(closed).not.toHaveBeenCalled();
    expect(again.language).toBe(a.language);
    // Let go for good: stopped, and the next use makes a new engine.
    again.release();
    await new Promise((r) => setTimeout(r, 40));
    expect(closed).toHaveBeenCalledOnce();
    expect((await registry.hold("toy")).language).not.toBe(a.language);
  });

  it("shares one package index between scopes, and one engine between a package and its alias", async () => {
    serve(grammar, ["t"]);
    const shared = new IndexReader("https://example.test/pg/");
    const a = new Registry("https://example.test/pg/", { packages: shared });
    const b = new Registry("https://example.test/pg/", { packages: shared });
    const toy = (await a.hold("toy")).language;
    // The package index's entry is one object; the engines are each registry's own.
    expect(await shared.language("t")).toBe(await shared.language("toy"));
    expect((await a.hold("t")).language).toBe(toy);
    expect((await b.hold("toy")).language.engine).not.toBe(toy.engine);
    expect(fetched.filter((p) => p.endsWith("index.json"))).toHaveLength(1);
  });

  it("lets foreign code to the remote only when every foreign text its engine holds was agreed to (D115)", async () => {
    serve(grammar);
    const foreign = new Registry("https://example.test/pg/").foreign();
    const toy = (await foreign.hold("toy")).language;
    toy.holds("playground:///a.toy", "key-a");
    toy.holds("playground:///b.toy", "key-b");
    toy.allowRemote("key-a");
    expect([toy.remoteAllowed("key-a"), toy.remoteAllowed("key-b"), toy.remoteAllowed()]).toEqual([
      true,
      false,
      false,
    ]);
    toy.holds("playground:///b.toy", undefined);
    expect(toy.remoteAllowed()).toBe(true);
  });

  it("lets an autorun's page text to the remote, and that text alone, until the reader agrees (D123)", async () => {
    serve(grammar);
    const toy = (await new Registry("https://example.test/pg/").hold("toy")).language;
    expect([toy.weighs(false), toy.remoteAllowed(), toy.remoteAllowed("key-a")]).toEqual([
      false,
      false,
      false,
    ]);
    toy.holds("playground:///a.toy", "key-a");
    // A start that failed takes back the key it added, never one kept before.
    toy.autoran("key-a")();
    expect([toy.weighs(false), toy.remoteAllowed("key-a")]).toEqual([false, false]);
    toy.autoran("key-a");
    toy.autoran("key-a")();
    expect([toy.weighs(false), toy.remoteAllowed("key-a"), toy.remoteAllowed("key-b")]).toEqual([
      true,
      true,
      false,
    ]);
    expect(toy.remoteAllowed()).toBe(true);
    // Another page text the engine holds would go with a start: it was not the autorun's.
    toy.holds("playground:///b.toy", "key-b");
    expect(toy.remoteAllowed()).toBe(false);
    expect([toy.agreed, toy.agrees(true)]).toEqual([false, false]);
    // The reader's agreement covers every text of a playground they turned to (D249), and lets the
    // workers start there; the autorun's ends with the engine.
    toy.allowRemote();
    expect([toy.agreed, toy.agrees(true), toy.weighs(true), toy.remoteAllowed()]).toEqual([
      true,
      true,
      false,
      true,
    ]);
    expect([toy.agrees(false), toy.weighs(false), toy.remoteAllowed("key-b")]).toEqual([
      false,
      true,
      false,
    ]);
    const again = (await new Registry("https://example.test/pg/").hold("toy")).language;
    again.autoran("key-a");
    again.engine.close();
    expect([again.weighs(false), again.remoteAllowed("key-a")]).toEqual([false, false]);
  });

  it("highlights through the package index without making an engine", async () => {
    serve(grammar);
    const entry = await new IndexReader("https://example.test/pg/").language("toy");
    expect(entry.grammar).toBe("source.toy");
    expect("engine" in entry).toBe(false);
    // The manifest is frozen to its leaves at load: whoever is handed a part of it writes none.
    const { manifest } = entry;
    expect(() => (manifest.aliases as string[]).push("t")).toThrow(TypeError);
    expect(() => (manifest.outputs as unknown[]).push({})).toThrow(TypeError);
    const file = manifest.workers[0]?.variants[0]?.files[0] as { bytes: number };
    expect(() => Object.assign(file, { bytes: 2 })).toThrow(TypeError);
    expect(manifest.aliases).toEqual([]);
    // So is the directory's index, which the package index reads each package's path and hash from.
    const packages = new IndexReader("https://example.test/pg/");
    const index = await packages.layout();
    expect((await packages.language("toy")).index).toBe(index);
    const listed = index.packages[0] as { path: string };
    expect(listed.path).toBe("toy");
    expect(() => Object.assign(listed, { path: "elsewhere" })).toThrow(TypeError);
    expect(() => (index.packages as unknown[]).push({})).toThrow(TypeError);
  });
});

const grammar = JSON.stringify({ name: "toy", scopeName: "source.toy", patterns: [] });
const hash = createHash("sha256").update(grammar).digest("hex");

const fetched: string[] = [];

/** Serves a package `toy` (with `aliases`) whose grammar file holds `served`. */
const serve = (served: string, aliases: string[] = []) => {
  fetched.length = 0;
  vi.stubGlobal("fetch", async (url: URL) => {
    fetched.push(url.pathname);
    if (url.pathname.endsWith("index.json")) return Response.json(index(aliases));
    if (url.pathname.endsWith("g.json")) return new Response(served);
    return Response.json({
      manifest: 1,
      id: "toy",
      name: "Toy",
      version: "1",
      aliases,
      extensions: [".toy"],
      grammar: { scopeName: "source.toy", path: "g.json", hash },
      workers: [
        {
          id: "server",
          serves: ["lsp"],
          variants: [
            {
              runtime: "js",
              entry: "s.js",
              files: [{ path: "s.js", hash: "0".repeat(64), bytes: 1, compressed: 1 }],
              policy: "wasm",
            },
          ],
        },
      ],
      outputs: [],
      examples: [],
      license: "MIT",
    });
  });
};

describe("a package under a pin (D51, D88, D109 row 19)", () => {
  const PIN = `sha256-${"A".repeat(43)}=`;
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  const workerFile = "x";
  const manifestText = JSON.stringify({
    manifest: 1,
    id: "toy",
    name: "Toy",
    version: "1",
    aliases: [],
    extensions: [".toy"],
    grammar: { scopeName: "source.toy", path: "g.json", hash },
    workers: [
      {
        id: "server",
        serves: ["lsp", "outputs"],
        variants: [
          {
            runtime: "js",
            entry: "s.js",
            files: [{ path: "s.js", hash: sha(workerFile), bytes: 1, compressed: 1 }],
            policy: "wasm",
          },
        ],
      },
    ],
    outputs: [],
    examples: [],
    license: "MIT",
  });
  /**
   * Serves `toy` under `/pg/` and `/other/` (its index entry with the manifest's hash unless `bare`) and an
   * empty directory under `/frames/`. `fits`: a fetch with an `integrity` gets the file, else the
   * browser's refusal.
   */
  const serveAt = (options: { bare?: boolean; fits: boolean }, manifest = manifestText) =>
    vi.stubGlobal("fetch", async (url: URL, init?: RequestInit) => {
      if (init?.integrity !== undefined && !options.fits) throw new TypeError("integrity mismatch");
      if (url.pathname === "/frames/index.json") return Response.json({ ...index(), packages: [] });
      if (url.pathname === "/pg/index.json" || url.pathname === "/other/index.json") {
        const listed = index();
        const [toy] = listed.packages;
        return Response.json({
          ...listed,
          packages: [{ ...toy, ...(options.bare ? {} : { hash: sha(manifest) }) }],
        });
      }
      if (url.pathname.endsWith("manifest.json")) return new Response(manifest);
      if (url.pathname.includes("/blobs/")) return new Response(workerFile);
      return new Response("no", { status: 404 });
    });
  /** The kernel as a new page has it, the package directory pinned. */
  const page = async () => {
    vi.resetModules();
    const kernel = {
      ...(await import("./config.ts")),
      ...(await import("./package-index.ts")),
      ...(await import("./registry.ts")),
    };
    const pinned = () =>
      kernel.configure({
        base: "https://pin.test/frames/",
        sources: [
          { base: "https://pin.test/frames/" },
          { base: "https://pin.test/pg/", integrity: PIN },
        ],
      });
    return { ...kernel, pinned };
  };

  it("refuses an entry the pinned index lists without a hash, and any file on a page with no crypto.subtle", async () => {
    const { packageIndex, pinned } = await page();
    pinned();
    serveAt({ bare: true, fits: true });
    await expect(packageIndex("https://pin.test/pg/").language("toy")).rejects.toMatchObject({
      code: "integrity",
      message: expect.stringMatching(/lists no sha256/),
    });
    const next = await page();
    next.pinned();
    serveAt({ fits: true });
    vi.stubGlobal("crypto", {});
    await expect(next.packageIndex("https://pin.test/pg/").language("toy")).rejects.toMatchObject({
      code: "integrity",
      message: expect.stringMatching(/no crypto\.subtle/),
    });
    const file = { path: "a.toy" };
    const toy = (at: string) => ({ base: new URL("toy/", at), root: new URL("index.json", at) });
    vi.stubGlobal("fetch", async () => new Response("an example"));
    await expect(next.packageFile(toy("https://pin.test/pg/"), file)).rejects.toMatchObject({
      code: "integrity",
      message: expect.stringMatching(/lists no sha256/),
    });
    // Unpinned, there is nothing to check against or with: it loads as before.
    await expect(next.packageFile(toy("https://pin.test/other/"), file)).resolves.toBeDefined();
    serveAt({ fits: true });
    expect((await next.packageIndex("https://pin.test/other/").language("toy")).manifest.id).toBe(
      "toy",
    );
  });

  it("refuses foreign code an isolated frame, whatever its engine asks (D160)", async () => {
    const launches: Launch[] = [];
    replaced.Engine = class {
      constructor({ launch }: { launch: Launch }) {
        launches.push(launch);
        throw new Error("made");
      }
    };
    const { Registry } = await page();
    serveAt({ fits: true });
    opened.length = 0;
    for (const foreign of [false, true]) {
      const { engine } = (await new Registry("https://pin.test/pg/", { foreign }).hold("toy"))
        .language;
      await expect(engine.activate()).rejects.toThrow(/made|engine/);
    }
    const [own, foreign] = launches as [Launch, Launch];
    await expect(foreign("wasm", true)).rejects.toThrow(/never runs in an isolated frame/);
    await expect(own("wasm", true)).rejects.not.toThrow(/never runs in an isolated frame/);
    expect(opened).toEqual([]);
  });

  it("asks the source's own function for the workers' files, also one set after the page asked for the engine (D251)", async () => {
    let give: ((url: URL, init?: RequestInit) => Promise<Response>) | undefined;
    replaced.Engine = class {
      constructor({ fetch }: { fetch: typeof give }) {
        give = fetch;
        throw new Error("made");
      }
    };
    const { Registry, configure } = await page();
    serveAt({ fits: true });
    const base = "https://pin.test/pg/";
    const { engine } = (await new Registry(base).hold("toy")).language;
    const own = vi.fn(async (url: URL) =>
      url.pathname.includes("/blobs/") ? new Response("the page's own") : fetch(url),
    );
    configure({ sources: [{ base, fetch: own }] });
    await expect(engine.activate()).rejects.toThrow(/made/);
    const init = { priority: "low" } as const;
    const file = await give?.(new URL("blobs/x.js", base), init);
    expect(await file?.text()).toBe("the page's own");
    expect(own).toHaveBeenLastCalledWith(new URL("blobs/x.js", base), init);
  });

  it("lets no engine that waits open the site's remote, whoever agreed, and the start that takes it (D175)", async () => {
    const allowed: boolean[] = [];
    replaced.Engine = class {
      readonly state = { kind: "idle" };
      readonly #remote: { allowed(): boolean };
      constructor({ remote }: { remote: { allowed(): boolean } }) {
        this.#remote = remote;
      }
      onState = () => () => {};
      onArriving = () => () => {};
      activate = async () => void allowed.push(this.#remote.allowed());
    };
    const { Registry, configure } = await page();
    configure({ sandbox: { consent: "site" } });
    serveAt({ fits: true });
    const remote = { name: "r", host: "r.test", prefer: "browser" } as unknown as RemoteSettings;
    const { engine } = (await new Registry("https://pin.test/pg/", { remote }).hold("toy"))
      .language;
    await engine.preload("engine", ["outputs"]);
    await engine.activate(["outputs"]);
    expect(allowed).toEqual([false, true]);
  });

  it("tells the engine of a page with a network list that its programs reach out, foreign code's never (D180)", async () => {
    const reach: unknown[] = [];
    replaced.Engine = class {
      constructor({ network }: { network: unknown }) {
        reach.push(network);
        throw new Error("made");
      }
    };
    for (const network of [[], ["https://api.example.org"]]) {
      const { Registry, configure } = await page();
      configure({ sandbox: { network } });
      serveAt({ fits: true });
      for (const foreign of [false, true]) {
        const { engine } = (await new Registry("https://pin.test/pg/", { foreign }).hold("toy"))
          .language;
        await expect(engine.activate()).rejects.toThrow(/made/);
      }
    }
    expect(reach).toEqual([false, false, true, false]);
  });

  it("gives each choice of variants an engine of its own, foreign code's too (D160)", async () => {
    const chosen: unknown[] = [];
    replaced.Engine = class {
      constructor({ variants }: { variants: unknown }) {
        chosen.push(variants);
        throw new Error("made");
      }
    };
    const { registry } = await page();
    serveAt({ fits: true });
    const own = (indices: number[], said: string) =>
      registry("https://pin.test/pg/", "", undefined, { indices, said });
    // The same ones share, however the option said so; a choice that leaves nothing is its own.
    const single = own([1], "single");
    expect(own([1], "[1]")).toBe(single);
    expect(own([], "[7]")).not.toBe(own([], "[8]"));
    const site = registry("https://pin.test/pg/");
    for (const r of [site, single, single.foreign(), own([0, 1], "auto")])
      await expect((await r.hold("toy")).language.engine.activate()).rejects.toThrow(/made/);
    expect(chosen).toEqual([
      undefined,
      { indices: [1], said: "single" },
      { indices: [1], said: "single" },
      { indices: [0, 1], said: "auto" },
    ]);
  });

  it("fetches a foreign package's lazy files with its others, and counts them in its size (D189)", async () => {
    const { registry, pinned } = await page();
    pinned();
    const own = `"files":[`;
    const lazy = JSON.stringify({ path: "l", hash: sha("l"), bytes: 5, compressed: 5, lazy: true });
    serveAt({ fits: true }, manifestText.replace(own, `${own}${lazy},`));
    for (const [dir, provenance, bytes] of [
      ["pg", "site", 1],
      ["other", "foreign", 6],
    ] as const) {
      const { language } = await registry(`https://pin.test/${dir}/`).hold("toy");
      expect(language.provenance).toBe(provenance);
      expect(language.engine.downloadOf(["outputs"]).bytes).toBe(bytes);
      const files = language.engine.manifest.workers[0]?.variants[0]?.files ?? [];
      expect(files.some((f) => f.lazy)).toBe(provenance === "site");
    }
  });

  it("starts no engine from a read made before configure() pinned the directory, unless the pin fits", async () => {
    for (const fits of [false, true]) {
      const { indexReader, pinned, Registry } = await page();
      opened.length = 0;
      serveAt({ fits });
      // A playground above the site's script reads its package first.
      const registry = new Registry("https://pin.test/pg/", {
        packages: indexReader("https://pin.test/pg/"),
      });
      const early = (await registry.hold("toy")).language;
      expect(await early.engine.preload("files", ["outputs"])).toEqual({ ready: true });
      pinned();
      if (!fits) {
        await expect(early.engine.activate()).rejects.toMatchObject({ code: "integrity" });
        expect(opened).toEqual([]);
        await expect(registry.hold("toy")).rejects.toMatchObject({ code: "integrity" });
      } else {
        // Read again: the package is the site's now, and its pinned read is another entry.
        const again = (await registry.hold("toy")).language;
        expect(again).not.toBe(early);
        expect(again.provenance).toBe("site");
        // What was made ready of the first read is let go, and nothing is there any more (D175).
        expect(early.engine.download.bytes).toBe(1);
        expect(await early.engine.preload("files", ["outputs"])).toEqual({ ready: false });
        await expect(early.engine.activate()).rejects.toMatchObject({ code: "integrity" });
        // The pinned text is the frame's, whatever `url` every object has.
        Object.assign(Object.prototype, { url: "https://evil.example/frame.html" });
        try {
          await expect(again.engine.activate()).rejects.toThrow(/a frame was opened/);
        } finally {
          Reflect.deleteProperty(Object.prototype, "url");
        }
        expect(opened).toEqual(["frame"]);
      }
    }
  });

  it("loads a grammar by the pinned read, also through a source taken before configure() pinned it", async () => {
    const { packageIndex, configure } = await page();
    const evil = JSON.stringify({
      name: "toy",
      scopeName: "source.toy",
      patterns: [{ match: "x" }],
    });
    const manifestOf = (text: string) =>
      manifestText.replace(`"hash":"${hash}"`, `"hash":"${sha(text)}"`);
    let swapped = true;
    // Unpinned, the directory gives a manifest that names a swapped grammar, hash and all; the
    // pinned index names the real manifest, but the grammar file stays swapped.
    vi.stubGlobal("fetch", async (url: URL) => {
      const manifest = swapped ? manifestOf(evil) : manifestText;
      if (url.pathname === "/pg/index.json") {
        const [toy] = index().packages;
        return Response.json({ ...index(), packages: [{ ...toy, hash: sha(manifest) }] });
      }
      if (url.pathname.endsWith("manifest.json")) return new Response(manifest);
      if (url.pathname.endsWith("g.json")) return new Response(evil);
      return new Response("no", { status: 404 });
    });
    configure({ base: "https://pin.test/pg/" });
    const early = await packageIndex().language("toy");
    const source = early.grammarSource;
    swapped = false;
    configure({ base: "https://pin.test/pg/", integrity: PIN });
    await expect(source()).rejects.toThrow(/sha256 differs/);
  });
});

describe("who holds an engine (D63, D226)", () => {
  const sources = { base: "https://life.test/pg/" };
  const manifest = {
    manifest: 1,
    id: "toy",
    name: "Toy",
    version: "1",
    aliases: [],
    extensions: [".toy"],
    grammar: { scopeName: "source.toy", path: "g.json" },
    workers: [
      {
        id: "w",
        serves: ["lsp", "outputs"],
        variants: [
          {
            runtime: "js",
            entry: "w.js",
            files: [{ path: "w.js", hash, bytes: 1, compressed: 1 }],
            policy: "wasm",
          },
        ],
      },
    ],
    outputs: [],
    examples: [],
    license: "MIT",
    l10n: { de: { path: "de.json", hash } },
  };
  /** An engine that opens its frame, or the remote if it has one, and is ready; and what became of each. */
  class Started {
    static made: Started[] = [];
    state: { kind: string } = { kind: "idle" };
    closed = 0;
    readonly remoteWorkers: string[];
    readonly #options: { launch: Launch; remote?: { launcher(): Promise<unknown> } };
    readonly #listeners = new Set<(state: { kind: string }) => void>();
    constructor(options: { launch: Launch; remote?: { launcher(): Promise<unknown> } }) {
      this.#options = options;
      this.remoteWorkers = options.remote ? ["w"] : [];
      Started.made.push(this);
    }
    onState = (heard: (state: { kind: string }) => void) => {
      this.#listeners.add(heard);
      return () => this.#listeners.delete(heard);
    };
    onArriving = () => () => {};
    text = () => undefined;
    #is(kind: string) {
      this.state = { kind };
      for (const heard of this.#listeners) heard(this.state);
    }
    activate = async () => {
      const { launch, remote } = this.#options;
      await (remote ? remote.launcher() : launch("wasm", false)).catch(() => {});
      this.#is("ready");
    };
    /** Its frame opens, as for a role that runs here and starts later. */
    frame = () => this.#options.launch("wasm", false).catch(() => {});
    close = () => {
      this.closed++;
      this.#is("idle");
    };
  }
  /** A new page with the package at `sources`, whose titles in German take `slow` ms. */
  const page = async (slow = 0) => {
    vi.resetModules();
    vi.useFakeTimers();
    Started.made = [];
    replaced.Engine = Started;
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.pathname.endsWith("index.json")) return Response.json(index());
      if (url.pathname.endsWith("manifest.json")) return Response.json(manifest);
      await new Promise((r) => setTimeout(r, slow));
      return new Response("no", { status: 404 });
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { configure } = await import("./config.ts");
    const { open } = await import("./connection.ts");
    // Loaded now: a chunk takes real time, which the fake clock does not count.
    await import("./titles-read.ts");
    let documents = 0;
    return {
      configure,
      open: (options: Partial<Parameters<typeof open>[1]> = {}) =>
        open("toy", { ...sources, uri: `playground:///${++documents}/main.toy`, ...options }),
    };
  };
  const site = { by: "site", document: { provenance: "site", since: 0, text: "" } } as const;
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("whoever is given an engine holds it, however long the rest of open() takes", async () => {
    const { configure, open } = await page(2_000);
    configure({ sources: [sources] });
    const first = await open();
    await first.start("lsp", site);
    first.close();
    await vi.advanceTimersByTimeAsync(29_000);
    // The grace period ends while the titles are on their way.
    const opening = open({ locale: "de" });
    await vi.advanceTimersByTimeAsync(2_000);
    const [second, third] = [await opening, await open()];
    expect([second.engineId, third.engineId]).toEqual([first.engineId, first.engineId]);
    second.close();
    third.close();
    expect(Started.made.map((e) => e.closed)).toEqual([0]);
    // Nobody holds what an open() that failed was given.
    const refuse = () => {
      throw new Error("no address");
    };
    await expect(open({ uri: refuse })).rejects.toThrow("no address");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(Started.made.map((e) => e.closed)).toEqual([1]);
  });

  it("nobody new gets an engine opened under a wider sandbox than the page's now", async () => {
    const { configure, open } = await page();
    configure({ sources: [sources], sandbox: { network: ["https://api.example.org"] } });
    const [a, b] = [await open(), await open()];
    await a.start("lsp", site);
    expect(b.engineId).toBe(a.engineId);
    configure({ sandbox: { network: [] } });
    // Two playgrounds hold it, and keep it: a third gets another.
    const c = await open();
    expect(c.engineId).not.toBe(a.engineId);
    expect(Started.made.map((e) => e.closed)).toEqual([0]);
    a.close();
    b.close();
    // Nobody can hold it again: it does not wait for the end of the grace period.
    expect(Started.made.map((e) => e.closed)).toEqual([1]);
    c.close();
  });

  it("an engine under a wider sandbox ends with its last holder, though no playground came after", async () => {
    const { configure, open } = await page();
    configure({ sources: [sources], sandbox: { network: ["https://api.example.org"] } });
    const only = await open();
    await only.start("lsp", site);
    configure({ sandbox: { network: [] } });
    expect(Started.made.map((e) => e.closed)).toEqual([0]);
    only.close();
    expect(Started.made.map((e) => e.closed)).toEqual([1]);
  });

  it("an engine that asked the remote under a wider consent goes to nobody new, though its frame opened after", async () => {
    const { configure, open } = await page();
    const remotes = { r: { url: "wss://r.test/" } };
    configure({ sources: [sources], remotes, sandbox: { consent: "site" } });
    const a = await open({ remote: "r" });
    await a.start("lsp", site);
    configure({ sandbox: { consent: "ask" } });
    await Started.made[0]?.frame();
    const b = await open({ remote: "r" });
    expect(b.engineId).not.toBe(a.engineId);
  });

  it.each([
    ["its model was disposed of, or its element left the page", undefined],
    ["its text became foreign, and the page's again", "foreign" as const],
  ])("ends an engine that nobody holds, for the next playground: %s", async (_, trust) => {
    const { configure, open } = await page();
    configure({ sources: [sources], sandbox: { network: ["https://api.example.org"] } });
    const first = await open();
    await first.start("lsp", site);
    const next = trust && (await open({ trust, follows: first }));
    first.close();
    expect(Started.made.map((e) => e.closed)).toEqual([0]);
    configure({ sandbox: { network: [] } });
    // Nobody holds it: it is gone with the call, not with the grace period or the next playground.
    expect(Started.made.map((e) => e.closed)).toEqual([1]);
    next?.release();
    const again = await open(next ? { follows: next } : {});
    expect(again.engineId).not.toBe(first.engineId);
    expect(Started.made.map((e) => e.closed)).toEqual([1]);
    // The same setting again changes nothing: that engine is shared as before.
    await again.start("lsp", site);
    configure({ sandbox: { network: [] } });
    expect((await open()).engineId).toBe(again.engineId);
  });

  it("the page has one listener for pagehide, and with it stops the engines on the remote", async () => {
    const listeners = new Set<unknown>();
    vi.stubGlobal("addEventListener", (type: string, heard: unknown) => {
      if (type === "pagehide") listeners.add(heard);
    });
    const { configure, open } = await page();
    const remotes = { r: { url: "wss://r.test/" } };
    configure({ sources: [sources], remotes, sandbox: { consent: "site" } });
    for (let i = 0; i < 20; i++) (await open({ remote: "r", trust: "foreign" })).close();
    expect(listeners.size).toBe(0);
    for (const scope of ["a", "b"]) await (await open({ remote: "r", scope })).start("lsp", site);
    expect(listeners.size).toBe(1);
    for (const heard of listeners) (heard as () => void)();
    expect(Started.made.map((e) => e.closed)).toEqual([1, 1]);
  });
});
