// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The images of pixels a page draws (docs/plan.md D168). A small file can claim many pixels, and a
 * browser holds about four bytes for each it decodes, so a page reads the size in the file's header
 * before the browser sees the file, and leaves out what goes past two bounds.
 *
 * This is the page's own policy, against an image too large by accident. It contains nothing: an
 * SVG item can cost as much, and the bounds may change in any release.
 */
import type { Item, KindData } from "../protocol/outputs.ts";

/** An image of pixels: its kind, the file's media type, and its data. */
export type ImageKind = "image/png" | "image/jpeg" | "image/webp";

/** The most pixels of one image, or of one frame of an animated one: 8192 by 8192, 256 MiB decoded. */
export const MAX_IMAGE_PIXELS: number = 64 * 1024 * 1024;
/** The most pixels of all images of one output together. */
export const MAX_OUTPUT_IMAGE_PIXELS: number = 128 * 1024 * 1024;

const KINDS: readonly string[] = ["image/png", "image/jpeg", "image/webp"] satisfies ImageKind[];

/** Whether `item` is an image of pixels. */
export const isImage = (
  item: Item,
): item is Item & { kind: ImageKind; data: KindData<ImageKind> } => KINDS.includes(item.kind);

export interface ImageSize {
  width: number;
  height: number;
}

const ascii = (b: Uint8Array, at: number, text: string): boolean =>
  [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

/** The size in PNG's first chunk. */
function png(b: Uint8Array, view: DataView): ImageSize | undefined {
  if (b.length < 24 || !ascii(b, 12, "IHDR")) return undefined;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** The size in a WebP file's first chunk: the canvas, a lossless image or a lossy one. */
function webp(b: Uint8Array, view: DataView): ImageSize | undefined {
  if (b.length < 30) return undefined;
  if (ascii(b, 12, "VP8X")) {
    const side = (at: number) => 1 + (view.getUint32(at - 1, true) >>> 8);
    return { width: side(24), height: side(27) };
  }
  if (ascii(b, 12, "VP8L")) {
    const bits = view.getUint32(21, true);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
  }
  if (ascii(b, 12, "VP8 "))
    return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  return undefined;
}

/** The JPEG markers before a frame whose segments every decoder steps over: DHT, DAC, DQT, DRI, COM, APP0 to 15. */
const STEP = new Set([
  0xc4,
  0xcc,
  0xdb,
  0xdd,
  0xfe,
  ...Array.from({ length: 16 }, (_, i) => 0xe0 + i),
]);
/** The JPEG frame headers: C0 to CF without the tables (C4, CC) and the reserved C8. */
const FRAME = new Set([0, 1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15].map((i) => 0xc0 + i));

/** The size in a JPEG file's first frame header, its markers read as a decoder reads them. */
function jpeg(b: Uint8Array, view: DataView): ImageSize | undefined {
  let at = 2;
  while (at < b.length) {
    // A marker: `FF`, any more `FF`, and a byte that is not 0. What is before it is skipped.
    while (at < b.length && b[at] !== 0xff) at++;
    while (b[at] === 0xff) at++;
    const marker = b[at++] ?? 0xd9;
    // 0 is no marker; 01 and D0 to D7 have no segment.
    if (marker <= 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (at + 7 > b.length) return undefined;
    if (FRAME.has(marker)) return { width: view.getUint16(at + 5), height: view.getUint16(at + 3) };
    // The image's data or its end before any frame, or a segment that decoders read differently.
    if (!STEP.has(marker)) return undefined;
    at += view.getUint16(at);
  }
  return undefined;
}

const READ = { "image/png": png, "image/webp": webp, "image/jpeg": jpeg };

/** The bytes of a file in base64. */
export function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** Characters of base64 to look in first: a header is at the start but for a JPEG's long metadata. */
const START = 64 * 1024;

/**
 * The size the header of an image names, in the file's pixels; nothing when it names none where a
 * well-formed file does. One browser or another may still draw such a file, at a size nobody
 * counted. The base64 was checked with its item.
 */
export function imageSize(kind: ImageKind, base64: string): ImageSize | undefined {
  for (const text of base64.length > START ? [base64.slice(0, START), base64] : [base64]) {
    const bytes = bytesOf(text);
    const size = READ[kind](bytes, new DataView(bytes.buffer));
    if (size && size.width > 0 && size.height > 0) return size;
  }
  return undefined;
}

/**
 * An image among an output's items: drawn, with its file's size, or shown as its `alt`, and then the
 * browser never sees the file. One left out with a size is past a bound; one without has no
 * readable size, and is shown as a file that does not decode.
 */
export type ImagePlan =
  | { fits: true; size: ImageSize }
  | { fits: false; size: ImageSize | undefined };

const sizes = new WeakMap<object, { size: ImageSize | undefined }>();
const plans = new WeakMap<readonly Item[], ReadonlyMap<Item, ImagePlan>>();

/**
 * Which images of an output's items a page draws, in the items' order: each within
 * `MAX_IMAGE_PIXELS`, and as many as stay within `MAX_OUTPUT_IMAGE_PIXELS` together. One that is
 * left out counts for nothing, so a smaller one after it may fit.
 */
export function planImages(items: readonly Item[]): ReadonlyMap<Item, ImagePlan> {
  const known = plans.get(items);
  if (known) return known;
  const plan = new Map<Item, ImagePlan>();
  let total = 0;
  for (const item of items) {
    if (item.op === "clear" || !isImage(item)) continue;
    let read = sizes.get(item.data);
    if (!read) {
      read = { size: imageSize(item.kind, item.data.base64) };
      sizes.set(item.data, read);
    }
    const { size } = read;
    const pixels = size ? size.width * size.height : 0;
    if (size && pixels <= MAX_IMAGE_PIXELS && total + pixels <= MAX_OUTPUT_IMAGE_PIXELS) {
      total += pixels;
      plan.set(item, { fits: true, size });
    } else plan.set(item, { fits: false, size });
  }
  plans.set(items, plan);
  return plan;
}
