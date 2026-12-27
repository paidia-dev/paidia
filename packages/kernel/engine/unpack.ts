/**
 * Unpacks the files that a package stores as brotli (docs/plan.md D19, docs/protocol.md §1): a third smaller than as
 * gzip where files are large. Not every browser unpacks brotli for a script, and a page's policy lets the page itself
 * compile no WebAssembly. So a sandbox frame does it, with the framework's own decoder (`../brotli/`).
 *
 * - **A frame of its own**, one for an engine at most, whatever asks for files (`./files.ts`): open before a download
 *   begins, and gone with the last file that needs it, or with the engine. A file is unpacked as soon as it is there,
 *   while the others still come, and no code of a package was ever in that frame.
 * - **Checked before and after.** The frame gets the file once its sha256 is checked (`./files.ts`), and what it gives
 *   must have the size that the manifest lists.
 * - **The decoder is a chunk of its own**: a page whose packages have no such file does not load it.
 */
import { logOnce } from "../../data/log-once.ts";
import { whyNotLoaded } from "../../data/not-loaded.ts";
import type { Launcher } from "../sandbox.ts";
import { FrameWatch, starting } from "./alive.ts";

/** The script of the worker that unpacks, and its decoder. */
const UNPACKER = Object.freeze({ load: () => import("../brotli/unpacker.ts") });

type Unpack = (file: Blob, size: number, mime: string) => Promise<Blob>;

export class Unpacker {
  readonly #onOver: () => void;
  readonly #unpack: Promise<Unpack>;
  /** Rejects once this is over, with why. */
  readonly #over: Promise<never>;
  #reject!: (why: unknown) => void;
  #isOver = false;
  #launcher: Launcher | undefined;
  #watch: FrameWatch | undefined;
  /** How many files need it. */
  #needed = 0;

  /** In the frame that is `opening`, which is its own. `onOver` is told once that it unpacks nothing more. */
  constructor(opening: Promise<Launcher>, onOver: () => void) {
    this.#onOver = onOver;
    this.#over = new Promise((_, reject) => {
      this.#reject = reject;
    });
    this.#over.catch(() => {});
    this.#unpack = this.#open(opening);
    this.#unpack.catch((why: unknown) => this.end(why));
  }

  async #open(opening: Promise<Launcher>): Promise<Unpack> {
    const frame = opening.then((launcher) => {
      // One that comes too late serves nobody.
      if (this.#isOver) launcher.close();
      else this.#launcher = launcher;
      return launcher;
    });
    const script = UNPACKER.load().catch(async (cause: unknown) => {
      throw await whyNotLoaded("what unpacks this package's files", cause);
    });
    const [launcher, loaded] = await Promise.all([frame, script]);
    const code = new Blob([loaded.UNPACKER], { type: "text/javascript" });
    if (launcher.alive && !this.#isOver)
      this.#watch = new FrameWatch(
        launcher.alive,
        (fault) => {
          logOnce(fault);
          this.end(fault);
        },
        launcher,
      );
    return async (file, size, mime) => {
      if (!launcher.unpack) throw new Error("this launcher unpacks no files");
      return starting(this.#watch, launcher.unpack(file, size, mime, code));
    };
  }

  /** Resolves once its frame is open and has its script; rejects if this ends before. */
  async ready(): Promise<void> {
    await Promise.race([this.#unpack, this.#over]);
  }

  /** What `work` gives, which needs this: its frame goes with the last such work, and the work fails with it. */
  async during<T>(work: () => Promise<T>): Promise<T> {
    this.#needed++;
    try {
      return await Promise.race([work(), this.#over]);
    } finally {
      if (--this.#needed === 0) this.end(new Error("nothing is left to unpack"));
    }
  }

  /** The stored `file`, unpacked to `size` bytes, as a Blob of the type `mime`. */
  async unpack(file: Blob, size: number, mime: string): Promise<Blob> {
    if (this.#isOver) return this.#over;
    return (await this.#unpack)(file, size, mime);
  }

  /** Closes its frame, and fails what still needs it, with `why`. */
  end(why: unknown): void {
    if (this.#isOver) return;
    this.#isOver = true;
    this.#onOver();
    this.#watch?.end();
    this.#launcher?.close();
    this.#reject(why);
  }
}
