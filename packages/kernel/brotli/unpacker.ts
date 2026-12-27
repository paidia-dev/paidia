// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The worker that unpacks a file stored as brotli (docs/plan.md D19): the framework's own code, which the page
 * hands to a sandbox frame (`../engine/unpack.ts`), since a page's own policy lets it compile no WebAssembly.
 *
 * The frame gives it one file at a time (`Unpack`) and takes one answer to each (`Unpacked`). It reads the file
 * and gives the result in pieces, so that neither lies in memory whole beside its Blob: with the decoder's window
 * (`decoder.c`) that is 29 MB at most, whatever the file's size.
 *
 * The function is put into the worker as source: it uses nothing from outside its body. What Paidia ships has that
 * source as a finished text (`packages/element/script-text.ts`), which no bundler of a site rewrites.
 */
import { DECODER } from "./decoder-wasm.ts";

/** What the worker is sent: a stored file, the size it unpacks to, and the type of what it gives. */
export interface Unpack {
  file: Blob;
  size: number;
  type: string;
}

/** What it answers. */
export type Unpacked = { file: Blob } | { message: string };

/** What `decoder.c` exports. */
interface Decoder {
  memory: WebAssembly.Memory;
  input(): number;
  output(): number;
  feed(bytes: number): void;
  step(): number;
}

function unpacker(decoder: string): void {
  /** The decoder's buffers (`CHUNK` in decoder.c), how much of the file is read at once, and the largest piece of the result. */
  const CHUNK = 2 ** 18;
  const READ = 2 ** 20;
  const PIECE = 2 ** 22;
  const scope = self as unknown as {
    onmessage: (event: MessageEvent<Unpack>) => void;
    postMessage(said: Unpacked): void;
  };
  const code = Uint8Array.from(atob(decoder), (c) => c.charCodeAt(0));
  const made = WebAssembly.instantiate(code).then(
    ({ instance }) => instance.exports as unknown as Decoder,
  );
  const unpack = async ({ file, size, type }: Unpack): Promise<Blob> => {
    const { memory, input, output, feed, step } = await made;
    const given = input();
    if (given === 0) throw new Error("the decoder did not start");
    const taken = output();
    const bytes = new Uint8Array(memory.buffer);
    const pieces: Blob[] = [];
    const piece = new Uint8Array(Math.min(size, PIECE));
    let length = 0;
    let held = 0;
    const take = (count: number) => {
      length += count;
      if (length > size) throw new Error(`it unpacks to more than the ${size} bytes listed`);
      let from = taken;
      let left = count;
      while (left > 0) {
        const some = Math.min(left, piece.length - held);
        piece.set(bytes.subarray(from, from + some), held);
        held += some;
        from += some;
        left -= some;
        if (held < piece.length) continue;
        pieces.push(new Blob([piece]));
        held = 0;
      }
    };
    for (let at = 0; at < file.size; at += READ) {
      const read = new Uint8Array(await file.slice(at, at + READ).arrayBuffer());
      for (let from = 0; from < read.length; from += CHUNK) {
        const some = read.subarray(from, from + CHUNK);
        bytes.set(some, given);
        feed(some.length);
        for (let count = CHUNK; count === CHUNK; ) {
          count = step();
          if (count < 0) throw new Error("it is no brotli stream, or needs too large a window");
          take(count);
        }
      }
    }
    if (length < size) throw new Error(`it unpacks to ${length} bytes, not the ${size} listed`);
    const whole = new Blob([...pieces, piece.subarray(0, held)], { type });
    // Chromium takes the bytes from this process later: once the last one is read, it has them all, and they
    // outlive the frame.
    await whole.slice(Math.max(0, size - 1)).arrayBuffer();
    return whole;
  };
  scope.onmessage = ({ data }) => {
    unpack(data).then(
      (file) => scope.postMessage({ file }),
      (error: unknown) =>
        scope.postMessage({ message: error instanceof Error ? error.message : String(error) }),
    );
  };
}

/** The worker's script. */
export const UNPACKER = `"use strict";\n(${unpacker.toString()})(${JSON.stringify(DECODER)});\n`;
