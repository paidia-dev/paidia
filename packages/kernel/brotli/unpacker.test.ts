/**
 * Unpacking a file stored as brotli (docs/plan.md D19) as the frame does it: its two workers, the script that the page
 * hands it and the decoder, all but the browser's `Worker`, which runs the script here.
 */
import { brotliCompressSync, constants } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import type { FromFrame } from "../../frame/messages.ts";
import { Unpacking } from "../../frame/unpack.ts";
import { UNPACKER } from "./unpacker.ts";

afterEach(() => void vi.unstubAllGlobals());

/** A `Worker` that runs `UNPACKER`, and one that fails where `fails` says so for the file it is sent. */
function stubWorkers(fails: (size: number) => boolean = () => false) {
  const workers = { made: 0, busy: 0, most: 0, ended: 0 };
  vi.stubGlobal(
    "Worker",
    class {
      onmessage: ((event: object) => void) | undefined;
      onerror: ((event: object) => void) | undefined;
      readonly #self: { onmessage?: (event: object) => void; postMessage(said: object): void } = {
        postMessage: (data) => {
          workers.busy--;
          this.onmessage?.({ data });
        },
      };
      constructor() {
        workers.made++;
        new Function("self", UNPACKER)(this.#self);
      }
      postMessage(data: { size: number }) {
        workers.most = Math.max(workers.most, ++workers.busy);
        if (!fails(data.size)) return this.#self.onmessage?.({ data });
        workers.busy--;
        queueMicrotask(() => this.onerror?.({ message: "out of memory", preventDefault() {} }));
      }
      terminate() {
        workers.ended++;
      }
    },
  );
  return workers;
}

/** A frame's side, and what it gives for a file: its bytes, or why there are none. */
function frame() {
  const waiting = new Map<number, (said: FromFrame) => void>();
  const unpacking = new Unpacking((said) => waiting.get((said as { id: number }).id)?.(said));
  let id = 0;
  return async (stored: Uint8Array<ArrayBuffer>, size: number): Promise<Buffer | string> => {
    const mine = ++id;
    const said = await new Promise<FromFrame>((resolve) => {
      waiting.set(mine, resolve);
      const script = new Blob([UNPACKER]);
      unpacking.ask({
        ...{ type: "unpack", id: mine, size, mime: "application/wasm", script },
        file: new Blob([stored]),
      });
    });
    if (said.type === "not-unpacked") return said.message;
    if (said.type !== "unpacked") throw new Error(said.type);
    expect(said.file.type).toBe("application/wasm");
    return Buffer.from(await said.file.arrayBuffer());
  };
}

const packed = (bytes: Uint8Array, windowLog = 24) =>
  new Uint8Array(
    brotliCompressSync(bytes, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 5,
        [constants.BROTLI_PARAM_LGWIN]: windowLog,
        [constants.BROTLI_PARAM_LARGE_WINDOW]: windowLog > 24 ? 1 : 0,
      },
    }),
  );

/** `length` bytes that brotli hardly shrinks, then their start again: as far back as a window reaches. */
function bytesOf(length: number): Uint8Array {
  let seed = 7;
  const bytes = Uint8Array.from({ length }, () => {
    seed = (seed * 48271) % 2147483647;
    return seed & 255;
  });
  bytes.set(bytes.subarray(0, length >> 3), length - (length >> 3));
  return bytes;
}

it("gives the bytes that were stored, whatever their number, two files at a time", async () => {
  const workers = stubWorkers();
  const unpack = frame();
  // None, less than a buffer, exactly one, and more than one piece of the result (4 MiB) and one window (16 MiB).
  const files = [0, 1000, 2 ** 18, 2 ** 24 + 12345].map(bytesOf);
  const got = await Promise.all(files.map((bytes) => unpack(packed(bytes), bytes.length)));
  expect(got.map((bytes, i) => Buffer.compare(bytes as Buffer, files[i] as Uint8Array))).toEqual([
    0, 0, 0, 0,
  ]);
  expect(workers).toMatchObject({ made: 2, most: 2, ended: 0 });
});

it("says why a file cannot be unpacked, and unpacks the next", async () => {
  const workers = stubWorkers((size) => size === 99);
  const unpack = frame();
  const bytes = bytesOf(2 ** 24);
  const stored = packed(bytes);
  expect(await unpack(stored, 1000)).toBe("it unpacks to more than the 1000 bytes listed");
  expect(await unpack(stored.slice(0, 5_000_000), bytes.length)).toMatch(
    /^it unpacks to \d+ bytes, not the 16777216 listed$/,
  );
  const wrong = "it is no brotli stream, or needs too large a window";
  expect(await unpack(new Uint8Array(100), 100)).toBe(wrong);
  expect(await unpack(packed(bytes, 25), bytes.length)).toBe(wrong);
  expect(await unpack(stored, 99)).toBe("out of memory");
  expect(workers.ended).toBe(1);
  expect(Buffer.compare((await unpack(stored, bytes.length)) as Buffer, bytes)).toBe(0);
});
