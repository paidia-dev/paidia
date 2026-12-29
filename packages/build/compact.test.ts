import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { blobName, type DirectoryIndex, type FileEntry, type Manifest } from "../protocol/index.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { writeEngine } from "./engines.ts";
import { echoDirectory, echoPackage, fakeFrames } from "./fixtures.ts";
import { writeLanguageNpm } from "./npm-language.ts";
import { BROTLI_TOTAL_SAVING, piecesOf } from "./stored-files.ts";
import { verifySite } from "./verify.ts";

const PART_BYTES = 400_000;
const text = (n: number) => Buffer.from("a line of text that repeats\n".repeat(n));
// Twice the same noise, further apart than gzip's window reaches: only brotli makes it smaller.
const noise = randomBytes(BROTLI_TOTAL_SAVING + 1000);
/** What each package has beside its worker's script, by name. */
const FILES: Readonly<Record<string, Buffer>> = {
  "lib.js": text(2000),
  "table.json": text(PART_BYTES / 20),
  "engine.wasm": Buffer.concat([noise, noise]),
  "words.data": text(3000),
  "noise.wasm": randomBytes(5000),
};

/** The echo package as `id`, with `FILES`; only the variant that runs WebAssembly has the engine. */
async function packageOf(id: string): Promise<string> {
  const dir = await echoPackage();
  for (const [name, bytes] of Object.entries(FILES)) await writeFile(join(dir, name), bytes);
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  source.id = id;
  const [first] = source.workers[0]?.variants ?? [];
  if (!first) throw new Error("the echo package has no variant");
  first.files.push("lib.js", { path: "table.json", lazy: true }, "words.data", "noise.wasm");
  source.workers[0]?.variants.unshift({
    ...first,
    runtime: "wasm",
    policy: "wasm",
    files: [...first.files, "engine.wasm"],
  });
  await assemble(dir, source, { partBytes: PART_BYTES });
  return dir;
}

const one = packageOf("one");

const json = async <T>(...path: string[]) => JSON.parse(await readFile(join(...path), "utf8")) as T;

/** The packages of a built directory, with the files of each one's first variant by their paths. */
async function packagesIn(dir: string) {
  const { packages } = await json<DirectoryIndex>(dir, "index.json");
  return Promise.all(
    packages.map(async (entry) => {
      const manifest = await json<Manifest>(dir, entry.path, "manifest.json");
      const listed = manifest.workers[0]?.variants[0]?.files ?? [];
      return { entry, files: Object.fromEntries(listed.map((file) => [file.path, file])) };
    }),
  );
}

/** The names of a file's blobs. */
const blobsOf = (file: FileEntry) => piecesOf(file).map(({ hash }) => blobName(hash, file.path));

/** The file of an entry as the page has it: its pieces joined and unpacked. */
async function fileOf(dir: string, file: FileEntry | undefined): Promise<Buffer> {
  if (!file) throw new Error("no such file");
  const stored = Buffer.concat(
    await Promise.all(blobsOf(file).map((name) => readFile(join(dir, "blobs", name)))),
  );
  if (file.encoding === "brotli") return brotliDecompressSync(stored);
  return file.encoding === "gzip" ? gunzipSync(stored) : stored;
}

describe("a directory built with compact (D257)", () => {
  it("stores each worker file compressed where that saves enough, but for a worker's script, and once for two packages", async () => {
    const packages = [await one, await packageOf("two")];
    const plain = await echoDirectory({ packages });
    const dir = await echoDirectory({ packages, compact: true });
    const [first, second] = await packagesIn(dir);
    for (const [name, bytes] of Object.entries(FILES)) {
      const file = first?.files[name];
      expect((await fileOf(dir, file)).equals(bytes), name).toBe(true);
      // One blob for both packages.
      expect(second?.files[name]?.hash).toBe(file?.hash);
    }
    const storedAs = (name: string) => {
      const { encoding, parts, lazy } = first?.files[name] ?? {};
      return [name, encoding, parts?.length, lazy];
    };
    expect(["server.js", ...Object.keys(FILES)].map(storedAs)).toEqual([
      // A worker starts from its script, and noise does not shrink.
      ["server.js", undefined, undefined, undefined],
      ["lib.js", "gzip", undefined, undefined],
      // In parts before: the stream is one file where it is small enough, and else in parts of the same size.
      ["table.json", "gzip", undefined, true],
      ["engine.wasm", "brotli", 2, undefined],
      ["words.data", "gzip", undefined, undefined],
      ["noise.wasm", undefined, undefined, undefined],
    ]);
    const [before] = await packagesIn(plain);
    expect(before?.files["table.json"]?.parts).toHaveLength(2);
    expect(before?.files["engine.wasm"]?.parts).toHaveLength(3);
    // What is not stored anew stays to the byte, and nothing is left of the rest.
    for (const name of ["server.js", "words.data", "noise.wasm"])
      expect(first?.files[name]).toEqual(before?.files[name]);
    const stored = Object.values(first?.files ?? {}).flatMap(blobsOf);
    const others = (await readdir(join(dir, "blobs"))).filter((name) => !stored.includes(name));
    expect(await readdir(join(plain, "blobs"))).toEqual(expect.arrayContaining(others));
    expect(first?.entry.variants[0]?.bytes).toBeLessThan(before?.entry.variants[0]?.bytes ?? 0);
    const findings = await verifySite(dir, { base: "/", host: "none" });
    expect(findings.filter(({ ok }) => !ok)).toEqual([]);
  });

  it("is the same from a built directory, from an npm package and once more, and --precompress adds nothing to its streams", async () => {
    const packageDir = await one;
    const npm = await mkdtemp(join(tmpdir(), "npm-"));
    await writeLanguageNpm({ out: npm, packageDir, frames: await fakeFrames(), name: "one" });
    const wanted = await echoDirectory({ packages: [packageDir], compact: true });
    const [{ entry, files } = expect.fail("no package")] = await packagesIn(wanted);
    const built = await echoDirectory({ packages: [packageDir] });
    for (const from of [built, npm, wanted])
      expect(
        (await packagesIn(await echoDirectory({ packages: [from], compact: true })))[0]?.entry,
      ).toEqual(entry);
    const both = join(
      await echoDirectory({ packages: [packageDir], compact: true, precompress: true }),
      "blobs",
    );
    const siblings = (await readdir(both)).filter((name) => /\.(br|gz)$/.test(name));
    for (const file of Object.values(files))
      for (const blob of blobsOf(file))
        if (file.path === "server.js") expect(siblings).toContain(`${blob}.br`);
        else if (file.encoding) expect(siblings).not.toContain(`${blob}.br`);
  });

  it("has the build of a package that `paidia engines --compact` writes for a remote", async () => {
    const packageDir = await one;
    const engines = await mkdtemp(join(tmpdir(), "engines-"));
    const { build } = await writeEngine(packageDir, engines, { hosted: ["node"], compact: true });
    const [made] = await packagesIn(await echoDirectory({ packages: [packageDir], compact: true }));
    expect(made?.entry.hash).toBe(build);
    // One with nothing to compress is the package that it was.
    const echo = await echoPackage();
    const [same] = await packagesIn(await echoDirectory({ packages: [echo], compact: true }));
    const [asIs] = await packagesIn(await echoDirectory({ packages: [echo] }));
    expect(same?.entry).toEqual(asIs?.entry);
  });
});
