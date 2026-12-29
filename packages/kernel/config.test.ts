import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { allowedAttributes } from "../element/upgrade.ts";
import { paidiaOutput, paidiaPlayground } from "../element/specs.ts";
import { fenceAttributes, parseFence } from "../data/fence.ts";
import { directoryIndex } from "../protocol/directory.ts";
import { manifestSchema } from "../protocol/manifest.ts";
import { is, validate } from "../protocol/schema.ts";
import { listening } from "../frame/messages.ts";
import {
  chooseRemote,
  configure,
  defaultBase,
  frameSettings,
  freezeSandbox,
  onConfigure,
  SECTIONS,
  type SandboxOptions,
  sandboxSettings,
  settings,
  siteVariants,
  siteSettings,
} from "./config.ts";
import { webStorage } from "../core/storage.ts";

/** A well-formed pin, of one letter. */
const pin = (letter: string) => `sha384-${letter.repeat(64)}`;

/** What a page that never configured the sandbox has (the default, byte for byte). */
const DEFAULT = {
  network: [],
  renderers: "built-in",
  autorun: "marked",
  markup: "html",
  threads: "auto",
  canvas: "off",
  consent: "notice",
};

afterEach(() => vi.unstubAllGlobals());

describe("configure({ defaults }) (D118)", () => {
  it("records the editor rung and autorun, refuses the rest, and may change after the first engine", () => {
    expect(settings().defaults).toEqual({});
    configure({ defaults: { editor: "basic", autorun: true } });
    expect(settings().defaults).toEqual({ editor: "basic", autorun: true });
    expect(Object.isFrozen(settings().defaults)).toBe(true);
    expect(() => configure({ defaults: { editor: "rich" } as never })).toThrow(/editor "rich"/);
    expect(() => configure({ defaults: { sandbox: "x" } as never })).toThrow(/unknown key/);
    expect(settings().defaults).toEqual({ editor: "basic", autorun: true });
    configure({ defaults: { editor: "plain" } });
    expect(settings().defaults).toEqual({ editor: "plain", autorun: true });
  });
});

describe("the default base", () => {
  it("is what the bundler's plugin says, until the page sets one", () => {
    expect(defaultBase()).toBe("/paidia/");
    vi.stubGlobal("__PAIDIA_BASE__", { href: "/an-element/" });
    expect(defaultBase()).toBe("/paidia/");
    vi.stubGlobal("__PAIDIA_BASE__", "/docs/paidia/");
    expect(defaultBase()).toBe("/docs/paidia/");
  });
});

describe("onConfigure()", () => {
  it("hears each call that did not throw, whatever another listener does, until it is taken away", () => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    let heard = 0;
    const offs = [
      onConfigure(() => {
        throw new Error("a listener's");
      }),
      onConfigure(() => heard++),
    ];
    configure({});
    expect(() => configure({ base: 5 } as never)).toThrow(TypeError);
    expect([heard, reported.mock.calls.length]).toEqual([1, 1]);
    for (const off of offs) off();
    configure({});
    expect([heard, reported.mock.calls.length]).toEqual([1, 1]);
  });
});

describe("configure({ variants }) (D160)", () => {
  it("names a language's variants by its id, then an alias", () => {
    const toy = { id: "toy", aliases: ["t", "constructor"] };
    expect(siteVariants(toy)).toBeUndefined();
    configure({ variants: { t: [0, 2] } });
    expect(siteVariants(toy)).toEqual({ name: "t", option: [0, 2] });
    // A later call adds to the earlier ones.
    configure({ variants: { toy: "single", other: "threads" } });
    expect(siteVariants(toy)).toEqual({ name: "toy", option: "single" });
    expect(siteVariants({ id: "other", aliases: [] })?.option).toBe("threads");
  });
});

describe("the keys of configure (D134)", () => {
  it("are these, in a table nothing can change", () => {
    expect(Object.keys(SECTIONS)).toEqual([
      "sandbox",
      "remotes",
      "remote",
      "sources",
      "base",
      "frames",
      "frameDocument",
      "integrity",
      "defaults",
      "rememberSettings",
      "showRunTime",
      "variants",
      "messages",
      "titles",
      "features",
      "editorExtensions",
    ]);
    expect(Object.isFrozen(SECTIONS)).toBe(true);
    for (const section of Object.values(SECTIONS)) expect(Object.isFrozen(section)).toBe(true);
  });

  it.each(["sanbox", "experimental", "constructor", "__proto__"])(
    "any other throws and is named: %s",
    (key) => {
      const given = JSON.parse(`{ ${JSON.stringify(key)}: { "autorun": "off" }, "base": "/x/" }`);
      expect(() => configure(given)).toThrow(TypeError);
      expect(() => configure(given)).toThrow(
        `configure(): unknown key "${key}": the keys are sandbox, remotes,`,
      );
      expect(defaultBase()).toBe("/paidia/");
    },
  );

  const option = () => true;
  const when = { option };
  const load = async () => ({});
  const feature = { when, load };
  class Settings {
    get base() {
      return "/x/";
    }
  }
  it.each([
    [{ sandbox: new Settings() }, "configure({ sandbox }): expected a plain object"],
    [{ remotes: "wss://run.example.org/" }, "configure({ remotes }): expected an object"],
    [{ remote: new Settings() }, "configure({ remote }): expected a plain object"],
    [{ remote: null }, "configure({ remote }): expected an object, got null"],
    [{ sources: "/pg/" }, "configure({ sources }): expected an array, got a string"],
    [{ sources: [new Settings()] }, "configure({ sources })[0]: expected a plain object"],
    [{ sources: [{ integrity: pin("x") }] }, "configure({ sources })[0].base: missing"],
    [
      { sources: [{ base: "/", integrty: "x" }] },
      'configure({ sources })[0]: unknown key "integrty"',
    ],
    [{ sources: [{ base: "/", integrity: "" }] }, 'configure({ sources })[0].integrity: "" is no'],
    [
      { sources: [{ base: "/", fetch: "/files/" }] },
      "configure({ sources })[0].fetch: expected a function",
    ],
    [{ base: 5 }, "configure({ base }): expected a string, got a number"],
    [{ base: {} }, "configure({ base }): expected a string, got an object"],
    [{ variants: "single" }, "configure({ variants }): expected an object, got a string"],
    [{ variants: { toy: "eval" } }, "configure({ variants }).toy: fits none"],
    [{ sources: [undefined] }, "configure({ sources })[0]: expected an object, got undefined"],
    [{ defaults: Promise.resolve({}) }, "expected a plain object ({ … }) of this page, not an"],
    [{ frames: 5 }, "configure({ frames }): expected a string, got a number"],
    [{ frameDocument: "<doc>" }, "configure({ frameDocument }): expected a function"],
    [
      { integrity: "sha384:abc" },
      'configure({ integrity }): "sha384:abc" is no Subresource Integrity',
    ],
    [{ defaults: "full" }, "configure({ defaults }): expected an object"],
    [
      { defaults: { autorun: "yes" } },
      'configure({ defaults }): autorun "yes" must be true or false',
    ],
    [{ rememberSettings: "no" }, "configure({ rememberSettings }): expected a boolean, got a"],
    [{ showRunTime: 1 }, "configure({ showRunTime }): expected a boolean, got a number"],
    [{ messages: { de: { run: 1 } } }, "configure({ messages }).de.run: expected a string"],
    [{ messages: { de: new Settings() } }, "configure({ messages }).de: expected a plain object"],
    [{ features: "acme.x" }, "configure({ features }): expected an object"],
    [{ features: { grader: feature } }, 'configure({ features }): "grader" needs a dot'],
    [{ features: { "paidia.x": feature } }, 'configure({ features }): "paidia.x" needs a dot'],
    [{ features: { "acme.x": { when } } }, "configure({ features }).acme.x.load: missing"],
    [{ features: { "acme.x": { when, load: 1 } } }, "acme.x.load: expected a function"],
    [{ features: { "acme.x": { when, load, wen: 1 } } }, 'acme.x: unknown key "wen"'],
    // `when` holds a built-in row's conditions (D153), each a function, and nothing else.
    [{ features: { "acme.x": { when: option, load } } }, "acme.x.when: expected an object"],
    [{ features: { "acme.x": { when: { manifest: 1 }, load } } }, "acme.x.when.manifest: expected"],
    [
      { features: { "acme.x": { when: { options: option }, load } } },
      'when: unknown key "options"',
    ],
    [{ editorExtensions: {} }, "configure({ editorExtensions }): expected an array of CodeMirror"],
    [new Settings(), "configure(): expected a plain object"],
    [[], "configure(): expected a plain object"],
    [undefined, "configure(): expected a plain object"],
  ])("throw at the call for a wrong value, and set nothing of it: %j", (given, message) => {
    const wrong = given as Parameters<typeof configure>[0];
    const all = Array.isArray(given) || given === undefined || given instanceof Settings;
    const call = () => configure(all ? wrong : { messages: { fr: {} }, ...wrong });
    const before = [settings(), siteSettings.features, siteSettings.editorExtensions];
    expect(call).toThrow(TypeError);
    expect(call).toThrow(message);
    expect([settings(), siteSettings.features, siteSettings.editorExtensions]).toEqual(before);
  });

  it("keep the site's features and editor extensions as checked, frozen copies", () => {
    const before = siteSettings.features.length;
    const extension = new Settings();
    const list = [extension];
    configure({ features: { "acme.kept": feature }, editorExtensions: list });
    list.push(extension);
    expect(siteSettings.features.slice(before)).toEqual([{ id: "acme.kept", when, load }]);
    // Its conditions are a frozen copy, not the site's object.
    const kept = siteSettings.features.at(-1)?.when;
    expect([kept === when, Object.isFrozen(kept)]).toEqual([false, true]);
    // What the list holds stays the site's own object, and is not frozen.
    expect(siteSettings.editorExtensions.at(-1)).toEqual([extension]);
    expect(Object.isFrozen(extension)).toBe(false);
    for (const kept of [siteSettings.features, siteSettings.editorExtensions])
      expect([Object.isFrozen(kept), Object.isFrozen(kept.at(-1))]).toEqual([true, true]);
  });

  it("take the same feature again as a repeat, and refuse another under its id", () => {
    configure({ features: { "acme.again": feature } });
    const { length } = siteSettings.features;
    // Other objects with the same functions are a repeat too.
    configure({ features: { "acme.again": { when: { option }, load }, "acme.new": feature } });
    expect(siteSettings.features.slice(length).map(({ id }) => id)).toEqual(["acme.new"]);
    for (const other of [
      { when, load: async () => ({}) },
      { when: { option: () => true }, load },
      { when: { option, placement: () => true }, load },
      { load },
    ])
      expect(() => configure({ features: { "acme.other": feature, "acme.again": other } })).toThrow(
        'configure({ features }): "acme.again" is registered already',
      );
    expect(siteSettings.features).toHaveLength(length + 1);
  });

  it("take a URL as its text", () => {
    configure({ base: new URL("https://site.example/pg/") });
    vi.stubGlobal("__PAIDIA_BASE__", "/docs/paidia/");
    expect(defaultBase()).toBe("https://site.example/pg/");
    configure({ base: "/paidia/" });
  });

  const [h256, h384, h512] = [`${"a/".repeat(21)}b`, "b+".repeat(32), "c".repeat(86)];
  // Each in the one spelling that three browsers check (`tests/index-pin.spec.ts`).
  it.each([
    ["one hash", `sha256-${h256}=`, `sha256-${h256}=`],
    ["no padding", `sha256-${h256} sha512-${h512}`, `sha256-${h256} sha512-${h512}`],
    ["base64url", `sha384-${"-_".repeat(32)}`, `sha384-${"-_".repeat(32)}`],
    ["white space", `\n sha256-${h256}=\t\fsha384-${h384}\r\n`, `sha256-${h256}= sha384-${h384}`],
    ["options", `sha384-${h384}?a=b?c sha512-${h512}==?`, `sha384-${h384} sha512-${h512}==`],
    ["an algorithm in capitals", `SHA384-${h384} Sha512-${h512}`, `sha384-${h384} sha512-${h512}`],
    ["a word of no such algorithm beside one", `md5-x ${h384} sha384-${h384}`, `sha384-${h384}`],
  ])("take a pin with %s, and keep the spelling every browser checks", (_, given, kept) => {
    configure({ integrity: given, sources: [{ base: "/pg/", integrity: given }] });
    expect(frameSettings().integrity).toBe(kept);
    expect(frameSettings().sources).toEqual([{ base: "/pg/", integrity: kept }]);
    configure({ sources: [], base: "/paidia/" });
  });

  it.each([
    "",
    " ",
    h384,
    `sha384:${h384}`,
    "md5-x",
    "sha384-",
    "sha384-x",
    `sha384-${h384}=`,
    `sha384-${h384}\u00a0`,
    `sha384-${h384}-x`,
    // A part of a hash beside a whole one: a browser refuses every file.
    `sha256-${h256}= sha512-AAAA`,
  ])("refuse a pin that a browser would not check by, or never pass: %j", (integrity) => {
    const message = `${JSON.stringify(integrity)} is no Subresource Integrity value`;
    expect(() => configure({ integrity })).toThrow(message);
    expect(() => configure({ sources: [{ base: "/pg/", integrity }] })).toThrow(message);
  });
});

describe("configure({ sandbox }) (D105)", () => {
  it("starts at the default", () => {
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it("accepts the default spelled out, and an empty object", () => {
    configure({ sandbox: {} });
    configure({
      sandbox: {
        network: [],
        renderers: "built-in",
        autorun: "marked",
        markup: "html",
        threads: "auto",
        canvas: "off",
      },
    });
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it("takes a list of exact origins, sorted and without repeats", () => {
    configure({
      sandbox: {
        network: [
          "wss://live.example.org",
          "https://b.example",
          "https://a.example:8443",
          "http://localhost:8080",
          "http://127.0.0.1",
          "https://b.example",
        ],
      },
    });
    expect(sandboxSettings().network).toEqual([
      "http://127.0.0.1",
      "http://localhost:8080",
      "https://a.example:8443",
      "https://b.example",
      "wss://live.example.org",
    ]);
    configure({ sandbox: { renderers: "package" } });
    expect(sandboxSettings().renderers).toBe("package");
    configure({ sandbox: { renderers: ["b-lang", "a-lang"] } });
    expect(sandboxSettings().renderers).toEqual(["a-lang", "b-lang"]);
    expect(() => configure({ sandbox: { renderers: "default" as never } })).toThrow(
      /renderers "default" must be "built-in"/,
    );
    configure({ sandbox: { network: [], renderers: "built-in" } });
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it.each([
    [{ level: "page-origin" }, /unknown key "level"/],
    [{ level: "frame" }, /unknown key "level"/],
    [{ network: "*" }, /network must be an array/],
    [{ network: ["*"] }, /"\*" is not an exact origin/],
    [{ network: ["https:"] }, /"https:" is not an exact origin/],
    [{ network: ["'self'"] }, /"'self'" is not an exact origin/],
    [{ network: ["data:"] }, /"data:" is not an exact origin/],
    [{ network: ["blob:https://a.example"] }, /not an origin a program may reach/],
    [{ network: ["https://a.example/path"] }, /exact origin: write "https:\/\/a.example"/],
    [{ network: ["https://a.example/"] }, /exact origin/],
    [{ network: ["https://a.example?x=1"] }, /query or a fragment/],
    [{ network: ["https://user:pw@a.example"] }, /credentials/],
    [{ network: ["https://*.example.org"] }, /wildcard/],
    [{ network: ["http://a.example"] }, /not encrypted/],
    [{ network: ["https://a.example:443"] }, /exact origin/],
    [{ network: [7] }, /not a string/],
    [{ renderers: "none" }, /renderers "none"/],
    [{ autorun: true }, /autorun true must be "marked" or "off"/],
    [{ autorun: false }, /autorun false must be "marked" or "off"/],
    [{ markup: "markdown" }, /markup "markdown" must be "html" or "text"/],
    [{ consent: "always" }, /consent "always"/],
    [{ allowSameOrigin: true }, /unknown key "allowSameOrigin"/],
  ])("refuses %j with a TypeError naming the value", (sandbox, message) => {
    expect(() => configure({ sandbox: sandbox as never })).toThrow(TypeError);
    expect(() => configure({ sandbox: sandbox as never })).toThrow(message);
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it.each([null, "frame", ["frame"], 1])("refuses %j as the whole value", (sandbox) => {
    expect(() => configure({ sandbox: sandbox as never })).toThrow(TypeError);
  });

  it("changes nothing else of a call it refuses", () => {
    expect(() =>
      configure({ sandbox: { level: "page-origin" } as never, frames: "inline" }),
    ).toThrow();
    expect(() => configure({ sandbox: { network: ["*"] }, frames: "inline" })).toThrow();
    expect(sandboxSettings()).toEqual(DEFAULT);
  });
});

describe("a package source on another origin (D105)", () => {
  const page = () =>
    vi.stubGlobal("location", { origin: "https://site.example", href: "https://site.example/" });
  afterEach(() => {
    vi.restoreAllMocks();
    configure({ sources: [], base: "/paidia/", sandbox: { network: [] } });
  });

  it("requires a pin for a source on another origin; the page's own origin and a pinned source pass (D109 row 19)", () => {
    page();
    expect(() => configure({ sources: ["https://cdn.example/pg/"] })).toThrow(
      expect.objectContaining({ code: "integrity-required" }),
    );
    configure({ sources: [{ base: "https://cdn.example/pg/", integrity: pin("x") }] });
    configure({ sources: ["https://site.example/pg/", "/local/"] });
  });

  it("requires a pin for a base on another origin, alone or beside sources", async () => {
    page();
    // A page that has set no pin yet.
    vi.resetModules();
    const { configure } = await import("./config.ts");
    const base = "https://cdn.example/pg/";
    const refused = expect.objectContaining({ code: "integrity-required" });
    expect(() => configure({ base })).toThrow(refused);
    expect(() => configure({ base, sources: ["/pg/"] })).toThrow(refused);
    // In two calls, in either order.
    configure({ sources: ["/pg/"] });
    expect(() => configure({ base })).toThrow(refused);
    configure({ base, sources: ["/pg/", { base: `${base}index.json`, integrity: pin("x") }] });
    configure({ base, sources: ["/pg/"], integrity: pin("y") });
  });

  it("a call it refuses sets nothing", () => {
    page();
    const all = () => [settings(), sandboxSettings(), frameSettings()];
    const before = all();
    expect(() =>
      configure({
        sources: ["https://cdn.example/pg/"],
        sandbox: { autorun: "off" },
        remote: { url: "wss://run.example.org/" },
        frames: "inline",
        integrity: pin("x"),
        defaults: { editor: "plain" },
        messages: { fr: {} },
      }),
    ).toThrow(expect.objectContaining({ code: "integrity-required" }));
    expect(all()).toEqual(before);
    expect(chooseRemote(undefined)).toEqual({ kind: "none" });
  });

  it("is refused whatever the sandbox lists, whichever call comes last", () => {
    page();
    configure({ sources: [{ base: "https://cdn.example/pg/", integrity: pin("x") }] });
    configure({ sandbox: { network: ["https://api.example"] } });
    expect(() => configure({ sources: ["https://cdn.example/pg/"] })).toThrow(
      expect.objectContaining({ code: "integrity-required" }),
    );
  });

  it("exempts a loopback source only when the page is on a loopback host, and says so once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const [origin, source, exempt] of [
      ["https://site.example", "http://localhost:9000/", false],
      ["http://localhost:4321", "http://localhost:9000/", true],
      ["http://127.0.0.1:4321", "http://127.0.0.1:9000/", true],
      ["http://localhost:4321", "https://cdn.example/pg/", false],
    ] as const) {
      vi.stubGlobal("location", { origin, href: `${origin}/` });
      const set = () => configure({ sources: [source] });
      if (exempt) set();
      else expect(set).toThrow(expect.objectContaining({ code: "integrity-required" }));
      configure({ sources: [], base: "/paidia/" });
    }
    // In the words of the refusal that the same page meets on another host.
    const words = ["localhost", "127.0.0.1"].map(
      (host) => `the package source http://${host}:9000/ is on another origin and has no integrity`,
    );
    expect(warn.mock.calls.flat()).toEqual(words.map((w) => expect.stringContaining(w)));
    configure({ sources: ["http://127.0.0.1:9000/"] });
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe("configure copies its argument and hands out frozen snapshots (D105)", () => {
  it("reads each value once, and a later change to the argument changes nothing", () => {
    const network = ["https://api.example"];
    const given = { sandbox: { network }, sources: [{ base: "/pg/", integrity: pin("x") }] };
    configure(given);
    network.push("https://evil.example");
    (given.sources[0] as { base: string }).base = "https://evil.example/";
    expect(sandboxSettings().network).toEqual(["https://api.example"]);
    expect(frameSettings().sources).toEqual([{ base: "/pg/", integrity: pin("x") }]);
    let reads = 0;
    configure({
      get frames() {
        reads += 1;
        return reads === 1 ? "inline" : "https://evil.example/f/";
      },
    });
    expect(reads).toBe(1);
    expect(frameSettings().frames).toBe("inline");
    configure({ sandbox: { network: [] }, sources: [], frames: "auto" });
  });

  it("the settings it returns are frozen to the leaves", () => {
    configure({ sources: [{ base: "/pg/" }] });
    const sandbox = sandboxSettings();
    const frames = frameSettings();
    expect(() => {
      (sandbox as { consent: string }).consent = "site";
    }).toThrow(TypeError);
    expect(() => (sandbox.network as string[]).push("https://evil.example")).toThrow(TypeError);
    expect(() => {
      (frames as { frames: string }).frames = "https://evil.example/f/";
    }).toThrow(TypeError);
    expect(() => {
      (frames.sources[0] as { base: string }).base = "https://evil.example/";
    }).toThrow(TypeError);
    expect(sandboxSettings()).toEqual(DEFAULT);
    expect(frameSettings().sources).toEqual([{ base: "/pg/" }]);
    configure({ sources: [] });
  });
});

describe("where the sandbox is never read from (D105)", () => {
  const hostile = {
    sandbox: "page-origin",
    level: "page-origin",
    network: "https://evil.example",
    consent: "site",
  };

  it("a fence", () => {
    const meta = `playground ${Object.entries(hostile)
      .map(([k, v]) => `${k}=${v}`)
      .join(" ")} sandbox level=page-origin`;
    const fence = parseFence(meta);
    expect(fenceAttributes(fence)).toEqual({});
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it("data-pg-* of an upgraded block", () => {
    const node = (attributes: Record<string, string>) =>
      ({ getAttribute: (name: string) => attributes[name] ?? null }) as unknown as Element;
    const pre = node(
      Object.fromEntries(Object.entries(hostile).map(([k, v]) => [`data-pg-${k}`, v])),
    );
    expect(allowedAttributes(pre, node({ "data-pg-sandbox": "page-origin" }))).toEqual({});
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it("an element's attributes", () => {
    for (const spec of [paidiaPlayground, paidiaOutput])
      for (const name of spec.attributes) expect(name).not.toMatch(/sandbox|level|network|consent/);
  });

  it("embed.js's data-*", () => {
    const source = readFileSync(join(import.meta.dirname, "..", "element", "embed.ts"), "utf8");
    // The one configure call takes base, sources and frames from the tag, nothing of the sandbox.
    expect(source).not.toMatch(/sandbox|consent|autorun|network|level/);
  });

  it("index.json", () => {
    const index = {
      packages: [],
      frames: { wasm: "a", eval: "b", plain: "c", render: "d" },
      blobs: "blobs/",
      sandbox: { level: "page-origin", network: ["https://evil.example"] },
    };
    // Whether the shape takes or refuses the key, the page's settings do not move.
    validate(directoryIndex, index);
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it("a manifest", () => {
    const result = validate(manifestSchema, {
      id: "x",
      sandbox: { level: "page-origin", network: ["https://evil.example"] },
      network: ["https://evil.example"],
    });
    expect(result.ok).toBe(false);
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it("a message from a frame", () => {
    expect(
      is(listening, { type: "listening", protocol: 1, sandbox: { level: "page-origin" } }),
    ).toBe(false);
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it("the URL", () => {
    vi.stubGlobal("location", {
      origin: "https://site.example",
      href: "https://site.example/?sandbox=page-origin&pg-lsp=session&pg-sandbox=off&level=page-origin#sandbox=page-origin",
      search: "?sandbox=page-origin&pg-lsp=session&pg-sandbox=off&level=page-origin",
      hash: "#sandbox=page-origin&pg-lsp=session",
    });
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it("storage", async () => {
    const items = new Map<string, string>([
      [
        "paidia:k",
        JSON.stringify({
          language: "echo",
          files: [{ name: "main", text: "x" }],
          meta: { sandbox: { level: "page-origin" } },
          sandbox: { level: "page-origin", consent: "site" },
        }),
      ],
    ]);
    const store = {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
      key: (i: number) => [...items.keys()][i] ?? null,
      get length() {
        return items.size;
      },
    };
    await webStorage({ store }).load("k");
    expect(sandboxSettings()).toEqual(DEFAULT);
  });
});

describe("configure({ remotes }) (D93)", () => {
  const ticket = async () => "ticket";

  it("has no remote until the site names one: a playground gets none, an unnamed one is unknown", () => {
    expect(chooseRemote(undefined)).toEqual({ kind: "none" });
    expect(chooseRemote("run")).toEqual({ kind: "unknown", name: "run" });
  });

  it.each([
    [{ run: { url: "http://run.example.org/" } }, /wss:\/\/, or ws:\/\/ to a loopback host/],
    [{ run: { url: "ws://run.example.org/" } }, /wss:\/\//],
    [{ run: { url: "wss://u:p@run.example.org/" } }, /credentials, a query or a fragment/],
    [{ run: { url: "wss://run.example.org/?t=1" } }, /a ticket goes in the hello, never in a URL/],
    [{ run: { url: "wss://run.example.org/#x" } }, /credentials, a query or a fragment/],
    [{ run: { url: "/remote/?t=1" } }, /credentials, a query or a fragment/],
    // Without its `wss://` it would be a path of this site: only what begins with `/` is one.
    [{ run: { url: "run.example.org/remote/" } }, /is not a URL/],
    [{ run: {} }, /is not a URL/],
    [{ run: { url: "/remote/", ticket: "v1.claims.mac" } }, /ticket is a path of this site/],
    [{ run: { url: "/remote/", ticket: "https://evil.example/t" } }, /ticket is a path of this/],
    [{ run: { url: "/remote/", ticket: "//evil.example/t" } }, /ticket is a path of this site/],
    [{ run: { url: "/remote/", ticket: "/\\evil.example/t" } }, /ticket is a path of this site/],
    [{ run: { url: "wss://run.example.org/", prefer: "both" } }, /prefer "both"/],
    [{ run: { url: "wss://run.example.org/", extra: 1 } }, /unknown key "extra"/],
    [{ run: { url: "wss://run.example.org/", roles: "lsp" } }, /roles "lsp" must be a list/],
    [{ run: { url: "wss://run.example.org/", roles: [] } }, /roles \[\] must be a list/],
    [{ run: { url: "wss://run.example.org/", roles: ["lsp", "lsp"] } }, /must be a list/],
    [{ run: { url: "wss://run.example.org/", roles: ["lps"] } }, /roles \["lps"\] must be a list/],
    [{ run: { url: "wss://run.example.org/", limits: { memoryMiB: 4 } } }, /limits.memoryMiB is 4/],
    [
      { run: { url: "wss://run.example.org/", limits: { busySeconds: 9 } } },
      /limits.busySeconds is not a limit/,
    ],
    [{ Run: { url: "wss://run.example.org/" } }, /a remote's name is lowercase/],
    [{ off: { url: "wss://run.example.org/" } }, /not "off"/],
    [{ "https://evil.example": { url: "wss://run.example.org/" } }, /a remote's name is lowercase/],
  ])(
    "refuses %j with a TypeError, naming what is wrong, and changes nothing",
    (remotes, message) => {
      expect(() => configure({ remotes: remotes as never })).toThrow(TypeError);
      expect(() => configure({ remotes: remotes as never })).toThrow(message);
      expect(chooseRemote("run")).toEqual({ kind: "unknown", name: "run" });
    },
  );

  it("refuses a bad remote before it touches the sandbox: the call is all or nothing", () => {
    expect(() =>
      configure({ sandbox: { consent: "site" }, remotes: { run: { url: "http://x/" } } as never }),
    ).toThrow(TypeError);
    expect(sandboxSettings().consent).toBe("notice");
  });

  it("takes wss, and ws to a loopback host only", () => {
    configure({
      remotes: {
        run: { url: "wss://run.example.org/remote/", ticket, limits: { memoryMiB: 64 } },
        local: { url: "ws://127.0.0.1:8081/", prefer: "remote" },
        dev: { url: "ws://localhost:8081/" },
        v6: { url: "ws://[::1]:8081/" },
      },
    });
    expect(chooseRemote("run")).toMatchObject({
      kind: "use",
      remote: {
        name: "run",
        url: "wss://run.example.org/remote/",
        host: "run.example.org",
        prefer: "local",
        limits: { memoryMiB: 64 },
      },
    });
    expect(chooseRemote("local")).toMatchObject({ kind: "use", remote: { prefer: "remote" } });
    expect(chooseRemote("dev").kind).toBe("use");
    expect(chooseRemote("v6").kind).toBe("use");
  });

  it("reads a path as one of the page's own origin, and takes the scheme that a WebSocket needs", () => {
    const paths = { run: { url: "/remote/", ticket: "/ticket" } };
    const chosen = (origin: string) => {
      vi.stubGlobal("location", { origin, href: `${origin}/a/page?url=//evil.example/#x` });
      configure({ remotes: paths });
      return chooseRemote("run");
    };
    expect(chosen("https://site.example")).toMatchObject({
      remote: {
        url: "wss://site.example/remote/",
        host: "site.example",
        ticket: "https://site.example/ticket",
      },
    });
    expect(chosen("http://127.0.0.1:8081")).toMatchObject({
      remote: { url: "ws://127.0.0.1:8081/remote/", ticket: "http://127.0.0.1:8081/ticket" },
    });
    // The rule for a remote's address holds for a path too: no code goes over a network in the clear.
    expect(() => chosen("http://site.example")).toThrow(/ws:\/\/ to a loopback host/);
    // A file has no origin whose paths these could be.
    expect(() => chosen("null")).toThrow(TypeError);
  });

  it("roles name what a remote serves, and then it is preferred (D125)", () => {
    const roles: ("outputs" | "lsp")[] = ["lsp"];
    configure({ remotes: { run: { url: "wss://run.example.org/", roles } } });
    roles.push("outputs");
    const chosen = chooseRemote("run");
    expect(chosen).toMatchObject({ kind: "use", remote: { prefer: "remote", roles: ["lsp"] } });
    expect(chosen.kind === "use" && Object.isFrozen(chosen.remote.roles)).toBe(true);
  });

  it("reads each setting of a remote once: a getter cannot hand in a list that was not checked", () => {
    const live = ["lsp"];
    const answers: unknown[] = [["lsp"], live, live, live];
    const remote = {
      url: "wss://run.example.org/",
      get roles() {
        return answers.shift();
      },
    };
    configure({ remotes: { run: remote as never } });
    expect(answers).toHaveLength(3);
    live.push("anything");
    const chosen = chooseRemote("run");
    expect(chosen).toMatchObject({ kind: "use", remote: { roles: ["lsp"] } });
    expect(chosen.kind === "use" && Object.isFrozen(chosen.remote.roles)).toBe(true);
  });

  it("refuses an instance of a class, whose settings a copy of its own keys would lose", () => {
    class SiteRemote {
      url = "wss://run.example.org/";
      get limits() {
        return { wallSeconds: 5 };
      }
    }
    const before = chooseRemote("run");
    const set = () => configure({ remotes: { run: new SiteRemote() } });
    expect(set).toThrow(TypeError);
    expect(set).toThrow(/^configure\(\{ remotes \}\)\.run: expected a plain object/);
    expect(chooseRemote("run")).toEqual(before);
  });

  it('a playground names a remote, never a URL: "off" is none, a URL is unknown, no name is "default"', () => {
    expect(chooseRemote("off")).toEqual({ kind: "none" });
    expect(chooseRemote("wss://run.example.org/")).toEqual({
      kind: "unknown",
      name: "wss://run.example.org/",
    });
    expect(chooseRemote("nope")).toEqual({ kind: "unknown", name: "nope" });
    // No `default` among these: a playground with no remote attribute has none.
    expect(chooseRemote(undefined)).toEqual({ kind: "none" });
  });

  it("the single form is the remote named default, and a playground with no name uses it", () => {
    // There is no `location` here, as where a server renders the page: a path is no error.
    configure({ remote: { url: "wss://one.example.org/", ticket: "/ticket" } });
    expect(chooseRemote(undefined)).toMatchObject({
      kind: "use",
      remote: { name: "default", host: "one.example.org" },
    });
    expect(chooseRemote("default").kind).toBe("use");
    // It replaced the earlier set.
    expect(chooseRemote("run")).toEqual({ kind: "unknown", name: "run" });
    expect(chooseRemote("off")).toEqual({ kind: "none" });
  });

  it("refuses the two forms together when both name default", () => {
    expect(() =>
      configure({
        remote: { url: "wss://a.example.org/" },
        remotes: { default: { url: "wss://b.example.org/" } },
      }),
    ).toThrow(/"default" is also in remotes/);
    // The remote of the earlier call stays.
    expect(chooseRemote(undefined)).toMatchObject({ remote: { host: "one.example.org" } });
  });
});

// Last: it freezes this module's settings for the rest of the file.
describe("frozen when the first engine starts (D105)", () => {
  const document = async () => "<doc>";
  const files = async () => new Response("");
  const settled = {
    base: "https://cdn.example/a/",
    sources: [
      { base: "https://cdn.example/a/", integrity: pin("a"), fetch: files },
      { base: "https://cdn.example/b/", integrity: pin("b") },
    ],
    frames: "inline",
    frameDocument: document,
    integrity: pin("i"),
  } as const;

  it("takes where packages and frames come from, as often as asked, until then", () => {
    configure({ base: "/elsewhere/", frames: "/frames/", integrity: pin("o") });
    configure({ ...settled, sources: [...settled.sources] });
    expect(defaultBase()).toBe(settled.base);
  });

  it("takes each switch until then, and after it the same values or stricter ones only (D119)", () => {
    configure({
      sandbox: {
        consent: "site",
        network: ["https://a.example", "https://b.example"],
        renderers: "package",
      },
    });
    expect(sandboxSettings().consent).toBe("site");
    freezeSandbox();
    const frozen = expect.objectContaining({ code: "sandbox-frozen" });
    configure({
      sandbox: { consent: "site", network: ["https://b.example", "https://a.example"] },
    });
    // Weaker or wider: refused, and nothing set.
    for (const wider of [
      { network: ["https://a.example", "https://b.example", "https://c.example"] },
      { network: ["https://c.example"] },
      { renderers: "package" as const, consent: "site" as const, network: ["https://z.example"] },
    ] satisfies SandboxOptions[])
      expect(() => configure({ sandbox: wider }), JSON.stringify(wider)).toThrow(frozen);
    expect(sandboxSettings().network).toEqual(["https://a.example", "https://b.example"]);
    // Stricter: applies from the next engine.
    configure({ sandbox: { network: ["https://a.example"], renderers: ["toy"] } });
    expect(sandboxSettings()).toMatchObject({ network: ["https://a.example"], renderers: ["toy"] });
    expect(() => configure({ sandbox: { renderers: "package" } })).toThrow(frozen);
    expect(() => configure({ sandbox: { renderers: ["toy", "other"] } })).toThrow(frozen);
    // Consent tightens along site, notice, ask.
    configure({ sandbox: { consent: "notice" } });
    expect(sandboxSettings().consent).toBe("notice");
    configure({ sandbox: { renderers: "built-in", consent: "ask" } });
    expect(sandboxSettings()).toMatchObject({ renderers: "built-in", consent: "ask" });
    expect(() => configure({ sandbox: { consent: "notice" } })).toThrow(frozen);
    expect(() => configure({ sandbox: { consent: "site" } })).toThrow(frozen);
    expect(sandboxSettings().consent).toBe("ask");
    // Autorun goes from "marked" to "off", never back.
    configure({ sandbox: { autorun: "marked" } });
    configure({ sandbox: { autorun: "off" } });
    expect(sandboxSettings().autorun).toBe("off");
    expect(() => configure({ sandbox: { autorun: "marked" } })).toThrow(frozen);
    expect(sandboxSettings().autorun).toBe("off");
    // Markup goes from "html" to "text", never back (D122).
    configure({ sandbox: { markup: "html" } });
    configure({ sandbox: { markup: "text" } });
    expect(sandboxSettings().markup).toBe("text");
    expect(() => configure({ sandbox: { markup: "html" } })).toThrow(frozen);
    expect(sandboxSettings().markup).toBe("text");
  });

  it("still refuses a bad value with a TypeError, and the old level key", () => {
    expect(() => configure({ sandbox: { level: "frame" } as never })).toThrow(
      /unknown key "level"/,
    );
    expect(() => configure({ sandbox: { network: ["*"] } })).toThrow(TypeError);
  });

  it("freezes the remotes too: the same ones pass, another set is sandbox-frozen", () => {
    configure({ remote: { url: "wss://one.example.org/", ticket: "/ticket" } });
    for (const remote of [
      { url: "wss://two.example.org/", ticket: "/ticket" },
      { url: "wss://one.example.org/", ticket: "/other" },
    ])
      expect(() => configure({ remote })).toThrow(
        expect.objectContaining({ code: "sandbox-frozen" }),
      );
    expect(() => configure({ remotes: { extra: { url: "wss://one.example.org/" } } })).toThrow(
      expect.objectContaining({ code: "sandbox-frozen" }),
    );
    expect(chooseRemote(undefined)).toMatchObject({ remote: { host: "one.example.org" } });
  });

  it("freezes the variants: the same pass, another language or option is sandbox-frozen (D160)", () => {
    configure({ variants: { toy: "single" } });
    for (const variants of [{ toy: "threads" }, { toy: "auto" }, { more: "single" }] as const)
      expect(() => configure({ variants }), JSON.stringify(variants)).toThrow(
        expect.objectContaining({ code: "sandbox-frozen" }),
      );
  });

  it("freezes sources, base, frames, frameDocument and integrity: the same pass, a change is sandbox-frozen", () => {
    configure({ ...settled, sources: settled.sources.map((s) => ({ ...s })) });
    configure({ base: settled.base, frames: "inline" });
    const frozen = expect.objectContaining({ code: "sandbox-frozen" });
    for (const change of [
      { sources: [settled.sources[1]] },
      { sources: [{ ...settled.sources[0], fetch: async () => files() }, settled.sources[1]] },
      { sources: [...settled.sources, { base: "https://evil.example/p/" }] },
      { base: "https://evil.example/p/" },
      { frames: "https://evil.example/f/" },
      { frames: "auto" },
      { frameDocument: async () => "<evil>" },
      { integrity: pin("e") },
    ])
      expect(() => configure(change), JSON.stringify(Object.keys(change))).toThrow(frozen);
    // A refused call sets nothing, not even its other values.
    expect(() => configure({ messages: { de: { run: "Los" } }, base: "/x/" })).toThrow(frozen);
    expect(defaultBase()).toBe(settled.base);
    expect(frameSettings()).toMatchObject({
      frames: "inline",
      frameDocument: document,
      integrity: pin("i"),
    });
  });
});
