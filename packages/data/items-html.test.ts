// SPDX-License-Identifier: MIT OR Apache-2.0
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { type CodeToken, codeHtml, itemsToHtml } from "./items-html.ts";
import { resolveMarkers } from "./fence.ts";
import { itemsToMarkdown } from "./markdown.ts";
import { itemsToText } from "../protocol/items-text.ts";
import type { Item } from "../protocol/outputs.ts";

const text = (data: string, extra: Partial<Item> = {}): Item => ({
  kind: "text/plain",
  data,
  ...extra,
});

/** The text a piece of HTML shows: tags out, entities back. */
const shown = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");

describe("itemsToHtml", () => {
  test("text is escaped", () => {
    expect(itemsToHtml([text("<script>alert(1)</script> & more")])).toBe(
      '<pre class="pg-item pg-item-text">&lt;script&gt;alert(1)&lt;/script&gt; &amp; more</pre>',
    );
  });

  test("ANSI is runs with classes, never a style", () => {
    const html = itemsToHtml([
      { kind: "text/x-ansi", data: { stream: "stderr", text: "a\u001b[31m<b>\u001b[0m" } },
    ]);
    expect(html).toBe(
      '<span class="pg-sr">Error output:</span><pre class="pg-item pg-item-ansi pg-stderr">a<span class="pg-ansi-fg-1">&lt;b&gt;</span></pre>',
    );
    expect(html).not.toContain("style=");
  });

  test("applies ops: replace and clear", () => {
    const html = itemsToHtml([
      text("one", { id: "a" }),
      text("two", { id: "b" }),
      text("three", { id: "a", op: "replace" }),
      { kind: "text/plain", data: "", id: "b", op: "clear" },
    ]);
    expect(shown(html)).toBe("three");
  });

  test("a table, diagnostics, verdicts and a tree", () => {
    const html = itemsToHtml([
      {
        kind: "application/vnd.playground.table+json",
        data: { columns: ["a<"], rows: [[1, null, "x&"]] },
      },
      {
        kind: "application/vnd.playground.diagnostics+json",
        data: [
          {
            range: { start: { line: 1, character: 2 }, end: { line: 1, character: 3 } },
            severity: 2,
            message: "<bad>",
            code: "E<1>",
            codeDescription: { href: "https://docs.test/E1" },
          },
        ],
      },
      {
        kind: "application/vnd.playground.verdicts+json",
        data: [
          { name: "ok one", ok: true },
          { name: "bad", ok: false, message: "m<" },
        ],
      },
      {
        kind: "application/vnd.playground.tree+json",
        data: { label: "root", children: [{ label: "leaf<", kind: "x" }] },
      },
    ]);
    expect(html).toContain('<th scope="col" class="pg-number"><bdi>a&lt;</bdi></th>');
    expect(html).toContain(
      '<td class="pg-number"><bdi>1</bdi></td><td></td><td><bdi>x&amp;</bdi></td>',
    );
    expect(html).toContain(
      '<li class="pg-severity-warning"><span class="pg-place">2:3</span> <span class="pg-severity">Warning:</span> ',
    );
    // A code that a page describes is text in the static copy (D169).
    expect(html).toContain(
      '<bdi class="pg-message">&lt;bad&gt;</bdi> <bdi class="pg-diagnostic-code">E&lt;1&gt;</bdi></li>',
    );
    expect(html).toContain('class="pg-ok"');
    expect(html).toContain('<pre class="pg-verdict-message"><bdi>m&lt;</bdi></pre>');
    const bad = { name: "adds", ok: false, expected: "4", got: "<0>" };
    const kind = "application/vnd.playground.verdicts+json";
    expect(itemsToHtml([{ kind, data: [bad] }], { words: { expected: "Erwartet:" } })).toContain(
      '<dl class="pg-verdict-values"><dt>Erwartet:</dt><dd>4</dd><dt>Got:</dt><dd>&lt;0&gt;</dd></dl>',
    );
    // From three tests on their count stands above them.
    const three = itemsToHtml([{ kind, data: [bad, { name: "sorts", ok: true }, bad] }]);
    expect(three).toContain('<p class="pg-note-line">Tests passed: 1 of 3.</p><ul');
    expect(html).not.toContain("Tests passed");
    // A skipped test says so to every reader, with its reason, and is not counted (D237).
    const skipped = { name: "sorts", ok: false, skipped: "slow<" };
    const two = itemsToHtml([{ kind, data: [bad, bad, skipped, { ...skipped, skipped: "" }] }]);
    expect(two).not.toContain("Tests passed");
    expect(two).toContain(
      '<li class="pg-skip"><span class="pg-verdict" aria-hidden="true">–</span> <span>Skipped:</span> <bdi>sorts</bdi><pre class="pg-verdict-message"><bdi>slow&lt;</bdi></pre></li>' +
        '<li class="pg-skip"><span class="pg-verdict" aria-hidden="true">–</span> <span>Skipped:</span> <bdi>sorts</bdi></li>',
    );
    expect(html).toContain("<details open><summary><bdi>root</bdi></summary>");
    expect(html).toContain('<li class="pg-kind-x"><bdi class="pg-tree-leaf">leaf&lt;</bdi></li>');
  });

  test("a file is its name, cleaned, and nothing to press: the page that draws the item saves it", () => {
    const data = { name: "../<b>\u202e.csv", base64: "YQ==" };
    expect(itemsToHtml([{ kind: "application/vnd.playground.file+json", data }])).toBe(
      '<p class="pg-item pg-item-file"><bdi>_b_.csv</bdi>' +
        '<span class="pg-room" data-pg-room="000 kB"></span>' +
        '<span class="pg-room pg-room-button" data-pg-room="Download"></span></p>',
    );
  });

  test("a canvas is its words: only a running program draws on one (D203)", () => {
    const data = { width: 300, height: 150, alt: "a <ball>" };
    expect(itemsToHtml([{ kind: "application/vnd.playground.canvas+json", data }])).toBe(
      '<p class="pg-item pg-item-canvas">a &lt;ball&gt;</p>',
    );
  });

  test("a long table is its first 100 rows, under how many there are (D194)", () => {
    const table = (length: number) => ({
      kind: "application/vnd.playground.table+json",
      data: { columns: ["n"], rows: Array.from({ length }, (_, i) => [i]) },
    });
    const words = { tableRows: "<{from}–{to}/{total}>", tablePrevious: '"' };
    const html = itemsToHtml([table(101)], { words });
    expect(html).toMatch(
      /^<p class="pg-table-bar">&lt;1–100\/101&gt;<span [^>]*data-pg-room="&quot;">/,
    );
    expect(html.match(/<tr>/g)).toHaveLength(101);
    expect(itemsToHtml([table(100)])).toMatch(/^<table /);
  });

  test("a cell without a value says its table's word, and a text that is the word is in quotes (D236)", () => {
    const rows = [[null, "", "NULL"]];
    const table = (data: object) =>
      itemsToHtml([{ kind: "application/vnd.playground.table+json", data }]);
    expect(table({ columns: [], rows, null: "NULL" })).toContain(
      '<tr><td><bdi class="pg-null">NULL</bdi></td><td></td><td><bdi>"NULL"</bdi></td></tr>',
    );
    expect(table({ columns: [], rows })).toContain(
      "<tr><td></td><td></td><td><bdi>NULL</bdi></td></tr>",
    );
  });

  test("a sound is what is heard and what is said, its spaces and line breaks kept (D258)", () => {
    const sound = (data: object) =>
      itemsToHtml([
        { kind: "audio/wav", data: { base64: "UklGRiQAAABXQVZF", alt: "A <song>", ...data } },
      ]);
    const alt = '<p class="pg-sound-alt" dir="auto">A &lt;song&gt;</p>';
    expect(sound({})).toBe(`<div class="pg-item pg-item-sound">${alt}</div>`);
    const cues = [{ startMs: 0, text: "La " }, { startMs: 1 }, { startMs: 2, text: "<li>\n" }];
    expect(sound({ cues })).toBe(
      `<div class="pg-item pg-item-sound">${alt}<p class="pg-sound-text" dir="auto">` +
        "La &lt;li&gt;\n</p></div>",
    );
    // In a part with its wave: the names of its tracks, a row for each, and nothing said (D269).
    const tracks = [{ title: "<b>", wave: [1] }, { wave: [1] }];
    const data = { base64: "UklGRiQAAABXQVZF", alt: "A <song>", cues, tracks };
    expect(itemsToHtml([{ kind: "audio/wav", data }], { view: "wave" })).toBe(
      `<div class="pg-item pg-item-sound pg-item-wave">${alt}<ul class="pg-wave-names"><li dir="auto">&lt;b&gt;</li><li aria-hidden="true"></li></ul></div>`,
    );
    expect(sound({ tracks })).toBe(sound({}));
  });

  test("a state is its groups, each value with its name and note, and with what it was where it changed (D256)", () => {
    const data = {
      groups: [
        {
          title: "Registers<",
          cells: [
            { name: "rax", value: "6", was: "2", note: "0x6" },
            { value: "<b>", was: null },
          ],
        },
        { layout: "stack", cells: [{ value: "3" }] },
        { cells: [{ name: "0x40300c squares+12", value: "16.0" }] },
      ],
    };
    expect(itemsToHtml([{ kind: "application/vnd.playground.state+json", data }])).toBe(
      '<div class="pg-item pg-item-state">' +
        '<div class="pg-state-group pg-state-short"><p class="pg-state-title"><bdi>Registers&lt;</bdi></p><ul class="pg-state-cells">' +
        '<li class="pg-state-cell pg-state-changed"><span class="pg-state-name">rax</span> <strong class="pg-state-value">6</strong> <span class="pg-state-note">0x6</span> <del class="pg-state-was">2</del></li>' +
        '<li class="pg-state-cell pg-state-changed"><strong class="pg-state-value">&lt;b&gt;</strong></li></ul></div>' +
        '<div class="pg-state-group pg-state-stack"><ul class="pg-state-cells"><li class="pg-state-cell"><span class="pg-state-value">3</span></li></ul></div>' +
        '<div class="pg-state-group pg-state-long"><ul class="pg-state-cells"><li class="pg-state-cell"><span class="pg-state-name">0x40300c squares+12</span> <span class="pg-state-value">16.0</span></li></ul></div></div>',
    );
  });

  test("a trace is every step with its items, an image and a formula as their words (D198)", () => {
    const text = (data: string) => ({ kind: "text/plain", data });
    const html = itemsToHtml(
      [
        {
          kind: "application/vnd.playground.trace+json",
          data: {
            steps: [
              { title: "i < 2", items: [text("a")] },
              {
                items: [
                  { kind: "application/mathml+xml", data: { mathml: "<math/>", alt: "x squared" } },
                ],
              },
            ],
            more: true,
          },
        },
      ],
      { words: { traceStep: "<{n}/{total}>" } },
    );
    expect(html).toBe(
      '<div class="pg-item pg-item-trace"><details class="pg-trace-all"><summary>Steps</summary><ol>' +
        '<li><p class="pg-step-head"><span class="pg-step-place">&lt;1/2&gt;</span> <bdi class="pg-step-title">i &lt; 2</bdi></p><pre class="pg-item pg-item-text">a</pre></li>' +
        '<li><p class="pg-step-head"><span class="pg-step-place">&lt;2/2&gt;</span></p><div class="pg-item pg-item-formula">x squared</div></li>' +
        "</ol></details>" +
        '<p class="pg-trace-place"><span class="pg-step-place">&lt;1/2&gt;</span> <bdi class="pg-step-title">i &lt; 2</bdi></p><pre class="pg-item pg-item-text">a</pre>' +
        '<p class="pg-note-line">The run has more steps than these.</p></div>',
    );
  });

  test("a long trace lists its first hundred steps and says how many there are (D198)", () => {
    const steps = Array.from({ length: 101 }, (_, i) => ({
      items: [{ kind: "text/plain", data: `s${i}` }],
    }));
    const html = itemsToHtml([{ kind: "application/vnd.playground.trace+json", data: { steps } }], {
      words: { traceShown: "<{count}/{total}>" },
    });
    expect(html.match(/<li>/g)).toHaveLength(100);
    expect(html).toContain('<p class="pg-note-line">&lt;100/101&gt;</p></details>');
    expect(html).not.toContain("s100");
    // The one it opens at is below the list, also where the list does not reach it.
    const last = itemsToHtml(
      [{ kind: "application/vnd.playground.trace+json", data: { steps, start: 100 } }],
      { words: { traceStep: "<{n}/{total}>" } },
    );
    expect(last).toContain("&lt;101/101&gt;</span></p>");
    expect(last).toContain(">s100</");
  });

  test("a formula is written from its tree, and one that is refused is its words (D194)", () => {
    const formula = (mathml: string) =>
      itemsToHtml([{ kind: "application/mathml+xml", data: { mathml, alt: 'x < "2"' } }]);
    expect(
      formula(
        '<math class="a"><mi>x</mi><mo form="infix">&lt;</mo><mtext>&quot;2&quot;</mtext></math>',
      ),
    ).toBe(
      '<div class="pg-item pg-item-formula"><math aria-label="x &lt; &quot;2&quot;"><mi>x</mi><mo form="infix">&lt;</mo><mtext>"2"</mtext></math></div>',
    );
    expect(formula("<math><mtext><img/></mtext></math>")).toBe(
      '<div class="pg-item pg-item-formula">x &lt; "2"</div>',
    );
  });

  test("a verdict, a problem and the error stream are told in the words of the page's language", () => {
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
    const html = itemsToHtml(
      [
        { kind: "application/vnd.playground.verdicts+json", data: [{ name: "a", ok: true }] },
        { kind: "application/vnd.playground.diagnostics+json", data: [{ range, message: "m" }] },
        { kind: "text/x-ansi", data: { stream: "stderr", text: "t" } },
      ],
      { words: { passed: "bestanden", error: "Fehler:", errorStream: "<Fehlerausgabe>:" } },
    );
    expect(html).toContain('<span class="pg-sr">bestanden</span>');
    expect(html).toContain('<span class="pg-severity">Fehler:</span>');
    // The word is left out before a message that begins with it, in the page's language alone.
    const named = (words: object) =>
      itemsToHtml(
        [
          {
            kind: "application/vnd.playground.diagnostics+json",
            data: [{ range, message: "Error 3: x" }],
          },
        ],
        { words },
      );
    expect(named({})).toContain('1:1</span> <bdi class="pg-message">Error 3: x</bdi>');
    expect(named({ error: "Fehler:" })).toContain('Fehler:</span> <bdi class="pg-message">Error');
    expect(html).toContain('<span class="pg-sr">&lt;Fehlerausgabe&gt;:</span><pre');
  });

  test("an item's language is on its own words, and not on the page's (D266)", () => {
    const html = (kind: string, data: unknown) => itemsToHtml([{ kind, data, lang: "ja" }]);
    expect(html("text/x-ansi", { stream: "stderr", text: "a" })).toBe(
      '<span class="pg-sr">Error output:</span><pre class="pg-item pg-item-ansi pg-stderr" lang="ja">a</pre>',
    );
    expect(html("application/vnd.playground.verdicts+json", [{ name: "a", ok: true }])).toContain(
      '<span class="pg-sr">passed</span> <bdi lang="ja">a</bdi></li>',
    );
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
    expect(
      html("application/vnd.playground.diagnostics+json", [{ range, message: "a" }]),
    ).toContain(
      '<span class="pg-severity">Error:</span> <bdi class="pg-message" lang="ja">a</bdi>',
    );
  });

  test("code is highlighted by the caller's tokens, its language class cut to a name", () => {
    const html = itemsToHtml(
      [
        {
          kind: "application/vnd.playground.code+json",
          data: { language: 'x" onload="y', text: "a < b" },
        },
      ],
      {
        tokens: () => [{ from: 0, to: 1, classes: 'pg-t-keyword" onclick="z' }],
      },
    );
    expect(html).toBe(
      '<pre class="pg-item pg-item-code"><code class="language-xonloady"><span class="pg-t-keyword onclickz">a</span> &lt; b</code></pre>',
    );
  });

  test("a class name with quotes stays a name; a tree kind too", () => {
    const html = itemsToHtml([
      {
        kind: "application/vnd.playground.tree+json",
        data: { label: "n", kind: '"><img src=x onerror=alert(1)>' },
      },
    ]);
    expect(html).not.toContain("<img");
    expect(html).toContain('class="pg-kind-imgsrcxonerroralert1"');
  });

  test("an image of pixels is the caller's file, and its text without one; the item gives no address", () => {
    /** A PNG's header, of 40 by `height` pixels. */
    const png = (height: number) => {
      const file = Buffer.from("89504e470d0a1a0a0000000d4948445200000028000000140802000000", "hex");
      file.writeUInt32BE(height, 20);
      return file.toString("base64");
    };
    const image = (more: object) => ({
      kind: "image/png",
      data: { base64: png(20), alt: "", ...more },
    });
    const alt = '"><script>x</script>';
    const imageUrl = () => 'a.png?"><b>';
    const src = 'src="a.png?&quot;&gt;&lt;b&gt;"';
    expect(itemsToHtml([image({ alt, width: 4, height: 2 })], { imageUrl })).toBe(
      `<img class="pg-item pg-item-image" ${src} alt="&quot;&gt;&lt;script&gt;x&lt;/script&gt;" width="4" height="2">`,
    );
    // The file's own box.
    expect(itemsToHtml([image({})], { imageUrl })).toBe(
      `<img class="pg-item pg-item-image" ${src} alt="" width="40" height="20">`,
    );
    // What its text says beyond its name, for a screen reader (D185).
    expect(itemsToHtml([{ ...image({ alt: "A" }), text: "A\nb <b>\n\nc" }], { imageUrl })).toBe(
      `<div class="pg-item"><img class="pg-item-image" ${src} alt="A" width="40" height="20"><div class="pg-sr"><p>b &lt;b&gt;</p><p>c</p></div></div>`,
    );
    const text = '<p class="pg-item pg-item-image">"&gt;&lt;script&gt;x&lt;/script&gt;</p>';
    expect(itemsToHtml([image({ alt })])).toBe(text);
    expect(itemsToHtml([image({ alt })], { imageUrl: () => undefined })).toBe(text);
    expect(itemsToHtml([image({})])).toBe("");
    // The caller is not asked for an item that is no image of its kind, nor for a file the view does
    // not give the browser: one with no readable size, and one too large, which the words say.
    const asked: unknown[] = [];
    const ask = { imageUrl: (i: unknown) => String(asked.push(i)) };
    for (const url of ["https://evil.example/a.png", `data:image/png;base64,${png(20)}`])
      expect(
        itemsToHtml([image({ base64: url }), image({ base64: undefined, src: url })], ask),
      ).toBe("");
    const words = { imageTooLarge: "Too <many>." };
    expect(itemsToHtml([image({ alt, base64: "iVBORw0KGgoAAAAN" })], { ...ask, words })).toBe(text);
    const large = png(2 ** 21);
    expect(itemsToHtml([image({ alt, base64: large })], ask)).toBe(text);
    const note = '<p class="pg-note-line">Too &lt;many&gt;.</p>';
    expect(itemsToHtml([image({ alt, base64: large })], { ...ask, words })).toBe(text + note);
    expect(itemsToHtml([image({ base64: large })], { ...ask, words })).toBe(note);
    expect(asked).toEqual([]);
  });

  test("kinds that need a renderer frame draw the item's text, or nothing; a graph and goals draw as text", () => {
    for (const kind of [
      "text/html",
      "image/svg+xml",
      "application/vnd.acme.thing+json",
      "audio/flac",
    ])
      expect(itemsToHtml([{ kind, data: "<b>", text: "a <beep>" }])).toBe(
        '<pre class="pg-item pg-item-text">a &lt;beep&gt;</pre>',
      );
    expect(itemsToHtml([{ kind: "text/html", data: "<script>x</script>" }])).toBe("");
    expect(itemsToHtml([{ kind: "image/svg+xml", data: "<svg onload=x />" }])).toBe("");
    // Of a picture nothing but its size and its words: the view draws it.
    const picture = '<svg onload=x width="30" height="20"><title>A &lt;b&gt;</title><b/></svg>';
    expect(itemsToHtml([{ kind: "image/svg+xml", data: picture }])).toBe(
      '<div class="pg-item"><svg class="pg-item-svg pg-picture-place" aria-hidden="true" width="30" viewBox="0 0 30 20"></svg><span class="pg-picture-words">A &lt;b&gt;</span></div>',
    );
    expect(itemsToHtml([{ kind: "application/vnd.acme.thing+json", data: {} }])).toBe("");
    expect(
      itemsToHtml([
        {
          kind: "application/vnd.playground.graph+json",
          data: { nodes: [{ id: "a", label: "A<" }], edges: [] },
        },
      ]),
    ).toBe('<pre class="pg-item pg-item-text">A&lt;\n</pre>');
    const goals = {
      id: "g",
      kind: "application/vnd.playground.goals+json",
      data: {
        goals: [
          {
            name: "<b>succ</b>",
            hypotheses: [
              { names: ["n", "m"], type: { text: "nat", tags: [{ id: "t", from: 0, to: 3 }] } },
            ],
            conclusion: { text: "n + m = m + n<b>" },
          },
        ],
      },
    };
    expect(itemsToHtml([goals])).toBe(
      '<pre class="pg-item pg-item-text">&lt;b&gt;succ&lt;/b&gt;\nn m : nat\n====\nn + m = m + n&lt;b&gt;\n</pre>',
    );
  });

  test("an item that does not fit its kind draws nothing", () => {
    expect(
      itemsToHtml([{ kind: "application/vnd.playground.table+json", data: "no" }, 3, null]),
    ).toBe("");
  });

  test("text a run printed in pieces is one block, as if sent at once", () => {
    const print = (s: string): Item => ({
      kind: "text/x-ansi",
      data: { stream: "stdout", text: s },
    });
    const pieces = ["a\u001b[3", "1mb", "\u001b[0m<c>\n"];
    const whole = [print(pieces.join(""))];
    expect(itemsToHtml(pieces.map(print))).toBe(itemsToHtml(whole));
    expect(itemsToMarkdown(pieces.map(print))).toBe(itemsToMarkdown(whole));
  });

  test("a deep tree is its first levels and a line that says so, in a trace's step too", () => {
    const tree = (levels: number): Item => {
      let node: { label: string; children?: unknown[] } = { label: `level ${levels}` };
      for (let i = levels - 1; i > 0; i--) node = { label: `level ${i}`, children: [node] };
      return { kind: "application/vnd.playground.tree+json", data: node };
    };
    const note = "Showing the first 128 levels of the tree.</p>";
    const step = (item: Item): Item => ({
      kind: "application/vnd.playground.trace+json",
      data: { steps: [{ items: [item] }] },
    });
    for (const wrap of [(item: Item) => item, step]) {
      const whole = itemsToHtml([wrap(tree(128))]);
      expect(whole).toContain('<bdi class="pg-tree-leaf">level 128</bdi></li>');
      expect(whole).not.toContain(note);
      const cut = itemsToHtml([wrap(tree(3000))]);
      expect(cut).toContain('<bdi class="pg-tree-leaf">level 128</bdi> …</li>');
      expect(cut).not.toContain("level 129");
      expect(cut).toContain(note);
    }
    // What is copied and kept as text is the whole.
    expect(itemsToText([tree(3000)])).toContain("level 3000");
  });

  test("whatever the text, no tag of it survives", async () => {
    await fc.assert(
      fc.property(fc.string(), (s) => {
        const html = itemsToHtml([
          text(s),
          { kind: "text/x-ansi", data: { stream: "stdout", text: s } },
          {
            kind: "application/vnd.playground.verdicts+json",
            data: [{ name: s, ok: false, message: s }],
          },
          { kind: "application/vnd.playground.tree+json", data: { label: s, kind: s } },
        ]);
        // Only the tags of the fixed set: a `<` of the data is always an entity.
        const tags = [...html.matchAll(/<\/?([a-z0-9]+)/g)].map((m) => m[1]);
        expect(
          tags.every((t) =>
            ["pre", "span", "bdi", "ul", "li", "details", "summary"].includes(t as string),
          ),
        ).toBe(true);
        // Each opening tag is a name and quoted attributes; none of their names is a handler or a
        // style. Text that reads like one (` oN=`) is text: only a tag's own attributes count.
        const opening = [...html.matchAll(/<[a-z0-9]+((?:\s+[a-z-]+(?:="[^"]*")?)*)\s*>/g)];
        expect(opening.length).toBe([...html.matchAll(/<[a-z]/g)].length);
        const names = opening.flatMap((m) =>
          [...(m[1] ?? "").matchAll(/\s+([a-z-]+)(?:="[^"]*")?/g)].map((a) => a[1] as string),
        );
        expect(names.filter((n) => /^(?:on|style$)/.test(n))).toEqual([]);
      }),
    );
  });
});

describe("codeHtml", () => {
  const tokens: CodeToken[] = [
    { from: 0, to: 6, classes: "pg-t-keyword" },
    { from: 12, to: 14, classes: "pg-t-number" },
  ];
  const code = "import math\nr = 2\n";

  test("without marks it is the tokens and the text", () => {
    expect(codeHtml("a < b\nc", { tokens: [{ from: 0, to: 1, classes: "k" }] })).toBe(
      '<span class="k">a</span> &lt; b\nc',
    );
  });

  test("each character that turns the letters after it stands alone, with its number, whatever token it is in (D242)", () => {
    const turned = 'x "user\u202e \u2066// check\u2069"\n';
    const html = codeHtml(turned, { tokens: [{ from: 2, to: turned.length - 1, classes: "s" }] });
    const mark = (name: string, c: string) =>
      `<bdi class="pg-turn" dir="ltr" data-pg-turn="${name}">${c}</bdi>`;
    expect(html).toBe(
      `x <span class="s">"user${mark("U+202E", "\u202e")} ${mark("U+2066", "\u2066")}// check${mark("U+2069", "\u2069")}"</span>\n`,
    );
    // The text is the code, and the marks of a letter's own direction are no such characters.
    expect(html.replace(/<[^>]*>/g, "")).toBe(turned);
    expect(codeHtml("a\u200e\u200f\u061cb")).toBe("a\u200e\u200f\u061cb");
    for (const c of "\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")
      expect(codeHtml(c)).toContain("data-pg-turn");
  });

  test("a hidden line is wrapped outermost in pg-line-cut, its line feed inside (D96)", () => {
    const marks = resolveMarkers(code, [{ lines: [2, 2] }]);
    expect(codeHtml(code, { lines: marks.lines, hidden: [2] })).toBe(
      'import math\n<span class="pg-line-cut"><mark class="pg-line-mark">r = 2\n</mark></span>',
    );
  });

  test("a marked line wraps its text and its line feed", () => {
    const marks = resolveMarkers(code, [
      { lines: [2, 2], label: 'A"' },
      { lines: [1, 1], type: "del" },
    ]);
    const html = codeHtml(code, { tokens, lines: marks.lines });
    expect(html).toBe(
      '<del class="pg-line-del"><span class="pg-t-keyword">import</span> math\n</del>' +
        '<mark class="pg-line-mark"><span class="pg-t-number">r </span>= 2<span data-pg-label="A&quot;"></span>\n</mark>',
    );
    expect(shown(html)).toBe(code);
  });

  test("a word mark cuts through a token and stays one mark", () => {
    const marks = resolveMarkers(code, [{ text: "port m" }]);
    const html = codeHtml(code, { tokens, words: marks.words });
    expect(html).toBe(
      '<span class="pg-t-keyword">im</span><mark class="pg-word-mark"><span class="pg-t-keyword">port</span> m</mark>ath\n<span class="pg-t-number">r </span>= 2\n',
    );
  });

  test("overlapping word marks keep the first", () => {
    const marks = resolveMarkers("abcdef", [
      { text: "bcd" },
      { text: "cde", type: "ins" },
      { text: "ef" },
    ]);
    expect(codeHtml("abcdef", { words: marks.words })).toBe(
      'a<mark class="pg-word-mark">bcd</mark><mark class="pg-word-mark">ef</mark>',
    );
  });

  test("the text of the HTML is the code, whatever the marks", async () => {
    await fc.assert(
      fc.property(
        fc.string({ maxLength: 120 }),
        fc.string({ minLength: 1, maxLength: 3 }),
        fc.integer({ min: 1, max: 6 }),
        (s, word, line) => {
          const marks = resolveMarkers(s, [
            { lines: [line, line + 1] },
            { text: word },
            { text: word.slice(0, 1), type: "del" },
          ]);
          expect(shown(codeHtml(s, { lines: marks.lines, words: marks.words }))).toBe(s);
        },
      ),
      { numRuns: 300 },
    );
  });
});
