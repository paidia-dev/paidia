import { describe, expect, test, vi } from "vitest";
import type * as Table from "../data/attributes.ts";
import { type Attributes, blockLanguage, plainMarkers } from "./upgrade.ts";

describe("plainMarkers", () => {
  test("keeps line marks, typed marks, labels and plain text", () => {
    const text = '{3,5-7} ins={3} del={2} {"A":6-10} "console" \'two words\'';
    expect(plainMarkers(text)).toBe(text);
  });

  test("drops a regular expression, bare or typed", () => {
    expect(plainMarkers("{1} /\\d+/ {2}")).toBe("{1} {2}");
    expect(plainMarkers('ins=/a+/i "x" /(a+)+$/')).toBe('"x"');
    expect(plainMarkers("/a\\/b/g")).toBe("");
  });

  test("keeps a slash inside a quoted text", () => {
    expect(plainMarkers('"a/b" {1}')).toBe('"a/b" {1}');
  });

  test("drops what it does not understand, and an unclosed group or string", () => {
    expect(plainMarkers("{1} garbage {2")).toBe("{1}");
    expect(plainMarkers('"open {1}')).toBe("{1}");
    expect(plainMarkers("x=y")).toBe("");
  });

  test("is bounded", () => {
    expect(plainMarkers("{1} ".repeat(5000)).length).toBeLessThanOrEqual(1000);
  });
});

/**
 * The opening tags of one block each generator wrote for a fence in python (go for Hugo's,
 * Ruby for a Liquid tag), up to the `<code>` or, with none, the `<pre>`. Each is the output
 * of the version named, 2026-12-06 (docs/sites.md); the chain is read as `upgrade()` reads it.
 */
const GENERATORS: [string, string, string | undefined][] = [
  [
    "Hugo 0.170.0",
    '<div class="highlight"><pre tabindex="0"><code class="language-go" data-lang="go">',
    "go",
  ],
  [
    "Hugo 0.170.0, no highlighting",
    '<pre tabindex="0"><code class="language-go" data-lang="go">',
    "go",
  ],
  ["Hugo 0.170.0, a fence with no language", '<pre tabindex="0"><code>', undefined],
  ["MkDocs 1.6.1", '<pre><code class="language-python">', "python"],
  [
    "MkDocs Material 9.7.7, pymdownx 11.0.2",
    '<div class="language-python highlight"><pre><span></span><code>',
    "python",
  ],
  [
    "Sphinx 9.1.0, MyST 5.1.0",
    '<div class="highlight-python notranslate"><div class="highlight"><pre>',
    "python",
  ],
  [
    "Jekyll 4.4.1, a fence",
    '<div class="language-python highlighter-rouge"><div class="highlight"><pre class="highlight"><code>',
    "python",
  ],
  [
    "Jekyll 4.4.1, a highlight tag",
    '<figure class="highlight"><pre><code class="language-ruby" data-lang="ruby">',
    "ruby",
  ],
  [
    "Zola 0.23.6",
    '<pre class="giallo" style="color: #E1E4E8;"><code data-lang="python">',
    "python",
  ],
  ["mdBook 0.5.4", '<pre><code class="language-python hljs">', "python"],
  [
    "Pandoc 3.11",
    '<div class="sourceCode" id="cb1"><pre class="sourceCode python"><code class="sourceCode python">',
    "python",
  ],
  [
    "Pandoc 3.11, numbered lines",
    '<pre class="sourceCode numberSource python numberLines"><code class="sourceCode python">',
    "python",
  ],
  ["Pandoc 3.11, highlighting off", '<pre class="python"><code>', undefined],
];

/** The nodes of a block from its opening tags: the `<code>` if any, the `<pre>`, up to two wrappers. */
function chainOf(html: string): Attributes[] {
  const tags = [...html.matchAll(/<(\w+)([^>]*)>/g)]
    .map(([, name, rest]) => ({
      name: name as string,
      attributes: Object.fromEntries(
        [...(rest as string).matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value]),
      ),
    }))
    .filter((tag) => tag.name !== "span")
    .reverse();
  const own = tags[0]?.name === "code" ? 2 : 1;
  const wrapping = tags.slice(own).filter((tag) => tag.name === "div" || tag.name === "figure");
  return [...tags.slice(0, own), ...wrapping.slice(0, 2)].map(
    (tag) => (name: string) => tag.attributes[name] ?? null,
  );
}

describe("blockLanguage", () => {
  test.each(GENERATORS)("%s", (_generator, html, language) => {
    expect(blockLanguage(chainOf(html))).toBe(language);
  });

  test("reads the nearest node, and the other spellings", () => {
    const of = (...nodes: Record<string, string>[]) =>
      blockLanguage(
        nodes.map(
          (n): Attributes =>
            (name) =>
              n[name] ?? null,
        ),
      );
    expect(of({ class: "lang-rust" })).toBe("rust");
    expect(of({ "data-language": "c++" })).toBe("c++");
    expect(of({ class: "language-go" }, { class: "language-c" })).toBe("go");
    expect(of({ class: "highlight" }, { class: "highlighter-rouge" })).toBeUndefined();
    expect(of({ "data-lang": "no spaces" })).toBeUndefined();
  });
});

describe("allowedAttributes", () => {
  test("never reads a session: a stranger's block joins no environment of the site's (D98)", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", { getElementById: () => null });
    try {
      const { allowedAttributes } = await import("./upgrade.ts");
      const given: Record<string, string> = { "data-pg-session": "nb", "data-pg-label": "L" };
      const pre = { getAttribute: (name: string) => given[name] ?? null } as unknown as Element;
      expect(allowedAttributes(pre, null)).toEqual({ label: "L" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("refuses a row it has no check for, also one the table lets it set (D139)", async () => {
    vi.resetModules();
    vi.doMock("../data/attributes.ts", async (importOriginal) => {
      const real = await importOriginal<typeof Table>();
      const ATTRIBUTES = {
        ...real.ATTRIBUTES,
        zeta: { type: "string", live: "update", content: { upgrade: true } },
        start: { ...real.ATTRIBUTES.start, content: { fence: "allow", upgrade: true } },
      } as const;
      const added = ["zeta", "start"] as const;
      return {
        ...real,
        ATTRIBUTES,
        contentNames: (holds: (content: Table.ContentNotations) => boolean) => [
          ...new Set([
            ...real.contentNames(holds),
            ...added.filter((name) => holds(ATTRIBUTES[name].content)),
          ]),
        ],
      };
    });
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", { getElementById: () => null });
    try {
      const { allowedAttributes } = await import("./upgrade.ts");
      const given: Record<string, string> = {
        "data-pg-zeta": "wss://evil.example/x",
        "data-pg-start": "run",
      };
      const pre = { getAttribute: (name: string) => given[name] ?? null } as unknown as Element;
      expect(allowedAttributes(pre, null)).toEqual({});
    } finally {
      vi.doUnmock("../data/attributes.ts");
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});

describe("upgrade()", () => {
  test("says once for each language that has no package, and what there is", async () => {
    vi.resetModules();
    class Pre {
      parentElement = null;
      readonly name: string;
      constructor(name: string) {
        this.name = name;
      }
      querySelector = () => ({ getAttribute: () => `language-${this.name}` });
      getAttribute = () => null;
    }
    vi.stubGlobal("HTMLPreElement", Pre);
    const packages = ["agda", "koka"].map((id) => ({
      ...{ id, name: id, aliases: [], path: id, license: "MIT", outputs: [], variants: [] },
    }));
    const document = (kind: string) => `frame/${kind}/a.html`;
    const frames = Object.fromEntries(
      ["wasm", "eval", "plain", "render"].map((kind) => [kind, document(kind)]),
    );
    vi.stubGlobal("fetch", async () =>
      Response.json({ paidia: 2, blobs: "blobs/", packages, frames }),
    );
    const said = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const { upgrade } = await import("./upgrade.ts");
      const root = { querySelectorAll: () => ["pyton", "bash", "pyton"].map((n) => new Pre(n)) };
      const options = { root: root as unknown as ParentNode, base: "https://x.test/pg/" };
      expect(await upgrade("pre", options)).toEqual([]);
      await upgrade("pre", options);
      expect(said.mock.calls.flat()).toEqual(
        ["pyton", "bash"].map(
          (name) =>
            `paidia: upgrade() leaves the "${name}" blocks as they are: there are packages for agda, koka (https://x.test/pg/index.json)`,
        ),
      );
    } finally {
      said.mockRestore();
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});
