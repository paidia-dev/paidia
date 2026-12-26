/**
 * A language package from its source (`packageLanguage`): what `paidia package` and Nix's
 * `mkLanguage` run (docs/plan.md D19).
 *
 * The manifest is written from the source spec, `source.json` (`assemble`): the spec lists each variant's
 * files by path (a name in the last segment may hold one `*`, for a file
 * whose name the build chooses: `app.assets/*.wasm`), or as `{ path, lazy }`
 * for one the worker reads on demand; this adds every file's
 * sha256, size and compressed size
 * (brotli, what a reader downloads from a host that compresses), and writes
 * `manifest.json`. The spec is checked against its schema
 * (`packages/protocol/source.ts`) before any file is read, and the manifest
 * against its own before it is written.
 *
 * A file whose extension hosts do not compress (see `HOST_COMPRESSED`) is
 * stored as a gzip stream when that saves at least `MIN_SAVING`; its entry
 * says `encoding: "gzip"` and the decoded size, and the host decodes it
 * (docs/protocol.md §1).
 *
 * A file over `partBytes` (default `PART_BYTES`, 16 MiB) is stored as parts:
 * Cloudflare Workers static assets refuse a file over 25 MiB, and CDNs that
 * mirror npm limit files too (docs/protocol.md §1, docs/plan.md D88). The file
 * is replaced by `<path>.part0`, `.part1`, … of at most `partBytes` each, and
 * its entry lists them; the host joins them again. A file is compressed before
 * it is split, so the parts are pieces of the gzip stream.
 */
import { createHash } from "node:crypto";
import { access, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import {
  type FileEntry,
  formatIssues,
  type Manifest,
  manifestSchema,
  type RemoteWorker,
  nativeEntries,
  remoteWorkerSchema,
  sha256Hex,
  validate,
  workerBuild,
} from "../protocol/index.ts";
import { type ManifestSource, names, readSource } from "../protocol/source.ts";
import { besidePackage, copy, LANGUAGE_PACKAGE, replaceOutput } from "./output.ts";

export type { ManifestSource };

/** The largest file a site may serve: 25 MiB, what Cloudflare Workers static assets accept. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** The size of a part, and the size over which a file is split, unless `--part-bytes` says another: 16 MiB. */
export const PART_BYTES = 16 * 1024 * 1024;

/** A size as the command line writes it: bytes, or a number with `KiB`, `MiB` or `GiB`. */
export function parseSize(text: string): number {
  const found = /^(\d+(?:\.\d+)?)\s*(B|KiB|MiB|GiB)?$/i.exec(text.trim());
  if (!found) throw new Error(`${text} is not a size (bytes, or a number with KiB, MiB or GiB)`);
  const unit = { b: 1, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3 }[(found[2] ?? "B").toLowerCase()];
  const bytes = Math.floor(Number(found[1]) * (unit ?? 1));
  if (bytes < 1) throw new Error(`${text} is not a positive size`);
  return bytes;
}

/**
 * Extensions of the files hosts compress on the wire (Cloudflare: JavaScript,
 * WebAssembly, JSON, HTML, CSS, SVG, plain text, source maps). Any other file
 * goes out as it is stored, so `assemble` gzips it.
 */
export const HOST_COMPRESSED = new Set([
  "js",
  "mjs",
  "json",
  "wasm",
  "html",
  "css",
  "svg",
  "txt",
  "map",
]);
/** A file is gzipped only if that makes it at least this much smaller (a fraction). */
export const MIN_SAVING = 0.1;

/** The gzip stream of a file, if `assemble` stores it as one: its extension is not compressed by hosts and gzip saves enough. */
function gzipped(path: string, bytes: Uint8Array): Uint8Array | undefined {
  const dot = path.lastIndexOf(".");
  if (dot > path.lastIndexOf("/") && HOST_COMPRESSED.has(path.slice(dot + 1).toLowerCase()))
    return undefined;
  const stream = gzipSync(bytes, { level: 9, memLevel: 9 });
  return stream.byteLength <= bytes.byteLength * (1 - MIN_SAVING) ? stream : undefined;
}

type SourceWorker = ManifestSource["workers"][number];

/** Whether `error` says that a file or a directory is not there. */
const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** The file `path` of the package in `dir`. One that is not there is named as the source names it. */
async function fileIn(dir: string, path: string): Promise<Buffer> {
  try {
    return await readFile(join(dir, path));
  } catch (error) {
    if (!isMissing(error)) throw error;
    throw new Error(`the source names ${path}, and the package has no such file`);
  }
}

/** The paths a spec entry names: itself, or what its `*` matches (at least one file). */
export async function expand(dir: string, entry: string): Promise<string[]> {
  if (!entry.includes("*")) return [entry];
  const parent = dirname(entry);
  const held = await readdir(join(dir, parent)).catch((error) => {
    if (isMissing(error)) return [];
    throw error;
  });
  const found = held
    .map((name) => (parent === "." ? name : `${parent}/${name}`))
    .filter((path) => names(entry, path))
    .sort();
  if (found.length === 0) throw new Error(`${entry} matches no file`);
  return found;
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const sizes = (bytes: Uint8Array) => ({
  hash: sha256(bytes),
  bytes: bytes.byteLength,
  compressed: brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).byteLength,
});

/**
 * The grammar's compiled form (D121), written beside it as `<name>.compiled.json`, and its
 * manifest entry; or undefined, with the reason printed, when the grammar does not compile
 * (not an error: the package ships its grammar alone). `grammar-compile.ts` imports Shiki,
 * which the builder of D77 may have no `node_modules` for: then nothing is compiled.
 */
async function compileGrammarStep(
  dir: string,
  source: ManifestSource,
): Promise<{ path: string } | undefined> {
  const grammarPath = source.grammar.path;
  let compile: typeof import("./grammar-compile.ts");
  try {
    compile = await import("./grammar-compile.ts");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ERR_MODULE_NOT_FOUND") throw error;
    console.log(`${grammarPath}: not compiled (the builder has no node_modules for Shiki)`);
    return undefined;
  }
  const text = (await fileIn(dir, grammarPath)).toString("utf8");
  const result = compile.compileGrammar(
    text,
    compile.samplesOf(
      dir,
      source.examples.map((e) => e.path),
      text,
    ),
  );
  if (!result.ok) {
    console.log(`${grammarPath}: not compiled, shipped as source only: ${result.reason}`);
    return undefined;
  }
  const path = grammarPath.replace(/(\.json)?$/, ".compiled.json");
  await writeFile(join(dir, path), compile.serialiseCompiled(result.form));
  return { path };
}

/** `value` with the keys of every object in the order of the alphabet, as Nix writes JSON. */
function sorted<T>(value: T): T {
  if (Array.isArray(value)) return value.map(sorted) as T;
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sorted(value[key as keyof typeof value])]),
  ) as T;
}

export interface AssembleOptions {
  /** The size over which a file is stored as parts of at most that size (default `PART_BYTES`). */
  partBytes?: number;
  /** `false`: the package ships its grammar alone, and not its compiled form too (D121). */
  compileGrammar?: boolean;
  /**
   * The entries of the workers that declare `remote`, by worker id: their hashes become `remote.build`.
   * Written out, and not as the protocol's `NativeEntry`: that name is not public, and would be one more to learn.
   */
  native?: Record<string, Omit<RemoteWorker, "closure"> & Partial<Pick<RemoteWorker, "closure">>>;
}

/**
 * Writes the manifest of the package whose files are in `dir`, from its source, which is checked
 * before any file is read (`readSource`); compresses and splits the files in place.
 */
export async function assemble(
  dir: string,
  given: ManifestSource,
  options: AssembleOptions = {},
): Promise<Manifest> {
  // In one order, however it was written: one source is one manifest, and so one hash.
  const source = sorted(readSource(given));
  const partBytes = options.partBytes ?? PART_BYTES;
  const compiled =
    options.compileGrammar === false || source.grammar.compiled
      ? source.grammar.compiled
      : await compileGrammarStep(dir, source);
  const native = nativeEntries(options.native ?? {}, source.workers);
  const remoteDecl = async (id: string, remote: NonNullable<SourceWorker["remote"]>) => {
    const entry = native[id];
    const build = entry ? await workerBuild(entry) : remote.build;
    if (build === undefined)
      throw new Error(`worker ${id} declares remote without a build and has no native entry`);
    return { ...remote, build };
  };
  // A file two variants share is read once: splitting removes it.
  const entries = new Map<string, Promise<FileEntry>>();
  const entry = (path: string) => {
    let known = entries.get(path);
    if (!known) {
      known = file(path);
      entries.set(path, known);
    }
    return known;
  };
  const file = async (path: string): Promise<FileEntry> => {
    const original = await fileIn(dir, path);
    // An encoded file's stored bytes are its gzip stream, written over it.
    const stream = gzipped(path, original);
    const bytes = stream ?? original;
    const encoded = stream ? { encoding: "gzip" as const, decoded: original.byteLength } : {};
    // What a reader downloads of an encoded piece is the piece itself.
    const sizing = (data: Uint8Array) => {
      return stream
        ? { hash: sha256(data), bytes: data.byteLength, compressed: data.byteLength }
        : sizes(data);
    };
    if (bytes.byteLength <= partBytes) {
      if (stream) {
        await rm(join(dir, path));
        await writeFile(join(dir, path), stream);
      }
      return { path, ...sizing(bytes), ...encoded };
    }
    // Over the limit: written as parts, the original removed.
    const parts = [];
    for (let at = 0, n = 0; at < bytes.byteLength; at += partBytes, n++) {
      const part = bytes.subarray(at, at + partBytes);
      const partPath = `${path}.part${n}`;
      await writeFile(join(dir, partPath), part);
      parts.push({ path: partPath, ...sizing(part) });
    }
    await rm(join(dir, path));
    return {
      path,
      hash: sha256(bytes),
      bytes: bytes.byteLength,
      compressed: parts.reduce((n, p) => n + p.compressed, 0),
      ...encoded,
      parts,
    };
  };
  // The grammar and renderer modules are fetched by the page itself: their hashes let it check them (D51).
  const hashOf = async (path: string) => sha256(await fileIn(dir, path));
  const { $schema: _, ...written } = source;
  const manifest = {
    manifest: 1,
    ...written,
    grammar: {
      ...source.grammar,
      hash: await hashOf(source.grammar.path),
      ...(compiled ? { compiled: { ...compiled, hash: await hashOf(compiled.path) } } : {}),
    },
    ...(source.renderers
      ? {
          renderers: await Promise.all(
            source.renderers.map(async (r) => ({ ...r, hash: await hashOf(r.module) })),
          ),
        }
      : {}),
    // The examples a page offers, the translation files and the project's sources are fetched by the page too (D84).
    examples: await Promise.all(
      source.examples.map(async ({ stdin, ...e }) => ({
        ...e,
        hash: await hashOf(e.path),
        ...(stdin === undefined ? {} : { stdin: { path: stdin, hash: await hashOf(stdin) } }),
      })),
    ),
    ...(source.l10n
      ? {
          l10n: Object.fromEntries(
            await Promise.all(
              Object.entries(source.l10n).map(async ([tag, l]) => [
                tag,
                { ...l, hash: await hashOf(l.path) },
              ]),
            ),
          ),
        }
      : {}),
    ...(source.project?.files
      ? {
          project: {
            ...source.project,
            files: await Promise.all(
              source.project.files.map(async (f) => ({ ...f, hash: await hashOf(f.source) })),
            ),
          },
        }
      : {}),
    workers: await Promise.all(
      source.workers.map(async ({ remote, ...w }) => ({
        ...w,
        ...(remote ? { remote: await remoteDecl(w.id, remote) } : {}),
        variants: await Promise.all(
          w.variants.map(async (v) => ({
            ...v,
            files: (
              await Promise.all(
                v.files.map(async (f) => {
                  const { path, lazy } = typeof f === "string" ? { path: f } : f;
                  const found = await Promise.all((await expand(dir, path)).map(entry));
                  return lazy ? found.map((e) => ({ ...e, lazy })) : found;
                }),
              )
            ).flat(),
          })),
        ),
      })),
    ),
  };
  const result = validate(manifestSchema, manifest);
  if (!result.ok) throw new Error(`the manifest is not valid:\n${formatIssues(result.issues)}`);
  const bytes = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(join(dir, "manifest.json"), bytes);
  await checkRemoteFile(dir, result.value, bytes);
  return result.value;
}

/**
 * A `remote.json` beside the sources holds the entries of the workers that
 * declare `remote`: each must hash to the `remote.build` the manifest lists,
 * and a `build` it carries must be the manifest's own hash (docs/plan.md D71).
 * The file is not required: a package of hosted workers has none.
 */
async function checkRemoteFile(dir: string, manifest: Manifest, manifestBytes: string) {
  let raw: { build?: unknown; workers?: Record<string, unknown> };
  try {
    raw = JSON.parse(await readFile(join(dir, "remote.json"), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new Error(`remote.json: ${error instanceof Error ? error.message : String(error)}`);
  }
  const problems: string[] = [];
  if (raw.build !== undefined && raw.build !== (await sha256Hex(manifestBytes)))
    problems.push("its build is not the sha256 of manifest.json");
  for (const worker of manifest.workers) {
    if (!worker.remote) continue;
    const entry = validate(remoteWorkerSchema, raw.workers?.[worker.id]);
    if (!entry.ok) problems.push(`worker ${worker.id}: ${formatIssues(entry.issues)}`);
    else if ((await workerBuild(entry.value)) !== worker.remote.build)
      problems.push(`worker ${worker.id}: remote.build differs from the sha256 of its entry`);
  }
  if (problems.length > 0) throw new Error(`remote.json:\n${problems.join("\n")}`);
}

/** Whether `path` is a file, a directory or anything else that exists. */
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

/** The file of a package's source beside its files. */
const SOURCE = "source.json";

/** The source of the package in `dir`, as its author wrote it. */
async function sourceIn(dir: string): Promise<ManifestSource> {
  const file = join(dir, SOURCE);
  const text = await readFile(file, "utf8").catch(async (error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    throw new Error(
      (await exists(join(dir, "manifest.json")))
        ? `${dir} is a built package already: it has a manifest.json and no ${SOURCE}`
        : `${dir} has no ${SOURCE}, what the package's manifest is written from (docs/guide.md)`,
    );
  });
  let source: unknown;
  try {
    source = JSON.parse(text);
  } catch (error) {
    throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    return readSource(source);
  } catch (error) {
    throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Builds a language package: `out` gets the files of `from`, a directory with a `source.json` and the
 * files that it names, and the manifest written from it (`assemble`). What `paidia package` and
 * `lib.mkLanguage` run; Nix gives the source as `options.source`. A repository in `from` (`.git`) is
 * not copied. A package that `out` holds is replaced once the new one is whole, with every file
 * beside it but a repository. Throws with nothing changed where the source is not valid, a file is
 * missing, or `out` holds something else (`replaceOutput`).
 */
export async function packageLanguage(
  from: string,
  out: string,
  options: AssembleOptions & { source?: ManifestSource } = {},
): Promise<Manifest> {
  const { source: given, ...rest } = options;
  const source = given === undefined ? await sourceIn(from) : readSource(given);
  return replaceOutput([from], out, LANGUAGE_PACKAGE, async (dir) => {
    // `assemble` writes beside and over the files, which `copy` lets it also where `from` is read-only.
    await copy(from, dir, (path) => {
      const name = relative(from, path);
      return name !== SOURCE && !besidePackage(name);
    });
    return assemble(dir, source, rest);
  });
}

/**
 * `node packages/build/assemble.ts [options] <source-dir> <out-dir> <source.json>`: `packageLanguage`
 * for `lib.mkLanguage`, whose builder holds this file and the few it imports (D77), where `paidia
 * package` needs the whole command.
 */
if (import.meta.main) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      "part-bytes": { type: "string" },
      "no-compile-grammar": { type: "boolean" },
      native: { type: "string" },
    },
  });
  const [from, out, sourceFile] = positionals;
  if (!from || !out || !sourceFile) {
    console.error(
      "usage: assemble.ts [--part-bytes <size>] [--no-compile-grammar] [--native <entries.json>] <source-dir> <out-dir> <source.json>",
    );
    process.exit(2);
  }
  const json = async (file: string) => JSON.parse(await readFile(file, "utf8"));
  await packageLanguage(from, out, {
    source: await json(sourceFile),
    ...(values["part-bytes"] === undefined ? {} : { partBytes: parseSize(values["part-bytes"]) }),
    ...(values["no-compile-grammar"] ? { compileGrammar: false } : {}),
    ...(values.native === undefined ? {} : { native: await json(values.native) }),
  });
}
