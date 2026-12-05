import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { allowedAttributes } from "../element/upgrade.ts";
import { paidiaItems, paidiaOutput, paidiaPlayground } from "../element/specs.ts";
import { fenceAttributes, parseFence } from "../protocol/fence.ts";
import { directoryIndex } from "../protocol/directory.ts";
import { manifestSchema } from "../protocol/manifest.ts";
import { is, validate } from "../protocol/schema.ts";
import { listening } from "../frame/messages.ts";
import { configure, defaultLsp, freezeSandbox, sandboxSettings } from "./config.ts";
import { webStorage } from "./storage.ts";

/** What a page that never configured the sandbox has (the default, byte for byte). */
const DEFAULT = { level: "frame", network: [], autorun: false, consent: "ask" };

afterEach(() => vi.unstubAllGlobals());

describe("configure({ sandbox }) (D105)", () => {
  it("starts at the default", () => {
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it("accepts the default spelled out, and an empty object", () => {
    configure({ sandbox: {} });
    configure({ sandbox: { level: "frame", network: [], autorun: false } });
    expect(sandboxSettings()).toEqual(DEFAULT);
  });

  it.each([
    [{ level: "page-origin" }, /level "page-origin"/],
    [{ level: "cross-site" }, /level "cross-site"/],
    [{ level: "other" }, /level "other"/],
    [{ level: 3 }, /level 3/],
    [{ network: ["https://cdn.example"] }, /network \["https:\/\/cdn.example"\]/],
    [{ network: "*" }, /network "\*"/],
    [{ autorun: true }, /autorun true/],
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
    expect(sandboxSettings()).toEqual(DEFAULT);
  });
});

describe("where the sandbox is never read from (D105)", () => {
  const hostile = {
    sandbox: "page-origin",
    level: "page-origin",
    network: "https://evil.example",
    autorun: "true",
    consent: "site",
  };

  it("a fence", () => {
    const meta = `playground ${Object.entries(hostile)
      .map(([k, v]) => `${k}=${v}`)
      .join(" ")} sandbox level=page-origin autorun`;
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
    for (const spec of [paidiaPlayground, paidiaOutput, paidiaItems])
      for (const name of spec.attributes)
        expect(name).not.toMatch(/sandbox|level|network|autorun|consent/);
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
    // `?pg-lsp=session` chose the language-server client until D105; only `configure` does now.
    expect(defaultLsp()).toBe("client");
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

// Last: it freezes this module's settings for the rest of the file.
describe("frozen when the first engine starts (D105)", () => {
  it("accepts consent until then, and the same values after", () => {
    configure({ sandbox: { consent: "site" } });
    expect(sandboxSettings().consent).toBe("site");
    freezeSandbox();
    configure({ sandbox: { consent: "site" } });
    configure({ sandbox: { level: "frame" } });
  });

  it("throws sandbox-frozen on a change after it", () => {
    expect(() => configure({ sandbox: { consent: "ask" } })).toThrowError(
      expect.objectContaining({ code: "sandbox-frozen" }),
    );
    expect(sandboxSettings().consent).toBe("site");
  });

  it("still refuses a bad value with a TypeError", () => {
    expect(() => configure({ sandbox: { level: "page-origin" } as never })).toThrow(TypeError);
  });
});
