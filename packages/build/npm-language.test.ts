import { createHash } from "node:crypto";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "./cli.ts";
import { echoPackage, fakeFrames } from "./fixtures.ts";
import { directoryForNpm, writeLanguageNpm } from "./npm-language.ts";
import { assembleSite, copyFrames } from "./site.ts";

const echo = join(import.meta.dirname, "../conformance/fixtures/echo");
const temporary = () => mkdtemp(join(tmpdir(), "package-"));

/** What `paidia package …` answers: its status, and what it printed. */
async function pack(...args: string[]) {
  const said: string[] = [];
  const io = { out: (text: string) => said.push(text), err: (text: string) => said.push(text) };
  return { status: await run(["package", ...args], io), said: said.join("\n") };
}

describe("paidia package", () => {
  it("builds a source of read-only files into another directory, and again over its own", async () => {
    const dir = await temporary();
    const from = join(dir, "src");
    await cp(echo, from, { recursive: true });
    await chmod(join(from, "server.js"), 0o444);
    // The source's repository is no part of the package.
    await mkdir(join(from, ".git"));
    await writeFile(join(from, ".git", "HEAD"), "");
    const out = join(dir, "out");
    const made = async () => {
      expect(await pack(from, out)).toEqual({ status: 0, said: `wrote ${out}: Echo 1.0.0` });
      const files = await readdir(out, { recursive: true });
      expect(files).toContain("echo.tmLanguage.compiled.json");
      expect(files).not.toContain("source.json");
      expect(files).not.toContain(".git");
      return JSON.parse(await readFile(join(out, "manifest.json"), "utf8"));
    };
    const first = await made();
    await writeFile(join(out, "stale.js"), "");
    expect(await made()).toEqual(first);
    await expect(stat(join(out, "stale.js"))).rejects.toThrow();
    // The source is as it was.
    expect((await readdir(from)).sort()).toEqual([".git", ...(await readdir(echo))].sort());
  });

  it("replaces nothing it did not write, and needs a source", async () => {
    const dir = await temporary();
    const from = join(dir, "src");
    await cp(echo, from, { recursive: true });
    const npm = ["--npm", "echo", "--frames", await fakeFrames()];
    const refused = async (words: RegExp, ...args: string[]) => {
      const { status, said } = await pack(...args);
      expect(status).toBe(1);
      expect(said).toMatch(words);
    };
    // A web app's directory has a manifest.json too, any npm package a package.json, and a site
    // may keep its playgrounds in cdn/.
    const others: Record<string, Record<string, string>> = {
      notes: { "a.txt": "kept" },
      public: { "manifest.json": '{"name":"My app","start_url":"/"}', "photos/a.jpg": "kept" },
      library: { "package.json": '{"name":"library"}', "cdn/index.json": '{"files":[]}' },
      site: {
        "package.json": '{"name":"my-site","private":true}',
        "index.js": "kept",
        "src/app.js": "kept",
        "cdn/index.json": '{"paidia":1,"packages":[]}',
      },
    };
    for (const [name, files] of Object.entries(others)) {
      const other = join(dir, name);
      for (const [file, text] of Object.entries(files)) {
        await mkdir(join(other, file, ".."), { recursive: true });
        await writeFile(join(other, file), text);
      }
      const before = await readdir(other, { recursive: true });
      await refused(/is not empty, and holds no language package/, from, other);
      await refused(/is not empty, and holds no npm package of a language/, from, other, ...npm);
      expect(await readdir(other, { recursive: true })).toEqual(before);
    }
    // A repository that keeps what is built stays, from its first build on. A file beside a
    // package goes with it; beside an npm package, whose files the command knows, it is somebody's.
    for (const [out, ...form] of [[join(dir, "kept")], [join(dir, "kept-npm"), ...npm]] as const) {
      await mkdir(join(out, ".git"), { recursive: true });
      await writeFile(join(out, ".git", "HEAD"), "kept");
      expect((await pack(from, out, ...form)).status).toBe(0);
      expect((await pack(from, out, ...form)).status).toBe(0);
      await writeFile(join(out, "NOTES.md"), "");
      if (form.length > 0) await writeFile(join(out, "cdn", "blobs", "mine.js"), "");
      const before = await readdir(out, { recursive: true });
      if (form.length === 0) {
        expect((await pack(from, out)).status).toBe(0);
        expect(await readdir(out, { recursive: true })).toEqual(
          before.filter((file) => file !== "NOTES.md"),
        );
      } else {
        await refused(
          /holds what no build wrote: NOTES\.md, cdn\/blobs\/mine\.js\. Move/,
          from,
          out,
          ...form,
        );
        expect(await readdir(out, { recursive: true })).toEqual(before);
      }
      expect(await readFile(join(out, ".git", "HEAD"), "utf8")).toBe("kept");
    }
    // One form is not replaced by the other.
    await refused(/holds no npm package of a language/, from, join(dir, "kept"), ...npm);
    await refused(/is a file: name a directory/, from, join(dir, "notes", "a.txt"));
    await refused(/one is inside the other/, from, join(from, "out"));
    await refused(/one is inside the other/, from, dir);
    await refused(
      /no source\.json, what the package's manifest is written from/,
      join(dir, "notes"),
      join(dir, "o"),
    );
    await refused(/is a built package already/, await echoPackageAlone(), join(dir, "o"));
  });

  it("keeps the package that was there when a build fails, and the next build goes on", async () => {
    const dir = await temporary();
    const from = join(dir, "src");
    await cp(echo, from, { recursive: true });
    const frames = await fakeFrames();
    const server = await readFile(join(from, "server.js"));
    for (const [out, ...npm] of [
      [join(dir, "out")],
      [join(dir, "npm"), "--npm", "echo", "--frames", frames],
    ] as const) {
      // The first build fails: nothing is left that the next one would take for somebody else's.
      await rm(join(from, "server.js"));
      expect((await pack(from, out, ...npm)).said).toMatch(
        /^the source names server\.js, and the package has no such file$/,
      );
      await writeFile(join(from, "server.js"), server);
      expect((await pack(from, out, ...npm)).status).toBe(0);
      // A later one fails: the package is as it was.
      const before = await readdir(out, { recursive: true });
      await rm(join(from, "server.js"));
      expect((await pack(from, out, ...npm)).status).toBe(1);
      expect(await readdir(out, { recursive: true })).toEqual(before);
      await writeFile(join(from, "server.js"), server);
      // One that was stopped half-way left its files: they go.
      await mkdir(join(out, ".paidia-package"));
      await writeFile(join(out, ".paidia-package", "half"), "");
      expect((await pack(from, out, ...npm)).status).toBe(0);
      expect(await readdir(out, { recursive: true })).toEqual(before);
    }
    // A build that was stopped before it had a package is no reason to refuse the directory.
    const stopped = join(dir, "stopped");
    await mkdir(join(stopped, ".paidia-package"), { recursive: true });
    expect((await pack(from, stopped)).status).toBe(0);
    // What one left in a package is not copied on with it.
    await mkdir(join(stopped, ".paidia-package"));
    await writeFile(join(stopped, ".paidia-package", "half"), "");
    const copied = join(dir, "copied");
    expect((await pack(stopped, copied, "--npm", "echo", "--frames", frames)).status).toBe(0);
    expect(
      (await readdir(copied, { recursive: true })).filter((file) =>
        /paidia-package|half/.test(file),
      ),
    ).toEqual([]);
  });

  it("writes an npm package under its author's name, whose index pins the manifest (D88)", async () => {
    const out = join(await temporary(), "npm");
    const frames = await fakeFrames();
    expect(await pack(echo, out, "--npm", "@me/echo@1.2.0", "--frames", frames)).toEqual({
      status: 0,
      said: `wrote ${out}: the npm package @me/echo, for npm publish ${out}`,
    });
    const json = async (file: string) => JSON.parse(await readFile(join(out, file), "utf8"));
    expect(await json("package.json")).toMatchObject({
      name: "@me/echo",
      version: "1.2.0",
      license: "0BSD",
    });
    const [entry, ...more] = (await json("cdn/index.json")).packages;
    expect(more).toEqual([]);
    expect(entry.id).toBe("echo");
    expect(entry.hash).toMatch(/^[0-9a-f]{64}$/);
    // Its README has the line for a page from a CDN, with this build's hash (`paidia site`, cli.test.ts).
    const index = createHash("sha256").update(await readFile(join(out, "cdn", "index.json")));
    expect(await readFile(join(out, "README.md"), "utf8")).toContain(
      `data-sources="https://cdn.jsdelivr.net/npm/@me/echo@1.2.0/cdn/ sha256-${index.digest("base64")}"`,
    );
    await expect(stat(join(out, "cdn", "headers.json"))).rejects.toThrow();

    // A package that is built already gives the same, over what was there.
    const before = await readdir(out, { recursive: true });
    const built = await echoPackageAlone();
    expect((await pack(built, out, "--npm", "@me/echo", "--frames", frames)).status).toBe(0);
    expect(await readdir(out, { recursive: true })).toEqual(before);
    expect((await json("package.json")).version).toBe("1.0.0");
  });

  it("names the directory to publish so that npm takes it for one, not for a package or a repository", () => {
    expect(
      ["npm", "dist/npm", "../npm", ".", "/tmp/x/npm", "my language/npm"].map(directoryForNpm),
    ).toEqual(["./npm", "./dist/npm", "../npm", ".", "/tmp/x/npm", "'./my language/npm'"]);
  });

  it("refuses a name or a version npm does not take, and leaves the package that was there", async () => {
    const out = join(await temporary(), "npm");
    const frames = await fakeFrames();
    expect((await pack(echo, out, "--npm", "echo", "--frames", frames)).status).toBe(0);
    const before = await readdir(out, { recursive: true });
    expect((await pack(echo, out, "--npm", "Echo!")).said).toMatch(/is no npm package's name/);
    const old = await echoPackageAlone((source) => {
      source.version = "5.4";
    });
    expect((await pack(old, out, "--npm", "echo", "--frames", frames)).said).toMatch(
      /"5\.4" is no version npm takes.*echo@1\.0\.0/,
    );
    expect(await readdir(out, { recursive: true })).toEqual(before);
  });
});

/** The echo package, built, without its source. */
async function echoPackageAlone(change?: Parameters<typeof echoPackage>[0]): Promise<string> {
  const dir = await echoPackage(change);
  await rm(join(dir, "source.json"));
  return dir;
}

describe("a site from npm language packages", () => {
  it("takes the package's cdn/ beside a built directory, with the frames of a framework's cdn/", async () => {
    const framesBuild = await fakeFrames();
    const language = await mkdtemp(join(tmpdir(), "npm-lang-"));
    await writeLanguageNpm({
      out: language,
      packageDir: await echoPackage(),
      frames: framesBuild,
      name: "echo",
    });
    // The framework's npm package keeps the documents as `cdn/frames/<kind>/<hash>.html`.
    const cdn = await mkdtemp(join(tmpdir(), "cdn-"));
    await cp(join(framesBuild, "frame"), join(cdn, "frames"), { recursive: true });
    expect(Object.keys(await copyFrames(cdn, await mkdtemp(join(tmpdir(), "o-"))))).toEqual([
      "wasm",
      "eval",
      "plain",
      "render",
    ]);

    const out = await mkdtemp(join(tmpdir(), "site-"));
    await assembleSite({ out, frames: cdn, packages: [language] });
    const index = JSON.parse(await readFile(join(out, "index.json"), "utf8")) as {
      packages: { id: string; path: string }[];
    };
    expect(index.packages.map((p) => p.id)).toEqual(["echo"]);
    await stat(join(out, index.packages[0]?.path ?? "", "manifest.json"));
    expect((await readdir(join(out, "blobs"))).length).toBeGreaterThan(0);
    const headers = JSON.parse(await readFile(join(out, "headers.json"), "utf8")) as {
      rules: { pattern: string; set: Record<string, string> }[];
    };
    expect(
      headers.rules.find((r) => r.pattern === "frame/wasm/*")?.set["Content-Security-Policy"],
    ).toMatch(/^default-src 'none';.*; sandbox allow-scripts/);

    // A prebuilt index that names the package otherwise than its manifest is not merged.
    const path = join(language, "cdn", "index.json");
    const built = JSON.parse(await readFile(path, "utf8")) as { packages: { aliases: string[] }[] };
    for (const entry of built.packages) entry.aliases = ["other"];
    await writeFile(path, JSON.stringify(built));
    await expect(
      assembleSite({
        out: await mkdtemp(join(tmpdir(), "site-")),
        frames: cdn,
        packages: [language],
      }),
    ).rejects.toThrow(/the index's aliases are \["other"\], its manifest's \[\]/);
  });
});
