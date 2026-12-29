/** A page's playgrounds as the build reads them: as the element does in the browser (docs/plan.md D176). */
import { describe, expect, it } from "vitest";
import { composeDocument } from "../data/prefix.ts";
import { renderStatic } from "../static/index.ts";
import { chainsOf, playgroundsOf } from "./page.ts";

const read = (html: string) => playgroundsOf(html).map(({ id, parts }) => [id, parts.code]);

describe("the playgrounds of a page", () => {
  it.each([
    [
      "its text, dedented",
      "<paidia-playground language=x>\r\n  a\r\n    b\r\n</paidia-playground>",
      "a\n  b",
    ],
    [
      "its own <pre>, exact but for one last line break",
      '<paidia-playground><pre><code class="hl language-x">\n  <b>a</b> &lt; b&#33;\n\n</code></pre> not this</paidia-playground>',
      "\n  a < b!\n",
    ],
    [
      "its own <pre>, whose class names the language",
      '<paidia-playground><!-- c --><pre class="lang-x">\n  a\n</pre></paidia-playground>',
      "  a",
    ],
    [
      "a template, before its text",
      '<paidia-playground language="x"><template data-code>\n  a &amp; b\n</template>c</paidia-playground>',
      "a & b",
    ],
    [
      "what a diff ends in",
      '<paidia-playground language="x" diff>-a\n+b\n c</paidia-playground>',
      "b\nc",
    ],
    [
      "its text without what fills a slot, a comment says or a template holds",
      `<paidia-playground title="a > b" language='x'><template data-setup>s</template><!-- no code --><i slot="run-icon">R</i>use <b>w<!--[--></b></paidia-playground>`,
      "use w",
    ],
    [
      "a reference outside Unicode as U+FFFD",
      "<paidia-playground language=x>a&#99999999;&#xD800;&#0;</paidia-playground>",
      "a\ufffd\ufffd\ufffd",
    ],
  ])("have the code and the language the element has: %s", (_, html, code) => {
    const [playground] = playgroundsOf(html);
    expect(playground).toMatchObject({ language: "x", parts: { code } });
  });

  it.each(["a\n  b", "  a\n  b", "\na\n", "\n\n  a < b && c\n\n", ""])(
    "give back the code the static view was written from: %j",
    (code) => {
      const html = renderStatic({ language: "x", code });
      expect(read(html)).toEqual([[undefined, code]]);
    },
  );

  it("is the reader's code beside a prelude the page shows", () => {
    const parts = { prelude: "given", after: "check" };
    for (const shown of [[], ["prelude", "after"]] as const)
      expect(read(renderStatic({ language: "x", code: "a", parts, shown }))).toEqual([
        [undefined, "a"],
      ]);
  });

  it.each([
    ["untested", { untested: true, fails: false, states: false }],
    ["fails states", { untested: false, fails: true, states: true }],
    ["  states\n untested ", { untested: true, fails: false, states: true }],
  ])("take the words of data-build as a list: %j", (word, build) => {
    const [playground] = playgroundsOf(
      `<paidia-playground language="x" data-build="${word}">a</paidia-playground>`,
    );
    expect(playground?.build).toMatchObject(build);
    expect(playground?.build.unknown).toBeUndefined();
  });

  it("report the first word of data-build that is none of them", () => {
    const [playground] = playgroundsOf(
      '<paidia-playground language="x" data-build="states skip fails">a</paidia-playground>',
    );
    expect(playground?.build).toMatchObject({ states: true, fails: true, unknown: "skip" });
  });

  it.each([
    ["characters by name", "<pre><code>a &hellip; &frac12</code></pre>", "a \u2026 \u00bd"],
    ["the end a browser gives a tag that is left open", "<ul><li>a<li>b</ul>", "ab"],
  ])("have the text a browser shows: %s", (_, inner, code) => {
    expect(read(`<paidia-playground language="x">${inner}</paidia-playground>`)).toEqual([
      [undefined, code],
    ]);
  });

  it("stand in the order of their tags, also where a browser moves one out of a table", () => {
    const one = (id: string) =>
      `<paidia-playground id="${id}" language="x">${id}</paidia-playground>`;
    const html = `<table><tr><td>${one("a")}</td></tr>${one("b")}</table>`;
    const places = playgroundsOf(html).map(({ from, to }) => html.slice(from, to));
    expect(places).toEqual(["a", "b"]);
  });

  it("are the elements of the page: none in a comment, a script or another playground", () => {
    const one = (id: string) =>
      `<paidia-playground id="${id}" language="x">${id}</paidia-playground>`;
    const html = `<!-- ${one("no")} --><script>"${one("no")}"</script><noscript>${one("no")}</noscript>
      <p>1 < 2<br>${one("a")}</p><!----><svg><path d="M0"/></svg>${one("b")}
      <paidia-playground id="c" language="x">${one("d")}</paidia-playground>`;
    expect(read(html)).toEqual([
      ["a", "a"],
      ["b", "b"],
      ["c", "d"],
    ]);
    const [, b] = playgroundsOf(html);
    expect(html.slice(b?.from, b?.to)).toBe("b");
  });

  it("have what is beside the code: hidden parts, input, and with notes the files and the text after it", () => {
    const beside = `
      <template data-setup>\n  s &amp; t\n</template><template data-prelude>p</template>
      <template data-tests>\n  t\n</template><template data-stdin>\n  1\n  2\n</template>
      <template data-args>{ "run": { "seed": 7 } }</template><template data-after>  tail\n</template><template data-file="lib.x">  lib\n</template>x`;
    const parts = {
      setup: "s & t",
      prelude: "p",
      code: "x",
      tests: "t",
      stdin: "1\n2",
      argv: ["-v", "a b"],
      args: { run: { seed: 7 } },
    };
    const [plain, noted, off] = playgroundsOf(
      `<paidia-playground language="x" argv="-v 'a b'">${beside}</paidia-playground>
       <paidia-playground language="x" argv="-v 'a b'" notes>${beside}</paidia-playground>
       <paidia-playground language="x" argv="-v 'a b'" notes="false">${beside}</paidia-playground>`,
    );
    expect(plain?.parts).toEqual(parts);
    // A flag that says `false` is off, as the element reads it: the build checks what the reader runs.
    expect(off?.parts).toEqual(parts);
    expect(noted?.parts).toEqual({
      ...parts,
      after: "  tail\n",
      files: [{ name: "lib.x", text: "  lib\n" }],
    });
    expect(composeDocument(parts, { document: { terminator: ";;" } })).toMatchObject({
      text: "s & t\n;;\np\n;;\nx",
      firstLine: 4,
    });
  });

  it("build on the code of what depends-on names in the same tree, or say why they cannot run", () => {
    const cell = (attributes: string, code = "x") =>
      `<paidia-playground ${attributes}>${code}</paidia-playground>`;
    const page = playgroundsOf(
      [
        cell('id="a" language="x" notes', "a<template data-after>not theirs</template>"),
        cell('id="b" language="x" depends-on="a"', "b"),
        cell('language="x" depends-on="b a"'),
        cell('language="x" depends-on="nope"'),
        cell('id="none"'),
        cell('language="x" depends-on="none"'),
        // Its ids are its own.
        `<template>${cell('language="x" depends-on="a"')}</template>`,
      ].join("\n"),
    );
    const chainOf = chainsOf(page);
    expect(
      page.map((p) => {
        const chain = chainOf(p);
        return [p.name, "failure" in chain ? chain.failure : chain.uses.map((u) => u.parts)];
      }),
    ).toEqual([
      ['playground "a"', []],
      ['playground "b"', [{ code: "a" }]],
      ["playground #3", [{ code: "a" }, { code: "b" }]],
      ["playground #4", 'this playground depends on "nope", which is not a cell here'],
      ['playground "none"', "it names no language"],
      [
        "playground #6",
        'it builds on playground "none", which cannot be read: it names no language',
      ],
      ["playground #7", 'this playground depends on "a", which is not a cell here'],
    ]);
  });

  it("know what makes a file beside the code: a program, or an output of one that runs first (D262)", () => {
    const cell = (id: string, files = "") =>
      `<paidia-playground id="${id}" language="x" notes>${id}${files}</paidia-playground>`;
    const file = (from: string, output = "") =>
      `<template data-file="${from}.x" data-from="${from}"${output && ` data-output="${output}"`}>own</template>`;
    const page = playgroundsOf(
      [
        // Two may read each other's programs, as nothing has to run for them.
        cell("a", file("b") + file("c", "run")),
        cell("b", file("a")),
        cell("c", file("d", "run")),
        cell("d", file("c", "run")),
        cell("e", file("nope")),
      ].join(""),
    );
    expect(page[0]?.parts.files).toEqual([
      { name: "b.x", text: "own", from: "b" },
      { name: "c.x", text: "own", from: "c", output: "run" },
    ]);
    const cycle = 'cells depend on each other: "c" -> "d" -> "c"';
    expect(
      page.map(chainsOf(page)).map((chain) => ("failure" in chain ? chain.failure : chain.makers)),
    ).toEqual([
      cycle,
      new Map([["a.x", page[0]]]),
      cycle,
      'cells depend on each other: "d" -> "c" -> "d"',
      'the file "nope.x" is made by "nope", and no playground of the page has this id',
    ]);
  });

  it("writes out what a terminal obeys in an id that no playground has, and in those of a cycle (D243)", () => {
    const page = playgroundsOf(
      ['id="a" depends-on="q\u001b[2J"', 'id="b\u202e" depends-on="b\u202e"']
        .map((attributes) => `<paidia-playground language="x" ${attributes}>x</paidia-playground>`)
        .join(""),
    );
    expect(page.map(chainsOf(page))).toEqual([
      { failure: '"a" depends on "q\\u001b[2J", which is not a cell here' },
      { failure: 'cells depend on each other: "b\\u202e" -> "b\\u202e"' },
    ]);
  });
});
