// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import {
  type ImageKind,
  imageSize,
  MAX_IMAGE_PIXELS,
  MAX_OUTPUT_IMAGE_PIXELS,
  planImages,
} from "./images.ts";

const base64 = (...parts: (string | number[])[]) =>
  Buffer.concat(parts.map((p) => Buffer.from(p as string, "latin1"))).toString("base64");
const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const START = [[0x89], "PNG\r\n", [0x1a], "\n"];
/** A PNG up to its header, after the chunks `before`. */
const png = (width: number, height: number, ...before: (string | number[])[]) =>
  base64(...START, ...before, u32(13), "IHDR", u32(width), u32(height), [8, 2, 0, 0, 0]);
/** A chunk: its length, its name, its data and a checksum. */
const chunk = (name: string, data: string | number[]) => [u32(data.length), name, data, u32(0)];
/** A JPEG up to its frame header `sof`, after `before`. */
const jpeg = (sof: number, ...before: (string | number[])[]) =>
  base64([0xff, 0xd8], ...before, [0xff, sof, 0, 17, 8, 1, 44, 0, 7, 3], Array(9).fill(0));

describe("the size in an image's header (D168)", () => {
  it.each<[string, ImageKind, string, { width: number; height: number } | undefined]>([
    ["PNG", "image/png", png(70_000, 7), { width: 70_000, height: 7 }],
    // Files a browser wrote: a lossless image, a lossy one, and one with a canvas and a profile.
    [
      "WebP, lossless",
      "image/webp",
      "UklGRhwAAABXRUJQVlA4TA8AAAAvK4EBAAcQ/Y/+ByKi/wEA",
      { width: 300, height: 7 },
    ],
    [
      "WebP, lossy",
      "image/webp",
      "UklGRkYAAABXRUJQVlA4IDoAAABwAwCdASooABQAP3G202I0rqomJWgCkC4JZwDDYoAANa6ztAAA",
      { width: 40, height: 20 },
    ],
    [
      "WebP, extended",
      "image/webp",
      "UklGRgACAABXRUJQVlA4WAoAAAAwAAAAAAQAAAIASUNDUA==",
      { width: 1025, height: 513 },
    ],
    ["JPEG", "image/jpeg", jpeg(0xc0), { width: 7, height: 300 }],
    ["JPEG, progressive", "image/jpeg", jpeg(0xc2), { width: 7, height: 300 }],
    [
      "JPEG, after tables, fill bytes and what a decoder skips",
      "image/jpeg",
      jpeg(0xc1, [0xff, 0xc4, 0, 4, 0xff, 0xc0], [0xff, 0x01], "junk", [0xff, 0, 0xff, 0xff]),
      { width: 7, height: 300 },
    ],
    [
      "JPEG, after 100 kB of metadata",
      "image/jpeg",
      jpeg(0xc0, ...[1, 2].map(() => [0xff, 0xe1, 0xc3, 0x50, ...Array(0xc34e).fill(0xff)])),
      { width: 7, height: 300 },
    ],
    ["PNG without a header", "image/png", base64(...START), undefined],
    ["PNG of no height", "image/png", png(7, 0), undefined],
    [
      "WebP of another chunk",
      "image/webp",
      base64("RIFF1234WEBPICCP", Array(20).fill(1)),
      undefined,
    ],
    [
      "JPEG whose data comes first",
      "image/jpeg",
      base64([0xff, 0xd8, 0xff, 0xda], "12345678"),
      undefined,
    ],
    ["JPEG that ends", "image/jpeg", base64([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8]), undefined],
    // Files that one browser draws, at the size after what is odd in them, and another refuses.
    ["PNG, a private chunk first", "image/png", png(40, 20, ...chunk("prVt", "x")), undefined],
    ["PNG, a text chunk first", "image/png", png(40, 20, ...chunk("tEXt", "a\0b")), undefined],
    [
      "PNG, Apple's chunk first",
      "image/png",
      png(40, 20, ...chunk("CgBI", [80, 0, 32, 2])),
      undefined,
    ],
    [
      "JPEG, a reserved marker before the frame",
      "image/jpeg",
      jpeg(0xc0, [0xff, 0xf0, 0x7f, 0xff]),
      undefined,
    ],
    [
      "JPEG, a frame inside a reserved segment, then a small one",
      "image/jpeg",
      jpeg(0xc0, [0xff, 0xf0, 0, 21], [0xff, 0xc0, 0, 17, 8, 0, 20, 0, 40, 3], Array(9).fill(0)),
      undefined,
    ],
  ])("%s", (_, kind, file, size) => {
    expect(imageSize(kind, file)).toEqual(size);
  });
});

describe("the images of an output a page draws (D168)", () => {
  const item = (width: number, height: number) => ({
    kind: "image/png",
    data: { base64: png(width, height), alt: "" },
  });
  it("are within a bound each, and one together: a smaller one after may fit", () => {
    const side = Math.sqrt(MAX_IMAGE_PIXELS);
    const full = MAX_OUTPUT_IMAGE_PIXELS / MAX_IMAGE_PIXELS;
    const items = [
      { kind: "text/plain", data: "x" },
      item(side + 1, side),
      item(10, 1),
      ...Array.from({ length: full }, () => item(side, side)),
      item(side, side - 1),
      { kind: "image/png", data: { base64: base64(...START), alt: "" } },
    ];
    const plan = planImages(items);
    // The ten pixels took the place of the last full one; the file with no readable size is left out.
    expect(items.map((i) => plan.get(i)?.fits)).toEqual([
      undefined,
      false,
      true,
      ...Array.from({ length: full - 1 }, () => true),
      false,
      true,
      false,
    ]);
    expect(plan.get(items[2] as never)?.size).toEqual({ width: 10, height: 1 });
    expect(plan.get(items.at(-1) as never)?.size).toBeUndefined();
  });
});
