// SPDX-License-Identifier: MIT OR Apache-2.0
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { addStyleSheet, configure, setDefaultStyles } from "./define.ts";
import type { ChunkTable, DefineModule } from "./loader.ts";

type Guard = (spec: string, importer: string) => Promise<void> | undefined;
const slot = globalThis as unknown as Record<symbol, unknown>;
const guard = () => slot[Symbol.for("paidia.guard")] as Guard;

const table = (...files: string[]): ChunkTable => ({
  chunks: Object.fromEntries(files.map((f) => [f, { hash: `sha384-${f}`, imports: [] }])),
});

/**
 * A document whose module scripts load (`ok`) or are refused, and that holds `links`. A fetch
 * answers each URL, from where `moved` redirects it. Returns the URLs of the scripts it was asked for.
 */
function page(
  ok: boolean,
  links: { href: string; integrity: string }[] = [],
  moved: Record<string, string> = {},
): string[] {
  const asked: string[] = [];
  vi.stubGlobal("location", { origin: "https://site.example", href: "https://site.example/" });
  vi.stubGlobal("fetch", async (url: string) => ({
    ok: true,
    redirected: url in moved,
    url: moved[url] ?? url,
  }));
  vi.stubGlobal("document", {
    createElement: () => ({ remove() {} }),
    head: {
      append(script: { src: string; onload(): void; onerror(): void }) {
        asked.push(script.src);
        queueMicrotask(() => (ok ? script.onload() : script.onerror()));
      },
    },
    querySelectorAll: () => links,
  });
  return asked;
}

/** A fresh copy of the loader module, as a second bundle on the page would have. */
async function loader() {
  vi.resetModules();
  return import("./loader.ts");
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
    const { defineWith } = await loader();
    await expect(defineWith("https://cdn.example/a/", table("define.js"))).rejects.toThrow(
      /was refused/,
    );
    const importer = "https://cdn.example/a/define.js";
    await expect(guard()("./unknown.js", importer)).rejects.toMatchObject({
      code: "integrity",
      message: expect.stringMatching(/is in no chunk table/),
    });
    await expect(guard()("https://evil.example/x.js", importer)).rejects.toThrow(/no chunk table/);
    // The redirect case: the importer's URL is where a redirect led, which no table lists.
    await expect(guard()("./define.js", "https://cdn.example/moved/define.js")).rejects.toThrow(
      /no chunk table/,
    );
    expect(guard()("/own.js", "https://site.example/x/m.js")).toBeUndefined();
  });

  it("asks one map for every copy of the loader", async () => {
    const asked = page(false);
    const first = await loader();
    await expect(first.defineWith("https://cdn.example/a/", table("define.js"))).rejects.toThrow();
    const second = await loader();
    expect(second).not.toBe(first);
    await expect(
      second.defineWith("https://cdn.example/b/", table("define.js", "lazy.js")),
    ).rejects.toThrow();
    // The guard is the first copy's; the second copy's chunk is checked, not refused as unknown.
    await expect(guard()("./lazy.js", "https://cdn.example/b/define.js")).rejects.toThrow(
      /lazy\.js was refused/,
    );
    expect(asked).toContain("https://cdn.example/b/lazy.js");
  });
});

describe("what the loader refuses before it runs a module (D88)", () => {
  it("a modulepreload of a listed chunk without the table's integrity", async () => {
    const href = "https://cdn.example/a/define.js";
    const asked = page(true, [{ href, integrity: "" }]);
    const { defineWith } = await loader();
    await expect(defineWith("https://cdn.example/a/", table("define.js"))).rejects.toMatchObject({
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
    const { defineWith } = await loader();
    await expect(defineWith("https://cdn.example/a/", table("define.js"))).rejects.toThrow(
      /was refused/,
    );
  });

  it("a module whose fetch was redirected, before any script runs", async () => {
    const asked = page(true, [], {
      "https://cdn.example/a/shells.js": "https://cdn.example/moved/shells.js",
    });
    const { defineWith } = await loader();
    const chunks = table("define.js", "shells.js", "common.js");
    chunks.chunks["define.js"] = { hash: "sha384-d", imports: ["shells.js"] };
    chunks.chunks["shells.js"] = { hash: "sha384-s", imports: ["common.js"] };
    await expect(defineWith("https://cdn.example/a/", chunks)).rejects.toMatchObject({
      code: "integrity",
      message: expect.stringMatching(
        /shells\.js was redirected to https:\/\/cdn\.example\/moved\/shells\.js/,
      ),
    });
    // The leaf ran; neither the redirected module nor its importer did.
    expect(asked).toEqual(["https://cdn.example/a/common.js"]);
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
    const { defineWith } = await loader();
    await expect(defineWith(root, table("define.js"))).rejects.toMatchObject({
      code: "integrity",
      message: expect.stringMatching(
        /define\.js ran from https:\/\/cdn\.example\/moved\/define\.js/,
      ),
    });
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
    await (await loader()).defineWith(root, { ...table("define.js"), frames });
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
    await (await loader()).defineWith(root, { ...table("define.js"), frames });
    await (await loader()).defineWith(root, { ...table("define.js"), frames });
    await (await loader()).defineWith(root, {
      ...table("define.js"),
      frames: { wasm: { path: "frame/wasm.html", hash: "sha384-other" } },
    });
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
    const { defineWith } = await loader();
    const error = await defineWith("https://cdn.example/a/", table("define.js")).catch(
      (e: unknown) => e,
    );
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
