/**
 * Stores the worker files of finished packages compressed, whatever their extension (docs/plan.md D257): for a host
 * that limits the size of a site, or that compresses nothing. `assemble` leaves a `.wasm`, a `.js` and the like as they
 * are, since most hosts compress those on the way; here each file gets the form that ./stored-files.ts finds worth it.
 *
 * What stays as it is: a file that is stored compressed already, a worker's own script, which the page starts it
 * from, and what the page itself fetches (the grammar, the examples). The manifest names the new files, so it has
 * another hash: the package is another build to a remote. One with nothing to compress keeps its manifest to the byte.
 *
 * `paidia site --compact` (./site.ts) runs `compact` on a directory's packages, which share their blobs, and
 * `paidia engines --compact` and Nix's `lib.compactPackage` run `compactPackage` on one.
 */
import { createHash } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import {
  type FileEntry,
  formatIssues,
  type Manifest,
  manifestSchema,
  validate,
} from "../protocol/index.ts";
import { besidePackage, copy, LANGUAGE_PACKAGE, refuseLinksOut, replaceOutput } from "./output.ts";
import {
  fewAtATime,
  noteUse,
  packedFiles,
  type Piece,
  pieces,
  piecesOf,
  type Streams,
  storedFile,
  streamsOf,
  type Use,
} from "./stored-files.ts";

/** A finished package: its manifest's text, and the path at which a stored piece of it lies. */
export interface Finished {
  text: string;
  at(piece: Piece): string;
}

function manifestIn(text: string): Manifest {
  const result = validate(manifestSchema, JSON.parse(text));
  if (!result.ok) throw new Error(`the manifest is not valid:\n${formatIssues(result.issues)}`);
  return result.value;
}

const variantsOf = (manifest: Manifest) => manifest.workers.flatMap((w) => w.variants);

/** The files of a package that may be stored in another form, by path, each with its use. */
function rawFiles(manifest: Manifest): Map<string, { file: FileEntry; use: Use }> {
  const variants = variantsOf(manifest);
  const uses = new Map<string, Use>();
  for (const v of variants) for (const f of v.files) noteUse(uses, f.path, v, f.lazy === true);
  const scripts = new Set(variants.map((v) => v.entry));
  return new Map(
    variants
      .flatMap((v) => v.files)
      .filter((f) => f.encoding === undefined && !scripts.has(f.path))
      .map((file) => [file.path, { file, use: uses.get(file.path) as Use }]),
  );
}

/** The file whose pieces lie at `paths`, joined. An error unless it is the one that the manifest lists. */
async function joined(id: string, file: FileEntry, paths: readonly string[]): Promise<Uint8Array> {
  const bytes = Buffer.concat(await Promise.all(paths.map((path) => readFile(path))));
  if (createHash("sha256").update(bytes).digest("hex") !== file.hash)
    throw new Error(`${id}: ${file.path} is not the file the manifest lists (sha256 differs)`);
  return bytes;
}

/**
 * Stores the files of `packages` anew, in place, and gives the text of each one's new manifest, which the caller
 * writes. A file that several have is compressed once. A piece that no package lists any more is removed.
 */
export async function compact(packages: readonly Finished[]): Promise<string[]> {
  const read = packages.map(({ text, at }) => {
    const manifest = manifestIn(text);
    return { text, at, manifest, raw: rawFiles(manifest) };
  });
  // By content and use, the largest first, so that none is left to a single core at the end.
  const key = (file: FileEntry, use: Use) => `${file.hash} ${use.wasm}`;
  const distinct = new Map(
    read.flatMap(({ at, manifest, raw }) =>
      [...raw.values()].map(({ file, use }) => {
        const paths = piecesOf(file).map(at);
        return [key(file, use), { id: manifest.id, file, wasm: use.wasm, paths }] as const;
      }),
    ),
  );
  const todo = [...distinct].sort(([, a], [, b]) => b.file.bytes - a.file.bytes);
  const streams = new Map<string, Streams>(
    await fewAtATime(todo, async ([name, { id, file, wasm, paths }]) => [
      name,
      await streamsOf(await joined(id, file, paths), wasm),
    ]),
  );

  const texts: string[] = [];
  const [before, after] = [new Set<string>(), new Set<string>()];
  for (const { text, at, manifest, raw } of read) {
    for (const piece of pieces(manifest)) before.add(at(piece));
    const packed = packedFiles(
      [...raw.values()].map(({ file, use }) => ({
        path: file.path,
        lazy: use.lazy,
        streams: streams.get(key(file, use)) as Streams,
      })),
    );
    const entries = new Map<string, FileEntry>();
    for (const [path, { encoding, stream }] of packed) {
      const { file } = raw.get(path) as { file: FileEntry };
      // One that was whole is smaller now; one in parts is cut at their size again.
      const partBytes = file.parts?.[0]?.bytes ?? file.bytes;
      const stored = storedFile(path, stream, partBytes, { encoding, decoded: file.bytes });
      entries.set(path, stored.entry);
      for (const { bytes, ...piece } of stored.pieces) await writeFile(at(piece), bytes);
    }
    const made = entries.size === 0 ? text : withEntries(text, entries);
    for (const piece of pieces(manifestIn(made))) after.add(at(piece));
    texts.push(made);
  }
  for (const path of before) if (!after.has(path)) await rm(path);
  return texts;
}

/** The manifest `text` with `entries` for the files at their paths; what else it says of a file (`lazy`) stays. */
function withEntries(text: string, entries: ReadonlyMap<string, FileEntry>): string {
  const manifest = JSON.parse(text) as Manifest;
  for (const variant of variantsOf(manifest))
    variant.files = variant.files.map((file) => {
      const entry = entries.get(file.path);
      const { parts: _, ...rest } = file;
      return entry ? { ...rest, ...entry } : file;
    });
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** Writes the finished package in `from` to `out`, its worker files stored compressed. Refuses what `replaceOutput` does. */
export async function compactPackage(from: string, out: string): Promise<void> {
  await refuseLinksOut(from);
  await replaceOutput([from], out, LANGUAGE_PACKAGE, async (dir) => {
    await copy(from, dir, (path) => !besidePackage(relative(from, path)));
    const file = join(dir, "manifest.json");
    const text = await readFile(file, "utf8");
    const [made = text] = await compact([{ text, at: ({ path }) => join(dir, path) }]);
    await writeFile(file, made);
  });
}

/** `node packages/build/compact.ts <package-dir> <out-dir>`: `compactPackage` for `lib.compactPackage`. */
if (import.meta.main) {
  const [from, out] = process.argv.slice(2);
  if (!from || !out) {
    console.error("usage: compact.ts <package-dir> <out-dir>");
    process.exit(2);
  }
  await compactPackage(from, out);
}
