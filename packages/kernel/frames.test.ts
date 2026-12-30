import { afterEach, describe, expect, it, vi } from "vitest";
import { frameVariant } from "../sandbox/network/page.ts";
import { connectSrc } from "../sandbox/network/policy.ts";
import { wasmFrame } from "../sandbox/renderers/page.ts";
import { frameVariant as threads } from "../sandbox/threads/page.ts";
import { policies } from "../sandbox/frame/policy.ts";
import { configure } from "./config.ts";
import { frameSource, type Release } from "./frames.ts";

const cdn = new URL("https://cdn.example/npm/lang@1/cdn/index.json");
const here = new URL("https://site.example/pg/index.json");
const path = "frame/wasm/0123456789ab.html";
const frames = {
  wasm: path,
  eval: "frame/eval/0123456789ab.html",
  plain: "frame/plain/0123456789ab.html",
  render: "frame/render/0123456789ab.html",
};
const index: Release["index"] = { frames };
const release = (root: URL, from: Release["index"] = index): Release => ({ index: from, root });

afterEach(() => {
  vi.unstubAllGlobals();
  configure({ frames: "auto", sandbox: { network: [], renderers: "built-in" } });
});

const page = (origin: string) => vi.stubGlobal("location", { origin, href: `${origin}/page.html` });

describe("which way a frame document is opened (D88)", () => {
  it("serves a document from the page's own origin by URL, and never one from another origin", async () => {
    page("https://site.example");
    expect(await frameSource("wasm", release(here))).toEqual({
      url: `https://site.example/pg/${path}`,
    });
    // Another origin: inline from the pinned text, and with none an error, never the URL.
    await expect(frameSource("wasm", release(cdn))).rejects.toMatchObject({
      code: "frame-policy",
      message: expect.stringMatching(/another origin than the page/),
    });
    configure({ frameDocument: async (kind) => `<html data-kind="${kind}">` });
    expect(await frameSource("wasm", release(here))).toEqual({
      url: `https://site.example/pg/${path}`,
    });
    expect(await frameSource("wasm", release(cdn))).toEqual({ srcdoc: '<html data-kind="wasm">' });
  });

  it("`inline` is always inline, and a URL names the directory of copied documents", async () => {
    page("https://site.example");
    configure({ frames: "inline", frameDocument: async () => "<doc>" });
    expect(await frameSource("wasm", release(here))).toEqual({ srcdoc: "<doc>" });
    configure({ frames: "/frames/" });
    expect(await frameSource("wasm", release(cdn))).toEqual({
      url: "https://site.example/frames/wasm/0123456789ab.html",
    });
  });

  it.each([
    ["an absolute URL", "https://site.example/evil.html"],
    ["another origin's URL", "https://evil.example/frame/wasm/0123456789ab.html"],
    ["a path out of the directory", "../evil.html"],
    ["a page of the same origin", "evil.html"],
    ["a document of another kind", "frame/eval/0123456789ab.html"],
    ["a network document for the default", "frame/network/wasm/0123456789ab.html"],
    ["a file in a frame directory's subdirectory", "frame/wasm/x/evil.html"],
  ])("refuses an elements' index that names %s as a frame document", async (_, named) => {
    page("https://site.example");
    const odd = release(here, { frames: { ...frames, wasm: named } });
    await expect(frameSource("wasm", odd)).rejects.toMatchObject({ code: "package-invalid" });
    configure({ frames: "/frames/" });
    await expect(frameSource("wasm", odd)).rejects.toMatchObject({ code: "package-invalid" });
  });
});

describe("on a page that its site isolates whole (D109 row 25)", () => {
  it("opens no frame, served or inline, for workers or a renderer, but the one for threads", async () => {
    page("https://site.example");
    const isolatedFrames = {
      wasm: "frame/threads/wasm/0123456789ab.html",
      eval: "frame/threads/eval/0123456789ab.html",
      plain: "frame/threads/plain/0123456789ab.html",
    };
    const from = release(here, { ...index, isolatedFrames });
    const frameDocument = async () => "<doc>";
    const refused = {
      code: "frame-policy",
      message: expect.stringMatching(/cross-origin isolated/),
    };
    for (const form of ["auto", "inline", "/frames/", "https://frames.example/"]) {
      configure({ frames: form, frameDocument });
      vi.stubGlobal("crossOriginIsolated", false);
      for (const kind of ["wasm", "eval", "plain", "render"] as const) {
        expect(await frameSource(kind, from), form).toBeDefined();
        vi.stubGlobal("crossOriginIsolated", true);
        await expect(frameSource(kind, from), `${form} ${kind}`).rejects.toMatchObject(refused);
        vi.stubGlobal("crossOriginIsolated", false);
      }
      vi.stubGlobal("crossOriginIsolated", true);
      // A switch's own copies, too.
      const listed = frameVariant(["https://api.example.org"]);
      await expect(frameSource("wasm", from, listed), form).rejects.toMatchObject(refused);
    }
    configure({ frames: "auto" });
    expect(await frameSource("wasm", from, threads)).toEqual({
      url: `https://site.example/pg/${isolatedFrames.wasm}`,
    });
  });
});

describe("the frame for a network list (D105)", () => {
  const network = ["https://api.example.org"];
  const variant = frameVariant(network);
  const made = {
    wasm: "frame/network/wasm/aaaaaaaaaaaa.html",
    eval: "frame/network/eval/aaaaaaaaaaaa.html",
    plain: "frame/network/plain/aaaaaaaaaaaa.html",
  };
  const built: Release["index"] = { frames, sandbox: { network, frames: made } };

  it("serves the document the build made for the list, and the default's for foreign code", async () => {
    page("https://site.example");
    configure({ sandbox: { network } });
    expect(await frameSource("wasm", release(here, built), variant)).toEqual({
      url: "https://site.example/pg/frame/network/wasm/aaaaaaaaaaaa.html",
    });
    // Foreign code runs at the default: no network, the default's document.
    expect(await frameSource("wasm", release(here, built))).toEqual({
      url: `https://site.example/pg/${path}`,
    });
    // The renderer frame never takes a list.
    expect(await frameSource("render", release(here, built), variant)).toEqual({
      url: `https://site.example/pg/${frames.render}`,
    });
  });

  it("never gives a worker the frame that lets a renderer compile WebAssembly (D273)", async () => {
    page("https://site.example");
    const wasm = "frame/renderers/wasm/0123456789ab.html";
    configure({ sandbox: { renderers: "package" } });
    const recorded = { frames, sandbox: { renderers: "package" } } as const;
    const from = release(here, { ...recorded, rendererFrames: { wasm } });
    expect(await frameSource("render", from, wasmFrame)).toEqual({
      url: `https://site.example/pg/${wasm}`,
    });
    // Without the variant the renderer gets the default's document, and no worker gets this one.
    expect(await frameSource("render", from)).toEqual({
      url: `https://site.example/pg/${frames.render}`,
    });
    expect(await frameSource("wasm", from, wasmFrame)).toEqual({
      url: `https://site.example/pg/${path}`,
    });
    const refused = async (index: Release["index"]) =>
      expect(frameSource("render", release(here, index), wasmFrame)).rejects;
    await (await refused(recorded)).toMatchObject({ code: "sandbox-mismatch" });
    for (const odd of [frames.render, "frame/renderers/render/0123456789ab.html", "evil.html"])
      await (await refused({ ...recorded, rendererFrames: { wasm: odd } })).toMatchObject({
        code: "package-invalid",
      });
  });

  it("refuses a network document outside frame/network/", async () => {
    page("https://site.example");
    configure({ sandbox: { network } });
    const outside = { ...made, wasm: "frame/wasm/aaaaaaaaaaaa.html" };
    const odd = { frames, sandbox: { network, frames: outside } };
    await expect(frameSource("wasm", release(here, odd), variant)).rejects.toMatchObject({
      code: "package-invalid",
    });
  });

  it("composes an inline frame's text from the pinned default document", async () => {
    page("https://site.example");
    const plain = policies("abc=", {}).wasm.meta;
    const html = `<head><meta http-equiv="Content-Security-Policy" content="${plain}"></head>`;
    configure({ frames: "inline", frameDocument: async () => html, sandbox: { network } });
    const source = await frameSource("wasm", release(here, built), variant);
    expect(source).toEqual({
      srcdoc: `<head><meta http-equiv="Content-Security-Policy" content="${policies("abc=", { extra: connectSrc(network) }).wasm.meta}"></head>`,
    });
    // The foreign engine's frame keeps the default's text.
    expect(await frameSource("wasm", release(here, built))).toEqual({ srcdoc: html });
  });

  it("refuses an index built for another list, or for none, as sandbox-mismatch", async () => {
    page("https://site.example");
    configure({ sandbox: { network: ["https://other.example"] } });
    await expect(frameSource("wasm", release(here, built), variant)).rejects.toMatchObject({
      code: "sandbox-mismatch",
    });
    configure({ sandbox: { network: [] } });
    await expect(frameSource("wasm", release(here, built))).rejects.toMatchObject({
      code: "sandbox-mismatch",
    });
    configure({ sandbox: { network } });
    // A page with a list and a directory that has no frames for it.
    await expect(frameSource("wasm", release(here), variant)).rejects.toMatchObject({
      code: "sandbox-mismatch",
    });
  });

  it("refuses an index built for other renderers", async () => {
    page("https://site.example");
    const recorded = release(here, { frames, sandbox: { renderers: "package" } });
    await expect(frameSource("render", recorded)).rejects.toMatchObject({
      code: "sandbox-mismatch",
    });
    configure({ sandbox: { renderers: "package" } });
    expect(await frameSource("render", recorded)).toHaveProperty("url");
  });

  it("refuses an index built for other markup (D122)", async () => {
    page("https://site.example");
    const recorded = release(here, { frames, sandbox: { markup: "text" } });
    await expect(frameSource("render", recorded)).rejects.toMatchObject({
      code: "sandbox-mismatch",
    });
    configure({ sandbox: { markup: "text" } });
    expect(await frameSource("render", recorded)).toHaveProperty("url");
  });
});
