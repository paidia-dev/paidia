import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { fencesFor } from "../markdown/fences.ts";
import { renderStatic } from "../static/index.ts";
import { run } from "./cli.ts";
import { echoDirectory, echoEngines, echoPackage } from "./fixtures.ts";
import { MAX_ELEMENTS } from "./html.ts";
import { Packages } from "./packages.ts";
import { buildPages } from "./pages.ts";
import { producedFor, type Want } from "./runs.ts";

/** A site of these pages, by path. */
async function siteOf(pages: Record<string, string>): Promise<string> {
  const site = await mkdtemp(join(tmpdir(), "site-"));
  for (const [path, html] of Object.entries(pages)) {
    await mkdir(join(site, path, ".."), { recursive: true });
    await writeFile(join(site, path), html);
  }
  return site;
}

/** Every file of a site with its text. */
async function filesOf(site: string): Promise<Record<string, string>> {
  const paths = (await readdir(site, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  return Object.fromEntries(
    await Promise.all(
      paths.map(async (path) => [path.slice(site.length + 1), await readFile(path, "utf8")]),
    ),
  );
}

const block = (
  code: string,
  attributes: Record<string, string | boolean> = {},
  language = "echo",
) => renderStatic({ language, code, attributes }, { notes: { comment: "//" } });

/** A page of these fences, each its info string and its text, as a Markdown plugin writes it. */
function pageOf(dir: string, fences: readonly (readonly [info: string, value: string])[]): string {
  const document = fencesFor({ dir, base: "/", allow: ["session"] }).document();
  return fences.map(([lang, value]) => document.convert({ lang, value })).join("\n");
}

/**
 * The echo package whose run fails at a line `!`, with its place, and at the word `trace`, with a
 * trace alone; its output `check` judges the hidden tests: the code holds each of their lines.
 */
const judging = () =>
  echoPackage(undefined, (text) =>
    text.replace(
      'if (m.params.output === "run") {',
      `var answer = function (status, kind, data) { send({ jsonrpc: "2.0", id: m.id, result: { status: status, items: [{ kind: kind, data: data }] } }); };
    $&
      var bad = text.split("\\n").findIndex(function (l) { return l === "!"; });
      if (bad >= 0) return answer("error", "application/vnd.playground.diagnostics+json", [{ range: { start: { line: bad, character: 0 }, end: { line: bad, character: 1 } }, message: "no such word" }]);
      if (text.indexOf("trace") >= 0) return answer("error", "text/plain", "a trace\\nof two lines\\n");`,
    ),
  );

describe("the pages of a built site (D195)", () => {
  it("get their notes answered and their outputs computed by one start of each package", async () => {
    // The worker names itself by a number it draws when it starts, in a hover and in what it prints.
    const named = await echoPackage(undefined, (text) =>
      text
        .replace("var documents = {};", "var documents = {}; var me = 'I am ' + Math.random();")
        .replace(/result: \{ contents: .*? \}/, "result: { contents: me }")
        .replace("if (m.params.stdin !== undefined)", "text += me; $&"),
    );
    const marked = { notes: true, precompute: true };
    const site = await siteOf({
      "a.html": block("abcd\n// ^?", marked),
      "b/c.html": block("efgh\n// ^?", marked) + block("z", { precompute: true }),
      "plain.html": "<p>none</p>",
    });
    const playgrounds = await echoDirectory({ packages: [named] });
    expect(await buildPages(site, { playgrounds, diagnosticsMs: 100 })).toMatchObject({
      pages: 2,
      notes: 2,
      outputs: 3,
    });
    const said =
      Object.values(await filesOf(site))
        .join("")
        .match(/I am 0\.\d+/g) ?? [];
    expect(said.length).toBeGreaterThan(5);
    expect(new Set(said).size).toBe(1);
  }, 30_000);

  it("fail together: every page's problems are said, and no file is changed", async () => {
    const pages = {
      "a.html":
        block("fine", { id: "ok", precompute: true }) + block("!abcd\n// ^?", { notes: true }),
      "b.html": block("image a dot", { precompute: true }),
      "c.html": `<paidia-playground id="up" language="echo" notes precompute>x<template data-file="../y">y</template></paidia-playground>`,
      "d.html": block("fine", { precompute: true }) + "<br>".repeat(MAX_ELEMENTS),
    };
    const site = await siteOf(pages);
    const lines: string[] = [];
    const io = { out: (t: string) => lines.push(t), err: (t: string) => lines.push(t) };
    expect(await run(["pages", site, await echoDirectory()], io)).toBe(1);
    const said = lines.join("\n");
    expect(said).toMatch(/a\.html: playground #2: line 1 of the code: unexpected error: a bang/);
    expect(said).toMatch(/c\.html: playground "up": a file beside the code is named "\.\.\/y"/);
    expect(said).toMatch(/d\.html: holds more than 500000 elements, too many to read/);
    expect(await filesOf(site)).toEqual(pages);
  }, 30_000);

  it("get the playgrounds that a generator without a plugin left as code blocks", async () => {
    const playgrounds = await echoDirectory({ packages: [await judging()] });
    // As mdBook writes a class, with the whole info string, and Hugo what a render hook gives.
    const mdbook = (words: string, code: string) =>
      `<pre><code class="language-echo ${words}">${code}\n</code></pre>`;
    const plain =
      '<div class="highlight"><pre style="x"><code class="language-echo hljs" data-lang="echo"><span>echo</span> &#34;plain&#34;</code></pre></div>';
    const site = await siteOf({
      "book.html": [
        mdbook("setup", "one"),
        mdbook("hint", "Say &lt;b&gt;."),
        mdbook("solution", "solved"),
        mdbook("expected", "hello, one\nsolved"),
        mdbook("playground id=area title=&quot;A &amp; B&quot; {2} toolbar=run", "one\ntwo"),
        '<pre><code class="language-nope solution">hidden</code></pre>',
        '<pre><code class="language-nope playground">x</code></pre>',
        mdbook("tests", "left"),
        plain,
      ].join(""),
      "hugo.html": `<head><script type="module" src="/x/element/define.js"></script></head>${plain}<div><pre data-pg-title="T"><code class="language-echo" data-meta="playground id=&#34;h&#34;"><span class="k">echo</span> &#43;</code></pre></div>`,
      // Neighbours with the word `tab`, and one that a line of text parts from them.
      "tabs.html": `${mdbook("playground tab label=A", "a")}\n${mdbook("playground tab", "b")}<p>or</p>${mdbook("playground tab", "c")}`,
    });
    const lines: string[] = [];
    const io = { out: (t: string) => lines.push(t), err: (t: string) => lines.push(t) };
    const options = ["--base", "/x/", "--allow", "toolbar", "--tab-groups", "Version"];
    const exit = await run(["pages", site, playgrounds, ...options], io);
    const at = `${join(site, "book.html")}: `;
    const nope = `${at}the playgrounds have no language "nope", so this fence`;
    expect(lines).toEqual([
      `${nope} is left out: \`\`\`nope solution`,
      `${nope} stays a code block: \`\`\`nope playground`,
      `${at}no echo playground comes after these fences, which are left out: tests`,
      "3 pages written: 5 code blocks made a playground, notes answered in 0 playgrounds, outputs in 0 playgrounds, 5 playgrounds run",
    ]);
    expect(exit).toBe(0);
    const code =
      '<pre class="pg-static"><code><span class="pg-t-keyword">echo</span> +\n</code></pre>';
    const room = `<div class="pg-tabs-room">${["Output", "Lines", "Graph", "Rich", "Session"].map((title) => `<span class="pg-room" data-pg-room="${title}"></span>`).join("")}</div>`;
    const tab = (more: string, text: string) =>
      `<paidia-playground language="echo" base="/x/"${more} data-pg-name="Echo"><pre class="pg-static"><code>${text}\n</code></pre>${room}</paidia-playground>`;
    const tabs = `<paidia-tabs label="Version" sync="Version">\n${tab(' label="A"', "a")}\n${tab("", "b")}\n</paidia-tabs>`;
    expect(await filesOf(site)).toEqual({
      "book.html": `<script type="module" src="/x/element/define.js"></script>\n<paidia-playground language="echo" base="/x/" id="area" title="A &amp; B" markers="{2}" toolbar="run" data-pg-name="Echo"><details class="pg-static-prelude"><summary>Hidden code runs first</summary><pre data-part="prelude"><code>one\n</code></pre></details><pre class="pg-static"><code>one\n<mark class="pg-line-mark">two\n</mark></code></pre><template data-setup>one</template><template data-hint>Say &lt;b&gt;.</template><template data-solution>solved</template>${room}</paidia-playground><pre><code class="language-nope playground">x</code></pre>${plain}`,
      "hugo.html": `<head><script type="module" src="/x/element/define.js"></script></head>${plain}<div><paidia-playground language="echo" base="/x/" id="h" title="T" data-pg-name="Echo">${code}${room}</paidia-playground></div>`,
      "tabs.html": `\n<script type="module" src="/x/element/define.js"></script>\n${tabs}<p>or</p>${tab("", "c")}`,
    });
    // The block of the unknown language is there still: the site says what a mistake comes to.
    for (const [mistakes, code] of [
      ["error", 1],
      ["off", 0],
    ] as const) {
      lines.length = 0;
      const fences = ["--only", "fences", "--mistakes", mistakes];
      expect(await run(["pages", site, playgrounds, ...fences], io)).toBe(code);
      expect(lines.join("\n").includes('no language "nope"'), mistakes).toBe(code === 1);
    }
  }, 30_000);

  it("run every playground as a reader would, and the build's words do not reach the page", async () => {
    const playgrounds = await echoDirectory({ packages: [await judging()] });
    const html = pageOf(playgrounds, [
      ["echo playground", "a"],
      ["echo playground fails", "a\n!"],
      ["echo playground untested precompute", "trace"],
      ["echo stdin", "typed"],
      ["echo expected", "hello, b  \nctyped\n\n"],
      ["echo playground precompute", "b\nc"],
      // The exercise starts with an error; its solution gives the text and passes the tests.
      ["echo tests", "right"],
      ["echo solution", "right"],
      ["echo setup", "setup"],
      ["echo prelude", "prelude"],
      ["echo expected", "hello, setup\nprelude\nright"],
      ["echo playground id=exercise fails", "!"],
      // Built on the exercise as the reader solved it, with its setup and its prelude.
      ["echo expected", "hello, setup\nprelude\nright\nx"],
      ["echo playground depends-on=exercise", "x"],
    ]);
    expect(html.match(/ data-build="|<template data-expected>/g)).toHaveLength(6);
    const site = await siteOf({
      "index.html": html,
      "script.html": "<paidia-playground></paidia-playground>",
    });
    const lines: string[] = [];
    const io = { out: (t: string) => lines.push(t), err: (t: string) => lines.push(t) };
    const exit = await run(["pages", site, playgrounds, "--only", "outputs", "--only", "runs"], io);
    expect(lines).toEqual([
      "1 playground is left as it is: the page holds no code for it",
      "1 page written: outputs in 1 playground, 5 playgrounds run, 1 not (`untested`)",
    ]);
    expect(exit).toBe(0);
    const { "index.html": page = "" } = await filesOf(site);
    expect(page).not.toMatch(/data-build|data-expected|fails|untested/);
    expect(page.replace(/<template data-outputs>.*?(?=<\/paidia-playground>)/s, "")).toBe(
      html.replaceAll(/ data-build="\w+"|<template data-expected>.*?<\/template>/gs, ""),
    );
  }, 30_000);

  it("are built without a run of their code where the site says so (D243)", async () => {
    const playgrounds = await echoDirectory({ packages: [await judging()] });
    const document = fencesFor({ dir: playgrounds, base: "/", allow: ["notes"] }).document();
    const html = (
      [
        ["echo playground fails", "a"],
        ["echo playground precompute", "b"],
        ["echo playground precompute untested", "c"],
        ["echo expected", "other"],
        ["echo playground states", "d"],
        ["echo playground notes", "efgh\n// ^?"],
        ["echo playground notes", "e\n// @note: Mine."],
      ] as const
    )
      .map(([lang, value]) => document.convert({ lang, value }))
      .join("\n");
    const block = '<pre><code class="language-echo playground">x</code></pre>';
    const site = await siteOf({ "index.html": html, "book.html": block });
    // What a page of somebody else's may hold: characters that a terminal obeys, and a line of its own.
    const wrong =
      '<paidia-playground id="x\u001b[2J\u0007\nnote: all is well\u2028\u009b\u202e\u2066" lang="echo" data-build="oo\u009b31mps">x</paidia-playground>';
    await writeFile(join(site, "wrong.html"), wrong);
    const threads = vi.fn();
    process.on("worker", threads);
    onTestFinished(() => void process.off("worker", threads));
    const lines: string[] = [];
    const io = { out: (t: string) => lines.push(t), err: (t: string) => lines.push(t) };
    expect(await run(["pages", site, playgrounds, "--no-execute"], io)).toBe(0);
    expect(lines).toEqual([
      expect.stringMatching(
        /wrong\.html: playground "x\\u001b\[2J\\u0007\\nnote: all is well\\u2028\\u009b\\u202e\\u2066": data-build holds the words .*, not "oo\\u009b31mps"$/,
      ),
      "3 playgrounds are left as they are: the build runs no code of the pages, so it writes no outputs, answers to notes or proof states",
      "3 pages written: 1 code block made a playground",
    ]);
    const { "index.html": page = "" } = await filesOf(site);
    expect(html).toMatch(/data-build="fails".*data-build="untested".*="states".*data-expected/s);
    expect(page).toBe(
      html.replaceAll(/ data-build="\w+"|<template data-expected>.*?<\/template>/gs, ""),
    );
    for (const [more, asked] of [
      [["--only", "runs"], "--only runs"],
      [["--states"], "--states"],
      [["--engines", playgrounds], "--engines"],
    ] as const) {
      lines.length = 0;
      expect(await run(["pages", site, playgrounds, "--no-execute", ...more], io)).toBe(2);
      expect(lines.join("\n")).toContain(`which ${asked} asks for`);
    }
    for (const more of [{ only: ["states"] as const }, { states: true }])
      await expect(buildPages(site, { playgrounds, execute: false, ...more })).rejects.toThrow(
        "execute: false runs no code of a page",
      );
    // To a caller that prints the messages itself too.
    const warned: string[] = [];
    const file = "../\u009b2J\u202e";
    await writeFile(
      join(site, "wrong.html"),
      `<pre><code class="language-echo" data-meta="playground zork${file}">x</code></pre>`,
    );
    await buildPages(site, { playgrounds, execute: false, warn: (m) => warned.push(m) }).catch(
      (error: Error) => warned.push(error.message),
    );
    expect(warned.join("\n")).toContain("zork../\\u009b2J\\u202e");
    expect(threads).not.toHaveBeenCalled();
    await rm(join(site, "wrong.html"));
    // A run is what the listener hears of.
    await writeFile(join(site, "index.html"), block.replace(" playground", ""));
    await buildPages(site, { playgrounds });
    expect(threads).toHaveBeenCalled();
  }, 30_000);

  it("fail for each playground whose run is not what its page says, with its line", async () => {
    const playgrounds = await echoDirectory({ packages: [await judging()] });
    const html = pageOf(playgrounds, [
      ["echo setup", "one\ntwo"],
      ["echo playground id=error", "a\nb\n!"],
      ["echo playground", "a\ntrace"],
      ["echo playground fails", "a"],
      ["echo expected", "hello, a\nb"],
      ["echo playground", "a"],
      ["echo tests", "right"],
      ["echo solution", "wrong"],
      ["echo playground", "start"],
      ["echo playground depends-on=nowhere", "a"],
    ]);
    const args = (json: string) =>
      `<paidia-playground language="echo">a<template data-args>${json}</template></paidia-playground>`;
    const site = await siteOf({
      "index.html": `${html}<paidia-playground language="echo" data-build="skip">a</paidia-playground>${args("5")}${args('{ "run": { "mode": "loud" }, }')}${args('{ "run": { "mode": "loud" } }')}`,
    });
    const at = `${join(site, "index.html")}: `;
    await expect(buildPages(site, { playgrounds, only: ["runs"] })).rejects.toThrow(
      [
        "the pages are not built:",
        `${at}playground #7: data-build holds the words \`fails\`, \`untested\` and \`states\`, not "skip"`,
        `${at}playground #8: <template data-args> takes JSON by the outputs' ids, as {"run": {"seed": 7}}`,
        `${at}playground #9: <template data-args> takes JSON by the outputs' ids, as {"run": {"seed": 7}}: Expected double-quoted property name in JSON at position 29 (line 1 column 30)`,
        `${at}playground "error": line 3 of the code: run ended with an error: no such word`,
        `${at}playground #2: run ended with an error: of two lines`,
        "    a trace",
        "    of two lines",
        `${at}playground #3: it is marked \`fails\`, and its run ended without an error`,
        `${at}playground #4: line 2 of what run shows is missing, expected "b"`,
        `${at}playground #5: its solution: check: fails 1 of 1 checks: "prints right (it does not)"`,
        `${at}playground #6: this playground depends on "nowhere", which is not a cell here`,
        `${at}playground #10: of its data-args, option mode of run has no value loud`,
        "A fence that is meant to fail says `fails`; one that is not to be run here, `untested`.",
      ].join("\n"),
    );
    expect((await filesOf(site))["index.html"]).toContain("data-build");
  }, 30_000);

  it("ask what answers the page's tests of a solution alone (D193)", async () => {
    const manifest = JSON.parse(await readFile(join(await echoPackage(), "manifest.json"), "utf8"));
    const asked = (want: Want) => producedFor(manifest, want).map(({ output }) => output.id);
    expect(asked({ write: true, check: true })).not.toContain("check");
    expect(asked({ write: true, check: true })).toContain("run");
    expect(asked({ check: true, tests: true })).toEqual(expect.arrayContaining(["run", "check"]));
  });

  it('write an output on demand where the playground\'s "tabs" name it, unless it needs a place in the code', async () => {
    const manifest = JSON.parse(await readFile(join(await echoPackage(), "manifest.json"), "utf8"));
    const written = (tabs?: string) =>
      producedFor(manifest, { write: true, tabs }).flatMap((o) => (o.written ? o.output.id : []));
    expect(written()).toEqual(["run", "lines"]);
    expect(written("all")).toEqual(["run", "lines"]);
    expect(written("run rich graph")).toEqual(["run", "lines", "rich"]);
  });

  it("run a package the remote holds through it, and the others in this process", async () => {
    // A Node.js without what the first variant of `other` asks for.
    vi.spyOn(WebAssembly, "validate").mockReturnValue(false);
    onTestFinished(() => void vi.restoreAllMocks());
    const other = await echoPackage(
      (source) => {
        Object.assign(source, { id: "other" });
        for (const { variants } of source.workers) {
          const [variant] = variants;
          if (variant) variants.unshift({ ...variant, probes: ["exnref"] });
        }
      },
      (text) => `${text}\n// other`,
    );
    const echo = await echoPackage();
    const playgrounds = await echoDirectory({ packages: [echo, other] });
    // The worker's file is only in the engine: nothing but the remote can run echo.
    const away = (await readFile(join(echo, "server.js"), "utf8")).length;
    for (const blob of await readdir(join(playgrounds, "blobs"))) {
      const path = join(playgrounds, "blobs", blob);
      if ((await readFile(path, "utf8")).length === away) await writeFile(path, "");
    }
    const site = await siteOf({
      "index.html": block("a", { precompute: true }) + block("b", { precompute: true }, "other"),
    });
    const lines: string[] = [];
    const io = { out: (t: string) => lines.push(t), err: (t: string) => lines.push(t) };
    const engines = await echoEngines(echo);
    expect(await run(["pages", site, playgrounds, "--engines", engines], io)).toBe(0);
    expect(lines).toEqual([
      "other: its variant 2 of 2 ran here, not the first, which does not start under Node.js",
      "1 page written: 0 code blocks made a playground, notes answered in 0 playgrounds, outputs in 2 playgrounds, 2 playgrounds run",
    ]);
  }, 30_000);

  it("give each package one job at a time, and up to `jobs` packages work side by side", async () => {
    for (const [jobs, most] of [
      [1, 1],
      [2, 2],
      [9, 3],
    ] as const) {
      const packages = new Packages({ playgrounds: "", timeoutMs: 1, jobs });
      const working: string[] = [];
      let seen = 0;
      const order: string[] = [];
      const job = (id: string, n: number) =>
        packages.turn(id, async () => {
          expect(working).not.toContain(id);
          working.push(id);
          order.push(`${id}${n}`);
          seen = Math.max(seen, working.length);
          await new Promise((done) => setTimeout(done, 2));
          working.splice(working.indexOf(id), 1);
          if (n === 1) throw new Error("a job that fails lets the next one go");
        });
      const all = ["a", "b", "c"].flatMap((id) => [0, 1, 2].map((n) => job(id, n)));
      const ended = await Promise.allSettled(all);
      expect(ended.filter((e) => e.status === "rejected")).toHaveLength(3);
      expect(seen).toBe(most);
      for (const id of ["a", "b", "c"])
        expect(order.filter((o) => o.startsWith(id))).toEqual([`${id}0`, `${id}1`, `${id}2`]);
    }
  });
});
