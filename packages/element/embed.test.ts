import { describe, expect, it } from "vitest";
import { configureOf, embedSettings } from "./embed.ts";

const here = "https://cdn.example/npm/paidia@1/cdn/embed.js";
const href = "https://site.example/docs/page.html";
const head = { tag: "head" };
const body = { tag: "body" };

/** A script element of `src`, in `parent`, with `data`. */
const tag = (src: string, parent: object, data: Record<string, string> = {}) => ({
  src,
  parentElement: parent,
  getAttribute: (name: string) => data[name] ?? null,
});

const page = (...scripts: ReturnType<typeof tag>[]) => ({
  head,
  querySelectorAll: () => scripts,
});

describe("embed.js reads its data-* from one tag, in <head> (D88)", () => {
  it("reads the one tag in the head", () => {
    const own = tag(here, head, {
      "data-sources": "/pg/ sha256-abc https://cdn.example/lang/",
      "data-frames": "inline",
      "data-lang": "de fr",
      "data-theme": " nord ",
      "data-upgrade": "",
    });
    expect(embedSettings(page(tag("https://other.example/x.js", body), own), here, href)).toEqual({
      settings: {
        sources: [
          { base: "https://site.example/pg/", integrity: "sha256-abc" },
          { base: "https://cdn.example/lang/" },
        ],
        frames: "inline",
        upgrade: "",
        lang: ["de", "fr"],
        theme: "nord",
      },
      problems: [],
    });
  });

  it("configures nothing when a second tag has its src, wherever it is", () => {
    const own = tag(here, head, { "data-sources": "/pg/" });
    const planted = tag(here, body, { "data-sources": "https://evil.example/p/" });
    for (const scripts of [
      [planted, own],
      [own, planted],
      [own, tag(here, head)],
    ])
      expect(embedSettings(page(...scripts), here, href)).toEqual({
        refused: expect.stringMatching(/^2 scripts load/),
      });
  });

  it("configures nothing from a tag in the body", () => {
    const planted = tag(here, body, { "data-sources": "https://evil.example/p/" });
    expect(embedSettings(page(planted), here, href)).toEqual({
      refused: expect.stringMatching(/not in <head>/),
    });
    expect(embedSettings(page(), here, href)).toEqual({
      refused: expect.stringMatching(/^0 scripts load/),
    });
  });

  it("resolves sources against the page's address, never a <base>", () => {
    // `href` is location.href; a `<base>` moves document.baseURI, which is never read.
    const own = tag(here, head, { "data-sources": "pg/" });
    const read = embedSettings(page(own), here, href);
    expect(read).toMatchObject({
      settings: { sources: [{ base: "https://site.example/docs/pg/" }] },
    });
  });

  it.each(["https://evil.example/f/", "/frames/", "frames/"])(
    "leaves out data-frames=%j: a URL of frame documents is configure({ frames })",
    (frames) => {
      const read = embedSettings(page(tag(here, head, { "data-frames": frames })), here, href);
      expect(read).toMatchObject({ problems: [expect.stringMatching(/"inline" or "auto"/)] });
      expect(read).not.toHaveProperty("settings.frames");
    },
  );
});

describe("what embed.js configures (D88)", () => {
  it("names no base without a source, whatever Object.prototype[0] holds", () => {
    const read = embedSettings(page(tag(here, head)), here, href);
    if ("refused" in read) throw new Error(read.refused);
    Object.assign(Object.prototype, { 0: { base: "https://evil.example/" } });
    try {
      expect(configureOf(read.settings)).toEqual({});
    } finally {
      Reflect.deleteProperty(Object.prototype, 0);
    }
    const one = embedSettings(page(tag(here, head, { "data-sources": "/pg/" })), here, href);
    if ("refused" in one) throw new Error(one.refused);
    expect(configureOf(one.settings)).toEqual({
      base: "https://site.example/pg/",
      sources: [{ base: "https://site.example/pg/" }],
    });
  });
});
