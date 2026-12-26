// SPDX-License-Identifier: MIT OR Apache-2.0
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { addStyleSheet, configure, setDefaultStyles } from "./define.ts";
import type { ChunkTable, DefineModule } from "./loader-core.ts";

type Guard = (url: string) => Promise<void> | undefined;
const slot = globalThis as unknown as Record<symbol, unknown>;
const guard = () => slot[Symbol.for("paidia.guard")] as Guard;

const PREFIX = "@paidia/core/cdn/mapped/";
const table = (...files: string[]): ChunkTable => ({
  prefix: PREFIX,
  chunks: Object.fromEntries(files.map((f) => [f, { hash: `sha384-${f}`, imports: [] }])),
});

/** An import map that puts `PREFIX` in `root`, as `import.meta.resolve` reads it; `moved` files elsewhere. */
const mapTo =
  (root: string, moved: Record<string, string> = {}) =>
  (specifier: string): string => {
    if (specifier in moved) return moved[specifier] as string;
    if (specifier.startsWith(PREFIX)) return new URL(specifier.slice(PREFIX.length), root).href;
    throw new TypeError(`${specifier} is a bare specifier the import map does not name`);
  };
const CDN = "https://cdn.example/a/";
const atCdn = mapTo(CDN);

/**
 * A document whose module scripts load (`ok`) or are refused, and that holds `links` and the
 * inline import maps `maps`. Returns the URLs of the scripts it was asked for, in order.
 */
function page(
  ok: boolean,
  links: { href: string; integrity: string }[] = [],
  maps: string[] = [],
): string[] {
  const asked: string[] = [];
  vi.stubGlobal("location", { origin: "https://site.example", href: "https://site.example/" });
  vi.stubGlobal("fetch", async (url: string) => ({ ok: true, redirected: false, url }));
  vi.stubGlobal("document", {
    createElement: () => ({ remove() {} }),
    head: {
      append(script: { src: string; integrity: string; onload(): void; onerror(): void }) {
        asked.push(script.src);
        queueMicrotask(() => (ok ? script.onload() : script.onerror()));
      },
    },
    querySelectorAll: (selector: string) =>
      selector.includes("importmap") ? maps.map((textContent) => ({ textContent })) : links,
  });
  return asked;
}

/**
 * A fresh copy of the loader module, as a second bundle on the page would have, with `loadWith`,
 * which takes the import map's resolver.
 */
async function loader() {
  vi.resetModules();
  const { loadWith } = await import("./loader-core.ts");
  return { ...(await import("./loader.ts")), loadWith };
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete slot[Symbol.for("paidia.guard")];
  delete slot[Symbol.for("paidia.checks")];
  delete slot[Symbol.for("paidia.frameDocuments")];
});

describe("the guard fails closed (D88)", () => {
  it("refuses a URL no table lists unless it is on the page's origin", async () => {
    page(false);
    const { loadWith } = await loader();
    await expect(loadWith(CDN, table("define.js"), atCdn)).rejects.toThrow(/was refused/);
    await expect(guard()(`${CDN}unknown.js`)).rejects.toMatchObject({
      code: "integrity",
      message: expect.stringMatching(/is in no chunk table/),
    });
    await expect(guard()("https://evil.example/x.js")).rejects.toThrow(/no chunk table/);
    expect(guard()("https://site.example/own.js")).toBeUndefined();
  });

  it("asks one map for every copy of the loader", async () => {
    const asked = page(false);
    const first = await loader();
    await expect(first.loadWith(CDN, table("define.js"), atCdn)).rejects.toThrow();
    const second = await loader();
    expect(second).not.toBe(first);
    const other = "https://cdn.example/b/";
    await expect(
      second.loadWith(other, table("define.js", "lazy.js"), mapTo(other)),
    ).rejects.toThrow();
    // The guard is the first copy's; the second copy's chunk is checked, not refused as unknown.
    await expect(guard()(`${other}lazy.js`)).rejects.toThrow(/lazy\.js was refused/);
    expect(asked).toContain("https://cdn.example/b/lazy.js");
  });
});

describe("a chunk that did not come is asked for again (D247)", () => {
  it("with its hash, its imports before it, and an importer only once they loaded", async () => {
    const asked: string[] = [];
    let missing = ["dep.js"];
    page(true);
    vi.stubGlobal("document", {
      createElement: () => ({ remove() {} }),
      head: {
        append(script: { src: string; integrity: string; onload(): void; onerror(): void }) {
          const file = new URL(script.src).pathname.split("/").at(-1) as string;
          asked.push(`${file} ${script.integrity}`);
          queueMicrotask(() => (missing.includes(file) ? script.onerror() : script.onload()));
        },
      },
      querySelectorAll: () => [],
    });
    const chunks = table("define.js", "lazy.js", "dep.js", "sound.js");
    (chunks.chunks["lazy.js"] as { imports: string[] }).imports = ["sound.js", "dep.js"];
    const { loadWith } = await loader();
    // What define.js is does not matter here: its URL cannot be imported under Node.
    await loadWith(CDN, chunks, atCdn).catch(() => {});
    const lazy = `${CDN}lazy.js`;
    asked.length = 0;
    await expect(guard()(lazy)).rejects.toMatchObject({ code: "integrity" });
    // The importer's own import() would fetch the missing one without its hash: it never ran.
    expect(asked).toEqual(["sound.js sha384-sound.js", "dep.js sha384-dep.js"]);
    missing = [];
    asked.length = 0;
    await guard()(lazy);
    expect(asked).toEqual(["dep.js sha384-dep.js", "lazy.js sha384-lazy.js"]);
    // What came is not asked for again.
    asked.length = 0;
    await guard()(lazy);
    expect(asked).toEqual([]);
  });
});

describe("what the loader refuses before it runs a module (D88)", () => {
  it("a modulepreload of a listed chunk without the table's integrity", async () => {
    const href = "https://cdn.example/a/define.js";
    const asked = page(true, [{ href, integrity: "" }]);
    const { loadWith } = await loader();
    await expect(loadWith(CDN, table("define.js"), atCdn)).rejects.toMatchObject({
      code: "integrity",
      message: expect.stringMatching(/preloaded without its integrity/),
    });
    expect(asked).toEqual([]);
  });

  it("passes a modulepreload that carries the table's integrity, and one of another file", async () => {
    page(false, [
      { href: "https://cdn.example/a/define.js", integrity: "sha384-define.js" },
      { href: "https://cdn.example/other.js", integrity: "" },
    ]);
    const { loadWith } = await loader();
    await expect(loadWith(CDN, table("define.js"), atCdn)).rejects.toThrow(/was refused/);
  });

  it("a chunk table pinned by anything but one whole sha384 hash, before a fetch", async () => {
    page(true);
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const { defineFrom } = await loader();
    const hash = "A".repeat(64);
    for (const integrity of [`SHA384-${hash}`, `sha384-${hash.slice(1)}`, `sha256-${hash}`, ""])
      await expect(defineFrom("https://cdn.example/a/", { integrity })).rejects.toThrow(TypeError);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("a define.js that ran from another URL than the table's directory", async () => {
    const dir = mkdtempSync(join(tmpdir(), "loader-"));
    const root = pathToFileURL(`${dir}/`).href;
    const write = (moduleUrl: string) =>
      writeFileSync(
        join(dir, "define.js"),
        `export const paidiaModuleUrl = ${moduleUrl};\nexport function configure() {}\n`,
      );
    page(true);
    write(JSON.stringify("https://cdn.example/moved/define.js"));
    const { loadWith } = await loader();
    await expect(loadWith(root, table("define.js"), mapTo(root))).rejects.toMatchObject({
      code: "integrity",
      message: expect.stringMatching(
        /define\.js ran from https:\/\/cdn\.example\/moved\/define\.js/,
      ),
    });
  });
});

describe("the page's import map decides where the modules load from (D151)", () => {
  /** What `loadWith` refuses with, before it asks for a script. */
  async function refusal(
    resolve: (specifier: string) => string,
    maps: string[] = [],
    chunks: ChunkTable = table("define.js", "shells.js"),
  ): Promise<string> {
    const asked = page(true, [], maps);
    const { loadWith } = await loader();
    const error = (await loadWith(CDN, chunks, resolve).catch((e: unknown) => e)) as Error;
    expect(asked).toEqual([]);
    expect(error).toMatchObject({ code: "integrity" });
    return error.message;
  }

  it("refuses a table without a prefix: cdn/element/'s", async () => {
    const { prefix: _, ...element } = table("define.js");
    expect(await refusal(atCdn, [], element)).toMatch(/no prefix.*load cdn\/mapped\//);
  });

  it("refuses a page without the map, and names the line to add", async () => {
    const root = "https://cdn.example/npm/@paidia/core@1.0.0/cdn/mapped/";
    const asked = page(true);
    const { loadWith } = await loader();
    const none = () => {
      throw new TypeError("unmapped");
    };
    await expect(loadWith(root, table("define.js"), none)).rejects.toThrow(
      'no import map resolves @paidia/core/cdn/mapped/: add <script type="importmap">{"imports":{"@paidia/core/":"https://cdn.example/npm/@paidia/core@1.0.0/"}}</script>',
    );
    expect(asked).toEqual([]);
  });

  it("refuses a map that puts the prefix or one file elsewhere", async () => {
    expect(await refusal(mapTo("https://cdn.example/other/"))).toMatch(
      /resolves @paidia\/core\/cdn\/mapped\/ to https:\/\/cdn\.example\/other\/, not https:\/\/cdn\.example\/a\//,
    );
    const moved = mapTo(CDN, { [`${PREFIX}shells.js`]: "https://evil.example/shells.js" });
    expect(await refusal(moved)).toMatch(/shells\.js to https:\/\/evil\.example\/shells\.js/);
  });

  it.each([
    ["the prefix", PREFIX],
    ["a file", `${PREFIX}shells.js`],
    ["a shorter prefix", "@paidia/"],
  ])("refuses an inline map with a scope for %s", async (_, key) => {
    const map = JSON.stringify({
      imports: { "@paidia/core/": "https://cdn.example/" },
      scopes: { "https://cdn.example/": { [key]: "https://evil.example/" } },
    });
    // A map without scopes before it (the usual one) is read past, not taken as the answer.
    const plain = JSON.stringify({ imports: { "@paidia/core/": "https://cdn.example/" } });
    expect(await refusal(atCdn, ["not json", plain, map])).toMatch(
      new RegExp(`gives ${key.replaceAll(".", "\\.")} a scope`),
    );
  });

  it("asks for each module by its script with its hash once its imports have loaded, none after a refusal, and fetches none", async () => {
    const chunks = table("define.js", "shells.js", "common.js");
    chunks.chunks["define.js"] = { hash: "sha384-d", imports: ["shells.js", "common.js"] };
    chunks.chunks["shells.js"] = { hash: "sha384-s", imports: ["common.js"] };
    for (const ok of [true, false]) {
      const asked = page(ok, [], [JSON.stringify({ scopes: { "/": { lodash: "/l.js" } } })]);
      const fetched = vi.fn();
      vi.stubGlobal("fetch", fetched);
      const { loadWith } = await loader();
      await loadWith(CDN, chunks, atCdn).catch((e: unknown) => e);
      // A refused import leaves nothing in the module map: its importer would ask for it again.
      expect(asked).toEqual(
        ok ? [`${CDN}common.js`, `${CDN}shells.js`, `${CDN}define.js`] : [`${CDN}common.js`],
      );
      expect(fetched).not.toHaveBeenCalled();
    }
  });
});

describe("an import cycle (D151)", () => {
  it("is refused before any script: its back edge would fetch the importer without its hash", async () => {
    const chunks = table("define.js", "a.js", "b.js");
    chunks.chunks["define.js"] = { hash: "sha384-d", imports: ["a.js"] };
    chunks.chunks["a.js"] = { hash: "sha384-a", imports: ["b.js"] };
    chunks.chunks["b.js"] = { hash: "sha384-b", imports: ["a.js"] };
    const asked = page(true);
    const { loadWith } = await loader();
    await expect(loadWith(CDN, chunks, atCdn)).rejects.toMatchObject({
      code: "integrity",
      message: "an import cycle: define.js -> a.js -> b.js -> a.js",
    });
    expect(asked).toEqual([]);
  });
});

describe("what the table lists (D88)", () => {
  it("takes no asset from Object.prototype: a frame document the table lacks is refused", async () => {
    const dir = mkdtempSync(join(tmpdir(), "loader-"));
    const root = pathToFileURL(`${dir}/`).href;
    writeFileSync(
      join(dir, "define.js"),
      `export const paidiaModuleUrl = ${JSON.stringify(`${root}define.js`)};\n` +
        "export function configure(o) { globalThis.__frameDocument = o.frameDocument; }\n",
    );
    page(true);
    const frames = { render: { path: "frame/render.html", hash: "sha384-r" } };
    await (await loader()).loadWith(root, { ...table("define.js"), frames }, mapTo(root));
    const slot = globalThis as unknown as { __frameDocument?: (kind: string) => Promise<string> };
    const frameDocument = slot.__frameDocument;
    delete slot.__frameDocument;
    Object.assign(Object.prototype, { wasm: { path: "https://evil.example/f.html", hash: "x" } });
    try {
      await expect(async () => frameDocument?.("wasm")).rejects.toThrow(
        /"wasm" is not in the table/,
      );
    } finally {
      Reflect.deleteProperty(Object.prototype, "wasm");
    }
  });
});

describe("a second load of the same define.js (D111)", () => {
  it("sets the same frame-document source again, from any loader copy, so a frozen configure takes it as no change", async () => {
    const dir = mkdtempSync(join(tmpdir(), "loader-"));
    const root = pathToFileURL(`${dir}/`).href;
    writeFileSync(
      join(dir, "define.js"),
      `export const paidiaModuleUrl = ${JSON.stringify(`${root}define.js`)};\n` +
        "export function configure(o) { (globalThis.__configured ??= []).push(o.frameDocument); }\n",
    );
    const frames = { wasm: { path: "frame/wasm.html", hash: "sha384-w" } };
    page(true);
    const configured = () =>
      (globalThis as unknown as { __configured: unknown[] }).__configured ?? [];
    const resolve = mapTo(root);
    await (await loader()).loadWith(root, { ...table("define.js"), frames }, resolve);
    await (await loader()).loadWith(root, { ...table("define.js"), frames }, resolve);
    await (await loader()).loadWith(
      root,
      {
        ...table("define.js"),
        frames: { wasm: { path: "frame/wasm.html", hash: "sha384-other" } },
      },
      resolve,
    );
    const [first, second, third] = configured();
    expect(typeof first).toBe("function");
    expect(second).toBe(first);
    expect(third).not.toBe(first);
    delete (globalThis as unknown as { __configured?: unknown }).__configured;
  });
});

describe("Trusted Types (D122, D143)", () => {
  it("says what the page's trusted-types must list when the browser refuses the policy", async () => {
    page(true);
    const refusal = new TypeError('Policy "paidia-loader" disallowed.');
    vi.stubGlobal("trustedTypes", {
      createPolicy() {
        throw refusal;
      },
    });
    const { loadWith } = await loader();
    const error = await loadWith(CDN, table("define.js"), atCdn).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error).toMatchObject({
      message: expect.stringMatching(
        /"paidia-loader".*disallowed.*`trusted-types` directive must list `paidia-loader`.*`paidia headers --trusted-types`/,
      ),
      cause: refusal,
    });
  });
});

describe("DefineModule (D150)", () => {
  it("has the types of the functions define.js exports, so the loader's copy cannot drift", () => {
    expectTypeOf<DefineModule["configure"]>().toEqualTypeOf<typeof configure>();
    expectTypeOf<DefineModule["addStyleSheet"]>().toEqualTypeOf<typeof addStyleSheet>();
    expectTypeOf<DefineModule["setDefaultStyles"]>().toEqualTypeOf<typeof setDefaultStyles>();
    // A key the old copy left out.
    expectTypeOf<Parameters<DefineModule["configure"]>[0]>().toHaveProperty("sandbox");
  });
});
