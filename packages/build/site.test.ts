import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createHash } from "node:crypto";
import { headersAt, renderFor, rulesFor, validateHeadersData } from "../headers/index.ts";
import { type Manifest, validateIndex } from "../protocol/index.ts";
import { assemble } from "./assemble.ts";
import { run } from "./cli.ts";
import { writeEngine } from "./engines.ts";
import { echoDirectory, echoPackage, fakeElement, fakeFrames } from "./fixtures.ts";
import {
  assembleSite,
  checkNames,
  embedPageDocument,
  indexEntry,
  precompress,
  type SiteOptions,
  writeMessages,
} from "./site.ts";
import { verifySite } from "./verify.ts";

describe("a site's package names", () => {
  it("accept distinct ids and aliases, and a package's alias equal to its own id", () => {
    expect(() =>
      checkNames([
        { id: "ocaml", aliases: ["ml", "ocaml"] },
        { id: "koka", aliases: ["kk"] },
      ]),
    ).not.toThrow();
  });

  it("refuse an id twice, an alias twice, and an alias that is another's id", () => {
    expect(() =>
      checkNames([
        { id: "a", aliases: [] },
        { id: "a", aliases: [] },
      ]),
    ).toThrow("two packages with the id a");
    expect(() =>
      checkNames([
        { id: "a", aliases: ["x"] },
        { id: "b", aliases: ["x"] },
      ]),
    ).toThrow("x names two packages: a and b");
    expect(() =>
      checkNames([
        { id: "a", aliases: ["b"] },
        { id: "b", aliases: [] },
      ]),
    ).toThrow("b names two packages: a and b");
  });
});

describe("a package with links (D243)", () => {
  it("is refused where one leads out of it, also from npm, and a site gets what one inside leads to", async () => {
    const [frames, echo] = [await fakeFrames(), await echoPackage()];
    // Without its source it is a package that is built: a source may link where it likes.
    await rm(join(echo, "source.json"));
    const parent = await mkdtemp(join(tmpdir(), "site-links-"));
    const [npm, out] = [join(parent, "npm"), join(parent, "out")];
    const said: string[] = [];
    const io = { out: () => {}, err: (text: string) => void said.push(text) };
    const options = ["--npm", "@me/echo", "--frames", frames];
    expect(await run(["package", echo, npm, ...options], io)).toBe(0);
    await writeFile(join(parent, "key"), "a secret");
    const site = (dir: string) => assembleSite({ frames, out, packages: [dir] });

    // Inside the package, and under a name that no site gets.
    await symlink("manifest.json", join(echo, "notes.txt"));
    await symlink(parent, join(echo, ".cache"));
    await site(echo);
    const { packages } = JSON.parse(await readFile(join(out, "index.json"), "utf8"));
    expect(await readFile(join(out, packages[0].path, "notes.txt"), "utf8")).toContain('"echo"');

    for (const [dir, link] of [
      [echo, "key.txt"],
      [npm, "cdn/key.txt"],
    ] as const) {
      await symlink(join(parent, "key"), join(dir, link));
      await expect(site(dir)).rejects.toThrow(
        `${join(dir, link)} is a link that leads out of the package, to `,
      );
    }
    // A way through another place is none into the Nix store, as from /etc on NixOS.
    const node = await realpath(process.execPath);
    if (node.startsWith("/nix/store/")) {
      await rm(join(echo, "key.txt"));
      await symlink(node, join(echo, "key.txt"));
      await site(echo);
      await rm(join(echo, "key.txt"));
      await symlink(node, join(parent, "hosts"));
      await symlink(join(parent, "hosts"), join(echo, "key.txt"));
      await expect(site(echo)).rejects.toThrow("key.txt is a link that leads out of the package");
    }
    expect(await run(["package", echo, join(parent, "again"), ...options], io)).toBe(1);
    expect(said.join("\n")).toContain("key.txt is a link that leads out of the package");
  });
});

describe("what is built from files nobody may write, as the Nix store's", () => {
  /** Sets the mode of every directory and file under `dir`. */
  const modes = async (dir: string, directory: number, file: number) => {
    const all = await readdir(dir, { recursive: true, withFileTypes: true });
    for (const entry of all.reverse())
      await chmod(join(entry.parentPath, entry.name), entry.isDirectory() ? directory : file);
    await chmod(dir, directory);
  };

  it("is a site that a later build replaces, and no directory of somebody else's", async () => {
    const element = await fakeElement();
    const parts = [await fakeFrames(), element, await echoPackage()] as const;
    const [frames, , echo] = parts;
    const out = await mkdtemp(join(tmpdir(), "site-"));
    const options = { frames, element, packages: [echo], embedPage: join(echo, "server.js") };
    /** Every file of a directory with its content. */
    const held = async (dir: string) => {
      const names = (await readdir(dir, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(dir.length));
      return Object.fromEntries(
        await Promise.all(
          names.sort().map(async (n) => {
            const bytes = await readFile(dir + n);
            return [n, createHash("sha256").update(bytes).digest("hex")];
          }),
        ),
      );
    };
    for (const part of parts) await modes(part, 0o555, 0o444);
    try {
      // The first build has a package, the framed embed and compressed files that the second lacks.
      await assembleSite({ ...options, out, precompress: true });
      const second = await echoPackage((source) => {
        source.id = "other";
      });
      const later = { frames, element, packages: [second] };
      await assembleSite({ ...later, out });
      const alone = await mkdtemp(join(tmpdir(), "alone-"));
      await assembleSite({ ...later, out: alone });
      expect(await held(out)).toEqual(await held(alone));

      // A build that fails, or a directory with a file no build writes, changes nothing.
      const before = await held(out);
      const bad = { ...later, out, packages: [second, second] };
      await expect(assembleSite(bad)).rejects.toThrow("two packages with the id other");
      expect(await held(out)).toEqual(before);
      const own = ["blobs/keep/notes.txt", "element/themes/mine.css", "headers/site.conf"];
      for (const file of own) {
        await mkdir(join(out, file, ".."), { recursive: true });
        await writeFile(join(out, file), "mine");
      }
      await expect(assembleSite({ ...later, out })).rejects.toThrow(
        `holds what no build wrote: ${own.join(", ")}. Move it away, or name another directory`,
      );
      expect(await held(out)).toMatchObject({
        ...before,
        "/headers/site.conf": expect.any(String),
      });
      for (const file of own) await rm(join(out, file));
      const sheet = join(out, "element", "themes", "nord.css");
      const [was, mine] = [await readFile(sheet), "/* mine */"];
      await writeFile(sheet, mine);
      await expect(assembleSite({ ...later, out })).rejects.toThrow("nord.css (changed)");
      await writeFile(sheet, was);

      // A header file that `paidia headers` wrote stays, unless the build writes it; a system's file goes.
      const said = vi.spyOn(console, "warn").mockImplementation(() => {});
      onTestFinished(() => said.mockRestore());
      const written = ["_headers", ".htaccess", "headers/nginx.conf"];
      for (const file of written) await writeFile(join(out, file), mine);
      await writeFile(join(out, ".DS_Store"), "");
      await assembleSite({ ...later, out });
      const kept = written.map((file) => [`/${file}`, expect.any(String)]);
      expect(await held(out)).toEqual({ ...before, ...Object.fromEntries(kept) });
      expect(String(said.mock.calls)).toContain(".htaccess stays as it was");
      await assembleSite({ ...later, out, base: "/p/" });
      expect(await readFile(join(out, "headers", "nginx.conf"), "utf8")).toContain("/p/frame/");
      expect(await readFile(join(out, "_headers"), "utf8")).toBe(mine);
      await expect(assembleSite({ ...later, out: echo })).rejects.toThrow(
        /is not empty, and holds no playgrounds directory to replace: name another directory/,
      );
      await expect(assembleSite({ ...later, out: join(second, "site") })).rejects.toThrow(
        /one is inside the other/,
      );
    } finally {
      for (const part of parts) await modes(part, 0o755, 0o644);
    }
  });

  it("is frame documents and an engine that are written again into the same directory", async () => {
    const cdn = await mkdtemp(join(tmpdir(), "cdn-"));
    await cp(join(await fakeFrames(), "frame"), join(cdn, "frames"), { recursive: true });
    const parts = [cdn, await echoPackage()] as const;
    const [, echo] = parts;
    const out = await mkdtemp(join(tmpdir(), "written-"));
    const io = { out: () => {}, err: () => {} };
    for (const part of parts) await modes(part, 0o555, 0o444);
    try {
      for (const _ of ["once", "again"]) {
        expect(await run(["frames", join(out, "frames"), "--from", cdn], io)).toBe(0);
        await writeEngine(echo, join(out, "engines"), { hosted: ["node"] });
      }
    } finally {
      for (const part of parts) await modes(part, 0o755, 0o644);
    }
  });
});

describe("a site's message catalogues", () => {
  const prepare = async (files: Record<string, unknown>) => {
    const from = await mkdtemp(join(tmpdir(), "messages-in-"));
    const out = await mkdtemp(join(tmpdir(), "messages-out-"));
    for (const [name, value] of Object.entries(files))
      await writeFile(join(from, name), JSON.stringify(value));
    return { from, out };
  };

  it("lays the site's texts over the shipped ones of their language, in one file with its hash", async () => {
    const { from, out } = await prepare({
      "de.json": { run: "Los", graphLabel_one: "Ein Knoten" },
      "pt.json": { $lang: "pt", run: "Rodar", stop: "Chega" },
      "pt-BR.json": { run: "Vai" },
      "es-MX.json": { run: "Correr" },
      "eo.json": { $lang: "eo", run: "Ruli" },
      "no.json": { run: "Kjør" },
      "zh-TW.json": { run: "跑" },
      // The source file of a translator's directory: the built-in texts.
      "en.json": { $lang: "en", run: "Run" },
    });
    const listed = await writeMessages(out, from);
    const read = async (tag: string) => {
      const text = await readFile(join(out, listed[tag]?.path ?? ""), "utf8");
      // Named by its content, so a new text never stands under an address that a browser keeps.
      const hash = createHash("sha256").update(text).digest("hex");
      expect(listed[tag]).toEqual({ path: `blobs/${hash}.js`, hash });
      return JSON.parse(text.slice("export default ".length, -2)) as Record<string, string>;
    };
    const shipped = async (tag: string) =>
      JSON.parse(
        await readFile(join(import.meta.dirname, "../../locales", `${tag}.json`), "utf8"),
      ) as Record<string, string>;
    expect(await read("de")).toEqual({
      ...(await shipped("de")),
      run: "Los",
      graphLabel_one: "Ein Knoten",
    });
    // Words for a language are in its regions' files too, the closest first; a region that has no
    // file of its own gets one, over its language's.
    expect(await read("pt-PT")).toEqual({
      ...(await shipped("pt-PT")),
      run: "Rodar",
      stop: "Chega",
    });
    expect(await read("pt-BR")).toEqual({
      ...(await shipped("pt-BR")),
      run: "Vai",
      stop: "Chega",
    });
    expect(await read("es-MX")).toEqual({
      ...(await shipped("es")),
      $lang: "es-MX",
      run: "Correr",
    });
    expect(await read("eo")).toEqual({ $lang: "eo", run: "Ruli" });
    // The tag a page in Norwegian asks for.
    expect(await read("nb")).toEqual({ $lang: "nb", run: "Kjør" });
    // A page in `zh-TW` asks for `zh-Hant-TW`, then `zh-Hant`, which is shipped, before `zh-TW`.
    expect(await read("zh-Hant-TW")).toMatchObject({
      run: "跑",
      stop: (await shipped("zh-Hant"))["stop"],
    });
    expect(await read("fr")).toEqual(await shipped("fr"));
    expect(Object.keys(listed)).toHaveLength(27 + 5);
    expect(Object.keys(listed)).toEqual(Object.keys(listed).sort());
  });

  it("refuses a directory with no catalogue, one that is not sound, or whose language is not its file name", async () => {
    const empty = await prepare({ "de.notes.json": {} });
    await expect(writeMessages(empty.out, empty.from)).rejects.toThrow(
      `${empty.from}: no message catalogue`,
    );
    const wrongKey = await prepare({ "de.json": { $lang: "de", nope: "x" } });
    await expect(writeMessages(wrongKey.out, wrongKey.from)).rejects.toThrow(
      `${wrongKey.from}/de.json: nope: no such key`,
    );
    const noTag = await prepare({ "de-1996.json": { run: "Los" } });
    await expect(writeMessages(noTag.out, noTag.from)).rejects.toThrow(
      `${noTag.from}/de-1996.json: no page looks for "de-1996"`,
    );
    const builtIn = await prepare({ "en.json": { run: "Go" } });
    await expect(writeMessages(builtIn.out, builtIn.from)).rejects.toThrow(
      /en\.json: English is built in.*configure\(\{ messages/,
    );
    const wrongName = await prepare({ "fr.json": { $lang: "de" } });
    await expect(writeMessages(wrongName.out, wrongName.from)).rejects.toThrow(/not "fr"/);
    const placeholders = await prepare({ "de.json": { $lang: "de", downloadSize: "Ausführen" } });
    await expect(writeMessages(placeholders.out, placeholders.from)).rejects.toThrow(
      /placeholders/,
    );
  });
});

describe("a site's own titles (D205)", () => {
  /** A directory of titles, by path. */
  const titlesIn = async (files: Record<string, unknown>) => {
    const dir = await mkdtemp(join(tmpdir(), "titles-"));
    for (const [path, titles] of Object.entries(files)) {
      await mkdir(join(dir, path, ".."), { recursive: true });
      await writeFile(join(dir, path), JSON.stringify(titles));
    }
    return dir;
  };
  const run = (title: string) => ({ outputs: { run: { title } } });
  const readIndex = async (dir: string) =>
    validateIndex(JSON.parse(await readFile(join(dir, "index.json"), "utf8")));

  it("lie over the package's, in a file for each language that the index lists, also of a directory taken in", async () => {
    const titles = await titlesIn({
      "echo/de-AT.json": { outputs: { run: { options: { mode: { title: "Wia" } } } } },
      "echo/de.json": { ...run("Ergebnis"), examples: { world: "" } },
      "echo/fr.json": run("Résultat"),
      "echo/notes.txt": "",
    });
    const dir = await echoDirectory({ titles });
    const listed = async (at: string) =>
      Object.fromEntries(
        await Promise.all(
          Object.entries((await readIndex(at)).packages[0]?.l10n ?? {}).map(
            async ([tag, { path, hash }]) => {
              const text = await readFile(join(at, path), "utf8");
              expect(createHash("sha256").update(text).digest("hex")).toBe(hash);
              expect(path).toBe(`packages/titles/echo/${tag}.${hash?.slice(0, 12)}.json`);
              return [tag, JSON.parse(text)] as const;
            },
          ),
        ),
      );
    const own = JSON.parse(
      await readFile(
        join(import.meta.dirname, "../conformance/fixtures/echo/l10n/de.json"),
        "utf8",
      ),
    );
    const de = { ...own, outputs: { run: { ...own.outputs.run, title: "Ergebnis" } } };
    const { mode } = own.outputs.run.options;
    const at = { ...de.outputs.run, options: { mode: { ...mode, title: "Wia" } } };
    expect(await listed(dir)).toEqual({
      de,
      "de-AT": { ...de, outputs: { run: at } },
      fr: run("Résultat"),
    });
    // The manifest, whose hash names the build, says what it said.
    const { path, hash } = (await readIndex(dir)).packages[0] ?? {};
    expect(hash).toBe((await readIndex(await echoDirectory())).packages[0]?.hash);
    // Another site takes the directory in, and says one thing more.
    const more = await echoDirectory({
      packages: [dir],
      titles: await titlesIn({ "echo/fr.json": { name: "Écho" } }),
    });
    expect((await listed(more))["fr"]).toEqual({ name: "Écho", ...run("Résultat") });
    expect((await listed(more))["de"]).toEqual(de);
    expect(await listed(await echoDirectory({ packages: [dir] }))).toEqual(await listed(dir));

    const verified = async () =>
      (await verifySite(dir, { base: "/", host: "none" }))
        .filter(({ check }) => /^(?:titles|files)/.test(check))
        .map(({ check, message }) => `${check}: ${message}`);
    expect(await verified()).toEqual([
      expect.stringMatching(/^files: .* as the build wrote it$/),
      "titles: 3 translations, each sound",
    ]);
    const { fr } = (await readIndex(dir)).packages[0]?.l10n ?? {};
    await writeFile(join(dir, fr?.path ?? ""), "{}");
    expect(await verified()).toEqual([
      `files: changed since the build: ${fr?.path}`,
      "titles: 2 translations, each sound",
    ]);
    await expect(echoDirectory({ packages: [dir] })).rejects.toThrow(
      /titles\/echo\/fr\.\w+\.json is not the file the index lists/,
    );
    expect(path).toMatch(/^packages\/echo\./);
  });

  it("are refused for a package, an output or a language that is not there", async () => {
    const built = async (files: Record<string, unknown>) =>
      echoDirectory({ titles: await titlesIn(files) });
    await expect(built({ "ehco/de.json": run("X") })).rejects.toThrow(
      /ehco: no package of the directory is called "ehco": they are echo/,
    );
    await expect(built({ "echo/de.json": { outputs: { rnu: { title: "X" } } } })).rejects.toThrow(
      /echo\/de\.json: output rnu is not declared/,
    );
    await expect(built({ "echo/de.json": { output: {} } })).rejects.toThrow(/de\.json: .*output/);
    await expect(built({ "echo/de-1996.json": run("X") })).rejects.toThrow(
      /de-1996\.json: no page looks for "de-1996"/,
    );
    await expect(built({ "readme.json": {} })).rejects.toThrow(/no titles/);
  });
});

describe("precompress", () => {
  it("writes the siblings of each file a host would compress, and of a part of one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "site-"));
    const text = "let x = 1\n".repeat(500);
    await mkdir(join(dir, "packages", "p.0123"), { recursive: true });
    const files: Record<string, string> = {
      "index.json": `{"packages": []}${" ".repeat(400)}`,
      "packages/p.0123/server.js": text,
      "packages/p.0123/big.wasm.part0": text,
      // Stored gzipped by `assemble`: its extension is not one hosts compress.
      "packages/p.0123/cmis.bin": text,
      "packages/p.0123/cmis.bin.part0": text,
      "headers/_headers": text,
      // Brotli cannot shrink it: no sibling.
      "tiny.txt": "a",
    };
    await mkdir(join(dir, "headers"));
    for (const [path, content] of Object.entries(files)) await writeFile(join(dir, path), content);
    // Read-only, as a directory copied from the Nix store.
    await chmod(join(dir, "packages", "p.0123"), 0o555);

    // A trailing slash, as a base path gives one.
    expect(await precompress(`${dir}/`)).toEqual([
      "index.json",
      "packages/p.0123/big.wasm.part0",
      "packages/p.0123/server.js",
    ]);
    const br = await readFile(join(dir, "packages/p.0123/server.js.br"));
    expect(brotliDecompressSync(br).toString()).toBe(text);
    const gz = await readFile(join(dir, "packages/p.0123/server.js.gz"));
    expect(gunzipSync(gz).toString()).toBe(text);
    expect((await readdir(join(dir, "headers"))).sort()).toEqual(["_headers"]);
  });
});

describe("a package's index entry (D113)", () => {
  const hash = (n: number) => String(n).repeat(64).slice(0, 64);
  const file = (path: string, n: number, compressed: number, lazy = false) => ({
    path,
    hash: hash(n),
    bytes: compressed,
    compressed,
    ...(lazy ? { lazy } : {}),
  });
  const worker = (id: string, serves: ("lsp" | "outputs")[], files: ReturnType<typeof file>[]) => ({
    id,
    serves,
    variants: [
      { runtime: "js" as const, entry: files[0]?.path ?? "", files, policy: "wasm" as const },
    ],
  });
  const manifest = (workers: Manifest["workers"]) =>
    ({
      id: "p",
      name: "P",
      aliases: [],
      license: "MIT",
      outputs: [],
      workers,
    }) as unknown as Manifest;

  it("gives the bytes of all workers, a shared file once, and those of each role that is served", () => {
    const bytes = (...workers: Manifest["workers"]) => {
      const [variant] = indexEntry(manifest(workers), "packages/p/").variants;
      return [variant?.bytes, variant?.runBytes, variant?.roles];
    };
    const shared = file("shared.txt", 3, 1000);
    const [js, lazy] = [file("s.js", 1, 10), file("d.bin", 4, 90, true)];
    expect(
      bytes(
        worker("out", ["outputs"], [js, shared]),
        worker("lsp", ["lsp"], [file("lsp.js", 2, 20), shared]),
      ),
    ).toEqual([1030, 1030, { outputs: 1010, lsp: 1020 }]);
    expect(bytes(worker("s", ["lsp", "outputs"], [js, lazy]))).toEqual([
      100,
      10,
      { outputs: 10, lsp: 10 },
    ]);
    expect(bytes(worker("s", ["lsp"], [js]))).toEqual([10, 10, { lsp: 10 }]);
  });
});

describe("a package whose workers run only on a remote (D162)", () => {
  it("has its place in a site: listed with no variant and no blob, and the site verifies", async () => {
    const dir = await mkdtemp(join(tmpdir(), "site-remote-only-"));
    await cp(join(import.meta.dirname, "..", "..", "tests", "packages", "remote-only"), dir, {
      recursive: true,
    });
    await assemble(dir, JSON.parse(await readFile(join(dir, "source.json"), "utf8")));
    const out = await mkdtemp(join(tmpdir(), "site-remote-only-out-"));
    await assembleSite({ out, frames: await fakeFrames(), packages: [dir] });
    const index = JSON.parse(await readFile(join(out, "index.json"), "utf8")) as {
      messages: Record<string, { path: string }>;
      packages: { id: string; path: string; variants: unknown[] }[];
    };
    expect(index.packages).toMatchObject([{ id: "remote-only", variants: [] }]);
    // The framework's own messages, and nothing of the package.
    expect((await readdir(join(out, "blobs"))).map((name) => `blobs/${name}`).sort()).toEqual(
      Object.values(index.messages)
        .map(({ path }) => path)
        .sort(),
    );
    // Its page offers the remote's question on Run (tests/testing.spec.ts); the files a host
    // serves hold it as any other.
    const findings = await verifySite(out, { base: "/", host: "none" });
    expect(findings.filter((f) => !f.ok)).toEqual([]);
  });
});

describe("a package whose renderer compiles WebAssembly (D273)", () => {
  const RENDERERS = "Connection-Allowlist";
  const build = async (policy: "wasm" | undefined, sandbox: Pick<SiteOptions, "renderers">) => {
    const out = await echoDirectory({
      packages: [
        await echoPackage((source) => {
          for (const renderer of source.renderers ?? []) if (policy) renderer.policy = policy;
        }),
      ],
      ...sandbox,
    });
    const json = async (name: string) => JSON.parse(await readFile(join(out, name), "utf8"));
    return {
      out,
      index: await json("index.json"),
      data: validateHeadersData(await json("headers.json")),
    };
  };

  it("gets a frame document of its own where the site lets it draw, and the default's stay", async () => {
    const { out, index, data } = await build("wasm", { renderers: ["echo"] });
    const path = index.rendererFrames.wasm as string;
    expect(path).toMatch(/^frame\/renderers\/wasm\/[0-9a-f]{12}\.html$/);
    const [own, usual] = await Promise.all(
      [path, index.frames.render].map((p) => readFile(join(out, p), "utf8")),
    );
    expect(own?.replace(" 'wasm-unsafe-eval'", "")).toBe(usual);
    const rules = rulesFor(data, { base: "/" });
    const headers = headersAt(`/${path}`, rules);
    const plain = headersAt(`/${index.frames.render}`, rules);
    expect(headers[RENDERERS]).toBe("()");
    expect(headers["Content-Security-Policy"]?.replace(" 'wasm-unsafe-eval'", "")).toBe(
      plain["Content-Security-Policy"],
    );
    await writeFile(join(out, "_headers"), renderFor("cloudflare", data, { base: "/" }));
    expect((await verifySite(out, { base: "/" })).filter((f) => !f.ok)).toEqual([]);
    // Another document in its place is found.
    await writeFile(join(out, path), usual ?? "");
    const failed = (await verifySite(out, { base: "/" })).filter((f) => !f.ok);
    expect(failed.map((f) => f.message).join("\n")).toMatch(/not the render-wasm frame's/);
  });

  it("gets none at the default, where the site lets another package draw, or without that policy", async () => {
    for (const [policy, sandbox] of [
      ["wasm", {}],
      ["wasm", { renderers: ["other"] }],
      [undefined, { renderers: "package" }],
    ] as const) {
      const { out, index } = await build(policy, sandbox);
      expect(index.rendererFrames).toBeUndefined();
      expect(await readdir(join(out, "frame"))).toEqual(["eval", "plain", "render", "wasm"]);
    }
  });
});

describe("a package with a variant that needs threads (D160)", () => {
  /** A directory of echo, whose first variant needs threads when `threaded`. */
  const build = async (threaded: boolean, options: Partial<SiteOptions> = {}) => {
    const out = await echoDirectory({
      packages: [
        await echoPackage((source) => {
          const variants = source.workers[0]?.variants ?? [];
          if (threaded && variants[0]) variants.unshift({ ...variants[0], requires: ["threads"] });
        }),
      ],
      ...options,
    });
    const json = async (name: string) => JSON.parse(await readFile(join(out, name), "utf8"));
    return {
      out,
      index: await json("index.json"),
      data: validateHeadersData(await json("headers.json")),
    };
  };
  const ISOLATING = "Document-Isolation-Policy";

  it("gets frame documents of its own, the default's bytes, isolated by their header; nothing else changes", async () => {
    const plain = await build(false);
    const { out, index, data } = await build(true);
    const isolated = index.isolatedFrames as Record<string, string>;
    expect(Object.keys(isolated)).toEqual(["wasm", "eval", "plain"]);
    for (const [kind, path] of Object.entries(isolated)) {
      expect(path).toMatch(new RegExp(`^frame/threads/${kind}/[0-9a-f]{12}\\.html$`));
      expect(await readFile(join(out, path))).toEqual(
        await readFile(join(out, index.frames[kind])),
      );
    }
    // The default records no sandbox, and every rule it had is as it was.
    expect(index.sandbox).toBeUndefined();
    expect(index.frames).toEqual(plain.index.frames);
    const own = (rule: { pattern: string }) => rule.pattern.startsWith("frame/threads/");
    expect(data.rules.filter((rule) => !own(rule))).toEqual(plain.data.rules);
    const rules = rulesFor(data, { base: "/" });
    for (const [kind, path] of Object.entries(isolated)) {
      const headers = headersAt(`/${path}`, rules);
      const usual = headersAt(`/${index.frames[kind]}`, rules);
      expect(headers).toEqual({
        ...usual,
        [ISOLATING]: "isolate-and-require-corp",
        "Cross-Origin-Embedder-Policy": "require-corp",
        "Cross-Origin-Resource-Policy": "cross-origin",
      });
      expect(usual).not.toHaveProperty(ISOLATING);
    }
  });

  it("makes none for a directory with no such package, built with threads off, or beside a network list", async () => {
    // With a network list every variant runs in that list's frames.
    const beside = await build(true, { network: ["https://api.example.com"] });
    expect(beside.index.isolatedFrames).toBeUndefined();
    for (const { out, index, data } of [
      await build(false),
      await build(true, { threads: "off" }),
    ]) {
      expect(index.isolatedFrames).toBeUndefined();
      expect(await readdir(join(out, "frame"))).toEqual(["eval", "plain", "render", "wasm"]);
      expect(JSON.stringify(data)).not.toContain(`"${ISOLATING}":`);
    }
  });

  it("verifies as a host serves it, beside a site isolated whole too, and not where a header is lost", async () => {
    const { out, data } = await build(true);
    const COEP = "Cross-Origin-Embedder-Policy";
    const serve = (threads: "auto" | "off", sites = "", edit = (text: string) => text) =>
      writeFile(
        join(out, "_headers"),
        sites + edit(renderFor("cloudflare", data, { base: "/", threads })),
      );
    const failed = async (options: object = {}) =>
      (await verifySite(out, { base: "/", ...options })).filter((f) => !f.ok).map((f) => f.message);
    await serve("auto");
    expect(await failed()).toEqual([]);
    await serve("off");
    expect((await failed()).join()).toContain(`is served with no ${ISOLATING}: `);
    expect(await failed({ threads: "off" })).toEqual([]);
    // The site's own header is replaced, not joined, on these frames.
    await serve("auto", `/*\n  ${COEP}: require-corp\n`);
    expect(await failed()).toEqual([]);
    for (const [name, from, to] of [
      [COEP, `  ${COEP}: require-corp\n`, ""],
      ["Cross-Origin-Resource-Policy", "cross-origin\n", "same-origin\n"],
    ] as const) {
      await serve("auto", "", (text) => text.replaceAll(from, to));
      expect((await failed()).join(), name).toMatch(
        new RegExp(`is served with (no ${name}|a ${name} other than its own): `),
      );
    }
    // Nor may a default frame keep the site's.
    for (const name of [COEP, ISOLATING]) {
      await serve("auto", `/*\n  ${name}: x\n`, (text) =>
        text.replace(new RegExp(`^  (?:! ${name}|${name}: (?:unsafe-)?none)\n`, "gm"), ""),
      );
      expect(await failed(), name).toContainEqual(
        expect.stringMatching(new RegExp(`${name} other than its own: x, where it has none$`)),
      );
    }
  });
});

describe("the framed embed's page (D101)", () => {
  /** A directory of echo, with the framed embed's page when `embed`. */
  const build = async (
    embed: boolean,
    options: Partial<Parameters<typeof assembleSite>[0]> = {},
  ) => {
    const out = await mkdtemp(join(tmpdir(), "embed-site-"));
    const element = await fakeElement();
    const script = join(await mkdtemp(join(tmpdir(), "embed-cdn-")), "embed-page.js");
    await writeFile(script, "page\n");
    await assembleSite({
      out,
      frames: await fakeFrames(),
      element,
      packages: [await echoPackage()],
      ...(embed ? { embedPage: script } : {}),
      ...options,
    });
    return out;
  };
  const read = (dir: string, path: string) => readFile(join(dir, path), "utf8");
  const rules = async (dir: string) =>
    validateHeadersData(JSON.parse(await read(dir, "headers.json"))).rules;

  it("is written only when asked: the page, its script, and one header rule more", async () => {
    const plain = await build(false);
    const embedded = await build(true);
    expect(await readdir(plain)).not.toContain("embed");
    expect((await readdir(join(embedded, "embed"))).sort()).toEqual(["index.html", "page.js"]);
    expect(await read(embedded, "embed/index.html")).toBe(embedPageDocument().html);
    expect(await read(embedded, "embed/page.js")).toBe("page\n");
    expect(await read(embedded, "index.json")).toBe(await read(plain, "index.json"));
    // Every catalogue the framework ships but English, with no `messages` given (D103).
    const index = JSON.parse(await read(plain, "index.json")) as { messages: object };
    expect(Object.keys(index.messages)).toHaveLength(27);
    const after = await rules(embedded);
    expect(after.slice(0, -1)).toEqual(await rules(plain));
    expect(after.at(-1)).toMatchObject({ pattern: "embed/*", embed: true });
  });

  it("is refused with a sandbox setting, and without the elements", async () => {
    await expect(build(true, { autorun: "off" })).rejects.toThrow(TypeError);
    await expect(build(true, { element: "" })).rejects.toThrow(TypeError);
  });

  it("holds its policy first in its head, one a meta element can carry: no frame-ancestors, no inline code, Trusted Types", () => {
    const { html, policy } = embedPageDocument();
    expect(policy).not.toMatch(/frame-ancestors|unsafe|report-|sandbox|sha256|\*/);
    expect(policy).toContain("require-trusted-types-for 'script'");
    expect(policy).toMatch(/connect-src 'self';/);
    expect(html).toMatch(
      /^<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="([^"]+)">\n/,
    );
    expect(/content="([^"]+)"/.exec(html)?.[1]).toBe(policy);
    // Scripts by URL alone, the elements first: nothing inline.
    expect([...html.matchAll(/<script[^>]*>/g)].map(([tag]) => tag)).toEqual([
      '<script type="module" src="../element/define.js">',
      '<script type="module" src="page.js">',
    ]);
    expect(html).not.toMatch(/<style|style=/);
  });
});
