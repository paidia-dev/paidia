/**
 * The cells of a session computed at build time (docs/plan.md D176), over the echo fixture's real
 * worker with its `session` output run on Run: it names its run in the session and the words the
 * runs before defined (`def w`, `use w`), `size` the lines of the text it was given.
 */
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { composeDocument, documentHash } from "../data/prefix.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { METHOD } from "../protocol/index.ts";
import { run } from "./cli.ts";
import { echoDirectory, echoEngines, echoPackage } from "./fixtures.ts";
import { buildPages, type PagesOptions } from "./pages.ts";

/** The echo package, its `session` output one that Run runs, as `id` with the alias `<id>-alias`. */
const keeping = (id: string, more?: { groups: unknown[]; parts: unknown[] }) =>
  echoPackage(
    (source) => {
      Object.assign(source, { id, aliases: [`${id}-alias`] });
      const outputs = (source as { outputs: { id: string; triggers: string[] }[] }).outputs;
      for (const output of outputs) if (output.id === "session") output.triggers = ["run"];
      if (more) {
        Object.assign(source, { groups: more.groups });
        Object.assign(outputs[0] ?? {}, { parts: more.parts });
      }
    },
    // `fail`: an error, with its reason last. `die`: an answer, then the worker's end at
    // the next message. `flood`: more than a run may print, and no end. `!`: a diagnostic on its
    // line of the text sent. `sessions`: how many environments the worker holds. Hidden tests that
    // come with a run are said.
    (server) =>
      server.replace(
        '      text.split("\\n").forEach(function (l) {\n        var def',
        `      if (text === "fail") return send({ jsonrpc: "2.0", id: m.id, result: { status: "error", items: [{ kind: "text/plain", data: "a trace\\nno such word\\n" }] } });
      if (text === "die") addEventListener("message", function () { throw new Error("gone"); });
      if (text === "flood") return send({ jsonrpc: "2.0", method: "playground/items", params: { request: m.id, items: Array(${METHOD.produce.limits.runItems + 1}).fill({ kind: "text/plain", data: "x" }) } });
      var bad = text.split("\\n").findIndex(function (l) { return l === "!"; });
      if (bad >= 0) return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [{ kind: "application/vnd.playground.diagnostics+json", data: [{ range: { start: { line: bad, character: 0 }, end: { line: bad, character: 1 } }, message: "no" }] }] } });
      if (m.params.tests) said.push("tests: " + m.params.tests);
      if (text.indexOf("sessions") >= 0) said.push("sessions: " + sessions.size);
$&`,
      ),
  );

const precomputeSite = (site: string, options: PagesOptions) =>
  buildPages(site, { only: ["outputs"], ...options });

const cell = (attributes: string, code: string, language = "echo") =>
  `<paidia-playground language="${language}" ${attributes}>\n  ${code.replaceAll("\n", "\n  ")}\n</paidia-playground>`;

const tests = (of: string) => `<template data-tests>\n    of ${of}\n  </template>`;

/** A site of these pages in a directory of its own, its lines ended as on Windows: a page's text has none of it. */
async function siteOf(pages: Record<string, string[]>): Promise<string> {
  const site = await mkdtemp(join(tmpdir(), "site-"));
  for (const [name, cells] of Object.entries(pages))
    await writeFile(join(site, name), cells.join("\n").replaceAll("\n", "\r\n"));
  return site;
}

/** What each playground with an id shows in its `session` output, as the page holds it. */
async function shown(
  site: string,
  page: string,
): Promise<Record<string, OutputSnapshot | undefined>> {
  const html = await readFile(join(site, page), "utf8");
  return Object.fromEntries(
    [...html.matchAll(/ id="(.*?)"([\s\S]*?)<\/paidia-playground>/g)].map(([, id, inner]) => {
      const json = /<template data-outputs>(.*?)<\/template>/.exec(inner as string)?.[1];
      const list = json === undefined ? [] : (JSON.parse(json) as OutputSnapshot[]);
      return [id, list.find((s) => s.output === "session")];
    }),
  );
}

const said = (all: Record<string, OutputSnapshot | undefined>) =>
  Object.fromEntries(
    Object.entries(all).map(([id, s]) => [
      id,
      String(s?.items[0]?.data).replace(/^session \S+: /, ""),
    ]),
  );

describe("the cells of a session, computed at build time", () => {
  it.each(["in this process", "through a remote"])(
    "run in one environment, in the page's order, and only the marked ones are written: %s",
    async (where) => {
      const packages = [await keeping("echo"), await keeping("other")];
      const playgrounds = await echoDirectory({ packages });
      const notebook = [
        cell(
          'id="a" session="nb" notes',
          `${tests("a")}<template data-after>only its own</template>def w`,
        ),
        cell('id="b" session="nb" precompute', "use w", "echo-alias"),
        // Another name, another scope, another language: nothing of `nb`'s.
        cell('id="name" session="nb2" precompute', "use w"),
        // The sessions before this one ended: the worker holds only its own.
        cell('id="scope" session="nb" scope="s" precompute', "use w\nsessions"),
        cell('id="language" session="nb" precompute', "use w", "other"),
        // What it builds on ran there, `d` first though it comes later: only its own code is sent,
        // after what is outside the session.
        cell('id="helper"', "def u"),
        cell(
          'id="c" session="nb" depends-on="a helper d" precompute',
          `${tests("c")}use w\nuse v\nuse u\nsize`,
        ),
        cell('id="d" session="nb"', "def v"),
        // Sent without the cell it builds on: its places count from its own first line.
        cell('id="e" session="nb" depends-on="a b" precompute', "use w\n!"),
        cell('id="alone" depends-on="a" precompute', `${tests("alone")}use w`),
        // After the last marked one: it does not run, or its failure would be heard.
        cell('session="nb"', "fail"),
      ];
      const site = await siteOf({
        "index.html": notebook,
        "same.html": notebook,
        // The first cell is another: the second, the same as above, shows what comes of that.
        "changed.html": [
          cell('id="a" session="nb"', "def other"),
          cell('id="b" session="nb" depends-on="a" precompute', "use w"),
          cell('id="c" session="nb" depends-on="b" precompute', "image a dot"),
        ],
        // `d` runs first, as `c` builds on it: named there, `c` or `e` would be a cycle.
        "later.html": [
          cell('id="c" session="nb" depends-on="d"', "use w"),
          cell('id="e" session="nb" precompute', "use w"),
          cell('id="d" session="nb" precompute', "def w"),
        ],
      });
      const heard: string[] = [];
      const io = { out: (t: string) => heard.push(t), err: (t: string) => heard.push(t) };
      const [first] = packages;
      const engines =
        where === "through a remote" ? ["--engines", await echoEngines(first as string)] : [];
      // The engines directory holds one package: through it, the other language has no engine.
      if (engines.length > 0)
        for (const page of ["index.html", "same.html"])
          await writeFile(
            join(site, page),
            notebook.filter((c) => !c.includes('"other"')).join("\n"),
          );
      expect(await run(["pages", site, playgrounds, "--only", "outputs", ...engines], io)).toBe(0);
      const all = await shown(site, "index.html");
      expect(said(all)).toMatchObject({
        a: "undefined",
        b: "run 2\nw: defined",
        name: "run 1\nw: undefined",
        scope: "run 1\nsessions: 1\nw: undefined",
        ...(engines.length > 0 ? {} : { language: "run 1\nw: undefined" }),
        // Its own tests, not those of what it builds on.
        c: "run 4\ntests: of c\nw: defined\nv: defined\nu: defined\nsize: 5",
        alone: "run 1\ntests: of alone\nw: defined",
        d: "undefined",
      });
      // Run once for both pages: the very same sessions.
      expect(await shown(site, "same.html")).toEqual(all);
      expect(said(await shown(site, "changed.html"))).toEqual({
        a: "undefined",
        b: "run 2\nw: undefined",
        c: "run 3",
      });
      // An image a cell shows is a file of the site too, linked from the page's copy (D168).
      const [image] = await readdir(join(site, "paidia-images"));
      expect(image).toMatch(/^[0-9a-f]{64}\.png$/);
      expect(await readFile(join(site, "changed.html"), "utf8")).toContain(
        `<img class="pg-item pg-item-image" src="paidia-images/${image}" alt="a dot"`,
      );
      const filled = engines.length > 0 ? 16 : 18;
      const add = (page: string, cells: string) =>
        `${join(site, page)}: session "nb": Run on the page runs only the cells that depends-on names, so a reader can get other results than the ones written here. Add all of these to depends-on: ${cells}`;
      // What the page's Run would not run first is said, with what to write: `e` reaches `a`, `b`
      // and `d` through `c`.
      expect(heard.toSorted()).toEqual(
        [
          `4 pages written: outputs in ${filled} playgrounds`,
          ...["index.html", "same.html"].map((page) =>
            add(page, 'playground "b": a; playground "c": b; playground "e": c'),
          ),
          add("later.html", 'playground "e": c'),
        ].toSorted(),
      );
      expect(all["e"]).toMatchObject({
        firstLine: 0,
        items: [{ data: [{ range: { start: { line: 1, character: 0 } } }] }],
      });
      // The hash of the whole document, by which the element knows a changed one.
      const code = "def w\ndef u\ndef v\nuse w\nuse v\nuse u\nsize";
      expect(all["c"]).toMatchObject({
        snapshot: 1,
        language: "echo",
        status: "ok",
        documentHash: documentHash(composeDocument({ code }).text),
      });
      expect(await readFile(join(site, "index.html"), "utf8")).toContain(
        '<div slot="output-session" class="pg-static-output">',
      );
    },
    60_000,
  );

  it("end at a cell that fails, which is named with its page, and what comes after it is left out", async () => {
    const playgrounds = await echoDirectory({
      packages: [await keeping("echo"), await keeping("other")],
    });
    const failing = (code: string, more = 'depends-on="a"') => [
      cell('id="a" session="nb" precompute', "def w"),
      cell(`id="b" session="nb" ${more} precompute`, code),
      cell('id="c" session="nb" precompute', "use w"),
      cell('session="nb" precompute', "use w"),
      // Another session of the page, after the failure.
      cell('id="z" session="other" precompute', "use w"),
    ];
    const site = await siteOf({
      "error.html": failing("fail"),
      "crash.html": failing("die"),
      "missing.html": failing("x", 'depends-on="nowhere"'),
      "timeout.html": failing("hang"),
      "unread.html": failing("x").map((c) => c.replace('language="echo" id="b"', 'id="b"')),
      "flood.html": failing("flood"),
      "stranger.html": [
        // Only in a worker of its own language's package would it run, and fail there.
        cell('id="o" session="nb"', "fail", "other"),
        ...failing("x", 'depends-on="o"'),
      ],
    });
    const heard: string[] = [];
    await precomputeSite(site, { playgrounds, timeoutMs: 5000, warn: (m) => heard.push(m) });
    const results = Object.fromEntries(
      await Promise.all(
        ["error", "crash", "missing", "timeout", "flood", "unread", "stranger"].map(
          async (page) => [page, said(await shown(site, `${page}.html`))],
        ),
      ),
    ) as Record<string, Record<string, string>>;
    const one = { a: "run 1", b: "undefined", c: "undefined", z: "run 1\nw: undefined" };
    // An error the program shows is its own result, written as without a session.
    expect(results["error"]).toEqual({ ...one, b: "a trace\nno such word\n" });
    expect(results["missing"]).toEqual(one);
    expect(results["timeout"]).toEqual(one);
    expect(results["flood"]).toEqual(one);
    expect(results["unread"]).toEqual(one);
    expect(results["stranger"]).toEqual({ o: "undefined", ...one });
    // It answered before its worker went: the next run is what found the environment gone.
    expect(results["crash"]).toEqual({ ...one, b: "run 2" });
    const file = (page: string) => `${join(site, `${page}.html`)}: `;
    const last = (names: string) => ` (left without outputs: ${names})`;
    expect(heard.toSorted()).toEqual(
      [
        `${file("error")}playground "b" failed in the session "nb": session ended with an error: no such word${last('playground "c", playground #4')}`,
        `${file("crash")}playground "c" failed in the session "nb": the package's workers stopped and started again${last('playground "c", playground #4')}`,
        `${file("flood")}playground "b" failed in the session "nb": session: playground/produce: more than ${METHOD.produce.limits.runItems} items, ${METHOD.produce.limits.runLines} lines or ${METHOD.produce.limits.runLength} characters in one run, so the output stops here; the package's workers stopped and started again${last('playground "b", playground "c", playground #4')}`,
        `${file("missing")}playground "b" failed in the session "nb": "b" depends on "nowhere", which is not a cell here${last('playground "b", playground "c", playground #4')}`,
        `${file("unread")}playground "b" failed in the session "nb": it names no language${last('playground "b", playground "c", playground #4')}`,
        `${file("stranger")}playground "b" failed in the session "nb": a "other" cell cannot be used by a echo cell${last('playground "b", playground "c", playground #5')}`,
        `${file("timeout")}playground "b" failed in the session "nb": session: playground/produce took longer than 5000 ms${last('playground "b", playground "c", playground #4')}`,
      ].toSorted(),
    );
  }, 60_000);

  it("have the copy the element shows first, a group's or a part's, as a playground alone has (D174)", async () => {
    const echo = await keeping("echo", {
      groups: [{ id: "both", title: "All", shows: ["run", "session"] }],
      parts: [
        { id: "text", title: "Text", kinds: ["text/plain", "text/x-ansi"] },
        { id: "pictures", title: "Pictures", kinds: ["image/png"] },
        {
          id: "rest",
          title: "Rest",
          kinds: ["application/vnd.playground.file+json", "application/mathml+xml"],
        },
      ],
    });
    const site = await siteOf({
      "index.html": [
        cell('id="a" session="nb" precompute', "image a dot"),
        // It ends the package's workers: the copies before it are written all the same.
        cell('id="b" session="nb" depends-on="a" precompute', "flood"),
        cell('id="c" precompute', "image a dot"),
        cell('id="d" session="other" tabs="run.pictures" precompute', "image a dot"),
      ],
    });
    const playgrounds = await echoDirectory({ packages: [echo] });
    await precomputeSite(site, { playgrounds, timeoutMs: 5000, warn: () => {} });
    const html = await readFile(join(site, "index.html"), "utf8");
    const copies = (id: string) => {
      const inner = html.split(` id="${id}"`)[1]?.split("</paidia-playground>")[0] ?? "";
      return [...inner.matchAll(/<div slot="output-(.*?)".*?(?=<div slot|\s*$)/gs)].map((m) => [
        m[1],
        ...[...m[0].matchAll(/pg-section-title">(.*?)<|src="(paidia-images)/g)].map(
          ([, title, image]) => title ?? image,
        ),
      ]);
    };
    const group = ["both", "Output", "paidia-images", "Session"];
    expect(copies("a")[0]).toEqual(group);
    expect(copies("c")[0]).toEqual(group);
    expect(copies("b")).toEqual([]);
    expect(copies("d")[0]).toEqual(["run.pictures", "paidia-images"]);
  }, 60_000);

  it("all run where the step `runs` asks: past one that is meant to fail, up to one that is not", async () => {
    const playgrounds = await echoDirectory({ packages: [await keeping("echo")] });
    const cells = (failing: string) => [
      cell('id="a" session="nb"', "def w"),
      cell('id="b" session="nb" data-build="untested"', "def v"),
      cell('id="c" session="nb" data-build="fails"', "fail"),
      cell('id="d" session="nb" precompute', "use w\nuse v"),
      cell('id="e" session="nb"', failing),
      cell('id="f" session="nb"', "use w"),
    ];
    const only = ["outputs", "runs"] as const;
    const heard: string[] = [];
    const options = { playgrounds, only, warn: (m: string) => heard.push(m) };
    const good = await siteOf({ "index.html": cells("use w") });
    expect(await buildPages(good, options)).toMatchObject({ outputs: 1, runs: 5, untested: 1 });
    expect(said(await shown(good, "index.html"))["d"]).toBe("run 3\nw: defined\nv: undefined");
    expect(heard).toEqual([expect.stringMatching(/depends-on: playground "d": a, c$/)]);
    const bad = await siteOf({ "index.html": cells("fail") });
    await expect(buildPages(bad, options)).rejects.toThrow(
      'playground "e" failed in the session "nb": session ended with an error: no such word (not run: playground "f")\n    a trace\n    no such word\n',
    );
  }, 60_000);

  it("give what they show as a file to a playground outside the session, and not to one in it (D262)", async () => {
    const playgrounds = await echoDirectory({ packages: [await keeping("echo")] });
    const file = `<template data-file="b.txt" data-from="b" data-output="session"></template>`;
    const page = [
      cell('id="a" session="nb"', "def w"),
      cell('id="b" session="nb"', "use w"),
      cell('id="c" notes precompute', `c${file}`),
      cell('session="nb" notes precompute', `d${file}`),
    ];
    const site = await siteOf({ "index.html": page });
    const heard: string[] = [];
    await precomputeSite(site, { playgrounds, warn: (message) => heard.push(message) });
    const html = await readFile(join(site, "index.html"), "utf8");
    // "session build:1: run 2" and "w: defined": the environment of the session.
    expect(html).toContain("c\\n[file b.txt: 33]");
    expect(heard).toEqual([expect.stringContaining("both run in a session")]);
  }, 60_000);

  it("run alone, and it is said, where the package keeps no session or the name is none", async () => {
    const cells = [
      cell('id="a" session="nb" precompute', "def w"),
      cell('id="b" session="no name" precompute', "use w"),
      cell('id="c" session="nb" precompute', "use w", "nothing"),
      '<paidia-playground id="d" session="none" precompute>x</paidia-playground>',
      '<paidia-playground id="e" precompute>x</paidia-playground>',
    ];
    const site = await siteOf({ "index.html": cells });
    const heard: string[] = [];
    // The echo package's `session` output is one that Run does not run.
    const done = await precomputeSite(site, {
      playgrounds: await echoDirectory(),
      warn: (m) => heard.push(m),
    });
    expect(done).toMatchObject({ pages: 1, notes: 0, outputs: 2 });
    const page = `${join(site, "index.html")}: `;
    expect(heard).toEqual([
      `${page}playground "b": "no name" is no name of a session (letters, digits, ".", "_" and "-", at most 64, a letter or digit first): it runs without one`,
      `${page}session "nb": no output of echo that Run runs keeps a session, so each playground runs alone, here and on the page: playground "a"`,
      `${page}playground "d": it names no language`,
      `${page}playground "e": it names no language`,
      '1 playground is left as it is: the playgrounds have no package for "nothing"',
    ]);

    // What fails the build names its place, in a session as alone.
    const named = '<template data-file="/lib">x</template>def w';
    const noted = 'session="nb" notes precompute';
    for (const packages of [[await keeping("echo")], undefined]) {
      const wrong = await siteOf({ "index.html": [cell(noted, named)] });
      const playgrounds = await echoDirectory(packages ? { packages } : {});
      await expect(precomputeSite(wrong, { playgrounds, warn: () => {} })).rejects.toThrow(
        `${join(wrong, "index.html")}: playground #1: a file beside the code is named "/lib"`,
      );
    }
  }, 60_000);

  it("run by the variants that a playground leaves, alone and together (D160)", async () => {
    const pkg = await echoPackage(
      (source) => {
        const { outputs, workers } = source as unknown as {
          outputs: { id: string; triggers: string[] }[];
          workers: { variants: { requires?: string[] }[] }[];
        };
        for (const output of outputs) if (output.id === "session") output.triggers = ["run"];
        for (const { variants } of workers)
          variants.unshift({ ...variants[0], requires: ["threads"] });
      },
      (server) =>
        server.replace(
          'var said = ["session "',
          'var said = [(crossOriginIsolated ? "threads " : "single ") + "session "',
        ),
    );
    const playgrounds = await echoDirectory({ packages: [pkg] });
    const site = await siteOf({
      "index.html": [
        cell('id="any" precompute', "x"),
        cell('id="single" variant="single" precompute', "x"),
        cell('id="threads" variant="threads" precompute', "x"),
        cell('id="unread" variant="fast" precompute', "x"),
        // Those that leave the same variants share an engine on the page, and so an environment here.
        cell('id="a" session="nb" precompute', "def w"),
        cell('id="b" session="nb" variant="single" precompute', "use w"),
        cell('id="c" session="nb" variant="1" depends-on="b a" precompute', "use w"),
      ],
    });
    await precomputeSite(site, { playgrounds });
    const all = await shown(site, "index.html");
    const text = (id: string) => String(all[id]?.items[0]?.data).replace(/session \S+: /, "");
    expect(Object.fromEntries(Object.keys(all).map((id) => [id, text(id)]))).toEqual({
      any: "threads run 1",
      single: "single run 1",
      threads: "threads run 1",
      unread: "threads run 1",
      a: "threads run 1",
      b: "single run 1\nw: undefined",
      // What it builds on in another engine goes with its own text.
      c: "single run 2\nw: defined",
    });

    // One that leaves no variant runs nowhere, on the page as here.
    for (const session of ["", 'session="nb"']) {
      const wrong = await siteOf({
        "index.html": [cell(`id="w" ${session} variant="7" precompute`, "x")],
      });
      await expect(precomputeSite(wrong, { playgrounds })).rejects.toThrow(
        'index.html: playground "w": its variant "7" leaves none of the 2 variants of echo',
      );
    }
  }, 60_000);
});
