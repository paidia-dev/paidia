/**
 * The frame's side of unpacking a package's files (docs/plan.md D19): the page hands it a stored file and the
 * script of a worker (`packages/kernel/brotli/unpacker.ts`), for the page's own policy lets it compile no WebAssembly. The
 * frame that does it starts no package's worker: the page opens one for this alone.
 *
 * Two workers at most, each with one file at a time. More bring little: one large file takes most of the time.
 */
import { instance, is, object, string } from "../protocol/schema.ts";
import { MAX_FAILURE } from "./failure.ts";
import type { FromFrame, ToFrame } from "./messages.ts";

type Asked = Extract<ToFrame, { type: "unpack" }>;

const WORKERS = 2;

const unpacked = object({ file: instance(Blob, "Blob") }, { strict: true });
const refused = object({ message: string() }, { strict: true });

export class Unpacking {
  readonly #tell: (said: FromFrame) => void;
  readonly #idle: Worker[] = [];
  readonly #waiting: Asked[] = [];
  /** The script's address: one script for the life of the frame. */
  #url: string | undefined;
  /** How many workers there are, idle or not. */
  #workers = 0;

  constructor(tell: (said: FromFrame) => void) {
    this.#tell = tell;
  }

  ask(asked: Asked): void {
    this.#waiting.push(asked);
    this.#next();
  }

  #next(): void {
    if (this.#idle.length === 0 && this.#workers === WORKERS) return;
    const asked = this.#waiting.shift();
    if (!asked) return;
    const { id, script, file, size, mime } = asked;
    const failed = (message: string) =>
      this.#tell({ type: "not-unpacked", id, message: message.slice(0, MAX_FAILURE) });
    let worker: Worker;
    try {
      worker = this.#idle.pop() ?? this.#start(script);
    } catch (error) {
      failed(String(error));
      this.#next();
      return;
    }
    worker.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (is(unpacked, data)) this.#tell({ type: "unpacked", id, file: data.file });
      else failed(is(refused, data) ? data.message : "its worker gave no file");
      this.#idle.push(worker);
      this.#next();
    };
    worker.onerror = (event) => {
      event.preventDefault();
      worker.terminate();
      this.#workers--;
      failed(event.message || "its worker failed");
      this.#next();
    };
    worker.postMessage({ file, size, type: mime });
  }

  #start(script: Blob): Worker {
    this.#url ??= URL.createObjectURL(script);
    const worker = new Worker(this.#url);
    this.#workers++;
    return worker;
  }
}
