/**
 * Outputs computed at build time (docs/plan.md D41): tests/prepare.ts runs
 * the build step on precomputed.html, as a site's build would. The page
 * shows them at once, with no engine downloaded, and a Run replaces them.
 * An image among them is a file of the site in the page's copy (D168).
 */
import { expect, test } from "@playwright/test";
import { FULL, openPage } from "./sites.ts";

test("a precomputed playground shows its outputs before anything runs", async ({ page }) => {
  await page.goto(`${FULL}/precomputed.html`);
  const el = page.locator("#pre");
  // The code is the element's text; the template's JSON is no part of it.
  await expect(el.locator(".cm-content")).toHaveText('echo "ahead"');
  await expect(el.locator(".pg-output")).toContainText('echo "ahead"');
  await expect(el.locator(".pg-run")).toHaveText(/^Run \(/);
  expect(await page.locator("iframe").count()).toBe(0);
  // The change-triggered output too, from the build.
  await el.locator(".pg-tab", { hasText: "Lines" }).click();
  await expect(el.locator(".pg-item-table td").first()).toHaveText('echo "ahead"');
  expect(await page.locator("iframe").count()).toBe(0);

  // A run after an edit replaces them.
  await el.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" now");
  await el.locator(".pg-tab", { hasText: "Output" }).click();
  await el.locator(".pg-run").click();
  await expect(el.locator(".pg-output")).toContainText('echo "ahead" now');
  expect(await page.locator("iframe").count()).toBe(1);
});

test("a precomputed image shows before the element (D168)", {
  tag: "@cross-browser",
}, async ({ browser }) => {
  // With no script: the build's file, under the page's `img-src 'self'`.
  const context = await browser.newContext({ javaScriptEnabled: false });
  const plain = await context.newPage();
  await openPage(plain, `${FULL}/precomputed.html`);
  const copy = plain.locator("#picture").getByRole("img", { name: "a blue box" });
  await expect(copy).toBeVisible();
  await expect(copy).toHaveAttribute("src", /^paidia-images\/[0-9a-f]{64}\.png$/);
  expect(await copy.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(40);
  await context.close();
});
