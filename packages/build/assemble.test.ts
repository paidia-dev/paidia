import { createHash, randomBytes } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  type AssembleOptions,
  assemble,
  expand,
  MAX_FILE_BYTES,
  type ManifestSource,
  PART_BYTES,
  parseSize,
} from "./assemble.ts";
import { hashedFiles } from "../protocol/manifest.ts";
import { BROTLI_TOTAL_SAVING, HOST_COMPRESSED } from "./stored-files.ts";

const echo = join(import.meta.dirname, "../conformance/fixtures/echo");

/** The echo package with a `big.wasm` of `size` bytes among its server's files, assembled. */
async function assembleWithBigFile(size: number, partBytes?: number) {
  const dir = await mkdtemp(join(tmpdir(), "assemble-"));
  await cp(echo, dir, { recursive: true });
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 4099) bytes[i] = i % 251;
  await writeFile(join(dir, "big.wasm"), bytes);
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  source.workers[0]?.variants[0]?.files.push("big.wasm");
  const manifest = await assemble(dir, source, partBytes === undefined ? {} : { partBytes });
  const file = manifest.workers[0]?.variants[0]?.files.find((f) => f.path === "big.wasm");
  return { dir, manifest, file };
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

describe("assemble's hashes of the files the page fetches itself", () => {
  it("gives the grammar's and each renderer module's sha256 (D51)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await cp(echo, dir, { recursive: true });
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    const manifest = await assemble(dir, source);
    expect(manifest.grammar.hash).toBe(sha256(await readFile(join(dir, manifest.grammar.path))));
    const renderer = manifest.renderers?.[0];
    expect(renderer?.hash).toBe(sha256(await readFile(join(dir, renderer?.module ?? ""))));
  });

  it("gives an example's code, input and parts theirs, and hashedFiles lists them all (D51, D263)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await cp(echo, dir, { recursive: true });
    await writeFile(join(dir, "examples/in.txt"), "typed");
    await writeFile(join(dir, "examples/set.echo"), "set");
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    const [first] = source.examples;
    if (!first) throw new Error("the echo package has an example");
    const files = [{ path: "beside.txt", source: "examples/in.txt" }];
    const { tests: _, ...plain } = first;
    source.examples = [{ ...plain, stdin: "examples/in.txt", setup: "examples/set.echo", files }];
    const manifest = await assemble(dir, source);
    const code = { path: first.path, hash: sha256(await readFile(join(dir, first.path))) };
    const stdin = { path: "examples/in.txt", hash: sha256(Buffer.from("typed")) };
    const setup = { path: "examples/set.echo", hash: sha256(Buffer.from("set")) };
    const hashes = { [setup.path]: setup.hash, [stdin.path]: stdin.hash };
    expect(manifest.examples).toEqual([
      { ...plain, ...code, stdin, setup: setup.path, files, hashes },
    ]);
    expect(hashedFiles(manifest)).toEqual(
      expect.arrayContaining([code, stdin, setup].map((file) => expect.objectContaining(file))),
    );
  });
});

describe("assemble's file size limit", () => {
  it("serves nothing over 25 MiB, and cuts parts of 16 MiB unless told otherwise", () => {
    expect(MAX_FILE_BYTES).toBe(26_214_400);
    expect(PART_BYTES).toBe(16_777_216);
  });

  it("reads a size in bytes, KiB, MiB or GiB", () => {
    expect(parseSize("1048576")).toBe(1_048_576);
    expect(parseSize("16MiB")).toBe(16_777_216);
    expect(parseSize("1.5 KiB")).toBe(1536);
    expect(parseSize("1GiB")).toBe(1024 ** 3);
    expect(() => parseSize("big")).toThrow(/not a size/);
    expect(() => parseSize("0")).toThrow(/positive/);
  });

  it("keeps a file of exactly the part size whole", async () => {
    const size = 1_000_000;
    const { dir, file } = await assembleWithBigFile(size, size);
    expect(file?.bytes).toBe(size);
    expect(file).not.toHaveProperty("parts");
    expect((await stat(join(dir, "big.wasm"))).size).toBe(size);
  });

  it("splits a larger file into parts that join to it, and removes the original", async () => {
    const part = 1_000_000;
    const size = 2 * part + 1;
    const { dir, manifest, file } = await assembleWithBigFile(size, part);
    expect(file?.bytes).toBe(size);
    expect(file?.parts?.map((p) => p.path)).toEqual([
      "big.wasm.part0",
      "big.wasm.part1",
      "big.wasm.part2",
    ]);
    expect(file?.parts?.map((p) => p.bytes)).toEqual([part, part, 1]);
    expect(file?.compressed).toBe(file?.parts?.reduce((n, p) => n + p.compressed, 0));
    await expect(stat(join(dir, "big.wasm"))).rejects.toThrow();
    const chunks = [];
    for (const piece of file?.parts ?? []) {
      const bytes = await readFile(join(dir, piece.path));
      expect(bytes.byteLength).toBeLessThanOrEqual(part);
      expect(sha256(bytes)).toBe(piece.hash);
      chunks.push(bytes);
    }
    const whole = Buffer.concat(chunks);
    expect(whole.byteLength).toBe(size);
    expect(sha256(whole)).toBe(file?.hash);
    // The manifest on disk is the one returned.
    expect(JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"))).toEqual(manifest);
  });

  it("splits at 16 MiB by default", { timeout: 120_000 }, async () => {
    const size = PART_BYTES + 1;
    const { file } = await assembleWithBigFile(size);
    expect(file?.parts?.map((p) => p.bytes)).toEqual([PART_BYTES, 1]);
  });

  it("splits a file two variants share once", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await cp(echo, dir, { recursive: true });
    await writeFile(join(dir, "big.wasm"), new Uint8Array(1_000_001));
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    const first = source.workers[0]?.variants[0];
    if (first) source.workers[0]?.variants.push(structuredClone(first));
    for (const v of source.workers[0]?.variants ?? []) v.files.push("big.wasm");
    const manifest = await assemble(dir, source, { partBytes: 1_000_000 });
    const [a, b] = (manifest.workers[0]?.variants ?? []).map((v) =>
      v.files.find((f) => f.path === "big.wasm"),
    );
    expect(a?.parts?.length).toBe(2);
    expect(b).toEqual(a);
  });
});

/** The echo package with `files` (name, bytes) among its server's files, assembled. */
async function assembleWith(files: Record<string, Uint8Array>, options: AssembleOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), "assemble-"));
  await cp(echo, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  for (const [name, bytes] of Object.entries(files)) {
    await writeFile(join(dir, name), bytes);
    source.workers[0]?.variants[0]?.files.push(name);
  }
  const manifest = await assemble(dir, source, options);
  const entry = (name: string) =>
    manifest.workers[0]?.variants[0]?.files.find((f) => f.path === name);
  return { dir, manifest, entry };
}

const text = (n: number) => new TextEncoder().encode("a line of text that repeats\n".repeat(n));

describe("assemble's encodings", () => {
  it("stores a file as brotli where that saves much more than gzip in what a page fetches at a time, and every variant with it runs WebAssembly", async () => {
    // Twice the same noise, further apart than gzip's window reaches: brotli stores it once.
    const twice = (length: number) => {
      const noise = randomBytes(length);
      return new Uint8Array(Buffer.concat([noise, noise]));
    };
    const enough = twice(BROTLI_TOTAL_SAVING + 1000);
    const tooLittle = twice(BROTLI_TOTAL_SAVING - 1000);
    const assembled = async (files: Record<"wasm.bin" | "both.bin" | "late.bin", Uint8Array>) => {
      const dir = await mkdtemp(join(tmpdir(), "assemble-"));
      await cp(echo, dir, { recursive: true });
      const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
      const [first] = source.workers[0]?.variants ?? [];
      if (!first) throw new Error("the echo package has no variant");
      for (const [name, bytes] of Object.entries(files)) await writeFile(join(dir, name), bytes);
      first.files.push("both.bin");
      source.workers[0]?.variants.unshift({
        ...first,
        runtime: "wasm",
        policy: "wasm",
        files: [...first.files, "wasm.bin", { path: "late.bin", lazy: true }],
      });
      const manifest = await assemble(dir, source);
      const made = manifest.workers[0]?.variants[0]?.files ?? [];
      const entry = (path: string) => made.find((f) => f.path === path);
      const encodings = Object.keys(files).map((path) => entry(path)?.encoding);
      return { dir, entry, encodings };
    };
    const { dir, entry, encodings } = await assembled({
      "wasm.bin": enough,
      // Gzip does not shrink it, so where brotli may not be it stays as it is.
      "both.bin": enough,
      "late.bin": tooLittle,
    });
    expect(encodings).toEqual(["brotli", undefined, undefined]);
    const { encoding, bytes, hash, decoded } = entry("wasm.bin") ?? {};
    const stored = await readFile(join(dir, "wasm.bin"));
    expect({ encoding, bytes, hash, decoded }).toEqual({
      encoding: "brotli",
      bytes: stored.byteLength,
      hash: sha256(stored),
      decoded: enough.byteLength,
    });
    expect(Buffer.compare(brotliDecompressSync(stored), enough)).toBe(0);
    // A lazy file comes by itself, so what it saves does not count for the start.
    const late = { "wasm.bin": tooLittle, "both.bin": tooLittle, "late.bin": enough };
    expect((await assembled(late)).encodings).toEqual([undefined, undefined, "brotli"]);
  });

  it("stores a file hosts do not compress as gzip, with the hash and size of the stored bytes", async () => {
    const original = text(2000);
    const { dir, entry } = await assembleWith({ "pack.bin": original });
    const stored = await readFile(join(dir, "pack.bin"));
    expect(new Uint8Array(gunzipSync(stored))).toEqual(original);
    expect(entry("pack.bin")).toEqual({
      path: "pack.bin",
      hash: sha256(stored),
      bytes: stored.byteLength,
      compressed: stored.byteLength,
      encoding: "gzip",
      decoded: original.byteLength,
    });
    expect(stored.byteLength).toBeLessThan(original.byteLength / 10);
  });

  it("leaves a file hosts compress alone", async () => {
    const original = text(2000);
    const { dir, entry } = await assembleWith({
      "lib.js": original,
      "data.json": original,
      "m.wasm": original,
      "notes.txt": original,
    });
    for (const name of ["lib.js", "data.json", "m.wasm", "notes.txt"]) {
      expect(new Uint8Array(await readFile(join(dir, name)))).toEqual(original);
      expect(entry(name)).not.toHaveProperty("encoding");
      expect(entry(name)).not.toHaveProperty("decoded");
    }
  });

  it("names the extensions hosts compress", () => {
    expect([...HOST_COMPRESSED].sort()).toEqual(
      ["css", "html", "js", "json", "map", "mjs", "svg", "txt", "wasm"].sort(),
    );
  });

  it("leaves a file that gzip shrinks by less than 10 % alone", async () => {
    const noise = new Uint8Array(randomBytes(100_000));
    const { dir, entry } = await assembleWith({ "noise.bin": noise });
    expect(new Uint8Array(await readFile(join(dir, "noise.bin")))).toEqual(noise);
    expect(entry("noise.bin")).not.toHaveProperty("encoding");
    expect(entry("noise.bin")?.compressed).toBeGreaterThan(0);
  });

  it("treats a dot in a directory name as no extension", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await cp(echo, dir, { recursive: true });
    await mkdir(join(dir, "a.js"));
    await writeFile(join(dir, "a.js", "pack"), text(2000));
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    source.workers[0]?.variants[0]?.files.push("a.js/pack");
    const manifest = await assemble(dir, source);
    expect(
      manifest.workers[0]?.variants[0]?.files.find((f) => f.path === "a.js/pack")?.encoding,
    ).toBe("gzip");
  });

  it("splits a large compressed file after compression, into pieces of the gzip stream", async () => {
    const partBytes = 1_000_000;
    // Pseudo-random bytes over a small alphabet: gzip halves it.
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);
    const original = new Uint8Array(5_000_000).map(() => 97 + (next() % 8) * 3 + (next() & 1));
    const { dir, entry } = await assembleWith({ "big.bin": original }, { partBytes });
    const file = entry("big.bin");
    expect(file?.encoding).toBe("gzip");
    expect(file?.decoded).toBe(original.byteLength);
    expect(file?.parts?.length).toBeGreaterThan(1);
    expect(file?.bytes).toBeLessThan(original.byteLength);
    await expect(stat(join(dir, "big.bin"))).rejects.toThrow();
    const chunks = [];
    for (const part of file?.parts ?? []) {
      const bytes = await readFile(join(dir, part.path));
      expect(bytes.byteLength).toBeLessThanOrEqual(partBytes);
      expect(part.compressed).toBe(part.bytes);
      expect(sha256(bytes)).toBe(part.hash);
      chunks.push(bytes);
    }
    const stored = Buffer.concat(chunks);
    expect(sha256(stored)).toBe(file?.hash);
    expect(stored.byteLength).toBe(file?.bytes);
    expect(file?.compressed).toBe(file?.bytes);
    expect(Buffer.compare(gunzipSync(stored), original)).toBe(0);
  });
});

describe("expand", () => {
  it("leaves a plain path as it is, even if the file is missing", async () => {
    expect(await expand("/nowhere", "a/b.js")).toEqual(["a/b.js"]);
  });

  it("matches the star in the last segment, sorted, in a directory or at the root", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await mkdir(join(dir, "app.assets"));
    await writeFile(join(dir, "app.assets", "code-b.wasm"), "");
    await writeFile(join(dir, "app.assets", "code-a.wasm"), "");
    await writeFile(join(dir, "app.assets", "code-a.map"), "");
    await writeFile(join(dir, "top.js"), "");
    expect(await expand(dir, "app.assets/code-*.wasm")).toEqual([
      "app.assets/code-a.wasm",
      "app.assets/code-b.wasm",
    ]);
    expect(await expand(dir, "*.js")).toEqual(["top.js"]);
  });

  it("marks the files an entry names as lazy, in the variant that says so", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await cp(echo, dir, { recursive: true });
    await writeFile(join(dir, "data", "a.pack"), "a");
    await writeFile(join(dir, "data", "b.pack"), "b");
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    const [variant] = source.workers[0]?.variants ?? [];
    if (!variant) throw new Error("the echo package has no variant");
    source.workers[0]?.variants.push({ ...variant, files: [...variant.files, "data/a.pack"] });
    variant.files.push({ path: "data/*.pack", lazy: true });
    const manifest = await assemble(dir, source);
    const lazy = manifest.workers[0]?.variants.map((v) =>
      v.files.filter((f) => f.lazy).map((f) => f.path),
    );
    const own = "data/farewell.txt";
    expect(lazy).toEqual([[own, "data/a.pack", "data/b.pack"], [own]]);
  });

  it("fails when nothing matches", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await expect(expand(dir, "*.wasm")).rejects.toThrow(/matches no file/);
  });
});

describe("assemble's source", () => {
  it("is checked before any file is read, each slip named (D190)", async () => {
    const source = JSON.parse(await readFile(join(echo, "source.json"), "utf8"));
    source.$schema = "https://paidia-dev.github.io/schemas/source.v1.json";
    source.gruops = [];
    source.workers[0].variants[0].files.push({ path: "data/*.txt", lasy: true }, "../data/*/a.txt");
    source.groups = [{ id: "g", titel: "G", shows: ["run"] }];
    delete source.version;
    await expect(assemble("/nowhere", source)).rejects.toThrow(
      [
        "the package's source is not valid:",
        "version: missing",
        "workers[0].variants[0].files[4]: expected a path in the package, with at most one * in its last part",
        "groups[0].title: missing",
        'workers[0].variants[0].files[3].lasy: no such key: is it "lazy"?',
        "gruops: no such key",
        'groups[0].titel: no such key: is it "title"?',
      ].join("\n"),
    );
  });

  it("names its schema for an editor, which the manifest does not carry", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await cp(echo, dir, { recursive: true });
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    const manifest = await assemble(dir, { $schema: "x", ...source });
    expect(manifest).not.toHaveProperty("$schema");
  });
});

describe("assemble's requirements", () => {
  it("refuses a requirement this version does not know, which a host would skip (D160)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await cp(echo, dir, { recursive: true });
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    const first = source.workers[0]?.variants[0];
    if (!first) throw new Error("the echo fixture has a variant");
    first.requires = ["gpu"];
    await expect(assemble(dir, source)).rejects.toThrow(/requires\[0\]: expected one of threads/);
  });
});
