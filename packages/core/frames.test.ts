import { afterEach, describe, expect, it, vi } from "vitest";
import { policies } from "../frame/policy.ts";
import { configure } from "./config.ts";
import { type FrameIndex, frameSource } from "./frames.ts";

const root = new URL("https://cdn.example/npm/lang@1/cdn/index.json");
const path = "frame/wasm/0123456789ab.html";
const frames = {
  wasm: path,
  eval: "frame/eval/0123456789ab.html",
  plain: "frame/plain/0123456789ab.html",
  render: "frame/render/0123456789ab.html",
};
const index: FrameIndex = { frames };

afterEach(() => {
  vi.unstubAllGlobals();
  configure({ frames: "auto", sandbox: { network: [], renderers: "default" } });
});

describe("which way a frame document is opened (D88)", () => {
  const page = (origin: string) =>
    vi.stubGlobal("location", { origin, href: `${origin}/page.html` });

  it("serves by URL, whatever the origin, while nothing can make an inline document", async () => {
    page("https://site.example");
    expect(await frameSource("wasm", index, root)).toEqual({
      url: `https://cdn.example/npm/lang@1/cdn/${path}`,
    });
  });

  it("serves a document from the page's own origin by URL", async () => {
    page("https://site.example");
    configure({ frameDocument: async () => "<html>" });
    expect(await frameSource("wasm", index, new URL("https://site.example/pg/index.json"))).toEqual(
      { url: `https://site.example/pg/${path}` },
    );
  });

  it("makes the frame inline when `auto` finds the document on another origin", async () => {
    page("https://site.example");
    configure({ frameDocument: async (kind) => `<html data-kind="${kind}">` });
    expect(await frameSource("wasm", index, root)).toEqual({ srcdoc: '<html data-kind="wasm">' });
  });

  it("`inline` is always inline, and a URL names the directory of copied documents", async () => {
    page("https://site.example");
    configure({ frames: "inline", frameDocument: async () => "<doc>" });
    expect(await frameSource("wasm", index, new URL("https://site.example/pg/index.json"))).toEqual(
      { srcdoc: "<doc>" },
    );
    configure({ frames: "/frames/" });
    expect(await frameSource("wasm", index, root)).toEqual({
      url: "https://site.example/frames/wasm/0123456789ab.html",
    });
  });
});

describe("the frame for a network list (D105)", () => {
  const network = ["https://api.example.org"];
  const built: FrameIndex = {
    frames,
    sandbox: { network, frames: { wasm: "frame/network/wasm/aaaaaaaaaaaa.html" } },
  };
  const here = new URL("https://site.example/pg/index.json");

  it("serves the document the build made for the list, and the default's for foreign code", async () => {
    vi.stubGlobal("location", { origin: "https://site.example", href: "https://site.example/" });
    configure({ sandbox: { network } });
    expect(await frameSource("wasm", built, here)).toEqual({
      url: "https://site.example/pg/frame/network/wasm/aaaaaaaaaaaa.html",
    });
    // Foreign code runs at the default: no network, the default's document.
    expect(await frameSource("wasm", built, here, [])).toEqual({
      url: `https://site.example/pg/${path}`,
    });
    // The renderer frame never takes a list.
    expect(await frameSource("render", built, here)).toEqual({
      url: `https://site.example/pg/${frames.render}`,
    });
  });

  it("composes an inline frame's text from the pinned default document", async () => {
    vi.stubGlobal("location", { origin: "https://site.example", href: "https://site.example/" });
    const plain = policies("abc=", {}).wasm.meta;
    const html = `<head><meta http-equiv="Content-Security-Policy" content="${plain}"></head>`;
    configure({ frames: "inline", frameDocument: async () => html, sandbox: { network } });
    const source = await frameSource("wasm", built, here);
    expect(source).toEqual({
      srcdoc: `<head><meta http-equiv="Content-Security-Policy" content="${policies("abc=", { network }).wasm.meta}"></head>`,
    });
    // The foreign engine's frame keeps the default's text.
    expect(await frameSource("wasm", built, here, [])).toEqual({ srcdoc: html });
  });

  it("refuses an index built for another list, or for none, as sandbox-mismatch", async () => {
    vi.stubGlobal("location", { origin: "https://site.example", href: "https://site.example/" });
    configure({ sandbox: { network: ["https://other.example"] } });
    await expect(frameSource("wasm", built, here)).rejects.toMatchObject({
      code: "sandbox-mismatch",
    });
    configure({ sandbox: { network: [] } });
    await expect(frameSource("wasm", built, here)).rejects.toMatchObject({
      code: "sandbox-mismatch",
    });
    configure({ sandbox: { network } });
    // A page with a list and a directory that has no frames for it.
    await expect(frameSource("wasm", { frames }, here)).rejects.toMatchObject({
      code: "sandbox-mismatch",
    });
  });

  it("refuses an index built for other renderers", async () => {
    vi.stubGlobal("location", { origin: "https://site.example", href: "https://site.example/" });
    await expect(
      frameSource("render", { frames, sandbox: { renderers: "built-in" } }, here),
    ).rejects.toMatchObject({ code: "sandbox-mismatch" });
    configure({ sandbox: { renderers: "built-in" } });
    expect(
      await frameSource("render", { frames, sandbox: { renderers: "built-in" } }, here),
    ).toHaveProperty("url");
  });
});
