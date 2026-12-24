/** What a page draws, read from a screenshot. */
import { inflateSync } from "node:zlib";
import type { Page } from "@playwright/test";

/**
 * The colour (red, green, blue) at a point of the window where the ground is flat: a small patch is
 * drawn, whose first pixel is it, since a PNG's first row has no neighbour to unfilter by.
 */
export async function pixelAt(page: Page, x: number, y: number): Promise<number[]> {
  const png = await page.screenshot({ clip: { x, y, width: 6, height: 6 } });
  const data: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT")
      data.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  return [...inflateSync(Buffer.concat(data)).subarray(1, 4)];
}
