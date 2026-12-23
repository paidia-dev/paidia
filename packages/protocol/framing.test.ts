// SPDX-License-Identifier: MIT OR Apache-2.0
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { encodeFrame, FrameDecoder, FramingError } from "./framing.ts";

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
};

describe("LSP framing", () => {
  it("writes Content-Length in bytes, not characters", () => {
    expect(new TextDecoder().decode(encodeFrame("héé"))).toBe("Content-Length: 5\r\n\r\nhéé");
  });

  it("gives back messages however the bytes are cut", async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.string({ unit: "binary" }), { maxLength: 6 }),
        fc.array(fc.integer({ min: 1, max: 9 }), { minLength: 1, maxLength: 20 }),
        (messages, cuts) => {
          const bytes = concat(messages.map((m) => encodeFrame(m)));
          const decoder = new FrameDecoder(1 << 20);
          const got: string[] = [];
          for (let at = 0, i = 0; at < bytes.byteLength; i++) {
            const size = cuts[i % cuts.length] as number;
            got.push(...decoder.push(bytes.subarray(at, at + size)));
            at += size;
          }
          expect(got).toEqual(messages);
          expect(decoder.pending).toBe(0);
        },
      ),
    );
  });

  it("holds back a frame that is not complete", () => {
    const decoder = new FrameDecoder(100);
    const frame = encodeFrame("hello");
    expect(decoder.push(frame.subarray(0, frame.byteLength - 1))).toEqual([]);
    expect(decoder.push(frame.subarray(frame.byteLength - 1))).toEqual(["hello"]);
  });

  it("accepts another header beside Content-Length", () => {
    const text =
      "Content-Type: application/vscode-jsonrpc; charset=utf-8\r\nContent-Length: 2\r\n\r\n{}";
    expect(new FrameDecoder(10).push(new TextEncoder().encode(text))).toEqual(["{}"]);
  });

  it.each([
    ["a frame over the limit", "Content-Length: 11\r\n\r\n"],
    ["no Content-Length", "Content-Type: x\r\n\r\n{}"],
    ["two Content-Length headers", "Content-Length: 1\r\nContent-Length: 1\r\n\r\nx"],
    ["a length that is not a number", "Content-Length: -1\r\n\r\n"],
    ["a malformed header line", "Content-Length: 1\r\nnonsense\r\n\r\nx"],
  ])("refuses %s", (_, text) => {
    expect(() => new FrameDecoder(10).push(new TextEncoder().encode(text))).toThrow(FramingError);
  });

  it("refuses a header that never ends and a body that is not UTF-8", () => {
    expect(() => new FrameDecoder(10).push(new Uint8Array(2000).fill(65))).toThrow(FramingError);
    const bad = concat([
      new TextEncoder().encode("Content-Length: 1\r\n\r\n"),
      new Uint8Array([0xff]),
    ]);
    expect(() => new FrameDecoder(10).push(bad)).toThrow(FramingError);
  });
});
