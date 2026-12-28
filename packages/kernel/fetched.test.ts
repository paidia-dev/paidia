/** What the page fetches of a built directory, and with which code it fails (D51, D226). */
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlaygroundError } from "../protocol/error.ts";
import { fetchChecked } from "./fetched.ts";
import { IndexReader, useRendererGate } from "./package-index.ts";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const hash = sha("the file listed");
const manifest = JSON.stringify({
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json", hash },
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
  renderers: [{ kind: "application/vnd.toy.plot+json", module: "r.js", hash }],
  outputs: [],
  examples: [],
  license: "MIT",
});
const index = (manifestHash = sha(manifest)) =>
  JSON.stringify({
    paidia: 2,
    blobs: "blobs/",
    packages: [
      {
        ...{ id: "toy", name: "Toy", aliases: [], path: "toy", license: "MIT", hash: manifestHash },
        ...{ outputs: [], variants: [] },
      },
    ],
    frames: {
      wasm: "frame/wasm/w.html",
      eval: "frame/eval/e.html",
      plain: "frame/plain/p.html",
      render: "frame/render/r.html",
    },
    messages: { de: { path: "messages/de.js", hash } },
  });

/** A directory whose file at `path` answers with `answer`. */
function serve(path: string, answer: (() => Response) | undefined, listed?: string) {
  const files: Record<string, string> = {
    "index.json": index(listed),
    "toy/manifest.json": manifest,
  };
  vi.stubGlobal("fetch", async (url: URL) => {
    const asked = url.pathname.slice("/pg/".length);
    if (asked === path && !answer) throw new TypeError("Failed to fetch");
    if (asked === path && answer) return answer();
    return new Response(files[asked] ?? "no", { status: files[asked] === undefined ? 404 : 200 });
  });
  return new IndexReader("https://x.test/pg/");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  useRendererGate(async () => false);
});

/** The connection ends in the middle of the file. */
const cut = () =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(3));
        controller.error(new TypeError("network error"));
      },
    }),
  );

describe("a file of a directory", () => {
  const read = async (packages: IndexReader, what: string): Promise<unknown> => {
    if (what === "catalogue") return packages.messages("de");
    const entry = await packages.language("toy");
    if (what === "grammar") return entry.grammarSource();
    if (what !== "renderer") return entry;
    useRendererGate(async () => true);
    return packages.renderer(entry, "application/vnd.toy.plot+json");
  };
  const other = () => new Response("{}");
  const files = [
    ["manifest", "toy/manifest.json"],
    ["grammar", "toy/g.json"],
    ["renderer", "toy/r.js"],
    ["catalogue", "messages/de.js"],
  ];
  it.each(
    files.flatMap(([what = "", path = ""]) => [
      { what, path, how: "another file came", answer: other, code: "integrity" },
      { what, path, how: "nothing answered", answer: undefined, code: "network" },
      {
        what,
        path,
        how: "it is not there",
        answer: () => new Response("", { status: 404 }),
        code: "file-not-found",
      },
      {
        what,
        path,
        how: "the server is out of order",
        answer: () => new Response("", { status: 503 }),
        code: "network",
      },
      { what, path, how: "the connection was lost", answer: cut, code: "network" },
    ]),
  )("$what: $how, $code", async ({ what, path, answer, code }) => {
    const error: unknown = await read(serve(path, answer), what).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaygroundError);
    expect(error).toMatchObject({ code, url: `https://x.test/pg/${path}` });
  });

  it("is JSON, or the package is invalid: a host that answers every address with a page", async () => {
    const page = () => new Response("<!doctype html>");
    await expect(read(serve("index.json", page), "manifest")).rejects.toMatchObject({
      code: "package-invalid",
      message: expect.stringContaining("/pg/index.json: what came is not JSON"),
    });
  });
});

describe("a pinned index.json, which the browser checks (D88, D226)", () => {
  const pinOf = (text: string) => `sha256-${createHash("sha256").update(text).digest("base64")}`;
  /** A new page whose directory is pinned to `index()`; the request with the pin fails, the next one gets `second`. */
  const pinned = async (second: string) => {
    vi.resetModules();
    vi.stubGlobal("fetch", async (_: URL, init?: RequestInit) => {
      if (init?.integrity !== undefined) throw new TypeError("Failed to fetch");
      return new Response(second);
    });
    const { configure } = await import("./config.ts");
    const { IndexReader } = await import("./package-index.ts");
    configure({ sources: [{ base: "https://x.test/pg/", integrity: pinOf(index()) }] });
    return new IndexReader("https://x.test/pg/").index().catch((error: unknown) => error);
  };
  it("says integrity only of bytes it saw differ: a connection that failed for a moment is network", async () => {
    const url = "https://x.test/pg/index.json";
    expect(await pinned(index())).toMatchObject({ code: "network", url });
    expect(await pinned(index("another manifest"))).toMatchObject({ code: "integrity", url });
    // Nothing to check with: it cannot say that the bytes differ.
    vi.stubGlobal("crypto", {});
    expect(await pinned(index("another manifest"))).toMatchObject({
      code: "network",
      message: expect.stringContaining("no crypto.subtle"),
    });
  });
});

describe("a source that gives its files itself (D251)", () => {
  const base = "https://own.test/pg/";
  const pinOf = (text: string) => `sha384-${createHash("sha384").update(text).digest("base64")}`;
  /** A new page with that source, whose `index.json` is `listed` and pinned; its own `fetch` is asked nothing. */
  const page = async (listed: string, give?: (path: string) => Promise<Response>) => {
    vi.resetModules();
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      throw new Error(`the page's fetch was asked for ${url}`);
    });
    const files: Record<string, string> = {
      "index.json": listed,
      "toy/manifest.json": manifest,
      "toy/g.json": "the file listed",
      "toy/r.js": "the file listed",
      "messages/de.js": "the file listed",
    };
    const get = async (url: URL) => {
      const path = url.href.slice(base.length);
      asked.push(path);
      const text = files[path];
      return text === undefined ? new Response("", { status: 404 }) : new Response(text);
    };
    const { configure } = await import("./config.ts");
    const { indexReader, packageFile, useRendererGate } = await import("./package-index.ts");
    useRendererGate(async () => true);
    const fetch = give ? (url: URL) => give(url.href.slice(base.length)) : get;
    configure({ sources: [{ base, integrity: pinOf(index()), fetch }] });
    return { asked, packages: indexReader(), packageFile };
  };

  it("is asked for every file of the directory, each checked as any other", async () => {
    const { asked, packages, packageFile } = await page(index());
    const toy = await packages.language("toy");
    // Neither holds what it should: they are read only once they came and fitted their hashes.
    await expect(toy.grammarSource()).rejects.toMatchObject({ code: "package-invalid" });
    await expect(packages.messages("de")).rejects.not.toHaveProperty("code");
    expect(await packages.renderer(toy, "application/vnd.toy.plot+json")).toBeInstanceOf(Blob);
    await expect(packageFile(toy, { path: "g.json", hash: sha("another") })).rejects.toMatchObject({
      code: "integrity",
    });
    expect(new Set(asked)).toEqual(
      new Set(["index.json", "toy/manifest.json", "toy/g.json", "toy/r.js", "messages/de.js"]),
    );
  });

  it("gives no index.json but the pinned one, and none that the page cannot check", async () => {
    const other = await page(index("another manifest"));
    await expect(other.packages.index()).rejects.toMatchObject({
      code: "integrity",
      message: expect.stringContaining("do not match sha384-"),
    });
    const unchecked = await page(index());
    vi.stubGlobal("crypto", {});
    await expect(unchecked.packages.index()).rejects.toMatchObject({
      code: "integrity",
      message: expect.stringContaining("no crypto.subtle"),
    });
  });

  it("fails as a request does, also when it throws at the call", async () => {
    const { packages } = await page(index(), () => {
      throw new Error("signed out");
    });
    await expect(packages.index()).rejects.toMatchObject({
      code: "network",
      message: "/pg/index.json: signed out",
    });
  });
});

describe("a request that the page's own policy refuses", () => {
  /** A page that hears `event` as its request fails, `late` ms after. */
  const refused = async (address: string, event: object, late = 0) => {
    const page = new EventTarget();
    vi.stubGlobal("location", { origin: "https://site.test" });
    vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
    vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));
    const said = Object.assign(new Event("securitypolicyviolation"), {
      ...{ effectiveDirective: "connect-src", disposition: "enforce", blockedURI: address },
      ...event,
    });
    const get = async () => {
      setTimeout(() => page.dispatchEvent(said), late);
      throw new TypeError("Failed to fetch");
    };
    return fetchChecked(new URL(address), { name: "a.json", get }, (r) => r.arrayBuffer()).then(
      () => "",
      (error: Error) => error.message,
    );
  };
  it("says what to add to it, though the browser names it later than the failure", async () => {
    const own = "https://site.test/pg/a.json";
    expect(await refused(own, {}, 10)).toBe(
      "a.json: this page's Content-Security-Policy refuses it: add 'self' to its connect-src",
    );
    expect(await refused("https://cdn.test/a.json", { blockedURI: "https://cdn.test" })).toContain(
      "add https://cdn.test to its connect-src",
    );
    // Another request's, another directive's, or a policy that only reports: the failure is what it was.
    for (const event of [
      { blockedURI: "https://site.test/b.json" },
      { effectiveDirective: "img-src" },
      { disposition: "report" },
    ])
      expect(await refused(own, event)).toBe("a.json: Failed to fetch");
  });
});
