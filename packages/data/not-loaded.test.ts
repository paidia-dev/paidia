// SPDX-License-Identifier: MIT OR Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import { whyNotLoaded } from "./not-loaded.ts";
import { siteAddress } from "./site-answers.ts";

afterEach(() => vi.unstubAllGlobals());

const page = "https://site.test";
const chunk = `${page}/element/chunks/engine-1.js`;
/** Chromium's text; Firefox's names the address too, WebKit's does not. */
const failed = (url: string) =>
  new TypeError(`Failed to fetch dynamically imported module: ${url}`);
const html = { "content-type": "text/html" };
/** As Turbopack says it. */
const chunkPath = new Error("Failed to load chunk /_next/static/chunks/1.js from module 2");

describe("why a part of the framework did not load (D247)", () => {
  const rows: [string, unknown, Response | undefined, string][] = [
    ["nothing answers", failed(chunk), undefined, "network"],
    ["it is not there", failed(chunk), new Response("", { status: 404 }), "file-not-found"],
    ["the server is out of order", failed(chunk), new Response("", { status: 502 }), "network"],
    [
      "a page comes for every address",
      failed(chunk),
      new Response("", { headers: html }),
      "file-not-found",
    ],
    ["it is there again", failed(chunk), new Response(""), "network"],
    [
      "its bytes are others",
      Object.assign(failed(chunk), { code: "integrity" }),
      new Response(""),
      "integrity",
    ],
    [
      "WebKit, and nothing answers",
      new TypeError("Importing a module script failed."),
      undefined,
      "network",
    ],
    [
      "WebKit, and the server answers",
      new TypeError("Importing a module script failed."),
      new Response(""),
      "file-not-found",
    ],
    [
      "WebKit, and the server takes no HEAD for a page",
      new TypeError("Importing a module script failed."),
      new Response("", { status: 405 }),
      "file-not-found",
    ],
    [
      "a path from the root that is not there",
      chunkPath,
      new Response("", { status: 404 }),
      "file-not-found",
    ],
    ["a path from the root that is there again", chunkPath, new Response(""), "network"],
  ];
  it.each(rows)("%s", async (_, cause, answer, code) => {
    vi.stubGlobal("location", { origin: page, href: `${page}/course/` });
    const get = vi.fn(async (_url: string, _init: RequestInit) => {
      if (!answer) throw new TypeError("Failed to fetch");
      return answer;
    });
    vi.stubGlobal("fetch", get);
    const error = await whyNotLoaded("the engine's code", cause);
    expect(error).toMatchObject({ code, cause });
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls[0]?.[0]).toBe(
      cause === chunkPath
        ? `${page}/_next/static/chunks/1.js`
        : String(cause).includes(chunk)
          ? chunk
          : `${page}/course/`,
    );
  });

  it("asks nothing of an address on another origin than the page's or its own", async () => {
    const get = vi.fn();
    vi.stubGlobal("location", { origin: page, href: `${page}/` });
    vi.stubGlobal("fetch", get);
    expect(await whyNotLoaded("x", failed("https://other.test/x.js"))).toMatchObject({
      code: "network",
    });
    expect(get).not.toHaveBeenCalled();
  });

  it("asks for this script's address, or the page's own where a bundler wrote the source's there", () => {
    const own = "https://cdn.test/shell.js";
    expect(siteAddress(own, `${page}/`)).toBe(own);
    expect(siteAddress("file:///build/shell.js", `${page}/`)).toBe(`${page}/`);
    expect(siteAddress("file:///build/shell.js", "about:srcdoc")).toBeUndefined();
  });
});
