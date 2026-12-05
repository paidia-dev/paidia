import { afterEach, describe, expect, test, vi } from "vitest";
import { Catalog, catalog } from "./catalog.ts";
import { configure } from "./config.ts";

afterEach(() => vi.unstubAllGlobals());

const entry = (id: string, aliases: string[] = []) => ({
  id,
  name: id,
  aliases,
  path: `packages/${id}/`,
  license: "0BSD",
  outputs: [],
  variants: [],
});
const frames = {
  wasm: "frame/wasm/w.html",
  eval: "frame/eval/e.html",
  plain: "frame/plain/p.html",
  render: "frame/render/r.html",
};
/** A valid `index.json` (protocol/directory.ts) of these packages. */
const index = (packages: ReturnType<typeof entry>[]) => ({
  paidia: 2,
  blobs: "blobs/",
  packages,
  frames,
});

describe("several directories of packages (D88)", () => {
  test("merge their indexes, and a name two have is the first directory's", async () => {
    vi.stubGlobal("fetch", async (url: URL | string) => {
      const path = new URL(String(url)).pathname;
      if (path === "/a/index.json")
        return Response.json(index([entry("one", ["1"]), entry("dup")]));
      if (path === "/b/index.json")
        return Response.json(index([entry("two"), entry("dup"), entry("x", ["1"])]));
      return new Response("no", { status: 404 });
    });
    const catalog = new Catalog("http://x.test/a/", {
      more: [new Catalog("http://x.test/b/")],
    });
    expect((await catalog.index()).map((p) => p.id)).toEqual(["one", "dup", "two"]);
    expect((await catalog.find("two"))?.id).toBe("two");
    expect(await catalog.resolve("two")).toBe("two");
    // `1` is an alias of `one` in the first and of `x` in the second: the first's.
    expect((await catalog.find("1"))?.id).toBe("one");
    expect(await catalog.find("missing")).toBeUndefined();
  });

  test("an index pinned by integrity is fetched with it, each directory with its own", async () => {
    const seen: Record<string, string | undefined> = {};
    vi.stubGlobal("fetch", async (url: URL | string, init?: RequestInit) => {
      seen[new URL(String(url)).pathname] = init?.integrity;
      return Response.json(index([]));
    });
    const catalog = new Catalog("http://x.test/a/", {
      integrity: "sha256-AAA",
      more: [new Catalog("http://x.test/b/", { integrity: "sha256-BBB" })],
    });
    await catalog.find("nothing");
    expect(seen).toEqual({ "/a/index.json": "sha256-AAA", "/b/index.json": "sha256-BBB" });
  });
});

describe("a listed source is found by its directory, with its own pin (D88)", () => {
  /** Records the integrity each index was fetched with. */
  const fetches = () => {
    const seen: Record<string, string | undefined> = {};
    vi.stubGlobal("fetch", async (url: URL | string, init?: RequestInit) => {
      seen[String(url)] = init?.integrity;
      return Response.json(index([]));
    });
    return seen;
  };

  test("a second source reached by a base is fetched with its own pin, however it is spelled", async () => {
    const seen = fetches();
    configure({
      sources: [
        { base: "https://one.test/a/", integrity: "sha256-AAA" },
        { base: "https://one.test/b/", integrity: "sha256-BBB" },
      ],
    });
    await catalog("https://one.test/b/").find("x");
    expect(seen).toEqual({ "https://one.test/b/index.json": "sha256-BBB" });
    expect(catalog("https://one.test/./b/")).toBe(catalog("https://one.test/b/"));
    expect(catalog("https://one.test/b/index.json")).toBe(catalog("https://one.test/b/"));
    // The first source's catalog asks the others, each with its own pin.
    await catalog("https://one.test/a/").find("x");
    expect(seen["https://one.test/a/index.json"]).toBe("sha256-AAA");
  });

  test("a directory inside a listed one is not that source: no pin of its", async () => {
    const seen = fetches();
    configure({ sources: [{ base: "https://two.test/a/", integrity: "sha256-AAA" }] });
    await catalog("https://two.test/a/evil/").find("x");
    await catalog("https://two.test/ab/").find("x");
    expect(seen).toEqual({
      "https://two.test/a/evil/index.json": undefined,
      "https://two.test/ab/index.json": undefined,
    });
  });

  test("a listed source with no pin is fetched with none, never the first source's", async () => {
    const seen = fetches();
    configure({
      sources: [
        { base: "https://three.test/a/", integrity: "sha256-AAA" },
        "https://three.test/b/",
      ],
    });
    await catalog("https://three.test/b/").find("x");
    expect(seen).toEqual({ "https://three.test/b/index.json": undefined });
  });
});
