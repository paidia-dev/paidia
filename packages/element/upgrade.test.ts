import { afterEach, describe, expect, test, vi } from "vitest";
import { allowedAttributes, type Attributes, blockLanguage } from "./upgrade.ts";

/**
 * The opening tags of one block each generator wrote for a fence in python (go for Hugo's,
 * Ruby for a Liquid tag), up to the `<code>` or, with none, the `<pre>`. Each is the output
 * of the version named, 2026-12-06 (docs/generators.md); the chain is read as `upgrade()` reads it.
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
  afterEach(() => vi.unstubAllGlobals());

  /** What a `<pre>` with these `data-pg-*` gives its playground. */
  const allowed = (given: Record<string, string>): Record<string, string> => {
    vi.stubGlobal("window", { location: {} });
    vi.stubGlobal("document", {
      cookie: "",
      getElementById: (id: string) => (id === "taken" ? {} : null),
    });
    const read = (name: string) => given[name.replace("data-pg-", "")] ?? null;
    return allowedAttributes({ getAttribute: read } as unknown as Element, null);
  };

  test("never reads a session: a stranger's block joins no environment of the site's (D98)", () => {
    expect(allowed({ session: "nb", label: "L" })).toEqual({ label: "L" });
  });

  test("an id that is taken, or that window or document has, is refused", () => {
    for (const id of ["taken", "location", "cookie"]) expect(allowed({ id })).toEqual({});
    expect(allowed({ id: "area" })).toEqual({ id: "area" });
  });

  test("a flag that says false is written where the site says the flag for all, and wrap always, as a language may say it (D228, D259)", async () => {
    const off = { wrap: "false", inputs: "false", readonly: "false", autorun: "false" };
    expect(allowed(off)).toEqual({ wrap: "false" });
    vi.unstubAllGlobals();
    vi.resetModules();
    const { configure } = await import("../kernel/index.ts");
    const upgrade = await import("./upgrade.ts");
    configure({ defaults: { wrap: true, inputs: "stdin", readOnly: false } });
    const read = (name: string) => off[name.replace("data-pg-", "") as keyof typeof off] ?? null;
    expect(upgrade.allowedAttributes({ getAttribute: read } as unknown as Element, null)).toEqual({
      wrap: "false",
      inputs: "false",
    });
  });

  test("a value is checked as a fence's is: a list of names, and marks with no expression (D228)", () => {
    expect(allowed({ tabs: "run.figures lines", markers: "{3,5-7} /(a+)+$/ ins='x'" })).toEqual({
      tabs: "run.figures lines",
      markers: '{3} {5-7} ins="x"',
    });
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
