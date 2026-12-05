import { afterEach, describe, expect, test, vi } from "vitest";
import { Catalog } from "./catalog.ts";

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
