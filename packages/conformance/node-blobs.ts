/**
 * The `blob:` URLs of a package's worker under Node.js and of the workers it starts, in a thread of
 * their own (./node-platform.ts starts it). In a browser they share them. Node.js keeps an object URL
 * in the thread that made it, and reads a Blob only as a promise, where `import()` and
 * `importScripts` need the bytes at once: so a thread asks here, and waits.
 *
 * Each thread has a line: a port and a flag. An answer is posted, then the flag is set.
 */
import { type MessagePort, parentPort } from "node:worker_threads";

/** A thread's end of the line. */
export interface Line {
  port: MessagePort;
  /** 1 once the answer to the last question is on the port. */
  flag: Int32Array<SharedArrayBuffer>;
}

export type Question =
  /** Keeps a Blob under a URL. */
  | { type: "keep"; url: string; blob: Blob }
  /** Gives what is at a URL (`Found`), or `undefined`. */
  | { type: "read"; url: string }
  /** Forgets a URL. This and `join` have no answer. */
  | { type: "forget"; url: string }
  /** Gives another thread a line. */
  | { type: "join"; line: Line };

export interface Found {
  bytes: Uint8Array<ArrayBuffer>;
  /** The Blob's media type. */
  type: string;
}

const blobs = new Map<string, Blob>();

const find = async (url: string): Promise<Found | undefined> => {
  const blob = blobs.get(url);
  return blob && { bytes: new Uint8Array(await blob.arrayBuffer()), type: blob.type };
};

const serve = ({ port, flag }: Line) => {
  const answer = (found?: Found) => {
    port.postMessage(found, found ? [found.bytes.buffer] : []);
    Atomics.store(flag, 0, 1);
    Atomics.notify(flag, 0);
  };
  port.on("message", (question: Question) => {
    if (question.type === "join") serve(question.line);
    else if (question.type === "forget") blobs.delete(question.url);
    else if (question.type === "read") void find(question.url).then(answer, () => answer());
    else {
      blobs.set(question.url, question.blob);
      answer();
    }
  });
};

parentPort?.once("message", serve);
