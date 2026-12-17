import { describe, expect, expectTypeOf, test } from "vitest";
import type { AttributeRow, GLOBAL_CONTENT, PlaygroundAttribute } from "../data/attributes.ts";
import { ATTRIBUTES } from "../data/attributes.ts";
import { itemsToHtml, renderStatic, type StaticAttributes, type StaticInput } from "./index.ts";

/** The rows of the attribute table of a type that the static renderer's input may set. */
type StaticRows<Type> = {
  [K in PlaygroundAttribute]: (typeof ATTRIBUTES)[K] extends {
    readonly type: Type;
    readonly content: { readonly static: true };
  }
    ? K
    : never;
}[PlaygroundAttribute];

test("StaticAttributes is the table's content.static column, spelled out", () => {
  type FromTable = {
    readonly [K in
      | keyof typeof GLOBAL_CONTENT
      | Exclude<StaticRows<Exclude<AttributeRow["type"], "boolean">>, "markers">]?: string;
  } & { readonly [K in StaticRows<"boolean">]?: boolean };
  expectTypeOf<keyof StaticAttributes>().toEqualTypeOf<keyof FromTable>();
  expectTypeOf<StaticAttributes["readonly"]>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<StaticAttributes["argv"]>().toEqualTypeOf<string | undefined>();
});

const snapshot = {
  snapshot: 1,
  output: "run",
  language: "echo",
  items: [{ kind: "text/plain", data: "<script>x</script>" }],
  status: "ok",
};

describe("renderStatic", () => {
  test("writes the wrap form: code, marks, outputs", () => {
    const html = renderStatic(
      {
        language: "echo",
        code: "a\nb",
        markers: '{2} "a"',
        outputs: [snapshot],
        attributes: { id: "x", readonly: true },
      },
      { base: "/p/" },
    );
    expect(html).toBe(
      '<paidia-playground language="echo" base="/p/" id="x" readonly markers="{2} &quot;a&quot;">' +
        '<pre class="pg-static"><code><mark class="pg-word-mark">a</mark>\n<mark class="pg-line-mark">b\n</mark></code></pre>' +
        `<template data-outputs>${JSON.stringify([snapshot]).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e")}</template>` +
        '<div slot="output-run" class="pg-static-output">' +
        '<pre class="pg-item pg-item-text">&lt;script&gt;x&lt;/script&gt;</pre></div>' +
        "</paidia-playground>",
    );
  });

  test("an attribute outside the list does not compile, and at run time is dropped; the site's own are written escaped", () => {
    // @ts-expect-error `src` is no attribute of `content.static` (D139).
    const typed: StaticInput = { language: "echo", code: "x", attributes: { src: "x" } };
    expect(typed.attributes).toEqual({ src: "x" });
    const html = renderStatic(
      {
        language: "echo",
        code: "x",
        // A stranger's data, as a Markdown pipeline hands it: not checked by the type.
        attributes: { src: "http://evil", onclick: "x", id: "bad id", title: 'a"b' } as never,
      },
      { attributes: { keymap: 'v"im', "Bad Name": "x" } },
    );
    expect(html).toBe(
      '<paidia-playground language="echo" title="a&quot;b" keymap="v&quot;im"><pre class="pg-static"><code>x\n</code></pre></paidia-playground>',
    );
  });

  test("the site's own attribute wins over the content's of the same name", () => {
    const html = renderStatic(
      {
        language: "echo",
        code: "x",
        markers: "{1}",
        attributes: { id: "content", readonly: true },
      },
      { attributes: { id: "site", readonly: false, markers: "{1}" } },
    );
    expect(html).toBe(
      '<paidia-playground language="echo" id="site" markers="{1}"><pre class="pg-static"><code><mark class="pg-line-mark">x\n</mark></code></pre></paidia-playground>',
    );
  });

  test("a regex in a markers string needs the page author's say", () => {
    expect(renderStatic({ language: "echo", code: "a1", markers: "/\\d/" })).not.toContain("<mark");
    expect(
      renderStatic({ language: "echo", code: "a1", markers: "/\\d/" }, { regex: true }),
    ).toContain('<mark class="pg-word-mark">1</mark>');
  });

  test("refuses a language that is not an id; skips outputs that are not snapshots", () => {
    expect(() => renderStatic({ language: 'x"><script>', code: "" })).toThrow(TypeError);
    expect(renderStatic({ language: "echo", code: "", outputs: [1, "x", {}] })).not.toContain(
      "outputs",
    );
  });
});

describe("a diff fence", () => {
  const code = " let a = 1\n-let b = 2\n+let b = 3\n+let c = 4";
  test("shows its lines with their signs, the inserted and deleted ones marked", () => {
    const html = renderStatic(
      { language: "echo", code, attributes: { diff: true }, markers: '{1} "a"' },
      {
        highlight: (_, text) =>
          [{ from: 0, to: 3, classes: "pg-t-keyword" }].filter(() => text.length > 0),
      },
    );
    expect(html).toContain(" diff");
    expect(html).toContain('<ins class="pg-line-ins">');
    expect(html).toContain('<del class="pg-line-del">-let b = 2\n</del>');
    // The page's marks count the "after" code: line 1 is the first kept line, and "a" is after its sign.
    expect(html).toContain('<mark class="pg-line-mark">');
    expect(html).toContain('<mark class="pg-word-mark">a</mark>');
    // The text of the code is the diff's, signs included: the element reads it back.
    expect(html.replace(/<[^>]*>/g, "")).toContain(code.replaceAll("&", "&amp;"));
  });
});

describe("itemsToHtml", () => {
  test("a <pre> whose text starts with a line feed gets one more, which the parser drops", () => {
    const html = itemsToHtml([
      { kind: "text/plain", data: "\nx" },
      { kind: "text/x-ansi", data: { stream: "stdout", text: "\n" } },
      {
        kind: "application/vnd.playground.verdicts+json",
        data: [{ name: "a", ok: false, message: "\nm" }],
      },
    ]);
    expect(html).toContain('<pre class="pg-item pg-item-text">\n\nx</pre>');
    expect(html).toContain('<pre class="pg-item pg-item-ansi pg-stdout">\n\n</pre>');
    expect(html).toContain('<pre class="pg-verdict-message">\n\nm</pre>');
  });
});
