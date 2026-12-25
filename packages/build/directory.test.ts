import { createHash } from "node:crypto";
import {
  chmod,
  cp,
  lstat,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { MODULES } from "../element/modules.ts";
import { headersAt, patternMatches, SERVER_FILES, validateHeadersData } from "../headers/index.ts";
import { blobName, type DirectoryIndex, type Manifest, validateIndex } from "../protocol/index.ts";
import { echoDirectory, echoPackage, fakeElement, fakeFrames } from "./fixtures.ts";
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
    expect(data.rules).toHaveLength(9);
    await expect(stat(join(plain, "headers"))).rejects.toThrow();
    const based = await echoDirectory({ base: "chat/paidia" });
    const index = JSON.parse(await read(join(based, "index.json"))) as DirectoryIndex;
    expect(index.headers).toEqual({ base: "/chat/paidia/" });
    expect(await read(join(based, "headers", "_headers"))).toContain("/chat/paidia/frame/wasm/*\n");
  });

  it("gives every directory a header rule, and names by its content all that index.json names", async () => {
    const element = await fakeElement();
    const embedPage = join(element, "element", "define.js");
    const dir = await echoDirectory({ element, embedPage, base: "/p/", precompress: true });
    const data = validateHeadersData(JSON.parse(await readFile(join(dir, "headers.json"), "utf8")));
    const names = (await readdir(dir, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => relative(dir, join(entry.parentPath, entry.name)));
    const unruled = names.filter(
      (name) => !data.rules.some(({ pattern }) => patternMatches(pattern, name)),
    );
    // What a deploy and an operator read, no page.
    const own =
      /^(?:headers\/.*|(?:headers\.json|fixed-names\.txt|LICENSE-(?:MIT|APACHE)\.txt|licenses\.(?:md|txt)|(?:files|index)\.json)(?:\.(?:br|gz))?)$/;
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
    // How long a browser keeps a file follows from its name (docs/plan.md D218): one whose name holds
    // the hash of its content for a year, any other not at all.
    for (const name of names.filter((name) => !own.test(name)))
      expect(headersAt(name, data.rules)["Cache-Control"]?.includes("immutable"), name).toBe(
        !hasFixedName(name),
      );
    expect(names).toContain("chunks/define-Ab_-01xY.js.br");
    expect(names.filter((name) => /^element\/.*-[\w-]{8}\.js/.test(name))).toEqual([]);
  });

  it("names a package's directory by every file in it, an example's text too", async () => {
    const pkg = await echoPackage();
    const pathOf = async () => {
      const dir = await echoDirectory({ packages: [pkg] });
      return validateIndex(JSON.parse(await read(join(dir, "index.json")))).packages[0]?.path;
    };
    const first = await pathOf();
    expect(await pathOf()).toBe(first);
    const example = join(pkg, "examples", "world.echo");
    await writeFile(example, `${await read(example)}more\n`);
    expect(await pathOf()).not.toBe(first);
  });

  it("takes no file from a package that a web server may read as its settings, and none outside its place", async () => {
    const said = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => said.mockRestore());
    const pkg = await echoPackage();
    await writeFile(join(pkg, "examples", ".htaccess"), "Header unset Content-Security-Policy\n");
    const packaged = await echoDirectory({ packages: [pkg] });
    expect(String(said.mock.calls)).toContain("echo: examples/.htaccess is left out");

    // The same planted in a built directory, as a package from npm is one.
    const index = JSON.parse(await read(join(packaged, "index.json"))) as DirectoryIndex;
    const [entry] = index.packages;
    if (entry === undefined) throw new Error("no package");
    await writeFile(join(packaged, entry.path, ".user.ini"), "x");
    const built = await echoDirectory({ packages: [packaged] });
    const dotted = async (dir: string) =>
      (await readdir(dir, { recursive: true })).filter((path) => /(?:^|\/)\./.test(path));
    expect(await dotted(packaged)).toHaveLength(1);
    expect(await dotted(built)).toEqual([]);

    // An index that would put its files over the elements', or a title's where Apache looks; a
    // directory under another id than its manifest's; one that its files no longer name.
    const titles = { path: "packages/titles/echo/.htaccess", hash: "0".repeat(64) };
    const other = entry.path.replace("echo.", "other.");
    await cp(join(packaged, entry.path), join(packaged, other), { recursive: true });
    const refused = async (change: object, error: RegExp) => {
      const packages = [{ ...entry, ...change }];
      await writeFile(join(packaged, "index.json"), JSON.stringify({ ...index, packages }));
      await expect(echoDirectory({ packages: [packaged] }), String(error)).rejects.toThrow(error);
    };
    await refused({ path: "element/" }, /echo is not at element\/: no manifest\.json there/);
    await refused(
      { l10n: { de: titles } },
      /the titles of echo in de are at packages\/titles\/echo\/\.htaccess, not at /,
    );
    await refused({ id: "other", path: other }, /other at packages\/other\.\w+\/ is not echo at /);
    // A blob that is not the file its name says.
    const manifest = JSON.parse(
      await read(join(packaged, entry.path, "manifest.json")),
    ) as Manifest;
    const [file] = manifest.workers.flatMap((w) => w.variants.flatMap((v) => v.files));
    const blob = join(packaged, "blobs", blobName(file?.hash ?? "", file?.path ?? ""));
    const stored = await readFile(blob);
    await writeFile(blob, "// changed");
    await refused({}, /echo: \S+ is not the file the manifest lists/);
    await writeFile(blob, stored);
    await writeFile(join(packaged, entry.path, "more.txt"), "x");
    await refused(
      {},
      /echo at packages\/echo\.\w+\/ is not echo at packages\/echo\.[0-9a-f]{12}\//,
    );
  });

  it("takes a package from a precompressed directory without what the build wrote there", async () => {
    const pkg = await echoPackage();
    // The package's own: one beside the file it holds compressed, one with no such file.
    for (const name of ["table.json", "table.json.gz", "words.txt.gz"])
      await writeFile(join(pkg, name), name.repeat(100));
    const plain = await echoDirectory({ packages: [pkg] });
    const inPackages = async (dir: string) =>
      (await readdir(join(dir, "packages"), { recursive: true })).sort();
    expect(await inPackages(await echoDirectory({ packages: [plain] }))).toEqual(
      await inPackages(plain),
    );

    // A server sends a compressed file in place of the one beside it: the package's own must hold that one.
    await expect(echoDirectory({ packages: [pkg], precompress: true })).rejects.toThrow(
      /table\.json\.gz is not packages\/echo\.\w+\/table\.json compressed/,
    );
    // A browser unpacks the first part of a gzip file, and no second one.
    const half = gzipSync("table.json".repeat(50));
    await writeFile(join(pkg, "table.json.gz"), Buffer.concat([half, half]));
    await expect(echoDirectory({ packages: [pkg], precompress: true })).rejects.toThrow(
      /table\.json\.gz is not /,
    );
    // Then it stays as it is. No name tells which file the build wrote.
    const packed = gzipSync("table.json".repeat(100), { level: 1 });
    await writeFile(join(pkg, "table.json.gz"), packed);
    const mixed = await echoDirectory({ packages: [pkg], precompress: true });
    const own = (await inPackages(mixed)).find((path) => path.endsWith("/table.json.gz"));
    expect(await readFile(join(mixed, "packages", own ?? ""))).toEqual(packed);
    await expect(echoDirectory({ packages: [mixed] })).rejects.toThrow(
      /as it is built without --precompress/,
    );

    await rm(join(pkg, "table.json.gz"));
    const names = await inPackages(await echoDirectory({ packages: [pkg] }));
    const compressed = await echoDirectory({ packages: [pkg], precompress: true });
    expect(await inPackages(compressed)).toEqual(
      expect.arrayContaining([expect.stringMatching(/\/manifest\.json\.br$/)]),
    );
    expect(await inPackages(await echoDirectory({ packages: [compressed] }))).toEqual(names);
    expect(names).toEqual(expect.arrayContaining([expect.stringMatching(/\/words\.txt\.gz$/)]));
  });

  it("fails for a file that the manifest names and a site cannot hold", async () => {
    const pkg = await echoPackage();
    const manifest = join(pkg, "manifest.json");
    await rename(join(pkg, "examples", "world.echo"), join(pkg, "examples", ".world.echo"));
    await writeFile(
      manifest,
      (await read(manifest)).replace("examples/world.echo", "examples/.world.echo"),
    );
    await expect(echoDirectory({ packages: [pkg] })).rejects.toThrow(
      /echo: the manifest names examples\/\.world\.echo, .* begins with a dot/,
    );
  });

  it("copies the elements' files where it is given a link to their directory", async () => {
    const link = join(await mkdtemp(join(tmpdir(), "link-")), "element");
    await symlink(await fakeElement(), link);
    const dir = await echoDirectory({ element: link });
    expect((await lstat(join(dir, "element"))).isDirectory()).toBe(true);
    expect(await read(join(dir, "fixed-names.txt"))).toContain("/element/define.js\n");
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
