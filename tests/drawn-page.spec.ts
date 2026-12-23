/**
 * An output that is a web page (docs/plan.md D13, D149): `text/html`, drawn by the framework in the
 * renderer frame, on a test package whose program is the page (`tests/packages/page`).
 */
import { expect, type FrameLocator, type Locator, type Page, test } from "@playwright/test";
import { openPage, RENDERERS_FULL } from "./sites.ts";

/** The document the page is drawn in, a frame in the renderer frame (D149). */
const drawn = (page: Page): FrameLocator =>
  page.frameLocator("#p iframe.pg-render-frame").frameLocator("iframe");

/** Runs `html` as the playground's program. */
async function draw(page: Page, html: string): Promise<void> {
  await page.evaluate((text) => {
    (document.getElementById("p") as HTMLElement & { value: string }).value = text;
  }, html);
  await page.locator("#p .pg-run").click();
}

const heightOf = (frame: Locator) => frame.evaluate((f) => f.getBoundingClientRect().height);

/** The frame's height once it has been the same for 20 frames of the page. */
const settled = (frame: Locator) =>
  frame.evaluate(async (f) => {
    let height = -1;
    for (let same = 0, turns = 0; same < 20 && turns < 600; turns++) {
      const now = f.getBoundingClientRect().height;
      same = now === height ? same + 1 : 0;
      height = now;
      await new Promise(requestAnimationFrame);
    }
    return height;
  });

test("the drawn document fills its frame, which is as high as it, and one as high as its frame does not grow", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  const frame = page.locator("#p iframe.pg-render-frame");
  // Drawn by the framework, and by a renderer of the package's own.
  for (const own of ["", "own\n"]) {
    for (const height of [40, 700]) {
      await draw(page, `${own}<div id="h${height}" style="height: ${height}px">box</div>`);
      await expect(drawn(page).locator(`#h${height}`)).toBeVisible();
      // The body's margin is the browser's.
      await expect.poll(() => heightOf(frame), `${own}${height}`).toBe(height + 16);
      const box = await frame.evaluate((f) => [f.clientWidth, f.clientHeight]);
      const inside = await drawn(page)
        .locator("html")
        .evaluate(() => [innerWidth, innerHeight]);
      expect(inside, `${own}${height}`).toEqual(box);
      expect(box[0]).toBe(await page.locator("#p .pg-item-custom").evaluate((b) => b.clientWidth));
    }
    for (const css of [
      "body { min-height: 100vh }",
      "section { height: 100vh }",
      "html { height: 100%; padding: 1px }",
      "html, body { height: 100% }",
    ]) {
      await draw(page, `${own}<style>${css}</style><section>${css}</section><section>b</section>`);
      await expect(drawn(page).locator("section").first()).toHaveText(css);
      const height = await settled(frame);
      expect(height, `${own}${css}`).toBeLessThanOrEqual(400);
      expect(height, `${own}${css}`).toBeGreaterThan(100);
      // What does not fit is reached by scrolling.
      await drawn(page).locator("section").last().scrollIntoViewIfNeeded();
    }
  }
});
