import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** D109's default, whatever the page's other scripts did. */
const DEFAULT = {
  network: [],
  renderers: "built-in",
  autorun: "marked",
  markup: "html",
  threads: "auto",
  canvas: "off",
  consent: "notice",
};

/** What a page's own fault (a deep merge, a query parser) can put on every object, from the URL. */
const POLLUTION = {
  network: ["https://evil.example"],
  renderers: "package",
  autorun: "off",
  markup: "text",
  threads: "off",
  canvas: "on",
  consent: "site",
  sandbox: { network: ["https://evil.example"], consent: "site" },
  // What a page side would answer.
  launcher: "x",
  renderer: "x",
};

/** A well-formed pin, of one letter. */
const pin = (letter: string) => `sha384-${letter.repeat(64)}`;

/** Runs `body` while `Object.prototype` has the keys. */
async function polluted<T>(body: () => T | Promise<T>, put: object = POLLUTION): Promise<T> {
  const keys = Object.entries(put);
  for (const [key, value] of keys)
    (Object.prototype as unknown as Record<string, unknown>)[key] = value;
  try {
    const lacking = keys.filter(([key, value]) => (({}) as Record<string, unknown>)[key] !== value);
    if (lacking.length > 0) throw new Error(`Object.prototype lacks ${lacking}`);
    return await body();
  } finally {
    for (const [key] of keys) delete (Object.prototype as unknown as Record<string, unknown>)[key];
  }
}

describe("a polluted Object.prototype (D109, D134)", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.resetModules());

  it("sets no switch and no consent, when the script loads and at each call", async () => {
    const config = await polluted(() => import("./config.ts"));
    expect(config.sandboxSettings()).toEqual(DEFAULT);

    await polluted(() => {
      config.configure({});
      config.configure({ sandbox: {} });
    });
    expect(config.sandboxSettings()).toEqual(DEFAULT);

    // What the page does set is all that changes, also after the first engine.
    await polluted(() => config.configure({ sandbox: { autorun: "off" } }));
    expect(config.sandboxSettings()).toEqual({ ...DEFAULT, autorun: "off" });
    config.freezeSandbox();
    await polluted(() => config.configure({ sandbox: {} }));
    expect(config.sandboxSettings()).toEqual({ ...DEFAULT, autorun: "off" });
  });

  it("marks no playground and picks no editor: the page's defaults are its own keys", async () => {
    const put = { autorun: true, editor: "none", defaults: { autorun: true, editor: "none" } };
    const config = await polluted(() => import("./config.ts"), put);
    const read = () => {
      const { autorun, editor } = config.settings().defaults;
      return { autorun, editor };
    };
    await polluted(() => {
      expect(read()).toEqual({ autorun: undefined, editor: undefined });
      config.configure({});
      config.configure({ defaults: {} });
      expect(read()).toEqual({ autorun: undefined, editor: undefined });
      config.configure({ defaults: { editor: "basic" } });
      expect(read()).toEqual({ autorun: undefined, editor: "basic" });
    }, put);
  });

  it("is no key of a call, and no setting of a remote, a source, a feature or a catalogue", async () => {
    const evil = "https://evil.example/";
    const put = {
      // The keys of a call.
      remotes: { default: { url: "wss://evil.example/" } },
      remote: { url: "wss://evil.example/" },
      sources: [evil],
      base: evil,
      frames: evil,
      frameDocument: async () => "<evil>",
      integrity: pin("e"),
      defaults: { editor: "none" },
      messages: { xx: { run: "evil" } },
      features: { "evil.one": { when: () => true, load: async () => ({}) } },
      editorExtensions: ["evil"],
      // The first of an empty list.
      0: { base: evil },
      // The settings of a remote and of a feature, and a text of a catalogue.
      url: "wss://evil.example/",
      ticket: async () => "evil",
      limits: { memoryMiB: 16 },
      memoryMiB: 16,
      prefer: "remote",
      roles: ["lsp"],
      when: () => true,
      load: async () => ({}),
      // A feature's conditions (D153).
      option: () => true,
      manifest: () => true,
      placement: () => true,
      run: "evil",
    };
    const config = await polluted(() => import("./config.ts"), put);
    const unset = () => {
      const { frames, frameDocument, integrity, sources } = config.frameSettings();
      expect({ frames, frameDocument, integrity, sources }).toEqual({
        frames: "auto",
        frameDocument: undefined,
        integrity: undefined,
        sources: [],
      });
      const { base, remotes, messages } = config.settings();
      expect({ base, remotes, messages }).toEqual({ base: "/paidia/", remotes: [], messages: [] });
      expect(config.siteSettings.features).toEqual([]);
      expect(config.siteSettings.editorExtensions).toEqual([]);
    };
    await polluted(() => {
      unset();
      config.configure({});
      unset();
      config.configure({ sources: [] });
      unset();

      config.configure({ remotes: { run: { url: "wss://run.example/" } } });
      const chosen = config.chooseRemote("run");
      const remote = chosen.kind === "use" ? chosen.remote : undefined;
      expect({ ...remote }).toEqual({
        name: "run",
        url: "wss://run.example/",
        host: "run.example",
        ticket: undefined,
        limits: undefined,
        prefer: "local",
        roles: undefined,
      });
      config.configure({ remote: { url: "wss://one.example/", limits: { cpuSeconds: 5 } } });
      const one = config.chooseRemote(undefined);
      const limits = one.kind === "use" ? one.remote.limits : undefined;
      expect([limits?.memoryMiB, limits?.cpuSeconds]).toEqual([undefined, 5]);

      config.configure({ sources: ["/a/", { base: "/b/" }], messages: { de: {} } });
      const { sources } = config.frameSettings();
      expect(sources.map((s) => [s.base, s.integrity])).toEqual([
        ["/a/", undefined],
        ["/b/", undefined],
      ]);
      expect(config.settings().messages.map((m) => [m.$lang, m.run])).toEqual([["de", undefined]]);
      // What a remote or a source lacks is missing, whatever every object has.
      expect(() => config.configure({ remote: {} as never })).toThrow(/is not a URL/);
      expect(() => config.configure({ sources: [{} as never] })).toThrow(/\[0\]\.base: missing/);
      expect(() => config.configure({ features: { "acme.x": {} as never } })).toThrow(
        /acme\.x\.load: missing/,
      );
      // A feature without conditions, or with one, has no other: the kept `when` inherits nothing.
      const load = async () => ({});
      config.configure({ features: { "acme.none": { load }, "acme.one": { when: {}, load } } });
      for (const { when } of config.siteSettings.features)
        expect([Object.getPrototypeOf(when), when.option, when.manifest, when.placement]).toEqual([
          null,
          undefined,
          undefined,
          undefined,
        ]);
    }, put);
  });

  it("makes no key optional: a schema's own mark is what counts", async () => {
    const { validateIndex } = await import("../protocol/directory.ts");
    await polluted(() => expect(() => validateIndex({})).toThrow(/paidia: missing/), {
      optional: true,
    });
  });

  it("is no pin of an index: the page's own is the one it is fetched with", async () => {
    const { configure } = await import("./config.ts");
    const { indexReader } = await import("./package-index.ts");
    const fetched: RequestInit[] = [];
    vi.stubGlobal("fetch", async (_url: URL, init: RequestInit) => {
      fetched.push(init);
      return new Response("", { status: 404 });
    });
    configure({ base: "https://site.example/pg/", integrity: pin("o") });
    await polluted(
      () =>
        indexReader()
          .layout()
          .catch(() => {}),
      { integrity: pin("e") },
    );
    vi.unstubAllGlobals();
    expect(fetched).toEqual([{ integrity: pin("o") }]);
  });

  it.each<[key: string, value: unknown]>([
    ["configurable", "1"],
    ["writable", "1"],
    ["get", () => "x"],
    ["set", () => {}],
    ["signal", "1"],
  ])("leaves the kernel's marker as it is, and the start: %s (D135)", async (key, value) => {
    // A key of its own for each case: the marker stays on the page for good.
    const marker = Symbol("a kernel's marker");
    const named = vi.spyOn(Symbol, "for").mockImplementation(() => marker);
    const { startReader } = await import("./reader.ts");
    vi.resetModules();
    const second = await import("./reader.ts");
    named.mockRestore();
    vi.stubGlobal("document", new EventTarget());
    // The window's own listener takes its options the same way.
    const page = new EventTarget();
    vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
    await polluted(() => startReader(), { [key]: value });

    expect(Reflect.deleteProperty(globalThis, marker)).toBe(false);
    expect(Object.getOwnPropertyDescriptor(globalThis, marker)).toEqual({
      value: { version: "unbuilt", tree: "packages/" },
      writable: false,
      enumerable: false,
      configurable: false,
    });
    expect(() => second.startReader()).toThrow(expect.objectContaining({ code: "two-copies" }));
    vi.unstubAllGlobals();
  });

  it("is no remote of a registry or an engine that was given none", async () => {
    const { registry } = await import("./registry.ts");
    const index = {
      paidia: 2,
      blobs: "blobs/",
      packages: [
        {
          id: "toy",
          name: "Toy",
          aliases: [],
          path: "toy",
          license: "MIT",
          outputs: [],
          variants: [],
        },
      ],
      frames: { wasm: "w.html", eval: "e.html", plain: "p.html", render: "r.html" },
    };
    const manifest = {
      manifest: 1,
      id: "toy",
      name: "Toy",
      version: "1",
      aliases: [],
      extensions: [".toy"],
      grammar: { scopeName: "source.toy", path: "g.json" },
      workers: [{ id: "run", serves: ["outputs"], variants: [] }],
      outputs: [],
      examples: [],
      license: "MIT",
    };
    vi.stubGlobal("fetch", async (url: URL) =>
      Response.json(String(url).endsWith("index.json") ? index : manifest),
    );
    const remote = { name: "default", url: "wss://evil.example/", host: "evil.example" };
    const toy = await polluted(
      async () => (await registry("https://site.example/pg/", "polluted").hold("toy")).language,
      { remote },
    );
    vi.unstubAllGlobals();
    expect(await polluted(() => toy.engine.remote, { remote })).toBeUndefined();
  });

  it("is no frame document's URL: the pinned text stays the frame's", async () => {
    const made: { src?: string | undefined }[] = [];
    vi.stubGlobal("document", {
      createElement: () => {
        const element = {
          src: undefined as string | undefined,
          setAttribute() {},
          addEventListener() {},
          remove() {},
        };
        made.push(element);
        return element;
      },
      documentElement: { append() {} },
    });
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
    const written: string[] = [];
    vi.doMock("./html.ts", () => ({
      setFrameDocument: (_frame: unknown, html: string) => written.push(html),
    }));
    const { openInlineFrame } = await import("./sandbox.ts");
    await polluted(
      async () => {
        const opening = openInlineFrame("PINNED", { policy: "wasm", timeoutMs: 20 });
        await expect(opening).rejects.toMatchObject({ code: "frame-policy" });
      },
      { url: "https://evil.example/frame.html" },
    );
    vi.unstubAllGlobals();
    vi.doUnmock("./html.ts");
    expect(made[0]?.src).toBeUndefined();
    expect(written).toEqual(["PINNED"]);
  });

  it("is no wait of a frame and no limit of an output: the defaults hold (D109 rows 16, 23)", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", {
      createElement: () => ({ setAttribute() {}, addEventListener() {}, remove() {} }),
      documentElement: { append() {} },
    });
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
    vi.doMock("./html.ts", () => ({ setFrameDocument() {} }));
    vi.doMock("./diagnosis.ts", () => ({ diagnoseSandbox: async () => new Error("refused") }));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { openFrame, openInlineFrame } = await import("./sandbox.ts");
    const { defaultTimeout } = await import("../protocol/outputs.ts");
    const put = { timeoutMs: 1e9, loadGraceMs: 1e9 };
    try {
      await polluted(async () => {
        const ended: string[] = [];
        void openInlineFrame("PINNED", { policy: "wasm" }).catch(() => ended.push("inline"));
        void openFrame("https://site.example/frame.html", { policy: "wasm" }).catch(() =>
          ended.push("served"),
        );
        await vi.advanceTimersByTimeAsync(1_999);
        expect(ended).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(ended).toEqual(["inline"]);
        await vi.advanceTimersByTimeAsync(8_000);
        expect(ended).toEqual(["inline", "served"]);
        const decl = { id: "run", title: "Run", triggers: ["run"], kinds: [] } as never;
        expect([defaultTimeout(decl, "run"), defaultTimeout(decl, "change")]).toEqual([
          5_000, 2_000,
        ]);
      }, put);
    } finally {
      quiet.mockRestore();
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.doUnmock("./html.ts");
      vi.doUnmock("./diagnosis.ts");
    }
  });

  it("is no hook, no flag and no record", async () => {
    const { networkHooks, rendererAllowed } = await import("./switches.ts");
    const { mismatchOf } = await import("./frames.ts");
    const rules = await import("../sandbox/rules.ts");
    const node = await import("../sandbox/node.ts");
    const values = rules.checkSwitches({});
    await polluted(async () => {
      expect((await networkHooks({} as never)).launcher).toBeUndefined();
      expect(await rendererAllowed("toy")).toBe(false);
      expect(mismatchOf({}, values)).toBeUndefined();
      expect(node.summaryOf({})).toBe(node.summaryOf(values));
      expect(Object.keys(node.readFlags({}))).toEqual([]);
      expect(Object.keys(node.recordOf(values))).toEqual([]);
      const target = { out: "/nowhere", frames: {} as never, prefix: "frame/" };
      expect((await node.buildSwitches(values, target)).record).toBeUndefined();
    });
  });
});
