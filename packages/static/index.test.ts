import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { describe, expect, expectTypeOf, test, vi } from "vitest";
import type {
  ATTRIBUTES,
  AttributeRow,
  GLOBAL_CONTENT,
  PlaygroundAttribute,
} from "../data/attributes.ts";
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
  test("the setup is folded before the code with a prelude that is not shown, and the line says that it runs first (D242)", () => {
    const folded = (parts: object, shown?: ["prelude"], words = {}) =>
      /<details.*?<\/details>/s
        .exec(
          renderStatic(
            { language: "echo", code: "a", parts, ...(shown ? { shown } : {}) },
            { words },
          ),
        )?.[0]
        .replace(/<\/?(?:details|pre|code)[^>]*>/g, "");
    const name = "<summary>Hidden code runs first</summary>";
    expect(folded({ setup: "s\n", prelude: "p" })).toBe(`${name}s\np\n`);
    expect(folded({ setup: "s", prelude: "p" }, ["prelude"])).toBe(`${name}s\n`);
    // Above a prelude that is shown, as it runs before it.
    const html = renderStatic({
      language: "echo",
      code: "a",
      parts: { setup: "s", prelude: "p" },
      shown: ["prelude"],
    });
    expect(html.indexOf("<details")).toBeLessThan(html.indexOf("pg-fixed"));
    expect(folded({ prelude: "p" })).toBe("<summary>Prelude</summary>p\n");
    expect(folded({ setup: "s" }, undefined, { setup: "<Erst>" })).toBe(
      "<summary>&lt;Erst&gt;</summary>s\n",
    );
    // One of blanks alone is none: the sheet would keep a place for its line.
    expect(folded({ setup: " ", tests: "t" })).toBeUndefined();
    expect(
      renderStatic({ language: "echo", code: "a", parts: { setup: " \n", prelude: "" } }),
    ).not.toContain("<template");
  });

  test("a Run stands in the still picture with `load=click` or by the option, where the playground will have one (D230)", () => {
    const run = (attributes: Record<string, string>, runButton?: boolean) =>
      /<button.*?<\/button>/.exec(
        renderStatic(
          { language: "echo", code: "a" },
          {
            attributes,
            words: { run: "<Los>" },
            ...(runButton === undefined ? {} : { runButton }),
          },
        ),
      )?.[0];
    const button =
      '<button type="button" class="pg-static-run" data-pg-act="run">&lt;Los&gt;</button>';
    expect(run({ load: "click" })).toBe(button);
    expect(run({}, true)).toBe(button);
    expect(run({ toolbar: "reset run" }, true)).toBe(button);
    for (const none of [run({}), run({ load: "click" }, false)]) expect(none).toBeUndefined();
    expect(run({ toolbar: "reset" }, true)).toBeUndefined();
    expect(run({ chrome: "none" }, true)).toBeUndefined();
  });

  test("writes the wrap form: code, marks, outputs", () => {
    const html = renderStatic(
      {
        language: "echo",
        code: "a\nb",
        markers: '{2} "a"',
        outputs: [snapshot],
        attributes: { id: "x", readonly: true },
      },
      { base: "/p/", args: { run: { goal: "a < b" } } },
    );
    expect(html).toBe(
      '<paidia-playground language="echo" base="/p/" id="x" readonly markers="{2} &quot;a&quot;">' +
        '<pre class="pg-static"><code><mark class="pg-word-mark">a</mark>\n<mark class="pg-line-mark">b\n</mark></code></pre>' +
        '<template data-args>{"run":{"goal":"a \\u003c b"}}</template>' +
        `<template data-outputs>${JSON.stringify([snapshot]).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e")}</template>` +
        '<div slot="output-run" class="pg-static-output">' +
        '<pre class="pg-item pg-item-text">&lt;script&gt;x&lt;/script&gt;</pre></div>' +
        "</paidia-playground>",
    );
  });

  test("writes the copy of the group the package shows first, or of the tab the site names (D174)", () => {
    const outputs = [snapshot, { ...snapshot, output: "check", items: [] }];
    const declared = (language: string) =>
      language === "echo"
        ? {
            outputs: ["run", "check"].map((id) => ({
              id,
              title: `The ${id}`,
              triggers: ["run" as const],
              kinds: ["text/plain"],
              ...(id === "check" ? { tests: true as const } : {}),
            })),
            groups: [{ id: "result", title: "Result", shows: ["run", "check"] }],
          }
        : undefined;
    const slots = (options: Parameters<typeof renderStatic>[1]) =>
      [
        ...renderStatic({ language: "echo", code: "a", outputs }, options).matchAll(
          /slot="([^"]+)"/g,
        ),
      ].map((m) => m[1]);
    expect(slots({ declared })).toEqual(["output-result"]);
    expect(slots({ declared, attributes: { tabs: "check run" } })).toEqual([
      "output-run",
      "output-check",
    ]);
    expect(slots({})).toEqual(["output-run", "output-check"]);
    // The room of the tabs is of those that the site shows: none for one, for none and for a bare editor (D80).
    const rooms = (attributes: Record<string, string>) =>
      [
        ...renderStatic({ language: "echo", code: "a" }, { declared, attributes }).matchAll(
          /data-pg-room="([^"]+)"/g,
        ),
      ].map((m) => m[1]);
    expect(rooms({ tabs: "check run" })).toEqual(["The run", "The check"]);
    for (const attributes of [{}, { tabs: "none" }, { tabs: "check run", chrome: "none" }])
      expect(rooms(attributes)).toEqual([]);
  });

  test("writes an exercise's hints and solution, and nothing for a blank one (D172)", () => {
    const templates = (input: Partial<StaticInput>) =>
      renderStatic({ language: "echo", code: "a", ...input }).match(/<template.*?<\/template>/gs);
    expect(
      templates({ hints: ["<b>", " \n", "two"], solution: "s", parts: { tests: "t" } }),
    ).toEqual([
      "<template data-tests>t</template>",
      "<template data-hint>&lt;b&gt;</template>",
      "<template data-hint>two</template>",
      "<template data-solution>s</template>",
    ]);
    // The static sheet keeps the place of the two buttons where it finds such a template.
    expect(templates({ hints: [""], solution: "\n" })).toBeNull();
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
        attributes: { onclick: "x", id: "bad id", title: 'a"b' } as never,
      },
      { attributes: { keymap: 'v"im', "Bad Name": "x" } },
    );
    expect(html).toBe(
      '<paidia-playground language="echo" title="a&quot;b" keymap="v&quot;im"><pre class="pg-static"><code>x\n</code></pre></paidia-playground>',
    );
  });

  test("the call of docs/playgrounds.md draws the code alone, and the site's names in the first argument are refused", () => {
    const page = readFileSync(join(import.meta.dirname, "../../docs/playgrounds.md"), "utf8");
    const call = /^renderStatic\([\s\S]*?^\);/m.exec(page)?.[0] ?? "";
    const made = new Function("renderStatic", "code", "highlight", `return ${call}`);
    const html = made(renderStatic, "x", () => []) as string;
    expect(html).toMatch(
      /^<paidia-playground [^>]*editor="none"[^>]* readonly[^>]* chrome="none">/,
    );
    const misplaced = { chrome: "none", toolbar: "run", load: undefined, id: "a" } as never;
    expect(() => renderStatic({ language: "echo", code: "x", attributes: misplaced })).toThrow(
      "renderStatic: toolbar, chrome: the site's own attributes go into the second argument",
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

test("the colours that `disable` turns off are not in the page either (D228)", () => {
  const highlight = vi.fn(() => [{ from: 0, to: 1, classes: "pg-t-keyword" }]);
  const page = (disable: string) =>
    renderStatic(
      { language: "echo", code: "let", shown: ["after"], parts: { after: "let" } },
      { highlight, attributes: { disable } },
    );
  expect(page("hover syntax-highlighting")).not.toContain("pg-t-keyword");
  expect(highlight).not.toHaveBeenCalled();
  // As the element reads the list: its words stand apart by white space.
  for (const on of ["hover", "hover,syntax-highlighting"])
    expect(page(on).match(/pg-t-keyword/g), on).toHaveLength(2);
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

describe("notes (D96)", () => {
  const notes = { comment: "//" };
  const code = [
    "// setup",
    "// ---cut---",
    "alpha beta",
    "//    ^^^^",
    "// ---cut-start---",
    "hidden",
    "// ---cut-end---",
    "gamma",
    "// ^?",
    "// @errors: E1",
    "// ---cut-after---",
    "tail",
  ].join("\n");

  test("write the code a reader is given, its parts in templates and the notes' places", () => {
    const html = renderStatic({ language: "echo", code, markers: "{2}" }, { notes });
    expect(html).toMatch(/^<paidia-playground language="echo" markers="\{3\}" notes>/);
    // The hidden span stays in the code, so that the element's code is the whole code, in `pg-line-cut`.
    expect(html).toContain(
      '<code>alpha <mark class="pg-word-mark">beta</mark>\n<span class="pg-line-cut">hidden\n</span><mark class="pg-line-mark">gamma\n</mark></code>',
    );
    expect(html).toContain("<template data-setup>// setup</template>");
    expect(html).toContain("<template data-after>tail</template>");
    const json = /<template data-notes>(.*?)<\/template>/.exec(html)?.[1] ?? "";
    expect(JSON.parse(json)).toEqual([
      {
        kind: "highlight",
        range: { start: { line: 0, character: 6 }, end: { line: 0, character: 10 } },
      },
      {
        kind: "hover",
        range: { start: { line: 2, character: 3 }, end: { line: 2, character: 3 } },
      },
      {
        kind: "hidden",
        range: { start: { line: 1, character: 0 }, end: { line: 2, character: 0 } },
      },
      {
        kind: "expect",
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
        items: ["E1"],
      },
    ]);
  });

  test("@noErrors is an expect with no codes, and a marked range that is no line marks nothing", () => {
    const html = renderStatic(
      {
        language: "echo",
        code: "// @noErrors\n// @errors: E1\na\n// ---cut-start---\nh\n// ---cut-end---\nb",
        markers: [{ lines: [0, 0] }, { lines: [1.5, 2] }, { lines: [2, 2] }],
      },
      { notes },
    );
    const json = /<template data-notes>(.*?)<\/template>/.exec(html)?.[1] ?? "";
    expect(JSON.parse(json).filter((n: { kind: string }) => n.kind === "expect")).toEqual([
      {
        kind: "expect",
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      },
    ]);
    // Only the whole line 2 a reader sees ("b", line 3 of the code) is marked.
    expect(html.match(/pg-line-mark/g)).toHaveLength(1);
    expect(html).toContain('<mark class="pg-line-mark">b\n</mark>');
  });

  test("a mark past the end of the code marks nothing and costs nothing", () => {
    const code = "a\n// ---cut-start---\nh\n// ---cut-end---\nb";
    const drawn = (markers: { lines: [number, number] }[]) =>
      /<pre.*<\/pre>/s.exec(renderStatic({ language: "echo", code, markers }, { notes }))?.[0];
    const far = Array.from({ length: 100 }, (_, i) => 999_999_999 - i);
    const before = process.threadCpuUsage();
    expect(drawn(far.map((n) => ({ lines: [n, n] })))).toBe(drawn([]));
    // Counting up to one of them takes seconds.
    expect(process.threadCpuUsage(before).user).toBeLessThan(500_000);
  });

  test("are the site's option: the input cannot turn them on", () => {
    const html = renderStatic({
      language: "echo",
      code: "a\n// ---cut-after---\nb",
      attributes: { notes: true } as never,
    });
    expect(html).not.toMatch(/ notes[ >]|data-after|data-notes/);
    expect(html).toContain("// ---cut-after---");
  });

  test("a file's path and text are escaped in their template", () => {
    const html = renderStatic(
      { language: "echo", code: '// @filename: a"b<c\n</template><b>\n// @filename: m\nx' },
      { notes },
    );
    expect(html).toContain(
      '<template data-file="a&quot;b&lt;c">&lt;/template&gt;&lt;b&gt;\n</template>',
    );
  });

  test("an author's notes are numbers at the lines and a list below the code (D206)", () => {
    const html = renderStatic(
      {
        language: "echo",
        code: "one <a>\n// @note: See `x`, **not** <b> or [_y_](https://a.org/?a&b).\ntwo",
        markers: [{ lines: [1, 1], label: "L" }],
        parts: { prelude: "p\n// @note: Given.\nq", after: "z\n// @note: Last." },
        shown: ["prelude", "after"],
      },
      { notes },
    );
    expect(html).toContain(
      'data-part="prelude"><code>p<span data-pg-label="[1]"></span>\nq\n</code>',
    );
    // After a mark's label.
    expect(html).toContain(
      'one &lt;a&gt;<span data-pg-label="L"></span><span data-pg-label="[2]"></span>\n',
    );
    expect(html).toContain('data-part="after"><code>z<span data-pg-label="[3]"></span>\n</code>');
    expect(html).toContain(
      '</pre><ol class="pg-note-list"><li>Given.</li><li>See <code>x</code>, <strong>not</strong> &lt;b&gt; or <a href="https://a.org/?a&amp;b" target="_blank" rel="noopener noreferrer"><em>y</em></a> <bdi>(a.org)</bdi>.</li><li>Last.</li></ol><template',
    );
    // The parts are what a run reads: without the notes.
    expect(html).toContain("<template data-prelude data-shown>p\nq</template>");
    expect(html).toContain("<template data-after data-shown>z</template>");
    const json = /<template data-notes>(.*?)<\/template>/.exec(html)?.[1] ?? "";
    const line = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
    expect(JSON.parse(json)).toEqual([
      { kind: "note", range: line, text: "Given.", part: "prelude" },
      { kind: "note", range: line, text: "Last.", part: "after" },
      {
        kind: "note",
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 7 } },
        text: "See `x`, **not** <b> or [_y_](https://a.org/?a&b).",
      },
    ]);
  });

  test("an author's note is refused where no reader sees its line, and is code without the option (D206)", () => {
    const after = { language: "echo", code: "a\n// ---cut-after---\nb\n// @note: x" };
    expect(() => renderStatic(after, { notes })).toThrow(/a note in text after the code/);
    expect(renderStatic({ ...after, shown: ["after"] }, { notes })).toContain("<li>x</li>");
    const parts = { prelude: "// @note: x\np" };
    const given = { language: "echo", code: "a", parts, shown: ["prelude"] as const };
    expect(() => renderStatic(given, { notes })).toThrow(
      /line 1 of the prelude: a note with no line/,
    );
    // Without the option, or in a part nobody sees, it is text like any other.
    expect(renderStatic(given)).toContain("// @note: x\np\n</code>");
    expect(renderStatic({ language: "echo", code: "a", parts }, { notes })).toContain(
      "<template data-prelude>// @note: x\np</template>",
    );
  });

  test("a directive the notation cannot follow, a missing comment and a diff are TypeErrors", () => {
    expect(() =>
      renderStatic({ language: "echo", code: "x\n// ---cut-end---" }, { notes }),
    ).toThrow(/notes: line 2 of the block: ---cut-end--- with no ---cut-start---/);
    expect(() => renderStatic({ language: "echo", code: "x" }, { notes: { comment: "" } })).toThrow(
      TypeError,
    );
    expect(() =>
      renderStatic({ language: "echo", code: "+x", attributes: { diff: true } }, { notes }),
    ).toThrow(/diff/);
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
    // Not right after the tag, it stays.
    expect(html).toContain('<pre class="pg-verdict-message"><bdi>\nm</bdi></pre>');
  });
});

test("the script of docs/fences.md colours the code with the grammar of a playgrounds directory", async () => {
  const root = join(import.meta.dirname, "..", "..");
  const page = await readFile(join(root, "docs", "fences.md"), "utf8");
  const [, part = ""] = page.split("\n## Static HTML without a plugin\n");
  const block = /^```js\n(.*?)^```$/ms.exec(part)?.[1] ?? "";
  const source = (path: string) => pathToFileURL(join(root, "packages", path)).href;
  const dir = await mkdtemp(join(tmpdir(), "fences-"));
  await mkdir(join(dir, "public", "paidia"), { recursive: true });
  const file = (path: string, value: unknown) =>
    writeFile(join(dir, "public", "paidia", path), JSON.stringify(value));
  await file("index.json", { packages: [{ id: "python", path: "" }] });
  await file("manifest.json", { grammar: { path: "echo.tmLanguage.json" } });
  await cp(
    join(root, "packages", "conformance", "fixtures", "echo", "echo.tmLanguage.json"),
    join(dir, "public", "paidia", "echo.tmLanguage.json"),
  );
  const script = block
    .replace("@paidia/core/highlight", source("element/highlight-build.ts"))
    .replace("@paidia/core/static", source("static/index.ts"))
    // What echo's grammar colours, in the place of the example's program.
    .replace('"r = 2\\nprint(3.14 * r ** 2)"', JSON.stringify('x\necho "hi"'));
  await writeFile(join(dir, "render.mjs"), `${script}console.log(html);\n`);
  const { stdout } = await promisify(execFile)(process.execPath, ["render.mjs"], { cwd: dir });
  expect(stdout).toMatch(/^<paidia-playground [^>]*id="area"/);
  expect(stdout).toMatch(/<span class="pg-t-keyword">echo<\/span>/);
});
