import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

/** The modules as a new page has them: nothing is set yet. */
let IndexReader: typeof import("./package-index.ts").IndexReader;
let directed: typeof import("./package-index.ts").directed;
let indexReader: typeof import("./package-index.ts").indexReader;
let configure: typeof import("./config.ts").configure;
beforeEach(async () => {
  vi.resetModules();
  ({ IndexReader, indexReader, directed } = await import("./package-index.ts"));
  ({ configure } = await import("./config.ts"));
});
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
/** Two well-formed pins. */
const A = `sha256-${"A".repeat(43)}=`;
const B = `sha256-${"B".repeat(43)}=`;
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
    const more = [new IndexReader("http://x.test/b/")];
    const packages = directed("http://x.test/a/", () => ({ pin: undefined, site: true, more }));
    expect((await packages.index()).map((p) => p.id)).toEqual(["one", "dup", "two"]);
    expect((await packages.find("two"))?.id).toBe("two");
    expect(await packages.resolve("two")).toBe("two");
    // `1` is an alias of `one` in the first and of `x` in the second: the first's.
    expect((await packages.find("1"))?.id).toBe("one");
    expect(await packages.find("missing")).toBeUndefined();
    await expect(packages.language("missing")).rejects.toMatchObject({
      code: "package-not-found",
      message:
        'no playground package for "missing": there are one, dup, two (http://x.test/a/index.json)',
    });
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
        { base: "https://one.test/a/", integrity: A },
        { base: "https://one.test/b/", integrity: B },
      ],
    });
    await indexReader("https://one.test/b/").find("x");
    expect(seen).toEqual({ "https://one.test/b/index.json": B });
    expect(indexReader("https://one.test/./b/")).toBe(indexReader("https://one.test/b/"));
    expect(indexReader("https://one.test/b/index.json")).toBe(indexReader("https://one.test/b/"));
    // The first source's package index asks the others, each with its own pin.
    await indexReader("https://one.test/a/").find("x");
    expect(seen["https://one.test/a/index.json"]).toBe(A);
  });

  test("a directory inside a listed one is not that source: no pin of its", async () => {
    const seen = fetches();
    configure({ sources: [{ base: "https://two.test/a/", integrity: A }] });
    await indexReader("https://two.test/a/evil/").find("x");
    await indexReader("https://two.test/ab/").find("x");
    expect(seen).toEqual({
      "https://two.test/a/evil/index.json": undefined,
      "https://two.test/ab/index.json": undefined,
    });
  });

  test("a listed source with no pin is fetched with none, never the first source's", async () => {
    const seen = fetches();
    configure({
      sources: [{ base: "https://three.test/a/", integrity: A }, "https://three.test/b/"],
    });
    await indexReader("https://three.test/b/").find("x");
    expect(seen).toEqual({ "https://three.test/b/index.json": undefined });
  });

  test("the pin of the default base is that source's when the call gives one for it alone", async () => {
    const seen = fetches();
    configure({ sources: ["https://four.test/a/", "https://four.test/b/"], integrity: A });
    await indexReader("https://four.test/a/").find("x");
    expect(seen).toEqual({
      "https://four.test/a/index.json": A,
      "https://four.test/b/index.json": undefined,
    });
  });

  test("a base beside the sources has the call's pin, or that of the source it is", async () => {
    const seen = fetches();
    const sources = [{ base: "https://five.test/a/", integrity: A }];
    configure({ sources, base: "https://five.test/b/", integrity: B });
    await indexReader().find("x");
    configure({ sources, base: "https://five.test/a/index.json" });
    await indexReader().find("x");
    expect(seen).toEqual({
      "https://five.test/b/index.json": B,
      "https://five.test/a/index.json": A,
    });
  });
});

describe("a package index follows what the page says later (D109 row 19)", () => {
  /** Counts what is fetched, and answers each index with the package its pin stands for. */
  const server = () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: URL | string, init?: RequestInit) => {
      const name = { [A]: "pinned", [B]: "other" }[init?.integrity ?? ""] ?? "unpinned";
      asked.push(`${new URL(String(url)).pathname} ${name}`);
      return Response.json(index([entry(name)]));
    });
    return asked;
  };
  const ids = async (of: ReturnType<typeof indexReader>) => (await of.index()).map((p) => p.id);

  test("a pin set before the first fetch, though the package index is older", async () => {
    const asked = server();
    const early = indexReader("https://six.test/a/");
    configure({ base: "https://six.test/a/", integrity: A });
    expect(await ids(early)).toEqual(["pinned"]);
    expect(indexReader()).toBe(early);
    expect(asked).toEqual(["/a/index.json pinned"]);
  });

  test("a pin set after a fetch, or during one: nothing read without it stays", async () => {
    const asked = server();
    const early = indexReader("https://seven.test/a/");
    expect(await early.resolve("unpinned")).toBe("unpinned");
    const during = indexReader("https://seven.test/b/");
    const answer = ids(during);
    const sources = ["a", "b"].map((name) => ({
      base: `https://seven.test/${name}/`,
      integrity: A,
    }));
    configure({ sources });
    expect(await answer).toEqual(["pinned"]);
    expect(await early.resolve("unpinned")).toBeUndefined();
    expect(await early.resolve("pinned")).toBe("pinned");
    expect(asked.filter((line) => line.endsWith("unpinned"))).toHaveLength(2);
    // The same call again changes nothing, and nothing is fetched again.
    const before = asked.length;
    configure({ sources });
    expect(await ids(early)).toEqual(["pinned"]);
    expect(asked).toHaveLength(before);
  });

  test("sources listed later: each with its pin, and the first asks the others", async () => {
    server();
    const early = indexReader("https://eight.test/a/");
    expect(await ids(early)).toEqual(["unpinned"]);
    configure({
      sources: [
        { base: "https://eight.test/a/", integrity: A },
        { base: "https://eight.test/b/", integrity: B },
      ],
    });
    expect(await ids(early)).toEqual(["pinned", "other"]);
    expect(await ids(indexReader("https://eight.test/b/"))).toEqual(["other"]);
  });
});

describe("the elements' own directory under the loader (D109 row 19)", () => {
  test("on another origin with no source, nothing of it is read; a source of the site's is", async () => {
    // The CDN tree: the default base is the directory above this module, not the page's origin.
    vi.stubGlobal("__PAIDIA_BUILT__", true);
    vi.stubGlobal("location", { origin: "https://site.test", href: "https://site.test/page.html" });
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: URL | string) => {
      asked.push(String(url));
      return Response.json(index([entry("toy")]));
    });
    configure({ frameDocument: async () => "<doc>" });
    await expect(indexReader().find("toy")).rejects.toMatchObject({ code: "integrity-required" });
    expect(asked).toEqual([]);
    // Pinned by the site, it is read with its pin.
    configure({ integrity: A });
    expect((await indexReader().find("toy"))?.id).toBe("toy");
    expect(asked).toHaveLength(1);
  });
});
