import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluate } from "@mdx-js/mdx";
import MarkdownIt from "markdown-it";
import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { evaluate as satteriEvaluate } from "satteri";
import { unified } from "unified";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { FENCE_DEFAULTS } from "../data/defaults.ts";
import { escapeAttribute, escapeText } from "../data/items-html.ts";
import { satteriPlaygrounds } from "../astro/satteri.ts";
import { type ElementNode, isElement, parsePiece } from "../build/html.ts";
import { Fences, fencesFor } from "./fences.ts";
import { playgroundsPlugin } from "./markdown-it.ts";
import type { MarkdownOptions } from "./fences.ts";
import { rehypePlaygrounds } from "./rehype.ts";
import { remarkPlaygrounds } from "./remark.ts";

/** A playgrounds directory with the echo language. */
async function playgroundsDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pg-markdown-"));
  await mkdir(join(dir, "packages", "echo.abc"), { recursive: true });
  await writeFile(
    join(dir, "index.json"),
    JSON.stringify({ packages: [{ id: "echo", aliases: ["ech"], path: "packages/echo.abc/" }] }),
  );
  await writeFile(
    join(dir, "packages", "echo.abc", "manifest.json"),
    JSON.stringify({
      grammar: { path: "g.json" },
      editor: { comments: { line: "//" } },
      outputs: [
        {
          ...{ id: "run", title: "Output", triggers: ["run"], kinds: ["text/plain"] },
          options: [{ id: "mode", title: "Mode", values: [{ id: "upper", title: "Upper case" }] }],
        },
        { id: "loud", title: "A < B", triggers: ["run"], kinds: ["text/plain"] },
      ],
    }),
  );
  await writeFile(
    join(dir, "packages", "echo.abc", "g.json"),
    // No `name`: TextMate leaves it optional.
    JSON.stringify({
      scopeName: "source.echo",
      patterns: [{ match: "\\becho\\b", name: "keyword.control.echo" }],
    }),
  );
  return dir;
}

/**
 * One page: a part fence, marks, an exercise with two hints (one with Markdown and a fence in it) and
 * a solution, and help that no playground takes: after the last one, and of a language not known.
 */
const FIXTURE = [
  "# Title",
  "",
  "```echo setup",
  "echo <setup>",
  "```",
  "",
  '```echo playground id=first title="A & B" {2} ins={1} "world" /\\d+/ src=http://evil scope=x',
  'echo "hello world"',
  "echo 42",
  "```",
  "",
  "````ech hint",
  "Read *line* `two`:",
  "",
  "```",
  "  echo <b>",
  "```",
  "````",
  "",
  "```echo solution",
  "echo <solved>",
  "```",
  "",
  "```echo hint",
  "Change it.",
  "```",
  "",
  "```ech playground readonly wrap precompute depends-on=first",
  "echo two",
  "```",
  "",
  "```echo",
  "not a playground",
  "```",
  "",
  "```cobol playground",
  "unknown",
  "```",
  "",
  "```cobol solution",
  "answer in cobol",
  "```",
  "",
  "```echo solution",
  "answer too late",
  "```",
  "",
].join("\n");

/** Each playground element and the script, as the page holds them. */
const elements = (html: string) =>
  [
    ...html.matchAll(
      /(?:<script[^>]*><\/script>\n?)?<paidia-playground[\s\S]*?<\/paidia-playground>/g,
    ),
  ].map((m) => m[0].trim());

type Given = Pick<MarkdownOptions, "dir" | "base" | "script" | "tabGroups">;

async function viaRemark(options: Given, markdown = FIXTURE) {
  const out = await unified()
    .use(remarkParse)
    .use(remarkPlaygrounds, options)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .process(markdown);
  return String(out);
}
async function viaRehype(options: Given, markdown = FIXTURE) {
  const out = await unified()
    .use(remarkParse)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypePlaygrounds, options)
    .use(rehypeStringify, { allowDangerousHtml: true })
    .process(markdown);
  return String(out);
}
function viaMarkdownIt(options: Given, markdown = FIXTURE) {
  const md = new MarkdownIt({ html: true });
  md.use(playgroundsPlugin as never, options);
  return md.render(markdown);
}
const three = async (options: Given, markdown?: string) =>
  [
    await viaRemark(options, markdown),
    await viaRehype(options, markdown),
    viaMarkdownIt(options, markdown),
  ] as const;

/** What was said since the last time; Shiki has a word of its own for ten directories in one process. */
const ours = (warn: { mock: { calls: unknown[][] } }) =>
  warn.mock.calls
    .splice(0)
    .map(([message]) => String(message))
    .filter((message) => message.startsWith("paidia:"));

describe("the text after the code, from a fence (D197)", () => {
  /** Two playground fences, each after an `after` fence; the first has the word `shown`. */
  const convert = async (shown: boolean) => {
    const dir = await playgroundsDir();
    const fences = new Fences({ dir, base: "/paidia/" });
    const document = fences.document();
    const html = [
      document.convert({
        lang: "echo",
        meta: `after${shown ? " shown" : ""}`,
        value: "echo SECRET",
      }),
      document.convert({ lang: "echo", meta: "playground", value: "echo mine" }),
    ] as const;
    document.end();
    return html;
  };

  test("a fence `after` with no `shown` is left out with a warning, and no template holds its text", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const [gone, html] = await convert(false);
    expect(gone).toBe("");
    expect(html).not.toContain("SECRET");
    expect(html).not.toContain("data-after");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"after" is left out'));
  });

  test("with `shown` the text is on the page and flagged, so that what a run reads is what the reader sees", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const [gone, html] = await convert(true);
    expect(gone).toBe("");
    expect(html).toContain("<template data-after data-shown>echo SECRET</template>");
    expect(html).toContain('<pre class="pg-static pg-fixed" data-part="after">');
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("the three pipelines", () => {
  test("a package with no outputs has no tabs, so its static view keeps no place for them (D190)", async () => {
    const dir = await playgroundsDir();
    await writeFile(
      join(dir, "packages", "echo.abc", "manifest.json"),
      JSON.stringify({ grammar: { path: "g.json" }, outputs: [] }),
    );
    const fences = new Fences({ dir, base: "/paidia/", defaults: { tabs: "run" } });
    const block = { lang: "echo", meta: "playground", value: "x" };
    expect(fences.document().convert(block)).toContain(' tabs="none"');
    expect(fences.component({ language: "echo", code: "x" })).toContain(' tabs="none"');
  });

  test("the same exercise gives the same HTML as fences and as the Astro component", async () => {
    const fences = new Fences({
      dir: await playgroundsDir(),
      base: "/paidia/",
      allow: ["toolbar"],
    });
    const document = fences.document({ script: false });
    const written = [
      ["prelude shown", "echo p"],
      ["setup", "echo <s>"],
      ["tests", "echo t"],
      ["stdin", "in"],
      ["hint", "One."],
      ["hint", "Two."],
      ["solution", "echo done"],
      ["after shown", "echo a"],
      ["expected", "x"],
      ['playground id=ex title="T" toolbar="run check" inputs {1} "x" wrap fails', "echo x"],
    ].map(([meta, value]) => document.convert({ lang: "ech", meta, value }));
    const props = {
      language: "ech",
      code: "echo x",
      prelude: "echo p",
      setup: "echo <s>",
      tests: "echo t",
      stdin: "in",
      hints: ["One.", "Two."],
      solution: "echo done",
      afterCode: "echo a",
      shown: ["prelude", "after"],
      expected: "x",
      id: "ex",
      title: "T",
      toolbar: "run check",
      inputs: "",
      markers: '{1} "x"',
      wrap: true,
      fails: true,
      states: false,
      label: undefined,
    };
    expect(fences.component(props)).toBe(written.at(-1));
    // A site's own page may set these two; no fence does.
    expect(fences.component({ ...props, share: true, storage: "local" })).toBe(
      written.at(-1)?.replace(" data-pg-name", ' share storage="local" data-pg-name'),
    );
  });

  test("`load` is one of the site's `defaults`, and `click` brings a Run (D230)", async () => {
    const dir = await playgroundsDir();
    const code = { language: "echo", code: "x" };
    const site = new Fences({ dir, base: "/", defaults: { load: "click" }, words: { run: "Los" } });
    const run = '<button type="button" class="pg-static-run" data-pg-act="run">Los</button>';
    expect(site.component(code)).toContain(` load="click" data-pg-name="echo">${run}`);
    const wrong = { load: "later" as "idle" };
    expect(() => new Fences({ dir, base: "/", defaults: wrong })).toThrow("defaults: load");
  });

  test("the Astro component refuses a prop it does not know and a value it would drop", async () => {
    const fences = new Fences({ dir: await playgroundsDir(), base: "/paidia/" });
    const code = { language: "echo", code: "x" };
    // Astro gives a component these itself, the second on a page with a scoped `<style>`.
    expect(fences.component({ ...code, slot: "left", "data-astro-cid-x7": true })).toBe(
      fences.component(code),
    );
    for (const [props, why] of [
      [{ language: "cobol" }, "have no such language"],
      [{ code: undefined }, "code is a text"],
      [{ remote: "" }, 'remote "" must be a text'],
      [{ base: "https://a.example/" }, '"base" is no prop of it'],
      [{ class: "x" }, '"class" is no prop of it'],
      [{ id: "1a" }, 'id "1a" must be a text that fits /^[A-Za-z]'],
      [{ editor: "big" }, 'editor "big" must be "none", "plain", "basic" or "full"'],
      [{ readonly: "true" }, "readonly is true or false"],
      [{ hints: "one" }, "hints is a list of texts"],
      [{ tests: ["a"] }, "tests is a text"],
      [{ storage: "cookies" }, 'storage "cookies" must be "none", "local"'],
      [{ load: "never" }, 'load "never" must be "visible", "idle"'],
      [{ unstyled: "" }, "unstyled is true or false"],
      [{ "run-timeout": "5000" }, 'run-timeout "5000" must be a number of milliseconds above 0'],
      [{ variant: "fast" }, 'variant "fast" must be "auto", "single", "threads"'],
      [{ args: '{"run":{}}' }, "args is an object by the outputs' ids"],
      [{ args: { check: {} } }, 'args: the package echo has no output "check"'],
      [{ args: { run: { mode: "loud" } } }, "args: "],
      [{ files: { a: "x" } }, "files is a list of { name, text }"],
      [{ files: [{ name: "../a", text: "x" }] }, "each name a relative path"],
      [{ files: [{ name: "a", output: "run" }] }, "files is a list of"],
      [{ files: ["a", "./a"].map((name) => ({ name, text: "x" })) }, "files: "],
      [{ markers: "/a+/" }, 'markers: "/a+/" is no mark'],
      [{ markers: "readonly2" }, 'markers: "readonly2" is no mark'],
      [{ afterCode: "x" }, 'afterCode needs shown={["after"]}'],
    ] as const)
      expect(() => fences.component({ ...code, ...props }), why).toThrow(
        expect.objectContaining({ name: "TypeError", message: expect.stringContaining(why) }),
      );
  });

  test("the Astro component's props are the site's own words: each takes what its attribute takes (D228)", async () => {
    const dir = await playgroundsDir();
    const fences = new Fences({ dir, base: "/paidia/", defaults: { inputs: true, tabs: "all" } });
    const element = (props: object) =>
      /<paidia-playground[^>]*>/.exec(
        fences.component({ language: "echo", code: "x", ...props }),
      )?.[0];
    // Not held to what content may write: an output's part.
    expect(element({ tabs: "run.figures" })).toContain(' tabs="run.figures"');
    expect(element({ tabs: "run.figures" })).not.toContain('tabs="all"');
    expect(element({ toolbar: "default -reset" })).toContain(' toolbar="default -reset"');
    // A list is the attribute's text: its words one space apart.
    expect(element({ disable: "hover  line-numbers" })).toContain(' disable="hover line-numbers"');
    const coloured = (props: object) =>
      fences.component({ language: "echo", code: "echo x", ...props }).includes("pg-t-keyword");
    expect([coloured({}), coloured({ disable: "syntax-highlighting" })]).toEqual([true, false]);
    // A list is written as the attribute's text, and a text as given.
    expect(element({ "depends-on": " a  b ", label: "A  b" })).toContain(
      ' depends-on="a b" label="A  b"',
    );
    // A flag too: `<Playground inputs />` is every field.
    expect(element({ inputs: true })).toContain(' inputs=""');
    for (const none of [false, "false"]) expect(element({ inputs: none })).not.toContain(" inputs");
    // What no fence may say (D264): the attributes that are the site's alone, and the outputs' settings.
    expect(
      element({
        remote: "lab",
        variant: "0 1",
        "run-timeout": 5000,
        load: "click",
        unstyled: true,
      }),
    ).toMatch(/ remote="lab" variant="0 1" run-timeout="5000" load="click" unstyled/);
    const args = { run: { mode: "upper", depth: 3 } };
    expect(fences.component({ language: "echo", code: "x", args })).toContain(
      `<template data-args>${JSON.stringify(args)}</template>`,
    );
    const files = [
      { name: "a.h", text: "<b>" },
      { name: "b.csv", from: "q", output: "run" },
    ];
    expect(fences.component({ language: "echo", code: "x", files })).toMatch(
      / notes(?: [^>]*)?>.*<template data-file="a\.h">&lt;b&gt;<\/template><template data-file="b\.csv" data-from="q" data-output="run"><\/template>/s,
    );
    expect(() => element({ tabs: "run figures!" })).toThrow(
      'tabs "run figures!" must be a text of the words that the attribute `tabs` takes, not "figures!"',
    );
    expect(() => element({ label: 1 })).toThrow("label 1 must be a text");
  });

  test("each says which part fences no playground takes, with the document's path (D190)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const options = { dir: await playgroundsDir(), base: "/paidia/" };
    const said = () => ours(warn);
    for (const via of [viaRemark, viaRehype, viaMarkdownIt]) {
      await via(options);
      expect(said()).toEqual([
        expect.stringMatching(/^paidia: "\/\\\\d\+\/" sets nothing: .*: ```/),
        expect.stringMatching(/^paidia: "src" is no option of a fence: ```/),
        expect.stringMatching(/^paidia: "scope" is no option of a fence: ```/),
        'paidia: the playgrounds have no language "cobol", so this fence stays a code block: ```cobol playground',
        'paidia: the playgrounds have no language "cobol", so this fence is left out: ```cobol solution',
        "paidia: no echo playground comes after these fences, which are left out: solution",
      ]);
    }
    const tree = { type: "root", children: [{ type: "code", lang: "echo", meta: "setup" }] };
    remarkPlaygrounds(options)(tree, { path: "/site/a.md" });
    expect(said()).toEqual([expect.stringMatching(/^paidia: \/site\/a\.md: no echo playground/)]);
    const md = new MarkdownIt();
    md.use(playgroundsPlugin as never, options);
    md.render("```echo tests\nx\n```", { path: "/site/b.md" });
    expect(said()).toEqual([expect.stringMatching(/^paidia: \/site\/b\.md: .*: tests$/)]);
    const visitor = satteriPlaygrounds(options)();
    const context = {
      fileURL: new URL("file:///site/c.md"),
      parent: () => undefined,
      indexOf: () => undefined,
      replaceNode() {},
    };
    visitor.code({ lang: "cobol", meta: "hint", value: "x" }, context);
    visitor.after(undefined, context);
    expect(said()).toEqual([expect.stringMatching(/^paidia: \/site\/c\.md: .*"cobol"/)]);
  });

  test("each mistake in a fence is said once with its file, fails the build where the site asks, or is not said", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const options = { dir: await playgroundsDir(), base: "/paidia/" };
    /** What is said of these fences, as they follow each other in one document. */
    const said = (metas: string[], more: Partial<MarkdownOptions> = {}, lang = "echo") => {
      const document = fencesFor({ ...options, ...more }).document();
      for (const meta of metas) document.convert({ lang, meta, value: "x\ny" });
      document.end("a.md");
      return ours(warn);
    };
    // Nothing guesses at a fence that is no playground's, and what a fence may say is no mistake.
    expect(said(["playgruond id=1", "ins={2} title=x"])).toEqual([]);
    const right = 'playground id=one title="T" editor=plain inputs="stdin argv" {1} "x" fails wrap';
    expect(said(["prelude shown", "hint", right, "playground inputs"])).toEqual([]);
    for (const [meta, why] of [
      ["playground reodonly", '"reodonly" is no word of a fence'],
      ["setup shwon", '"shwon" is no word of a fence'],
      ["playground showLineNumbers=true", '"showLineNumbers" is no option of a fence'],
      ["playground remote=x", '"remote" is no option of a fence'],
      ["playground id=1a", '"id" does not take "1a"'],
      ["playground editor=big", '"editor" does not take "big"'],
      ['playground inputs="stdin args"', '"inputs" does not take "args"'],
      ["playground start=run", '"start" is not among the options the site allows'],
      ["playground notes", '"notes" is not among the options the site allows'],
      ["playground shown", '"shown" is a word of the part fences `prelude` and `after`'],
      ["playground tab", '"tab" joins no group: the site\'s options have no `tabGroups`'],
      ["setup hint", '"hint" sets nothing'],
      ["setup readonly", '"readonly" says nothing on a part fence'],
      ["tests {1}", "the mark {1} says nothing on a part fence"],
      ["playground tests", '"tests" says nothing beside `playground`'],
      ["playground /a+/", '"/a+/" sets nothing'],
      ["playground {0,1}", '"{0,1}" sets nothing'],
      ["playground id=a id=b", '"id=a" sets nothing'],
      ['playground "open', '"\\"open" sets nothing'],
      ["playground {1-2} {3}", "the mark {3} marks nothing in the code"],
      ["playground 'z'", 'the mark "z" marks nothing in the code'],
    ] as const) {
      const [first, ...rest] = said([
        meta,
        ...(meta.startsWith("playground") ? [] : ["playground"]),
      ]);
      expect(first, meta).toMatch(/^paidia: a\.md: /);
      expect(first).toContain(why);
      expect(first).toContain(`: \`\`\`echo ${meta}`);
      expect(rest, meta).toEqual([]);
    }
    // A diff fence's marks count in the text after the change, and a mark is no word of another tool.
    const diff = fencesFor({ ...options, otherWords: ['"old"'] }).document();
    const meta = 'playground diff "old" "new" {2}';
    diff.convert({ lang: "echo", meta, value: " kept\n-old\n+new" });
    expect(diff.mistakes()).toEqual([
      `the mark "old" marks nothing in the code: \`\`\`echo ${meta}`,
    ]);
    // No control character of a fence reaches the terminal.
    expect(said(["playground re\u009bd"], {}, "ech\u009bo")).toEqual([
      'paidia: a.md: the playgrounds have no language "ech\\u009bo", so this fence stays a code block: ```ech\\u009bo playground re\\u009bd',
    ]);
    expect(said(["playground id=a", "playground id=a"])).toEqual([
      expect.stringContaining('"id" is "a" for an earlier playground too'),
    ]);
    // One wrong letter in a language: a part stays on the page as well, and is said as well.
    for (const word of ["playground", "tests", "after shown"])
      expect(said([word], {}, "ehco")).toEqual([
        `paidia: a.md: the playgrounds have no language "ehco", so this fence stays a code block: \`\`\`ehco ${word}`,
      ]);
    expect(said(["setup"], { otherWords: ["setup"] }, "sh")).toEqual([]);
    const others = ["playground showLineNumbers frame=none frame=b /x/"];
    expect(said(others)).toHaveLength(4);
    expect(said(others, { otherWords: ["showLineNumbers", "frame", "/x/"] })).toEqual([]);
    expect(said(others, { mistakes: "off" })).toEqual([]);
    expect(said(["playground"], { mistakes: "error" })).toEqual([]);
    expect(() => said(others, { mistakes: "error" })).toThrow(/a\.md: "showLine.*\n.*"frame"/);
    expect(() => said(["playground"], { mistakes: "error" }, "cobol")).toThrow(
      /no language "cobol"/,
    );
    expect(() => said([], { mistakes: "loud" as never })).toThrow(TypeError);
  });

  test("write the same HTML for one Markdown file", async () => {
    const options = { dir: await playgroundsDir(), base: "/paidia/" };
    const [a, b, c] = await three(options);
    const first = elements(a);
    expect(first).toHaveLength(2);
    expect(elements(b)).toEqual(first);
    expect(elements(c)).toEqual(first);
    // What is not a playground stays a code block, in each.
    for (const html of [a, b, c]) {
      expect(html).toContain("not a playground");
      expect(html).toContain("unknown");
      expect(html).not.toContain("echo &lt;setup&gt;</code></pre>");
      // Help no playground takes is nowhere; what one takes is in its templates and nowhere else.
      expect(html).not.toContain("answer");
      expect(html.replace(/<template.*?<\/template>/gs, "")).not.toMatch(/solved|Change it|Read/);
    }
  });

  test("the element has the fence's allowed attributes, marks and parts, and nothing else", async () => {
    const options = { dir: await playgroundsDir(), base: "/paidia" };
    const [one, two] = elements(await viaRemark(options));
    expect(one).toContain('<script type="module" src="/paidia/element/define.js"></script>');
    expect(one).toContain(
      '<paidia-playground language="echo" base="/paidia/" id="first" title="A &amp; B" markers="{2} ins={1} &quot;world&quot;" data-pg-name="echo">',
    );
    // Lines are marked, a word is marked, and the regex is not read.
    expect(one).toContain('<mark class="pg-line-mark">');
    expect(one).toContain('<ins class="pg-line-ins">');
    expect(one).toContain('<mark class="pg-word-mark">world</mark>');
    expect(one).not.toContain("\\d+");
    expect(one).not.toMatch(/src="http|scope=|evil|style=/);
    expect(one).toContain("<template data-setup>echo &lt;setup&gt;</template>");
    // The tabs by their titles, for which the sheet keeps room (D80).
    expect(one).toContain(
      '<div class="pg-tabs-room"><span class="pg-room" data-pg-room="Output"></span><span class="pg-room" data-pg-room="A &lt; B"></span></div></paidia-playground>',
    );
    // The second: no script, its own flags, no setup.
    expect(two).not.toContain("<script");
    expect(two).toContain(
      '<paidia-playground language="echo" base="/paidia/" depends-on="first" readonly wrap precompute data-pg-name="echo">',
    );
    // An exercise's help (D172), each hint in order and as it was written: the playground reads its Markdown.
    expect(two?.match(/<template.*?<\/template>/gs)).toEqual([
      "<template data-hint>Read *line* `two`:\n\n```\n  echo &lt;b&gt;\n```</template>",
      "<template data-hint>Change it.</template>",
      "<template data-solution>echo &lt;solved&gt;</template>",
    ]);
  });

  test("each writes the element's script once, and none with script: false", async () => {
    const dir = await playgroundsDir();
    const tag = '<script type="module" src="/paidia/element/define.js"></script>';
    for (const via of [viaRemark, viaRehype, viaMarkdownIt]) {
      const html = await via({ dir, base: "/paidia/" });
      expect(html.split(tag)).toHaveLength(2);
      const bundled = await via({ dir, base: "/paidia/", script: false });
      expect(bundled).not.toContain("<script");
      expect(elements(bundled)).toEqual(elements(html).map((e) => e.replace(tag, "").trim()));
    }
  });

  test("rehype reads meta and attributes a generator left as data-*", async () => {
    const options = { dir: await playgroundsDir(), base: "/paidia/" };
    const out = await unified()
      .use((await import("rehype-parse")).default, { fragment: true })
      .use(rehypePlaygrounds, options)
      .use(rehypeStringify, { allowDangerousHtml: true })
      .process(
        '<pre data-pg-id="x"><code class="language-echo" data-meta="playground" data-pg-markers="{1} /a/" data-pg-src="http://evil" data-pg-scope="s">echo hi\n</code></pre>',
      );
    const [el] = elements(String(out));
    expect(el).toContain('id="x"');
    expect(el).toContain('markers="{1}"');
    expect(el).not.toMatch(/evil|scope|\/a\//);
  });
});

describe("MDX", () => {
  /** A JSX runtime whose elements are their HTML. */
  class Html {
    readonly text: string;
    constructor(text: string) {
      this.text = text;
    }
  }
  const textOf = (child: unknown): string =>
    child instanceof Html
      ? child.text
      : Array.isArray(child)
        ? child.map(textOf).join("")
        : escapeText(String(child ?? ""));
  const Fragment = Symbol("Fragment");
  const jsx = (type: unknown, { children, ...props }: Record<string, unknown>): Html => {
    if (typeof type === "function") return type({ ...props, children }) as Html;
    if (type === Fragment) return new Html(textOf(children));
    const attributes = Object.entries(props)
      .filter(([, value]) => value !== undefined)
      .map(
        ([name, value]) =>
          ` ${name === "className" ? "class" : name}="${escapeAttribute(String(value))}"`,
      );
    return new Html(`<${String(type)}${attributes.join("")}>${textOf(children)}</${String(type)}>`);
  };
  const runtime = { Fragment, jsx, jsxs: jsx };

  /** What a parser gives the page's own list of its playgrounds, whatever way the HTML is spelled. */
  const said = (html: string) => {
    const plain = (node: ElementNode["children"][number]): unknown =>
      isElement(node)
        ? [node.tag, [...node.attributes].map(([k, v]) => `${k}=${v.text}`).sort(), joined(node)]
        : node.text;
    /** The children, with neighbouring texts as one. */
    const joined = (node: ElementNode) => {
      const out: unknown[] = [];
      for (const child of node.children.map(plain))
        if (typeof child === "string" && typeof out.at(-1) === "string")
          out.push(`${out.pop() as string}${child}`);
        else out.push(child);
      return out;
    };
    return parsePiece(html)
      .children.filter(isElement)
      .filter(({ tag }) => tag === "script" || tag.startsWith("paidia-"))
      .map(plain);
  };

  test("a page has the same playgrounds in .md and in .mdx, whichever compiler reads it", async () => {
    const dir = await playgroundsDir();
    const options = { dir, base: "/paidia/", allow: ["notes" as const], tabGroups: true };
    const page = [
      "````echo hint",
      "  Look at `{a}`:",
      "",
      "```",
      "    *b* <c>",
      "```",
      "````",
      "",
      "```echo tests",
      'check("a", {b: 1})',
      "```",
      "",
      '```echo playground readonly wrap diff title="A & {B}" {2} ins={1} "world"',
      " ",
      `+  echo "wor\\ld" 'world' \`\${1 < 2}\` {x} --  `,
      "-",
      "",
      "   echo {/* <b> */} &amp;   ",
      "```",
      "",
      "```echo playground tab notes",
      "echo 1",
      "// @note: Prints **1**.",
      "```",
      "",
      "```echo playground tab",
      "echo 2",
      "```",
      "",
      "```echo",
      "not a playground",
      "```",
    ].join("\n");
    const expected = said(await viaRemark(options as Given, page));
    expect(expected).toHaveLength(3);
    // The page's own components are not put in the place of the static view's elements.
    const taken = () => new Html("<b>taken</b>");
    const components = { pre: taken, code: taken, ol: taken, li: taken, template: taken };
    const html = (module: { default?: unknown }) => textOf(jsx(module.default, { components }));
    // `@mdx-js/mdx` compiles a `.md` file too, and drops raw HTML from it.
    for (const format of ["mdx", "md"])
      for (const plugins of [
        { remarkPlugins: [[remarkPlaygrounds, options]] },
        { rehypePlugins: [[rehypePlaygrounds, options]] },
      ] as const) {
        const module = await evaluate(page, { ...runtime, ...plugins, format } as never);
        expect(said(html(module)), format).toEqual(expected);
      }
    const module = await satteriEvaluate(page, {
      ...runtime,
      mdastPlugins: [satteriPlaygrounds(options)],
    } as never);
    expect(said(html(module))).toEqual(expected);
  });

  test("a processor that reads raw HTML in Markdown as text gets the element as HTML all the same", async () => {
    const options = { dir: await playgroundsDir(), base: "/paidia/" };
    const page =
      "```echo tests\nSECRET\n```\n\n```echo solution\nSOLVED\n```\n\n```echo playground\necho 1\n```\n";
    /** What a site does whose pages strangers write, and `remark-mdx` too: no HTML in the parser. */
    function noHtml(this: { data(): { micromarkExtensions?: object[] } }) {
      const data = this.data();
      data.micromarkExtensions ??= [];
      data.micromarkExtensions.push({ disable: { null: ["htmlFlow", "htmlText"] } });
    }
    const through = async (plugin: "remark" | "rehype", html: boolean) => {
      const out = await unified()
        .use(remarkParse)
        .use(html ? [] : [noHtml])
        .use(plugin === "remark" ? [[remarkPlaygrounds, options]] : [])
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(plugin === "rehype" ? [[rehypePlaygrounds, options]] : [])
        .use(rehypeStringify, { allowDangerousHtml: true })
        .process(page);
      return String(out);
    };
    for (const plugin of ["remark", "rehype"] as const) {
      const html = await through(plugin, false);
      expect(html, plugin).toBe(await through(plugin, true));
      // The parts stay in their templates, never as text of the page (D172).
      expect(html).toContain("<template data-solution>SOLVED</template>");
    }
  });
});

describe("a diff fence", () => {
  test("is one element with its signed text, the same in the three pipelines", async () => {
    const dir = await playgroundsDir();
    const markdown = "```echo playground diff\n echo kept\n-echo old\n+echo new\n```\n";
    const [remark, rehype, markdownIt] = await three({ dir, base: "/paidia/" }, markdown);
    const [el] = elements(remark);
    expect(el).toContain(
      '<paidia-playground language="echo" base="/paidia/" diff data-pg-name="echo">',
    );
    // The `<pre>` keeps the signs; each line is drawn as what it is, the element derives the after text.
    expect(el).toMatch(/<code> <span[^>]*>echo<\/span> kept\n<del class="pg-line-del">-/);
    expect(el).toContain('<ins class="pg-line-ins">+<span class="pg-t-keyword">echo</span> new');
    expect(elements(rehype)).toEqual([el]);
    expect(elements(markdownIt)).toEqual([el]);
  });
});

describe("the words for the build (D195, D199)", () => {
  test("are written as one data-build, in the order of the list, once each", async () => {
    const dir = await playgroundsDir();
    const markdown = "```echo playground states fails states\necho a\n```\n";
    const [remark, rehype, markdownIt] = await three({ dir, base: "/" }, markdown);
    for (const page of [remark, rehype, markdownIt])
      expect(elements(page)[0]).toContain(' data-build="fails states"');
  });
});

describe("tabs (D196)", () => {
  const fence = (meta: string, code: string, language = "echo") =>
    ["```" + `${language} ${meta}`, code, "```", ""].join("\n");
  /** Two groups with a paragraph between them, the first with a part of its second tab inside. */
  const markdown = [
    fence("playground tab", "echo one"),
    fence("setup", "echo s"),
    fence('playground tab label="Second"', "echo two", "ech"),
    "Between.\n",
    fence("playground tab", "echo three"),
    fence("playground tab", "echo four"),
    fence("playground", "echo five"),
    fence("playground tab", "echo alone"),
  ].join("\n");
  const shape = (html: string) =>
    html.match(/<\/?paidia-tabs[^>]*>|echo<\/span> \w+(?=\n?<\/code>)|<script|Between/g) ?? [];

  test("neighbours with the word become one group, the same in the three pipelines, where the build says so", async () => {
    const dir = await playgroundsDir();
    const tabGroups = { label: "A & B", sync: "language" };
    const html = await three({ dir, base: "/paidia/", tabGroups }, markdown);
    const open = '<paidia-tabs label="A &amp; B" sync="language">';
    const code = (name: string) => `echo</span> ${name}`;
    for (const page of html) {
      expect(shape(page)).toEqual([
        // The second has a setup, folded before its code for a reader without scripts (D242).
        ...["<script", open, code("one"), code("s"), code("two"), "</paidia-tabs>", "Between"],
        ...[open, code("three"), code("four"), "</paidia-tabs>", code("five"), code("alone")],
      ]);
      expect(elements(page)).toEqual(elements(html[0]));
    }
    const [first, second, , , , alone] = elements(html[0]);
    // Each carries its language's name (D230); the word itself reaches no element.
    expect(first).toContain(
      '<paidia-playground language="echo" base="/paidia/" data-pg-name="echo">',
    );
    expect(second).toContain('label="Second" data-pg-name="echo">');
    expect(second).toContain("<template data-setup>echo s</template>");
    expect(alone).toContain(
      '<paidia-playground language="echo" base="/paidia/" data-pg-name="echo">',
    );
  });

  test("without the option the word is nothing, and a wrong option is refused", async () => {
    const dir = await playgroundsDir();
    for (const page of await three({ dir, base: "/paidia/" }, markdown)) {
      expect(page).not.toMatch(/paidia-tabs| tab[ >=]/);
      expect(elements(page)).toHaveLength(6);
    }
    for (const [tabGroups, problem] of [
      ["language", "true or an object"],
      [{ sync: "" }, "tabGroups.sync"],
      [{ unstyled: "x" }, "not an option"],
    ] as const)
      expect(() => remarkPlaygrounds({ dir, base: "/paidia/", tabGroups } as never)).toThrow(
        problem,
      );
  });
});

describe("allow and defaults", () => {
  const fence = (meta: string) => `\`\`\`echo playground ${meta}\necho 1\n\`\`\``;
  async function make(extra: object, markdown: string): Promise<string[]> {
    const out = await unified()
      .use(remarkParse)
      .use(remarkPlaygrounds, { dir: await playgroundsDir(), base: "/paidia/", ...extra } as never)
      .use(remarkRehype, { allowDangerousHtml: true })
      .use(rehypeStringify, { allowDangerousHtml: true })
      .process(markdown);
    return elements(String(out));
  }

  test("start and live stay out of a fence unless the site names them", async () => {
    const markdown = fence("start=focus live=all keymap=vim toolbar=run disable=hover src=x");
    const [plain] = await make({}, markdown);
    expect(plain).not.toMatch(/ (start|live|keymap|toolbar|disable)=/);
    const [allowed] = await make({ allow: ["start", "keymap", "disable"] }, markdown);
    expect(allowed).toContain('keymap="vim"');
    expect(allowed).toContain('start="focus"');
    expect(allowed).toContain('disable="hover"');
    expect(allowed).not.toMatch(/ (live|toolbar)=/);
  });

  test("a playground that starts by itself keeps Stop, whatever a fence's `toolbar` says (D228)", async () => {
    const toolbar = async (meta: string, defaults = {}) =>
      / toolbar="([^"]*)"/.exec(
        (await make({ allow: ["toolbar"], defaults }, fence(meta)))[0] ?? "",
      )?.[1];
    // Marked by the fence, or by the build for all.
    expect(await toolbar("autorun toolbar=run")).toBe("run stop");
    expect(await toolbar("toolbar=none", { autorun: true })).toBe("stop");
    expect(await toolbar('autorun toolbar="copy stop run"')).toBe("copy stop run");
    // One that waits for the reader, and the site's own word for all.
    expect(await toolbar("toolbar=run")).toBe("run");
    expect(await toolbar("autorun=false toolbar=run", { autorun: true })).toBe("run");
    expect(await toolbar("autorun", { toolbar: "run" })).toBe("run");
  });

  test("a fence's notes are read only where the site names them (D96)", async () => {
    const markdown = [
      "```echo playground notes",
      "// @filename: lib.echo",
      "lib",
      "// @filename: main.echo",
      "echo 1",
      "//   ^?",
      "// ---cut-after---",
      "tail",
      "```",
    ].join("\n");
    // Without `allow`, the directives are code like any other: no file, no hidden text, no notes.
    const [plain] = await make({}, markdown);
    expect(plain).not.toMatch(/ notes[ >]|data-file|data-after|data-notes/);
    expect(plain).toContain("// ---cut-after---");
    const [allowed] = await make({ allow: ["notes"] }, markdown);
    expect(allowed).toMatch(/<paidia-playground [^>]* notes data-pg-name="echo">/);
    expect(allowed).toContain('<template data-file="lib.echo">lib\n</template>');
    expect(allowed).toContain("<template data-after>tail</template>");
    expect(allowed).toContain(
      '<template data-notes>[{"kind":"hover","range":{"start":{"line":0,"character":5},"end":{"line":0,"character":5}}}]</template>',
    );
    expect(allowed).not.toContain("^?");
  });

  test("a fence's author's notes, and those of its shown part, are at their lines (D206)", async () => {
    const markdown = [
      "```echo for=p prelude shown",
      "given",
      "// @note: Before.",
      "```",
      "",
      "```echo playground #p notes",
      "echo 1",
      "// @note: Prints **1**.",
      "```",
    ].join("\n");
    const [html] = await make({ allow: ["notes"] }, markdown);
    expect(html).toContain('given<span data-pg-label="[1]"></span>');
    expect(html).toContain('1<span data-pg-label="[2]"></span>\n</code>');
    expect(html).toContain("<li>Before.</li><li>Prints <strong>1</strong>.</li></ol>");
    expect((await make({}, markdown))[0]).toContain("// @note: Prints **1**.");
  });

  test("defaults reach every fence, and a fence overrides only where it may", async () => {
    const defaults = {
      editor: " basic ",
      live: "none",
      readOnly: true,
      wrap: true,
      runTimeoutMs: 500,
      inputs: true,
      disable: "hover\tfolding",
      // An output's part (D174).
      tabs: "run.figures",
    };
    const [one, two] = (await make(
      { defaults },
      `${fence("editor=none live=all readonly=false wrap=false inputs=false tabs=run")}\n\n${fence("")}`,
    )) as [string, string];
    expect(one).toContain('editor="none"');
    expect(one).toContain('live="none"');
    expect(one).toContain('tabs="run"');
    // A flag that the fence says `false` of is off for it.
    expect(one).not.toMatch(/ (readonly|wrap|inputs)[ =>]/);
    expect(one.match(/editor=/g)).toHaveLength(1);
    for (const written of ['editor="basic"', 'tabs="run.figures"', 'disable="hover folding"'])
      expect(two).toContain(written);
    for (const flag of ["readonly", "wrap", "inputs"])
      expect(two).toMatch(new RegExp(` ${flag}(="")?[ >]`));
    expect(two).toContain('run-timeout="500"');
  });

  test("a language whose lines wrap or have no numbers says so in its still code; the fence or the site may say `wrap=false` (D259)", async () => {
    const dir = await playgroundsDir();
    const file = join(dir, "packages", "echo.abc", "manifest.json");
    const manifest = JSON.parse(await readFile(file, "utf8")) as { editor: object };
    await writeFile(
      file,
      JSON.stringify({
        ...manifest,
        editor: { ...manifest.editor, wrap: true, lineNumbers: false },
      }),
    );
    const written = (meta: string, wrap?: boolean) => {
      const defaults = wrap === undefined ? {} : { wrap };
      const html = fencesFor({ dir, base: "/", defaults })
        .document()
        .convert({ lang: "echo", meta: `playground ${meta}`, value: "a" });
      expect(html).toContain(' data-pg-numbers="none"');
      return / wrap(="\w*")?(?=[ >])/.exec(html ?? "")?.[0];
    };
    expect(written("")).toBe(" wrap");
    expect(written("wrap=false")).toBe(' wrap="false"');
    expect(written("", false)).toBe(' wrap="false"');
    expect(written("wrap", false)).toBe(" wrap");
  });

  test("each default that the check takes is in the page, as the site wrote it (D228)", async () => {
    for (const [key, [name, row]] of FENCE_DEFAULTS) {
      const value =
        row.type === "boolean"
          ? true
          : row.type === "number" || row.type === "duration-ms"
            ? 500
            : (row.values?.[0] ?? "a");
      const [html] = await make({ defaults: { [key]: value } }, fence(""));
      expect(html, key).toContain(value === true ? ` ${name}` : ` ${name}="${value}"`);
    }
  });

  test("with precompute for all, a fence and a component say `false` for themselves", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const marked = async (precompute: boolean | "all") =>
      (
        await make(
          { precompute },
          ["", "precompute", "precompute=false", "untested"].map(fence).join("\n\n"),
        )
      ).map((html) => / precompute[ >]/.test(html));
    expect(await marked("all")).toEqual([true, true, false, false]);
    expect(await marked(true)).toEqual([false, true, false, false]);
    expect(await marked(false)).toEqual([false, false, false, false]);
    expect(ours(warn)).toEqual([]);
    const fences = new Fences({ dir: await playgroundsDir(), base: "/paidia/", precompute: "all" });
    const component = (props: object) =>
      fences.component({ language: "echo", code: "x", ...props });
    expect(component({})).toMatch(/ precompute[ >]/);
    expect(component({ precompute: false })).not.toMatch(/ precompute[ >]/);
  });

  test("a name outside the closed lists is refused when the plugin is made", async () => {
    const dir = await playgroundsDir();
    const made = (extra: object) => () =>
      remarkPlaygrounds({ dir, base: "/p/", ...extra } as never);
    expect(made({ allow: ["remote"] })).toThrow(/not an option/);
    expect(made({ defaults: { remote: "x" } })).toThrow(/unknown key "remote"/);
    // A session for every fence would put each in the site's environment (D98).
    expect(made({ defaults: { session: "nb" } })).toThrow(/unknown key "session"/);
    expect(made({ defaults: { editor: "vim" } })).toThrow(/editor "vim" must be/);
    expect(made({ precompute: "each" })).toThrow(/precompute: true, false or "all"/);
  });
});
