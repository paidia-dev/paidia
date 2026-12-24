/**
 * The files an engine's workers run (docs/plan.md D8, D68, D113): the variant in use, and its files
 * fetched, checked against the manifest's sha256 and kept. Which variant, and what a download
 * costs, are `./placement.ts`'s; one piece's request and check, `./pieces.ts`'s.
 *
 * - **Once each.** A piece two files share, and a file two workers list, are fetched once, by hash.
 * - **Ahead of a start** (D175). What the page fetched before the first start is taken from there
 *   (`./ahead.ts`), the piece on its way included; the start fetches the rest.
 * - **The progress moves while bytes come** (D226), not when a whole file is there: a package may be one
 *   large file. It is counted in the bytes that travel (`compressed`), by the share of each piece that
 *   is unpacked, for a page is told nothing else of a compressed answer.
 * - **A lazy file, when its worker asks** (D189). No start fetches it; `./lazy.ts` brings it by the same
 *   way, so it is fetched once for the engine's workers and every restart.
 */

import { decodeBlob } from "../../data/encoding.ts";
import type { Fallback, SkippedVariant } from "../../data/snapshot.ts";
import {
  type FileEntry,
  type PlaygroundError,
  storedPieces,
  variantsAt,
} from "../../protocol/index.ts";
import type { Ahead } from "./ahead.ts";
import { type EngineParts, setState } from "./parts.ts";
import { fetchPiece, type Piece, piecesOf } from "./pieces.ts";

const TYPES: Record<string, string> = {
  js: "text/javascript",
  mjs: "text/javascript",
  wasm: "application/wasm",
  json: "application/json",
};

const extensionOf = (path: string): string => path.slice(path.lastIndexOf(".") + 1);

/** How often the progress is told while a piece comes, in ms. */
const TELL_MS = 100;

/** Which variant runs, and the files fetched so far. */
export class FilesState {
  variant!: number;
  /** Why the first variant is not the one in use, as data (D69). */
  fallbackInfo: Fallback | undefined;
  /** Each variant better than the one in use that was passed over, and why (D160). */
  skipped: SkippedVariant[] = [];
  /** No variant runs here (D160): what a start of a worker that would run here fails with. */
  noVariant: PlaygroundError | undefined;
  /** Each file fetched, by what is stored (D113): a file two workers list is one Blob. */
  readonly fileBlobs = new Map<string, Promise<Blob>>();
  /** Those of them still on their way, and the stored bytes since none was: what came, of what was asked for. */
  readonly arriving = new Set<string>();
  progress = { loaded: 0, total: 0 };
  /** Told when `arriving` or `progress` changed though the engine's state did not (D178). */
  readonly listeners = new Set<() => void>();
  /** What the page fetched ahead of the first start (D175). */
  ahead: Ahead | undefined;
  /** The lazy files that did not come, each with why and when (D189): not asked for again at once. */
  readonly missed = new Map<string, { readonly error: unknown; readonly at: number }>();
}

/** What a ready state says of the variant beside its index: why it is not the first, and what was passed over. */
export function fallbackFields(me: EngineParts): {
  fallbackInfo?: Fallback;
  skipped?: readonly SkippedVariant[];
} {
  return {
    ...(me.files.fallbackInfo ? { fallbackInfo: me.files.fallbackInfo } : {}),
    ...(me.files.skipped.length > 0 ? { skipped: Object.freeze([...me.files.skipped]) } : {}),
  };
}

/** What tells a file by what is stored: two entries with the same key are one Blob. */
export const keyOf = (f: FileEntry): string =>
  `${f.encoding ?? ""}:${f.decoded ?? ""}:${extensionOf(f.path)}:${storedPieces(f)
    .map((p) => p.hash)
    .join(",")}`;

/**
 * The files of the variant at `index` for the `wanted` workers that run here, but for the lazy ones
 * (D189), and `{}` for the others (they run on the remote, which holds the package, or are not
 * wanted). With `report` the state says that they load.
 */
export async function fetchFiles(
  me: EngineParts,
  index: number,
  placement: boolean[],
  wanted: number[],
  report: boolean,
): Promise<Record<string, Blob>[]> {
  const files = variantsAt(me.engine.manifest, index).map((v, i) =>
    v && wanted.includes(i) && !placement[i] ? v.files.filter((f) => !f.lazy) : [],
  );
  me.files.ahead?.end(index);
  const blobs = bring(me, files.flat(), report);
  return Promise.all(
    files.map(async (its) => {
      const entries = its.map(async (f) => [f.path, await blobs(f)] as const);
      return Object.fromEntries(await Promise.all(entries));
    }),
  );
}

/**
 * Fetches those of `files` that are not here; returns what gives the Blob of each. Each stored
 * piece is fetched once, by hash, whichever file or worker lists it, and a file already
 * fetched for another worker is not fetched again (D113). One on its way for a start that ended
 * is waited for. With `report` the state says that they load.
 */
export function bring(
  me: EngineParts,
  files: readonly FileEntry[],
  report = false,
): (file: FileEntry) => Promise<Blob> {
  const todo = new Map<string, FileEntry>();
  for (const f of files) {
    const k = keyOf(f);
    if (!me.files.fileBlobs.has(k) && !todo.has(k)) todo.set(k, f);
  }
  const doFetch = me.options.fetch ?? ((url: URL) => fetch(url));
  // The pieces of the files still to fetch, each once.
  const pieces = new Map<string, Promise<ArrayBuffer | Blob>>();
  const sizes = new Map<string, number>();
  for (const f of todo.values())
    for (const piece of piecesOf(f)) sizes.set(piece.hash, piece.compressed);
  if (me.files.arriving.size === 0) me.files.progress = { loaded: 0, total: 0 };
  const { arriving, progress } = me.files;
  for (const size of sizes.values()) progress.total += size;
  for (const k of todo.keys()) arriving.add(k);
  let told = 0;
  const tell = () => {
    told = performance.now();
    setState(me, { kind: "loading", ...progress });
  };
  const moved = () => {
    told = performance.now();
    for (const h of [...me.files.listeners]) h();
  };
  const step = () => (me.state.kind === "loading" ? tell() : moved());
  if (report && files.some((f) => arriving.has(keyOf(f)))) tell();
  else if (todo.size > 0) moved();
  const piece = (file: FileEntry, part: Piece): Promise<ArrayBuffer | Blob> => {
    let pending = pieces.get(part.hash);
    if (!pending) {
      /** What `progress` has of this piece: never less than before, though it be asked for again. */
      let counted = 0;
      const count = (share: number): void => {
        const now = Math.floor(part.compressed * Math.min(1, share));
        progress.loaded += Math.max(0, now - counted);
        counted = Math.max(counted, now);
      };
      const came = (bytes: number): void => {
        // The end is told once the piece is checked.
        if (bytes >= part.bytes) return;
        count(bytes / part.bytes);
        if (performance.now() - told >= TELL_MS) step();
      };
      pending = (async () => {
        const kept = me.files.ahead?.take(part.hash, came);
        const data =
          (kept && (await kept)) ??
          (await fetchPiece(me.options, doFetch, file, part, (r) => r.arrayBuffer(), came));
        count(1);
        step();
        return data;
      })();
      pieces.set(part.hash, pending);
    }
    return pending;
  };
  for (const [k, file] of todo) {
    const made = fetchFile(file, (part) => piece(file, part)).finally(() => {
      arriving.delete(k);
      if (arriving.size === 0) moved();
    });
    me.files.fileBlobs.set(k, made);
    made.catch(() => {
      if (me.files.fileBlobs.get(k) === made) me.files.fileBlobs.delete(k);
    });
  }
  // Taken now: one that fails leaves `fileBlobs`, and rejects for whoever waits for it.
  const blobs = new Map(files.map((f) => [f, me.files.fileBlobs.get(keyOf(f)) as Promise<Blob>]));
  return (file) => blobs.get(file) as Promise<Blob>;
}

/**
 * A file stored in parts: each part checked against the manifest, then one Blob of them all,
 * with no joined copy (Haskell's is 128 MiB). The whole needs no hash of its own here: its
 * parts' come from the same manifest, and the conformance kit checks the whole at build time.
 * An encoded file is then decoded, as a stream, into the Blob the worker gets under the
 * file's own path.
 */
async function fetchFile(
  file: FileEntry,
  piece: (part: Piece) => Promise<ArrayBuffer | Blob>,
): Promise<Blob> {
  const stored = await Promise.all(piecesOf(file).map((part) => piece(part)));
  const type = TYPES[extensionOf(file.path)] ?? "application/octet-stream";
  if (file.encoding === undefined) return new Blob(stored, { type });
  const decoded = await decodeBlob(new Blob(stored), file.encoding, type);
  if (decoded.size !== file.decoded)
    throw new Error(
      `${file.path} decodes to ${decoded.size} bytes, the manifest lists ${file.decoded}`,
    );
  return decoded;
}
