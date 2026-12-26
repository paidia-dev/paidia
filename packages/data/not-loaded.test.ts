// SPDX-License-Identifier: MIT OR Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import { whyNotLoaded } from "./not-loaded.ts";

afterEach(() => vi.unstubAllGlobals());

const page = "https://site.test";
const chunk = `${page}/element/chunks/engine-1.js`;
/** Chromium's text; Firefox's names the address too, WebKit's does not. */
const failed = (url: string) =>
  new TypeError(`Failed to fetch dynamically imported module: ${url}`);
const html = { "content-type": "text/html" };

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
  ];
  it.each(rows)("%s", async (_, cause, answer, code) => {
    vi.stubGlobal("location", { origin: page });
    const get = vi.fn(async (_url: string, _init: RequestInit) => {
      if (!answer) throw new TypeError("Failed to fetch");
      return answer;
    });
    vi.stubGlobal("fetch", get);
    const error = await whyNotLoaded("the engine's code", cause);
    expect(error).toMatchObject({ code, cause });
    expect(get).toHaveBeenCalledOnce();
  });

  it("asks nothing of an address on another origin than the page's or its own", async () => {
    const get = vi.fn();
    vi.stubGlobal("location", { origin: page });
    vi.stubGlobal("fetch", get);
    expect(await whyNotLoaded("x", failed("https://other.test/x.js"))).toMatchObject({
      code: "network",
    });
    expect(get).not.toHaveBeenCalled();
  });
});
