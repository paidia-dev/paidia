import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { beforeAll, expect, test } from "vitest";
import { type Languages, type Pack, settingsOf } from "../element/pack.ts";
import type { DirectoryIndex, Manifest } from "../protocol/index.ts";
import { filesIn } from "./built-files.ts";
import { echoPackage, fakeCdn } from "./fixtures.ts";
import { type ElementNode, elementsIn, parse } from "./html.ts";
import { type PackOptions, packPage, writePack } from "./pack.ts";
import { verifyPack } from "./verify-pack.ts";

/** What would end a script's element, or read otherwise in another encoding. */
const AWKWARD = 'export const text = "</script><!-- <script> é \u2028 𝔸 \\n";\n';

let options: PackOptions;
beforeAll(async () => {
  const packages = [await echoPackage()];
  options = { cdn: await fakeCdn({ "define.js": AWKWARD }), packages, version: "1.2.3" };
});

const directory = () => mkdtemp(join(tmpdir(), "pack-"));

/** What the script gives its `start()`, run as a browser runs a classic one, with what else the page has. */
function startedBy(script: string, has = {}): Pack {
  const page: { started?: Pack } = { ...has };
  runInNewContext(script, page);
  if (page.started === undefined) throw new Error("the script did not start");
  return page.started;
}

/** What the page's `fetch` for the pack answers for a path. */
const answerOf = (pack: Languages, path: string): Promise<Response> =>
  (settingsOf(pack).sources[0] as { fetch: (url: URL) => Promise<Response> }).fetch(
    new URL(path, pack.base),
  );

const hashOf = async (answer: Response) =>
  createHash("sha256").update(new Uint8Array(await answer.arrayBuffer()));

test("a folder's script holds the modules, the frames and each file that a page asks for", async () => {
  const out = join(await directory(), "paidia");
  expect((await writePack(out, options)).ids).toEqual(["echo"]);
  const script = await readFile(join(out, "pack.js"), "utf8");
  // A classic script has the page's encoding, and may stand in the page itself.
  expect(script).toMatch(/^[\n -~]*$/);
  expect(script).not.toMatch(/<\/script|<!--/);
  const pack = startedBy(script);
  expect(pack.modules["@paidia/core/cdn/mapped/define.js"]).toBe(AWKWARD);
  // The settings come first, whichever name a page imports; the loader, which loads from a network, is not there.
  expect(pack.modules["@paidia/core/element/define"]).toBe(
    'import "@paidia/core/pack";\nexport * from "@paidia/core/cdn/mapped/define.js";\n',
  );
  expect(Object.keys(pack.modules).join()).not.toContain("loader");
  expect(Object.keys(pack.frames).sort()).toEqual(["eval", "plain", "render", "wasm"]);
  // The chain of hashes, as a page follows it: the index, a manifest, its files.
  const answer = await answerOf(pack, "index.json");
  expect(`sha256-${(await hashOf(answer.clone())).digest("base64")}`).toBe(pack.integrity);
  const index = (await answer.json()) as DirectoryIndex;
  const [entry] = index.packages;
  const manifest = (await (await answerOf(pack, `${entry?.path}manifest.json`)).json()) as Manifest;
  for (const { hash, path } of manifest.workers.flatMap((w) => w.variants.flatMap((v) => v.files)))
    expect(
      (await hashOf(await answerOf(pack, `blobs/${hash}${/\.[^.]*$/.exec(path)}`))).digest("hex"),
    ).toBe(hash);
  expect((await answerOf(pack, "elsewhere.json")).status).toBe(404);
  expect((await answerOf(pack, "https://example.org/index.json")).status).toBe(404);
  // Beside it what nothing asks for, and the sheets.
  expect(await filesIn(out)).toEqual(
    expect.arrayContaining(["LICENSE-MIT.txt", "element/static.css", "files.json", "licenses.txt"]),
  );
  // Another build replaces it, unless somebody put a file there.
  await writePack(out, options);
  await writeFile(join(out, "mine.txt"), "mine");
  await expect(writePack(out, options)).rejects.toThrow("holds what no build wrote: mine.txt");
});

test("a module for a page's own bundler gives `configure()` the languages, and holds no element", async () => {
  const out = join(await directory(), "pack");
  await writePack(out, options, { module: true });
  const module = await readFile(join(out, "pack.js"), "utf8");
  // The build's code is text here (`fakeCdn`): what it is given is what the module exports.
  const loaded: string[] = [];
  const load = async (path: string) => {
    loaded.push(path);
    const part = await readFile(join(out, path), "utf8");
    return { default: startedBy(part.replace("export default ", "started=")) };
  };
  const text = module.replace("\nexport default ", "\nstarted=").replaceAll("import(", "load(");
  const languages = startedBy(text, { load });
  const settings = settingsOf(languages);
  expect(Object.keys(settings).sort()).toEqual(["frameDocument", "frames", "sources"]);
  expect(await settings.frameDocument("wasm")).toContain("Content-Security-Policy");
  const answer = await answerOf(languages, "index.json");
  expect(`sha256-${(await hashOf(answer.clone())).digest("base64")}`).toBe(languages.integrity);
  // What a page reads first is there; a file of the language is loaded once it is asked for, with those beside it.
  const [entry] = ((await answer.json()) as DirectoryIndex).packages;
  const manifest: Manifest = await (
    await answerOf(languages, `${entry?.path}manifest.json`)
  ).json();
  expect(loaded).toEqual([]);
  const [file] = manifest.workers[0]?.variants[0]?.files ?? [];
  const blob = `${file?.hash}${/\.[^.]*$/.exec(file?.path ?? "")}`;
  expect((await hashOf(await answerOf(languages, `blobs/${blob}`))).digest("hex")).toBe(file?.hash);
  expect((await answerOf(languages, `${entry?.path}none.txt`)).status).toBe(404);
  expect(loaded).toEqual([`./parts/${blob}.js`, `./parts/${entry?.path.split("/")[1]}.js`]);
  expect(module).not.toContain("mapped/");
  const files = await filesIn(out);
  expect(files).toEqual(expect.arrayContaining(loaded.map((path) => path.slice("./".length))));
  expect(files.filter((path) => !path.startsWith("parts/"))).toEqual([
    "LICENSE-APACHE.txt",
    "LICENSE-MIT.txt",
    "files.json",
    "licenses.md",
    "licenses.txt",
    "pack.d.ts",
    "pack.js",
  ]);
});

test("what only a variant with threads needs is left out, and a package that needs more is refused", async () => {
  const threads = await echoPackage(({ workers }) => {
    const [worker] = workers;
    const [variant] = worker?.variants ?? [];
    if (worker && variant)
      worker.variants = [
        { ...variant, requires: ["threads"], files: ["server.js", "data/farewell.txt"] },
        { ...variant, files: ["server.js", "data/greeting.txt"] },
      ];
  });
  const packs = async (change: Parameters<typeof echoPackage>[0]) =>
    writePack(join(await directory(), "out"), {
      ...options,
      packages: [await echoPackage(change)],
    });
  const out = join(await directory(), "paidia");
  await writePack(out, { ...options, packages: [threads] });
  const { files } = startedBy(await readFile(join(out, "pack.js"), "utf8"));
  const texts = Object.keys(files).filter((path) => /^blobs\/.*\.txt$/.test(path));
  const greeting = await readFile(join(threads, "data", "greeting.txt"));
  expect(texts).toEqual([`blobs/${createHash("sha256").update(greeting).digest("hex")}.txt`]);
  await expect(
    packs(({ workers }) => {
      for (const worker of workers)
        for (const variant of worker.variants) variant.requires = ["threads"];
    }),
  ).rejects.toThrow("Echo runs only with threads");
  await expect(
    packs(({ workers }) => {
      for (const worker of workers)
        Object.assign(worker, { variants: [], remote: { build: "0".repeat(64) } });
    }),
  ).rejects.toThrow("Echo runs on a server");
});

const PAGE = `<!doctype html>
<HTML lang=en><head><title>&eacute;</title>
<link rel=stylesheet href=.././p/element/static.css media=screen>
<link rel="stylesheet" href="own.css"><link rel="canonical" href="https://example.org/">
<style>@import "a.css"; p { background: url(b.png) url('data:,x') }</style>
<script defer src="../p/pack.js?v=1"></script>
<script type="module">import "@paidia/core/element/define";</script>
<script type="module">
  // From "./comment.js".
  import "./own.js";
  const { x } = await import('../x.js'), y = "./text.js";</script>
<body><paidia-playground language="echo">x</paidia-playground>
<img src="c.png" srcset="c.png 1x, d,1.png 2x"><video poster="e.jpg"></video><object data="f.svg"></object>
<svg><image href="g.png"/></svg><a href="h.html" style="background: url(i.png)">$& stays</a>`;

test("a page gets the script, the sheets and the licences in it, and stays as it is written", async () => {
  const dir = await directory();
  const [page, out] = [join(dir, "page.html"), join(dir, "out", "one.html")];
  await writeFile(page, PAGE);
  expect(await packPage(page, out, options)).toMatchObject({
    asks: [
      ...["own.css", "a.css", "b.png", "./own.js", "../x.js"],
      ...["c.png", "d,1.png", "e.jpg", "f.svg", "g.png", "i.png"],
    ],
    moved: true,
  });
  expect(await filesIn(dir)).toEqual(["out/one.html", "page.html"]);
  const html = await readFile(out, "utf8");
  const elements = [...elementsIn(parse(html))];
  const textOf = (element: ElementNode | undefined) =>
    element ? html.slice(element.from, element.to) : "";
  const [script] = elements.filter(({ tag }) => tag === "script");
  expect([...(script?.attributes.keys() ?? [])]).toEqual([]);
  expect(startedBy(textOf(script)).modules["@paidia/core/cdn/mapped/define.js"]).toBe(AWKWARD);
  const [style] = elements.filter(({ tag }) => tag === "style");
  expect(style?.attributes.get("media")?.text).toBe("screen");
  expect(textOf(style).trim()).toBe('.static.css > a::after { content: "é" }');
  const licences = elements.find(
    ({ attributes }) => attributes.get("id")?.text === "paidia-licenses",
  );
  const [text] = licences?.children.find((child) => "tag" in child)?.children ?? [];
  expect(text).toMatchObject({
    text: expect.stringContaining("==== LICENSE-MIT.txt\n\nLICENSE-MIT.txt\n"),
  });
  // The rest, between what was put in.
  const places = [script, style, licences].map((element) => element?.outer ?? { from: 0, to: 0 });
  const rest = places
    .sort((a, b) => b.from - a.from)
    .reduce((left, { from, to }) => left.slice(0, from) + left.slice(to), html);
  expect(rest.trimEnd()).toBe(
    PAGE.replace("<link rel=stylesheet href=.././p/element/static.css media=screen>", "").replace(
      '<script defer src="../p/pack.js?v=1"></script>',
      "",
    ),
  );
  // An earlier one is replaced, and nothing else.
  await packPage(page, out, options);
  await expect(packPage(page, page, options)).rejects.toThrow("is the page itself");
  await writeFile(out, "<p>mine</p>");
  await expect(packPage(page, out, options)).rejects.toThrow("holds no pack to replace");
  await writeFile(page, Buffer.from(PAGE.replace("stays", "blé"), "latin1"));
  await expect(packPage(page, join(dir, "other.html"), options)).rejects.toThrow("not in UTF-8");
  await writeFile(page, "<p>no pack</p>");
  await expect(packPage(page, join(dir, "other.html"), options)).rejects.toThrow(
    'loads no pack.js: a page has one <script src="pack.js"></script>',
  );
});

test("the check names what keeps a page's playgrounds from running from a disk", async () => {
  const site = await directory();
  await writePack(join(site, "paidia"), options);
  const PACK = '<script src="paidia/pack.js"></script>';
  const MODULE = '<script type="module">import "@paidia/core/element/define";</script>';
  const PLAY = '<paidia-playground language="echo">x</paidia-playground>';
  const problems = async (html: string) => {
    await writeFile(join(site, "page.html"), html);
    const [found, alone] = [
      await verifyPack(site, "/paidia/"),
      await verifyPack(join(site, "page.html")),
    ];
    const failed = (findings = found) =>
      (findings ?? []).filter(({ ok }) => !ok).map(({ message }) => message);
    // The page alone comes to the same.
    expect(failed(alone)).toEqual(failed(found));
    return failed();
  };
  const sheet = '<link rel="stylesheet" href="paidia/element/static.css">';
  const own =
    '<script type="importmap">{"imports":{"a/":"data:,"}}</script><script type="module">import "a/b";</script>';
  expect(await problems(`${sheet}${PACK}${MODULE}${own}${PLAY}`)).toEqual([]);
  expect(await verifyPack(join(site, "page.html"))).toContainEqual(
    expect.objectContaining({
      ok: true,
      warning: true,
      message: expect.stringMatching(/Firefox 162/),
    }),
  );
  const table: Record<string, RegExp> = {
    [`${MODULE}${PLAY}`]: /^loads no pack: write <script src="…\/pack.js">/,
    [`<template>${PACK}</template>${MODULE}${PLAY}`]: /^loads no pack/,
    [`${MODULE}${PACK}${PLAY}`]: /before the pack: put the pack first/,
    [`${own}${PACK}${MODULE}${PLAY}`]: /before the pack: put the pack first/,
    [`${PACK}${PACK}${MODULE}${PLAY}`]: /more than one pack/,
    [`<script type="module" src="paidia/pack.js"></script>${PLAY}`]: /as a module/,
    [`<script defer src="paidia/pack.js"></script>${MODULE}${PLAY}`]: /leave out async and defer/,
    [`${PACK}<script type="module" src="own.js"></script>${PLAY}`]:
      /loads the module own.js, which no browser reads/,
    [`${PACK}<script type="module">import { own } from "./own.js";</script>${PLAY}`]:
      /^imports \.\/own\.js, which no browser reads/,
    [`${PACK}<script type="module">import { t } from "@paidia/core/i18n";</script>${PLAY}`]:
      /^imports @paidia\/core\/i18n, which is not in the pack: it has @paidia\/core\/element,/,
    [`${PACK}<script type="module">import { keymap } from "@codemirror/view";</script>${PLAY}`]:
      /^imports @codemirror\/view, a name that nothing on the page explains: bundle it/,
    [`${PACK}<script src="https://example.org/a.js"></script>${PLAY}`]:
      /not there without a network/,
    [`${PACK}<link rel="stylesheet" href="/own.css">${PLAY}`]: /at the disk's root.*\.\.\/own\.css/,
    [`${PACK}<script src="own.js"></script>${PLAY}`]: /loads own.js, which is not there/,
    [`<head><meta http-equiv="Content-Security-Policy" content="script-src 'self'">${PACK}</head>${PLAY}`]:
      /a policy with script-src/,
  };
  for (const [html, message] of Object.entries(table))
    expect(await problems(html), html).toContainEqual(expect.stringMatching(message));
  // The folder's own files.
  await writeFile(join(site, "paidia", "pack.js"), "changed");
  expect(await problems(`${PACK}${MODULE}${PLAY}`)).toEqual(["changed since: pack.js"]);
  expect(await verifyPack(join(site, "nothing"))).toBeUndefined();
});
