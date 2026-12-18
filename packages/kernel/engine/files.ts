/**
 * The files an engine's workers run (docs/plan.md D8, D68, D113): the variant in use, and its files
 * fetched, checked against the manifest's sha256 and kept. Which variant, and what a download
 * costs, are `./placement.ts`'s.
 *
 * - **Once each.** A piece two files share, and a file two workers list, are fetched once, by hash.
 */

import { decodeBlob } from "../../data/encoding.ts";
import type { Fallback, SkippedVariant } from "../../data/snapshot.ts";
import {
  blobName,
  type FileEntry,
  PlaygroundError,
  storedPieces,
  variantsAt,
} from "../../protocol/index.ts";
import { sha256 } from "../hash.ts";
import { type EngineParts, setState } from "./parts.ts";

const TYPES: Record<string, string> = {
  js: "text/javascript",
  mjs: "text/javascript",
  wasm: "application/wasm",
  json: "application/json",
};

const extensionOf = (path: string): string => path.slice(path.lastIndexOf(".") + 1);

/** Which variant runs, and the files fetched so far. */
export class FilesState {
  variant!: number;
  fallback: string | undefined;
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
}

/** What a ready state says of the variant beside its index: why it is not the first, and what was passed over. */
export function fallbackFields(me: EngineParts): {
  fallback?: string;
  fallbackInfo?: Fallback;
  skipped?: readonly SkippedVariant[];
} {
  return {
    ...(me.files.fallback ? { fallback: me.files.fallback } : {}),
    ...(me.files.fallbackInfo ? { fallbackInfo: me.files.fallbackInfo } : {}),
    ...(me.files.skipped.length > 0 ? { skipped: Object.freeze([...me.files.skipped]) } : {}),
  };
}

/**
 * The files of the variant at `index` for the `wanted` workers that run here, `{}` for the
 * others (they run on the remote, which holds the package, or are not wanted). Each stored
 * piece is fetched once, by hash, whichever file or worker lists it, and a file already
 * fetched for another worker is not fetched again (D113). One on its way for a start that ended
 * is waited for. With `report` the state says that they load.
 */
export async function fetchFiles(
  me: EngineParts,
  index: number,
  placement: boolean[],
  wanted: number[],
  report: boolean,
): Promise<Record<string, Blob>[]> {
  const variants = variantsAt(me.engine.manifest, index).map((v, i) =>
    wanted.includes(i) && !placement[i] ? v : undefined,
  );
  const key = (f: FileEntry) =>
    `${f.encoding ?? ""}:${f.decoded ?? ""}:${extensionOf(f.path)}:${storedPieces(f)
      .map((p) => p.hash)
      .join(",")}`;
  const todo = new Map<string, FileEntry>();
  for (const v of variants)
    for (const f of v?.files ?? []) {
      const k = key(f);
      if (!me.files.fileBlobs.has(k) && !todo.has(k)) todo.set(k, f);
    }
  const doFetch = me.options.fetch ?? ((url: URL) => fetch(url));
  // The pieces of the files still to fetch, each once.
  const pieces = new Map<string, Promise<ArrayBuffer>>();
  const sizes = new Map<string, number>();
  for (const f of todo.values())
    for (const piece of f.parts ?? [{ path: f.path, hash: f.hash, compressed: f.compressed }])
      sizes.set(piece.hash, piece.compressed);
  if (me.files.arriving.size === 0) me.files.progress = { loaded: 0, total: 0 };
  const { arriving, progress } = me.files;
  for (const size of sizes.values()) progress.total += size;
  for (const k of todo.keys()) arriving.add(k);
  const tell = () => setState(me, { kind: "loading", ...progress });
  if (report && variants.some((v) => v?.files.some((f) => arriving.has(key(f))))) tell();
  const piece = (
    file: FileEntry,
    part: { path: string; hash: string; compressed: number },
  ): Promise<ArrayBuffer> => {
    let pending = pieces.get(part.hash);
    if (!pending) {
      pending = fetchPiece(me, doFetch, file, part).then((buffer) => {
        progress.loaded += part.compressed;
        if (me.state.kind === "loading") tell();
        return buffer;
      });
      pieces.set(part.hash, pending);
    }
    return pending;
  };
  for (const [k, file] of todo) {
    const made = fetchFile(file, (part) => piece(file, part)).finally(() => arriving.delete(k));
    me.files.fileBlobs.set(k, made);
    made.catch(() => {
      if (me.files.fileBlobs.get(k) === made) me.files.fileBlobs.delete(k);
    });
  }
  return Promise.all(
    variants.map(async (variant) => {
      if (!variant) return {};
      const entries = await Promise.all(
        variant.files.map(
          async (file) => [file.path, await me.files.fileBlobs.get(key(file))] as const,
        ),
      );
      return Object.fromEntries(entries) as Record<string, Blob>;
    }),
  );
}

/** One stored piece, fetched and checked against the manifest's hash. */
async function fetchPiece(
  me: EngineParts,
  doFetch: (url: URL) => Promise<Response>,
  file: FileEntry,
  piece: { path: string; hash: string },
): Promise<ArrayBuffer> {
  const url = me.options.blobs
    ? new URL(blobName(piece.hash, file.path), me.options.blobs)
    : new URL(piece.path, me.options.base);
  const response = await doFetch(url).catch((cause: unknown) => {
    throw new PlaygroundError(
      "network",
      `${piece.path}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { url: url.href },
      { cause },
    );
  });
  if (!response.ok)
    throw new PlaygroundError("network", `${piece.path}: HTTP ${response.status}`, {
      url: url.href,
    });
  const part = await response.arrayBuffer();
  const hash = await sha256(part);
  if (hash !== undefined && hash !== piece.hash)
    throw new PlaygroundError(
      "integrity",
      `${piece.path} is not the file the manifest lists (sha256 differs)`,
      { url: url.href },
    );
  return part;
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
  piece: (part: { path: string; hash: string; compressed: number }) => Promise<ArrayBuffer>,
): Promise<Blob> {
  const parts = file.parts ?? [{ path: file.path, hash: file.hash, compressed: file.compressed }];
  const buffers = await Promise.all(parts.map((part) => piece(part)));
  const type = TYPES[extensionOf(file.path)] ?? "application/octet-stream";
  if (file.encoding === undefined) return new Blob(buffers, { type });
  const decoded = await decodeBlob(new Blob(buffers), file.encoding, type);
  if (decoded.size !== file.decoded)
    throw new Error(
      `${file.path} decodes to ${decoded.size} bytes, the manifest lists ${file.decoded}`,
    );
  return decoded;
}
