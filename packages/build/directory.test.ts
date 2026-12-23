import { createHash } from "node:crypto";
import { chmod, mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { MODULES } from "../element/modules.ts";
import { patternMatches, SERVER_FILES, validateHeadersData } from "../headers/index.ts";
import { blobName, type DirectoryIndex, type Manifest, validateIndex } from "../protocol/index.ts";
import { echoDirectory, echoPackage, fakeFrames } from "./fixtures.ts";
import { materialize } from "./blobs.ts";
import { hasFixedName } from "./fixed-names.ts";
import { assembleSite } from "./site.ts";

const read = (path: string) => readFile(path, "utf8");

describe("a playgrounds directory", () => {
  it("stores worker files once under blobs/, and describes the packages in index.json", async () => {
    const dir = await echoDirectory({ version: "1.2.3" });
    const index = validateIndex(JSON.parse(await read(join(dir, "index.json"))));
    expect(index).toMatchObject({ paidia: 2, version: "1.2.3", blobs: "blobs/" });
    expect(index.frames.plain).toMatch(/^frame\/plain\//);
    expect(index.headers).toBeUndefined();
    const entry = index.packages[0];
    expect(entry).toMatchObject({
      id: "echo",
      name: "Echo",
      path: expect.stringMatching(/^packages\/echo\.[0-9a-f]{12}\/$/),
    });
    expect(entry?.outputs[0]).toMatchObject({ id: "run", triggers: expect.any(Array) });
    expect(entry?.variants[0]).toMatchObject({ runtime: "js", probes: [] });
    const path = join(dir, entry?.path ?? "");
    const manifest = JSON.parse(await read(join(path, "manifest.json"))) as Manifest;
    const files = manifest.workers.flatMap((w) => w.variants.flatMap((v) => v.files));
    const { bytes = 0, runBytes = 0 } = entry?.variants[0] ?? {};
    // The lazy file apart (D189).
    expect(bytes - runBytes).toBe(files.find((f) => f.lazy)?.compressed);
    for (const file of files) {
      const blob = join(dir, "blobs", blobName(file.hash, file.path));
      expect(
        createHash("sha256")
          .update(await readFile(blob))
          .digest("hex"),
      ).toBe(file.hash);
      // Not in the package's directory any more.
      await expect(stat(join(path, file.path))).rejects.toThrow();
    }
    // The package keeps what is not a worker file.
    expect((await stat(join(path, "echo.tmLanguage.json"))).isFile()).toBe(true);
  });

  it("writes headers.json always, and header files only for a base", async () => {
    const plain = await echoDirectory();
    const data = validateHeadersData(JSON.parse(await read(join(plain, "headers.json"))));
    expect(data.rules).toHaveLength(8);
    await expect(stat(join(plain, "headers"))).rejects.toThrow();
    const based = await echoDirectory({ base: "chat/paidia" });
    const index = JSON.parse(await read(join(based, "index.json"))) as DirectoryIndex;
    expect(index.headers).toEqual({ base: "/chat/paidia/" });
    expect(await read(join(based, "headers", "_headers"))).toContain("/chat/paidia/frame/wasm/*\n");
  });

  it("gives every directory a header rule, and names by its content all that index.json names", async () => {
    const element = await mkdtemp(join(tmpdir(), "element-"));
    const chunk = "define-Ab_-01xY.js";
    for (const name of ["define.js", chunk, "playground.css"])
      await writeFile(join(element, name), "a".repeat(400));
    const embedPage = join(element, "playground.css");
    const dir = await echoDirectory({ element, embedPage, base: "/p/", precompress: true });
    const data = validateHeadersData(JSON.parse(await readFile(join(dir, "headers.json"), "utf8")));
    const names = (await readdir(dir, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => relative(dir, join(entry.parentPath, entry.name)));
    const unruled = names.filter(
      (name) => !data.rules.some(({ pattern }) => patternMatches(pattern, name)),
    );
    // What a deploy and an operator read, no page.
    const own = /^(?:headers\/.*|(?:headers\.json|fixed-names\.txt|index\.json)(?:\.(?:br|gz))?)$/;
    expect(unruled.filter((name) => !own.test(name))).toEqual([]);

    const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8")) as DirectoryIndex;
    const named = [
      ...Object.values(index.frames),
      ...Object.values(index.messages ?? {}).map(({ path }) => path),
      ...index.packages.map(({ path }) => `${path}manifest.json`),
    ];
    expect(named.length).toBeGreaterThan(30);
    expect(named.filter(hasFixedName)).toEqual([]);

    // The list a deploy reads: each file with a fixed name, itself too, the header files that
    // `paidia headers` may write later, and no other.
    const fixed = (await readFile(join(dir, "fixed-names.txt"), "utf8")).trimEnd().split("\n");
    expect(fixed).toEqual(
      [...new Set([...names, ...Object.values(SERVER_FILES)])]
        .filter(hasFixedName)
        .map((name) => `/${name}`)
        .sort(),
    );
    expect(fixed).toEqual(
      expect.arrayContaining([
        "/index.json",
        "/index.json.gz",
        "/element/define.js",
        "/embed/page.js",
      ]),
    );
    expect(fixed.some((name) => name.includes(chunk))).toBe(false);
  });

  it("takes no file of the elements that has a name of its own for a hashed one", () => {
    const files = Object.values(MODULES).flatMap((row) => ("file" in row ? [row.file] : []));
    expect(files.length).toBeGreaterThan(8);
    expect(files.filter((file) => !hasFixedName(`element/${file}`))).toEqual([]);
  });

  it("refuses a package whose file is not the one its manifest lists", async () => {
    const pkg = await echoPackage();
    await writeFile(join(pkg, "server.js"), "// changed");
    const out = await mkdtemp(join(tmpdir(), "bad-"));
    await expect(
      assembleSite({ out, frames: await fakeFrames(), packages: [pkg] }),
    ).rejects.toThrow(/server\.js is not the file the manifest lists/);
  });

  it("shares a blob between two packages with the same files", async () => {
    const one = await echoPackage();
    const two = await echoPackage((source) => {
      source.id = "echo-two";
    });
    const out = await mkdtemp(join(tmpdir(), "two-"));
    await assembleSite({ out, frames: await fakeFrames(), packages: [one, two] });
    const blobs = await readdir(join(out, "blobs"));
    expect(blobs.sort()).toEqual((await readdir(join(await echoDirectory(), "blobs"))).sort());
  });
});

describe("materialize", () => {
  it("unpacks a read-only directory (the Nix store's) into writable files", async () => {
    const dir = await echoDirectory();
    const index = validateIndex(JSON.parse(await read(join(dir, "index.json"))));
    const walk = async (d: string, mode: number): Promise<void> => {
      for (const e of await readdir(d, { withFileTypes: true }))
        if (e.isDirectory()) await walk(join(d, e.name), mode);
        else await chmod(join(d, e.name), mode & 0o666);
      await chmod(d, mode);
    };
    await walk(dir, 0o555);
    const target = join(await mkdtemp(join(tmpdir(), "pg-mat-")), "unpacked");
    try {
      await materialize(dir, index.packages[0]?.path ?? "", target);
      expect((await stat(join(target, "manifest.json"))).mode & 0o200).toBe(0o200);
    } finally {
      await walk(dir, 0o755);
    }
  });
});
