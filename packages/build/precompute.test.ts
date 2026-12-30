import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { composeDocument, documentHash } from "../data/prefix.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { run } from "./cli.ts";
import { echoDirectory } from "./fixtures.ts";
import { buildPages, type PagesOptions } from "./pages.ts";
import { runPage } from "./precompute.ts";

/** A playgrounds directory with the echo fixture as its one package. */
async function playgrounds(
  terminator?: string,
  server?: (text: string) => string,
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "precompute-"));
  const pkg = join(dir, "packages", "echo");
  await cp(join(import.meta.dirname, "..", "conformance", "fixtures", "echo"), pkg, {
    recursive: true,
  });
  // Before `assemble`, which records the worker's hash.
  if (server) {
    const file = join(pkg, "server.js");
    await writeFile(file, server(await readFile(file, "utf8")));
  }
  const source = JSON.parse(await readFile(join(pkg, "source.json"), "utf8")) as ManifestSource;
  if (terminator) (source as { document?: unknown }).document = { terminator };
  await assemble(pkg, source);
  await writeFile(
    join(dir, "index.json"),
    JSON.stringify({ packages: [{ id: "echo", aliases: ["e"], path: "packages/echo/" }] }),
  );
  return dir;
}

const precomputeSite = (site: string, options: PagesOptions) =>
  buildPages(site, { only: ["outputs"], ...options });

/** No page here has a session. */
const none = async () => [];

const shows = (data: string): OutputSnapshot => ({
  snapshot: 1,
  output: "run",
  language: "echo",
  items: [{ kind: "text/plain", data }],
  status: "ok",
});

describe("outputs computed at build time", () => {
  it("fill only marked elements, with their dedented code", async () => {
    const seen: string[] = [];
    const page = await runPage(
      [
        '<paidia-playground language="echo" precompute>\n  echo "a"\n    b\n</paidia-playground>',
        '<paidia-playground language="echo">echo "skip"</paidia-playground>',
        "<paidia-playground language='echo' precompute>x<template data-outputs>{}</template></paidia-playground>",
      ].join("\n"),
      {
        run: async (language, parts) => {
          seen.push(`${language}:${parts.code}`);
          return { outputs: [shows(`${parts.code}</template>`)], ended: [] };
        },
        session: none,
      },
    );
    expect(seen).toEqual(['echo:echo "a"\n  b']);
    expect(page.match(/<template data-outputs>/g)).toHaveLength(2);
    // Each output also has its static copy (D86), unless the page has one.
    expect(page.match(/<div slot="output-run" class="pg-static-output">/g)).toHaveLength(1);
    expect(page).toContain(
      '<pre class="pg-item pg-item-text">echo "a"\n  b&lt;/template&gt;</pre></div>',
    );
    expect(page).toContain('echo "skip"</paidia-playground>');
  });

  it("says the titles of a copy in the language of the page there, the site's own first (D205), and computes what an output's own element shows", async () => {
    const titles = await mkdtemp(join(tmpdir(), "titles-"));
    await mkdir(join(titles, "parts"));
    const words = { outputs: { check: { title: "Urteil" }, run: { title: "Ausgabe" } } };
    await writeFile(join(titles, "parts", "de.json"), JSON.stringify(words));
    const pkg = await mkdtemp(join(tmpdir(), "parts-"));
    await cp(join(import.meta.dirname, "..", "..", "tests", "packages", "parts"), pkg, {
      recursive: true,
    });
    await assemble(pkg, JSON.parse(await readFile(join(pkg, "source.json"), "utf8")));
    const site = await mkdtemp(join(tmpdir(), "site-"));
    const element = '<paidia-playground language="parts" precompute>out a\nok</paidia-playground>';
    await writeFile(
      join(site, "index.html"),
      `<html lang="de-CH"><body>${element}<section lang="en">${element}</section></body></html>`,
    );
    // An output on demand is computed where the page names it: here in an element of its own.
    const apart = (id: string) =>
      `<template><paidia-output for="${id}" output="tree"></paidia-output></template>
      <paidia-playground id="p" language="parts" tabs="none" precompute>ok</paidia-playground>
      <p><paidia-output for="${id}" output="run.out tree"></paidia-output></p>`;
    await writeFile(join(site, "apart.html"), apart("p"));
    await writeFile(join(site, "other.html"), apart("q"));
    const at = { playgrounds: await echoDirectory({ packages: [pkg], titles }) };
    await precomputeSite(site, at);
    const made = async (page: string) =>
      [...(await readFile(join(site, page), "utf8")).matchAll(/"output":"([a-z]+)"/g)].map(
        ([, output]) => output,
      );
    expect(await made("apart.html")).toContain("tree");
    expect(await made("other.html")).not.toContain("tree");
    const [german, english] = (await readFile(join(site, "index.html"), "utf8")).split("<section");
    const said = (html = "") =>
      [...html.matchAll(/class="pg-section-title">([^<]*)</g)].map(([, title]) => title);
    expect([said(german), said(english)]).toEqual([
      ["Urteil", "Ausgabe"],
      ["Verdict", "Output"],
    ]);
  }, 60_000);

  it("gives an element the elements it depends on, in dependency order, each once (D92)", async () => {
    const seen: string[] = [];
    const problems: string[] = [];
    const page = [
      '<paidia-playground id="a" language="echo">A</paidia-playground>',
      '<paidia-playground id="b" language="echo" depends-on="a">B</paidia-playground>',
      '<paidia-playground language="echo" depends-on="b a" precompute>C</paidia-playground>',
      '<paidia-playground language="echo" depends-on="nope" precompute>D</paidia-playground>',
      '<paidia-playground id="x" language="echo" depends-on="y" precompute>X</paidia-playground>',
      '<paidia-playground id="y" language="echo" depends-on="x">Y</paidia-playground>',
    ].join("\n");
    const out = await runPage(
      page,
      {
        run: async (_language, parts, uses) => {
          seen.push(`${parts.code}<-${uses.map((u) => `${u.language}:${u.parts.code}`).join(",")}`);
          return { outputs: [shows(parts.code)], ended: [] };
        },
        session: none,
      },
      { warn: (m) => problems.push(m) },
    );
    expect(seen).toEqual(["C<-echo:A,echo:B"]);
    expect(problems).toEqual([
      'playground #4: this playground depends on "nope", which is not a cell here',
      'playground "x": cells depend on each other: "x" -> "y" -> "x"',
    ]);
    expect(out.match(/<template data-outputs>/g)).toHaveLength(1);
  });

  it.each([
    ["a package's own directory", playgrounds],
    ["a built directory with blobs (D68)", () => echoDirectory()],
  ])(
    "run a site's marked playgrounds with the package's own workers: %s",
    async (_, make) => {
      const dir = await make();
      const site = await mkdtemp(join(tmpdir(), "site-"));
      await writeFile(
        join(site, "index.html"),
        '<main><paidia-playground language="echo" base="/" argv="-v \'a b\'" precompute>\n  echo "built"\n<template data-stdin>typed</template><template data-args>{"run": {"mode": "upper"}}</template></paidia-playground>' +
          '<paidia-playground language="missing\u001b" precompute>x</paidia-playground></main>',
      );
      const warnings: string[] = [];
      const done = await precomputeSite(site, {
        playgrounds: dir,
        timeoutMs: 10_000,
        warn: (m) => warnings.push(m),
      });
      expect(done).toMatchObject({ pages: 1, notes: 0, outputs: 1 });
      expect(warnings).toEqual([
        '1 playground is left as it is: the playgrounds have no package for "missing\\u001b"',
      ]);
      const html = await readFile(join(site, "index.html"), "utf8");
      const json = /<template data-outputs>(.*?)<\/template>/.exec(html)?.[1] ?? "";
      const [run, lines, ...more] = JSON.parse(json) as OutputSnapshot[];
      // Run: the greeting the worker streams, then the program printed back.
      expect(run).toMatchObject({
        output: "run",
        status: "ok",
        firstLine: 0,
        documentHash: documentHash(composeDocument({ code: 'echo "built"' }).text),
      });
      expect(run?.items.map((i) => i.kind)).toEqual(["text/plain", "text/x-ansi"]);
      // Then its standard input and its arguments, in the mode that the page names (D264).
      expect(run?.items[1]?.data).toMatchObject({ text: 'ECHO "BUILT"typed-v a b' });
      // Change-triggered: a table of the lines. Demand outputs are not run.
      expect(lines?.items[0]?.kind).toBe("application/vnd.playground.table+json");
      expect(more).toEqual([]);
    },
    30_000,
  );

  it("write an image once, as a file named by its hash, and link each page's copy to it (D168)", async () => {
    const site = await mkdtemp(join(tmpdir(), "site-"));
    const block = (code: string) =>
      `<paidia-playground language="echo" precompute>${code}</paidia-playground>`;
    const pages = {
      "index.html": block("image a &quot;dot&quot;") + block("image the same"),
      "docs/deep/page.html": block("image a dot"),
      "plain.html": block("x"),
    };
    await mkdir(join(site, "docs", "deep"), { recursive: true });
    for (const [name, html] of Object.entries(pages)) await writeFile(join(site, name), html);
    await precomputeSite(site, { playgrounds: await playgrounds(), timeoutMs: 20_000 });
    const files = await readdir(join(site, "paidia-images"));
    expect(files).toEqual([expect.stringMatching(/^[0-9a-f]{64}\.png$/)]);
    const bytes = await readFile(join(site, "paidia-images", files[0] as string));
    expect(`${createHash("sha256").update(bytes).digest("hex")}.png`).toBe(files[0]);
    for (const [name, up, alts] of [
      ["index.html", "", ["a &quot;dot&quot;", "the same"]],
      ["docs/deep/page.html", "../../", ["a dot"]],
      ["plain.html", "", []],
    ] as const) {
      const html = await readFile(join(site, name), "utf8");
      expect(html.match(/<img[^>]*>/g) ?? [], name).toEqual(
        alts.map(
          (alt) =>
            `<img class="pg-item pg-item-image" src="${up}paidia-images/${files[0]}" alt="${alt}" width="40" height="20">`,
        ),
      );
      // The element's own copy of the item holds the image itself.
      expect(html.includes(bytes.toString("base64")), name).toBe(alts.length > 0);
    }
  }, 30_000);

  it("paidia pages takes --timeout-ms", async () => {
    // A run never answered: the default would wait for 60 s.
    const silent = await playgrounds(undefined, (text) =>
      text.replace("if (m.id === undefined)", 'if (m.method === "playground/produce")'),
    );
    const site = await mkdtemp(join(tmpdir(), "site-"));
    const page = '<paidia-playground language="echo" precompute>built</paidia-playground>';
    await writeFile(join(site, "index.html"), page);
    const said: string[] = [];
    const io = { out: (t: string) => said.push(t), err: (t: string) => said.push(t) };
    const within = (ms: string) =>
      run(["pages", site, silent, "--only", "outputs", "--timeout-ms", ms], io);
    await within("1500");
    expect(said.join("\n")).toMatch(/1500 ms[\s\S]*outputs in 0 playgrounds/);
    expect(await within("0")).toBe(2);
  }, 30_000);

  it("compose the document by the package's terminator, as the editor does (D67)", async () => {
    const dir = await playgrounds(";;");
    const site = await mkdtemp(join(tmpdir(), "site-"));
    await writeFile(
      join(site, "index.html"),
      '<paidia-playground language="e" base="/" precompute><template data-setup>s</template>c</paidia-playground>',
    );
    await precomputeSite(site, { playgrounds: dir, timeoutMs: 10_000 });
    const html = await readFile(join(site, "index.html"), "utf8");
    expect(html).toContain("s\\n;;\\nc");
  }, 30_000);

  it("give a file that another playground makes its text, for which that one runs (D262)", async () => {
    const cell = (attributes: string, code: string) =>
      `<paidia-playground language="echo" ${attributes}>${code}</paidia-playground>`;
    const file = (name: string, from: string, output = "") =>
      `<template data-file="${name}" data-from="${from}"${output && ` data-output="${output}"`}>the page's</template>`;
    const page = [
      cell('id="style"', "two<template data-setup>set</template>"),
      cell('id="rows" precompute', "a"),
      cell('id="later"', "bcd"),
      cell(
        'id="user" notes precompute',
        `own${file("s.css", "style")}${file("r.csv", "rows", "lines")}${file("l.csv", "later", "lines")}`,
      ),
      cell('id="broken"', "!bang"),
      cell('id="without" notes precompute', `own${file("b.csv", "broken", "lines")}`),
    ].join("\n");
    const site = await mkdtemp(join(tmpdir(), "site-"));
    await writeFile(join(site, "index.html"), page);
    const warned: string[] = [];
    const options = { playgrounds: await playgrounds(), timeoutMs: 20_000 };
    await precomputeSite(site, { ...options, warn: (message) => warned.push(message) });
    const [, , user] = (await readFile(join(site, "index.html"), "utf8")).split(
      "<template data-outputs>",
    );
    expect(user).toContain("own\\n[file s.css: 7]\\n[file r.csv: 7]\\n[file l.csv: 9]");
    // The page has the rows from the start and says so, and what \`later\` shows only once it ran there.
    const made = [
      { name: "s.css", text: "set\ntwo", made: "new" as const },
      { name: "r.csv", text: "line\na\n", made: "new" as const },
    ];
    expect(user).toContain(documentHash("own", made));
    const why = 'playground "broken" gives no file: line 1 of the code: lines ended with an error';
    expect(warned).toEqual([expect.stringContaining(`playground "without": ${why}`)]);
    await expect(buildPages(site, { ...options, only: ["runs"] })).rejects.toThrow(why);
  }, 60_000);

  it("send the files beside the code and the text after it, and fail the build for a file that climbs out (D96)", async () => {
    const block =
      '<paidia-playground id="f" language="echo" notes precompute>x<template data-file="lib.echo">lib\n</template><template data-after>tail</template></paidia-playground>';
    const dir = await playgrounds(";;");
    const site = await mkdtemp(join(tmpdir(), "site-"));
    await writeFile(join(site, "index.html"), block);
    await precomputeSite(site, { playgrounds: dir, timeoutMs: 20_000 });
    // The echo package prints its document (the text after the code in it), and what it was told with it.
    const html = await readFile(join(site, "index.html"), "utf8");
    expect(html).toContain("x\\n;;\\ntail\\n\\n[file lib.echo: 4]\\n[after: 9]");

    // A path that climbs out, and two that no disk holds: the build fails, the page stays.
    for (const [page, words] of [
      [
        block.replace('"lib.echo"', '"../lib.echo"'),
        /index\.html: playground "f": a file beside the code is named "\.\.\/lib\.echo"/,
      ],
      [
        block.replace("</template>", '</template><template data-file="lib.echo/x">y</template>'),
        /index\.html: playground "f": of the files .*"lib\.echo" is a file and the directory of "lib\.echo\/x"/,
      ],
    ] as const) {
      await writeFile(join(site, "index.html"), page);
      await expect(precomputeSite(site, { playgrounds: dir, timeoutMs: 20_000 })).rejects.toThrow(
        words,
      );
      expect(await readFile(join(site, "index.html"), "utf8")).toBe(page);
    }
  }, 60_000);
});
