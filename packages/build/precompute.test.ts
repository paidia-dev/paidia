import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { composeDocument, documentHash } from "../data/prefix.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { run } from "./cli.ts";
import { echoDirectory, echoEngines, echoPackage } from "./fixtures.ts";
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

  it("says the titles of a copy in the language of the page there, the site's own first (D205)", async () => {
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
    const at = { playgrounds: await echoDirectory({ packages: [pkg], titles }) };
    await precomputeSite(site, at);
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
      'playground "x": cells depend on each other: x -> y -> x',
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
        '<main><paidia-playground language="echo" base="/" argv="-v \'a b\'" precompute>\n  echo "built"\n<template data-stdin>typed</template></paidia-playground>' +
          '<paidia-playground language="missing" precompute>x</paidia-playground></main>',
      );
      const warnings: string[] = [];
      const done = await precomputeSite(site, {
        playgrounds: dir,
        timeoutMs: 10_000,
        warn: (m) => warnings.push(m),
      });
      expect(done).toMatchObject({ pages: 1, notes: 0, outputs: 1 });
      expect(warnings).toEqual([
        "1 playground is left out: the playgrounds have no package for missing",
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
      // Then its standard input and its arguments.
      expect(run?.items[1]?.data).toMatchObject({ text: 'echo "built"typed-v a b' });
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

  it("paidia pages takes --engines and --timeout", async () => {
    const page = '<paidia-playground language="echo" precompute>built</paidia-playground>';
    const precompute = async (dir: string, ...options: string[]) => {
      const site = await mkdtemp(join(tmpdir(), "site-"));
      await writeFile(join(site, "index.html"), page);
      const said: string[] = [];
      const io = { out: (t: string) => said.push(t), err: (t: string) => said.push(t) };
      const exit = await run(["pages", site, dir, "--only", "outputs", ...options], io);
      const html = await readFile(join(site, "index.html"), "utf8");
      return { exit, said: said.join("\n"), html };
    };
    // The worker's file is only in the engine: nothing but the remote can run it.
    const dir = await echoDirectory();
    const engines = await echoEngines(await echoPackage());
    for (const blob of await readdir(join(dir, "blobs")))
      if (blob.endsWith(".js")) await writeFile(join(dir, "blobs", blob), "");
    expect((await precompute(dir, "--timeout", "1500")).said).toMatch(/outputs in 0 playgrounds/);
    const done = await precompute(dir, "--engines", engines);
    expect(done).toMatchObject({
      exit: 0,
      said: "1 page written: outputs in 1 playground",
    });
    expect(done.html).toContain("data-outputs");
    // A run never answered: the default would wait for 60 s.
    const silent = await playgrounds(undefined, (text) =>
      text.replace("if (m.id === undefined)", 'if (m.method === "playground/produce")'),
    );
    const late = await precompute(silent, "--timeout", "1500");
    expect(late.said).toMatch(/1500 ms[\s\S]*outputs in 0 playgrounds/);
    expect((await precompute(dir, "--timeout", "0")).exit).toBe(2);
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

  it("send the files beside the code and the text after it to a worker that names files, and fail the build for one that does not (D96)", async () => {
    const block =
      '<paidia-playground id="f" language="echo" notes precompute>x<template data-file="lib.echo">lib\n</template><template data-after>tail</template></paidia-playground>';
    // It prints what it was told with the document too, as on a page (D179).
    const dir = await playgrounds(";;", (s) =>
      s.replace(
        "if (m.params.stdin !== undefined) text",
        'var c = contexts[m.params.textDocument.uri]; text += "[told " + [c.firstLine, c.codeStart, c.afterLength, c.files[0].name] + "]"; $&',
      ),
    );
    const site = await mkdtemp(join(tmpdir(), "site-"));
    await writeFile(join(site, "index.html"), block);
    await precomputeSite(site, { playgrounds: dir, timeoutMs: 20_000 });
    // The echo package prints its document (the text after the code in it) and each context it was sent.
    const html = await readFile(join(site, "index.html"), "utf8");
    expect(html).toContain(
      "x\\n;;\\ntail\\n\\n[file lib.echo: 4]\\n[after after: 4][told 0,0,9,lib.echo]",
    );

    // A path that climbs out, and a package whose workers name no feature: the build fails, the page stays.
    for (const [page, edit, why] of [
      [
        block.replace('"lib.echo"', '"../lib.echo"'),
        undefined,
        /a file beside the code is named "\.\.\/lib\.echo"/,
      ],
      [
        block,
        (s: string) => s.replace('features: ["files", "documentContext"]', "features: []"),
        /it has files beside the code, and the workers of echo do not name the feature "files"/,
      ],
    ] as const) {
      const bare = await playgrounds(undefined, edit);
      const other = await mkdtemp(join(tmpdir(), "site-"));
      await writeFile(join(other, "index.html"), page);
      await expect(precomputeSite(other, { playgrounds: bare, timeoutMs: 20_000 })).rejects.toThrow(
        new RegExp(`index\\.html: playground "f": ${why.source}`),
      );
      expect(await readFile(join(other, "index.html"), "utf8")).toBe(page);
    }
  }, 60_000);
});
