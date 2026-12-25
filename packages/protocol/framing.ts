// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * LSP's base protocol framing (`Content-Length: <bytes>\r\n\r\n<body>`), the
 * way a worker on a remote speaks JSON-RPC on stdin and stdout
 * (docs/protocol.md §3.2). No Node API: a worker in any host can use it.
 */

const encoder = new TextEncoder();
const latin1 = new TextDecoder("latin1");
const HEADER_END = [13, 10, 13, 10];
/** A header block longer than this is not a header. */
const MAX_HEADER_BYTES = 1024;

/** Raised for bytes that are not valid framing, or a body over the size limit. */
export class FramingError extends Error {}

/** One message as a frame. */
export function encodeFrame(text: string): Uint8Array {
  const body = encoder.encode(text);
  const header = encoder.encode(`Content-Length: ${body.byteLength}\r\n\r\n`);
  const frame = new Uint8Array(header.byteLength + body.byteLength);
  frame.set(header);
  frame.set(body, header.byteLength);
  return frame;
}

/**
 * Splits a byte stream into messages. Any error ends the stream: the bytes after it mean nothing.
 * Each byte is copied once at most after its header, however small the pieces are that it comes in.
 */
export class FrameDecoder {
  /** The start of a header block that is not complete. */
  #head: Uint8Array = new Uint8Array(0);
  /** The body that is being filled, once its header is read, and how much of it has come. */
  #body: Uint8Array | undefined;
  #filled = 0;
  readonly #maxBytes: number;
  readonly #decoder = new TextDecoder("utf-8", { fatal: true });

  /** `maxBytes` is the largest body accepted. */
  constructor(maxBytes: number) {
    this.#maxBytes = maxBytes;
  }

  /** Bytes held back: of a header that is not complete, or of a body. */
  get pending(): number {
    return this.#head.byteLength + this.#filled;
  }

  /** The messages the chunk completes, in order. */
  push(chunk: Uint8Array): string[] {
    const messages: string[] = [];
    let rest = chunk;
    if (this.#body) {
      const part = rest.subarray(0, this.#body.byteLength - this.#filled);
      this.#body.set(part, this.#filled);
      this.#filled += part.byteLength;
      if (this.#filled < this.#body.byteLength) return messages;
      messages.push(this.#text(this.#body));
      this.#body = undefined;
      this.#filled = 0;
      rest = rest.subarray(part.byteLength);
    } else if (this.#head.byteLength > 0) {
      rest = new Uint8Array(this.#head.byteLength + chunk.byteLength);
      rest.set(this.#head);
      rest.set(chunk, this.#head.byteLength);
      this.#head = new Uint8Array(0);
    }
    for (;;) {
      const end = indexOfHeaderEnd(rest);
      if (end < 0) {
        if (rest.byteLength > MAX_HEADER_BYTES) throw new FramingError("no header end");
        this.#head = rest;
        return messages;
      }
      if (end > MAX_HEADER_BYTES) throw new FramingError("header too long");
      const length = contentLength(latin1.decode(rest.subarray(0, end)));
      if (length > this.#maxBytes) throw new FramingError(`a frame of ${length} bytes`);
      rest = rest.subarray(end + HEADER_END.length);
      if (rest.byteLength < length) {
        this.#body = new Uint8Array(length);
        this.#body.set(rest);
        this.#filled = rest.byteLength;
        return messages;
      }
      messages.push(this.#text(rest.subarray(0, length)));
      rest = rest.subarray(length);
    }
  }

  #text(body: Uint8Array): string {
    try {
      return this.#decoder.decode(body);
    } catch {
      throw new FramingError("a body that is not UTF-8");
    }
  }
}

function indexOfHeaderEnd(bytes: Uint8Array): number {
  const limit = Math.min(bytes.byteLength, MAX_HEADER_BYTES + HEADER_END.length) - 3;
  for (let i = 0; i < limit; i++)
    if (bytes[i] === 13 && bytes[i + 1] === 10 && bytes[i + 2] === 13 && bytes[i + 3] === 10)
      return i;
  return -1;
}

function contentLength(header: string): number {
  let found: number | undefined;
  for (const line of header.split("\r\n")) {
    const match = /^content-length:[ \t]*(\d{1,12})[ \t]*$/i.exec(line);
    if (match) {
      if (found !== undefined) throw new FramingError("two Content-Length headers");
      found = Number(match[1]);
    } else if (!/^[A-Za-z][A-Za-z0-9-]*:/.test(line)) throw new FramingError("a malformed header");
  }
  if (found === undefined) throw new FramingError("no Content-Length header");
  return found;
}
