import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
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
import { escapeAttribute, escapeText } from "../data/items-html.ts";
import { satteriPlaygrounds } from "../astro/satteri.ts";
import { type ElementNode, isElement, parsePiece } from "../build/html.ts";
import { Fences } from "./fences.ts";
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
    JSON.stringify({ grammar: { path: "g.json" }, editor: { comments: { line: "//" } } }),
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

describe("the text after the code, from a fence (D197)", () => {
  /** Two playground fences, each after an `after` fence; the first has the word `shown`. */
  const convert = async (shown: boolean) => {
    const dir = await playgroundsDir();
    const fences = new Fences({ dir, base: "/paidia/" });
    const document = fences.document();
    return [
      document.convert({
        lang: "echo",
        meta: `after${shown ? " shown" : ""}`,
        value: "echo SECRET",
      }),
      document.convert({ lang: "echo", meta: "playground", value: "echo mine" }),
    ] as const;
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
    expect(fences.render({ language: "echo", code: "x" })).toContain(' tabs="none"');
  });

  test("each says which part fences no playground takes, with the document's path (D190)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const options = { dir: await playgroundsDir(), base: "/paidia/" };
    const said = () => warn.mock.calls.splice(0).map(([message]) => message);
    const lost = (where: string) => [
      `paidia: ${where}no echo playground comes after these fences, which are left out: solution`,
      `paidia: ${where}the playgrounds have no language "cobol", whose hint or solution is left out`,
    ];
    for (const via of [viaRemark, viaRehype, viaMarkdownIt]) {
      await via(options);
      expect(said()).toEqual(lost(""));
    }
    const tree = { type: "root", children: [{ type: "code", lang: "echo", meta: "setup hint" }] };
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
      '<paidia-playground language="echo" base="/paidia/" id="first" title="A &amp; B" markers="{2} ins={1} &quot;world&quot;">',
    );
    // Lines are marked, a word is marked, and the regex is not read.
    expect(one).toContain('<mark class="pg-line-mark">');
    expect(one).toContain('<ins class="pg-line-ins">');
    expect(one).toContain('<mark class="pg-word-mark">world</mark>');
    expect(one).not.toContain("\\d+");
    expect(one).not.toMatch(/src="http|scope=|evil|style=/);
    expect(one).toContain("<template data-setup>echo &lt;setup&gt;</template>");
    // The second: no script, its own flags, no setup.
    expect(two).not.toContain("<script");
    expect(two).toContain(
      '<paidia-playground language="echo" base="/paidia/" depends-on="first" readonly wrap precompute>',
    );
    // An exercise's help (D172), each hint in order and as it was written: no Markdown is read in it.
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
    expect(el).toContain('<paidia-playground language="echo" base="/paidia/" diff>');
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
        ...["<script", open, code("one"), code("two"), "</paidia-tabs>", "Between"],
        ...[open, code("three"), code("four"), "</paidia-tabs>", code("five"), code("alone")],
      ]);
      expect(elements(page)).toEqual(elements(html[0]));
    }
    const [first, second, , , , alone] = elements(html[0]);
    // A tab with no label carries its language's name; the word itself reaches no element.
    expect(first).toContain(
      '<paidia-playground language="echo" base="/paidia/" data-pg-name="echo">',
    );
    expect(second).toContain('label="Second">');
    expect(second).toContain("<template data-setup>echo s</template>");
    expect(alone).toContain('<paidia-playground language="echo" base="/paidia/">');
  });

  test("without the option the word is nothing, and a wrong option is refused", async () => {
    const dir = await playgroundsDir();
    for (const page of await three({ dir, base: "/paidia/" }, markdown)) {
      expect(page).not.toMatch(/paidia-tabs|data-pg-name| tab[ >=]/);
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
    expect(allowed).toMatch(/<paidia-playground [^>]* notes>/);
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
    expect(html).toContain("<li>Before.</li><li>Prints **1**.</li></ol>");
    expect((await make({}, markdown))[0]).toContain("// @note: Prints **1**.");
  });

  test("defaults reach every fence, and a fence overrides only where it may", async () => {
    const defaults = { editor: "basic", live: "none", readonly: true };
    const [one, two] = (await make(
      { defaults },
      `${fence("editor=none live=all")}\n\n${fence("")}`,
    )) as [string, string];
    expect(one).toContain('editor="none"');
    expect(one).toContain('live="none"');
    expect(two).toContain('editor="basic"');
    expect(two).toMatch(/ readonly[ >]/);
    expect(one.match(/editor=/g)).toHaveLength(1);
  });

  test("a name outside the closed lists is refused when the plugin is made", async () => {
    const dir = await playgroundsDir();
    const made = (extra: object) => () =>
      remarkPlaygrounds({ dir, base: "/p/", ...extra } as never);
    expect(made({ allow: ["remote"] })).toThrow(/not an option/);
    expect(made({ defaults: { remote: "x" } })).toThrow(/cannot be set/);
    // A session for every fence would put each in the site's environment (D98).
    expect(made({ defaults: { session: "nb" } })).toThrow(/cannot be set/);
    expect(made({ defaults: { editor: "vim" } })).toThrow(/not a value/);
  });
});
