/**
 * Outputs computed at build time (docs/plan.md D41): tests/prepare.ts runs
 * the build step on precomputed.html, as a site's build would. The page
 * shows them at once, with no engine downloaded, and a Run replaces them.
 */
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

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
