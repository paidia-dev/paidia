import { describe, expect, test } from "vitest";
import { renderStatic } from "./index.ts";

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

  test("an attribute outside the list is dropped; the site's own are written escaped", () => {
    const html = renderStatic(
      {
        language: "echo",
        code: "x",
        attributes: { src: "http://evil", onclick: "x", id: "bad id", title: 'a"b' },
      },
      { attributes: { keymap: 'v"im', "Bad Name": "x" } },
    );
    expect(html).toBe(
      '<paidia-playground language="echo" title="a&quot;b" keymap="v&quot;im"><pre class="pg-static"><code>x\n</code></pre></paidia-playground>',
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
