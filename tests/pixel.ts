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

/** How far apart the lightest and the darkest pixel of a part of the window are, 0 to 255: 0 on a flat ground. */
export async function spreadIn(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
): Promise<number> {
  const png = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d") as CanvasRenderingContext2D;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let [low, high] = [255, 0];
    for (let i = 0; i < data.length; i += 4) {
      const grey = ((data[i] as number) + (data[i + 1] as number) + (data[i + 2] as number)) / 3;
      low = Math.min(low, grey);
      high = Math.max(high, grey);
    }
    return high - low;
  }, png);
}
