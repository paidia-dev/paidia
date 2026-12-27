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
 * - **Unpacked as it comes.** The page unpacks a gzip stream itself; a file stored as brotli, a frame of its own
 *   (`./unpack.ts`), one for all that the engine gets at a time. That one is open before the first file is asked for:
 *   over HTTP/1.1 a few large files hold every connection to the host, and the frame's document would wait behind them,
 *   longer than a frame may be silent. An engine that closes ends the unpacking and no download: what came or is on
 *   its way, as it is stored, is the next start's.
 * - **A lazy file, when its worker asks** (D189). No start fetches it; `./lazy.ts` brings it by the same
 *   way, so it is fetched once for the engine's workers and every restart.
 */

import { gunzipped } from "../../data/encoding.ts";
import type { Fallback, SkippedVariant } from "../../data/snapshot.ts";
import { type FileEntry, PlaygroundError, storedPieces, variantsAt } from "../../protocol/index.ts";
import { freezeSandbox } from "../config.ts";
import type { Ahead } from "./ahead.ts";
import { frameWanted } from "./judge.ts";
import { type EngineParts, setState } from "./parts.ts";
import { fetchPiece, type Piece, piecesOf } from "./pieces.ts";
import { placementOf } from "./placement.ts";
import { Unpacker } from "./unpack.ts";

const TYPES: Record<string, string> = {
  js: "text/javascript",
  mjs: "text/javascript",
  wasm: "application/wasm",
  json: "application/json",
};

const extensionOf = (path: string): string => path.slice(path.lastIndexOf(".") + 1);

/** How often the progress is told while a piece comes, in ms. */
const TELL_MS = 100;

/**
 * How far a file is that is on its way: it `waits` for the frame that unpacks and nothing is asked for yet, its bytes
 * `come`, or they are `here` and it is unpacked.
 */
type Stage = "waits" | "come" | "here";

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
  /** The files stored as brotli that are asked for and not unpacked yet, as they are stored. */
  readonly packed = new Map<string, Promise<Blob>>();
  /** The files still on their way, a download that outlives the start which asked for it included. */
  readonly arriving = new Map<string, Stage>();
  /** Each stored piece asked for since none was on its way, by hash: its size, and how much of it came. */
  readonly pieces = new Map<string, { readonly size: number; loaded: number }>();
  /** Told when `arriving` or `progress` changed though the engine's state did not (D178). */
  readonly listeners = new Set<() => void>();
  /** What unpacks the files stored as brotli, while one needs it (D19). */
  unpacker: Unpacker | undefined;
  /** What the page fetched ahead of the first start (D175). */
  ahead: Ahead | undefined;
  /** The lazy files that did not come, each with why and when (D189): not asked for again at once. */
  readonly missed = new Map<string, { readonly error: unknown; readonly at: number }>();

  /** The stored bytes since no file was on its way: what came, of what was asked for. */
  get progress(): { loaded: number; total: number } {
    const all = { loaded: 0, total: 0 };
    for (const { size, loaded } of this.pieces.values()) {
      all.loaded += loaded;
      all.total += size;
    }
    return all;
  }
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
 * is waited for, and one that came and was not unpacked is only unpacked. With `report` the state says that they load.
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
  const { arriving, fileBlobs, packed, pieces: ways } = me.files;
  if (arriving.size === 0) ways.clear();
  const unpacks = [...todo.values()].some((f) => f.encoding === "brotli");
  for (const [k, f] of todo) {
    const here = packed.has(k) && !arriving.has(k);
    for (const { hash, compressed: size } of piecesOf(f))
      if (!ways.has(hash)) ways.set(hash, { size, loaded: here ? size : 0 });
    if (!arriving.has(k)) arriving.set(k, here ? "here" : unpacks ? "waits" : "come");
  }
  let told = 0;
  const tell = () => {
    told = performance.now();
    setState(me, { kind: "loading", ...me.files.progress });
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
      const way = ways.get(part.hash);
      /** Never less than before, though it be asked for again. */
      const count = (share: number): void => {
        if (way) way.loaded = Math.max(way.loaded, Math.floor(way.size * Math.min(1, share)));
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
  const arrived = (k: string): void => {
    arriving.delete(k);
    if (arriving.size === 0) moved();
  };
  const piecesFor = (file: FileEntry) =>
    Promise.all(piecesOf(file).map((part) => piece(file, part)));
  /** The stored bytes of a brotli file, which stay until it is unpacked, whichever start does that. */
  const stored = (k: string, file: FileEntry): Promise<Blob> => {
    const known = packed.get(k);
    if (known) return known;
    const its = piecesFor(file).then((all) => new Blob(all));
    packed.set(k, its);
    const settled = (stage: Stage): void => {
      if (stage === "waits") packed.delete(k);
      // No start waits for it any more.
      if (fileBlobs.has(k)) arriving.set(k, stage);
      else arrived(k);
    };
    its.then(
      () => settled("here"),
      () => settled("waits"),
    );
    return its;
  };
  const unpacker = unpacks ? unpackerFor(me) : undefined;
  for (const [k, file] of todo) {
    const come = async (): Promise<Blob> => {
      // Before any piece is asked for. One that does not open ends the start at once.
      await unpacker?.ready();
      if (arriving.get(k) === "waits") arriving.set(k, "come");
      if (!unpacker || file.encoding !== "brotli") return decoded(file, await piecesFor(file));
      const whole = await stored(k, file);
      try {
        return await decoded(file, [whole], unpacker);
      } finally {
        // Unless the frame went: then the next start unpacks the same bytes.
        if (me.files.unpacker === unpacker) packed.delete(k);
      }
    };
    const made = unpacker && file.encoding === "brotli" ? unpacker.during(come) : come();
    fileBlobs.set(k, made);
    const over = (failed: boolean): void => {
      // `stopUnpacking` forgot it, and the same file may be on its way anew.
      if (fileBlobs.get(k) !== made) return;
      if (failed) fileBlobs.delete(k);
      // Its frame went, and its download goes on.
      if (packed.has(k) && arriving.get(k) === "come") return;
      arrived(k);
    };
    made.then(
      () => over(false),
      () => over(true),
    );
  }
  // Taken now: one that fails leaves `fileBlobs`, and rejects for whoever waits for it.
  const blobs = new Map(files.map((f) => [f, fileBlobs.get(keyOf(f)) as Promise<Blob>]));
  return (file) => blobs.get(file) as Promise<Blob>;
}

/** What unpacks this engine's files: the one there is, or a new one in a frame as its workers get (D105, D160). */
function unpackerFor(me: EngineParts): Unpacker {
  if (me.files.unpacker) return me.files.unpacker;
  // The page's sandbox settings stop changing with the first frame (D105).
  freezeSandbox();
  const { manifest } = me.engine;
  const placement = placementOf(manifest, me.placement.away);
  const { policy, isolated } = frameWanted(
    manifest,
    me.files.variant,
    placement,
    me.options.requirements,
  );
  const made = new Unpacker(me.options.launch(policy, isolated), () => {
    me.files.unpacker = undefined;
  });
  me.files.unpacker = made;
  return made;
}

/**
 * Ends the unpacking, as the engine closes: its frame goes at once, and each file that needed it is the next start's
 * to unpack. The downloads go on, and what came is kept as it is stored; a file that only waited for the frame was not
 * asked for, and is forgotten.
 */
export function stopUnpacking(me: EngineParts, reason: Error): void {
  const { unpacker, fileBlobs, arriving, packed } = me.files;
  if (!unpacker) return;
  for (const [k, stage] of [...arriving]) {
    if (stage !== "waits" && !packed.has(k)) continue;
    fileBlobs.delete(k);
    if (stage !== "come") arriving.delete(k);
  }
  unpacker.end(reason);
}

/**
 * A file stored in parts: each part checked against the manifest, then one Blob of them all,
 * with no joined copy (Haskell's is 128 MiB). The whole needs no hash of its own here: its
 * parts' come from the same manifest, and the conformance kit checks the whole at build time.
 * An encoded file is then decoded, as a stream, into the Blob the worker gets under the
 * file's own path; `unpacker` does it for brotli.
 */
async function decoded(
  file: FileEntry,
  pieces: (ArrayBuffer | Blob)[],
  unpacker?: Unpacker,
): Promise<Blob> {
  const type = TYPES[extensionOf(file.path)] ?? "application/octet-stream";
  if (file.encoding === undefined) return new Blob(pieces, { type });
  const size = file.decoded as number;
  const stored = new Blob(pieces);
  const wrong = (why: string, cause?: unknown) =>
    new PlaygroundError("package-invalid", `${file.path} ${why}`, {}, { cause });
  const whole = await (file.encoding === "gzip"
    ? gunzipped(stored, type)
    : (unpacker as Unpacker).unpack(stored, size, type)
  ).catch((cause: unknown) => {
    if (cause instanceof PlaygroundError) throw cause;
    throw wrong(`does not unpack: ${cause instanceof Error ? cause.message : cause}`, cause);
  });
  if (whole.size !== size)
    throw wrong(`decodes to ${whole.size} bytes, the manifest lists ${size}`);
  return whole;
}
