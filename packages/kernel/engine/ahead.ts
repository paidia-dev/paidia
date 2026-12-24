/**
 * A package's files fetched ahead of a start (docs/plan.md D175): the pieces its first start would
 * fetch, checked as a start checks them and kept as they are stored, until the start takes them.
 * With `./early.ts` a chunk of its own: a page that makes nothing ready downloads neither.
 *
 * - **No frame, no worker.** Nothing here opens or runs anything.
 * - **Behind the reader.** A package's pieces come one at a time, at low priority. While the
 *   document is hidden or a start of any package goes on, the next piece waits. A piece on its way
 *   is not thrown away; the package's own start takes it as it comes.
 * - **Bounded.** The pieces kept on the page weigh at most `ROOM`, all packages together. The first
 *   package is fetched whatever it weighs; one that would not fit beside others is not fetched, and
 *   its caller hears when there is room again.
 * - **Silent.** A piece that does not come, or is not the manifest's, is forgotten: the start
 *   fetches it again and says why it fails.
 */

import { type FileEntry, variantsAt } from "../../protocol/index.ts";
import { type Came, fetchPiece, type PackageFiles, type Piece, piecesOf } from "./pieces.ts";
import { startsOver } from "./starts.ts";

/** What came of making a package ready. */
export interface Prepared {
  /** All that was asked for is there, or a start took over. */
  readonly ready: boolean;
  /**
   * Settles when it is worth asking again: a place or room came free, or what was ready was given
   * back. Absent where asking again would change nothing.
   */
  readonly again?: Promise<void>;
}

/** All is there, or a start has it: nothing is left to ask for. */
export const DONE: Prepared = Object.freeze({ ready: true });
/** It did not come, and asking again would not change that. */
export const NOT: Prepared = Object.freeze({ ready: false });

/**
 * The most bytes kept on a page, as the files are stored: unpacked where the server compresses them.
 * A first package counts too, and is kept whatever it weighs. Python and TypeScript fit beside each
 * other, with a few small ones.
 */
export const ROOM = 128 * 1024 * 1024;

/** The bytes kept on the page, and those of the pieces a call is about to fetch. */
let held = 0;

let wake = (): void => {};
let free = new Promise<void>((resolve) => (wake = resolve));

/** Resolves at the next `freed()`. */
export const whenFree = (): Promise<void> => free;

/** A place or room came free: whoever was refused one may ask again. */
export function freed(): void {
  const woken = wake;
  free = new Promise((resolve) => (wake = resolve));
  woken();
}

export const isHidden = (): boolean => globalThis.document?.visibilityState === "hidden";

/** Resolves once work ahead of the reader may go on: the document is shown and no start goes on. */
export async function mayGoOn(): Promise<void> {
  do {
    while (isHidden())
      await new Promise((r) => document.addEventListener("visibilitychange", r, { once: true }));
    await startsOver();
  } while (isHidden());
}

/** A piece that is kept or on its way: how much of it came, and who hears that. */
interface Kept {
  readonly bytes: number;
  readonly blob: Promise<Blob | undefined>;
  readonly way: { came: number; heard?: Came };
}

const lowly = (url: URL): Promise<Response> => fetch(url, { priority: "low" });

export class Ahead {
  readonly #from: PackageFiles;
  readonly #kept = new Map<string, Kept>();
  /** The pieces that came: a start that took one has it still. */
  readonly #came = new Set<string>();
  /** Nothing more is fetched here (`stop`). */
  #over = false;
  /** The calls go one after the other: each finds what the one before it fetched. */
  #turn: Promise<unknown> = Promise.resolve();

  constructor(from: PackageFiles) {
    this.#from = from;
  }

  /**
   * Fetches the files of the variant at `index` for the workers `wanted` (indices in the
   * manifest), those not kept yet. Resolves with what came of it; never rejects.
   */
  fetch(index: number, wanted: readonly number[]): Promise<Prepared> {
    const mine = this.#turn.then(() => this.#fetch(index, wanted));
    this.#turn = mine;
    return mine;
  }

  /** Whether every file of the variant at `index` for the workers `wanted` came, a start's since included. */
  has(index: number, wanted: readonly number[]): boolean {
    return [...this.#pieces(index, wanted).keys()].every((hash) => this.#came.has(hash));
  }

  /**
   * The piece with this hash, if it is kept or on its way: it is the caller's from here on. `heard` is told
   * how much of it is here, now and as more comes.
   */
  take(hash: string, heard: Came = () => {}): Promise<Blob | undefined> | undefined {
    const kept = this.#kept.get(hash);
    if (!kept) return undefined;
    kept.way.heard = heard;
    heard(kept.way.came);
    this.#forget(hash, kept.bytes);
    void kept.blob.then((blob) => blob && this.#came.add(hash));
    return kept.blob;
  }

  /** A start of the variant at `index` began: only its files stay. */
  end(index: number): void {
    this.#keep(new Set(this.#pieces(index).keys()));
  }

  /** The engine closed: what no start took is let go. One that only waited leaves its files for the next. */
  drop(): void {
    if (this.#over) this.#keep(new Set());
  }

  /** The reader's start took this over, or the package is gone: nothing more is fetched here. */
  stop(): void {
    this.#over = true;
  }

  #keep(hashes: ReadonlySet<string>): void {
    for (const [hash, { bytes }] of [...this.#kept])
      if (!hashes.has(hash)) {
        this.#came.delete(hash);
        this.#forget(hash, bytes);
      }
  }

  #forget(hash: string, bytes: number): void {
    if (!this.#kept.delete(hash)) return;
    held -= bytes;
    freed();
  }

  /**
   * The stored pieces a start of the variant at `index` fetches, by hash: every worker's, or the
   * `wanted` ones'. A lazy file comes when its worker asks, never ahead (D189).
   */
  #pieces(
    index: number,
    wanted?: readonly number[],
  ): Map<string, { file: FileEntry; piece: Piece }> {
    const pieces = new Map<string, { file: FileEntry; piece: Piece }>();
    for (const [i, variant] of variantsAt(this.#from.manifest, index).entries())
      if (variant && (wanted?.includes(i) ?? true))
        for (const file of variant.files.filter((f) => !f.lazy))
          for (const piece of piecesOf(file)) pieces.set(piece.hash, { file, piece });
    return pieces;
  }

  async #fetch(index: number, wanted: readonly number[]): Promise<Prepared> {
    if (this.#over) return NOT;
    const todo = [...this.#pieces(index, wanted)].filter(
      ([hash]) => !this.#kept.has(hash) && !this.#came.has(hash),
    );
    let own = 0;
    for (const { bytes } of this.#kept.values()) own += bytes;
    /** The bytes of this call's pieces that are not kept yet: the room is theirs until it ends. */
    let coming = 0;
    for (const [, { piece }] of todo) coming += piece.bytes;
    if (held > own && held + coming > ROOM) return { ready: false, again: whenFree() };
    held += coming;
    try {
      for (const [hash, { file, piece }] of todo) {
        await mayGoOn();
        if (this.#over) return NOT;
        const get = this.#from.fetch ?? lowly;
        const way: Kept["way"] = { came: 0 };
        const came = (bytes: number): void => {
          way.came = bytes;
          way.heard?.(bytes);
        };
        const blob = fetchPiece(this.#from, get, file, piece, (r) => r.blob(), came).catch(
          () => undefined,
        );
        coming -= piece.bytes;
        this.#kept.set(hash, { bytes: piece.bytes, blob, way });
        if ((await blob) !== undefined) {
          if (this.#kept.has(hash)) this.#came.add(hash);
          continue;
        }
        this.#forget(hash, piece.bytes);
        return NOT;
      }
      return this.#over ? NOT : DONE;
    } finally {
      held -= coming;
    }
  }
}
