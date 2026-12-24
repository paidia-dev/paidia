/**
 * Outputs computed at build time (docs/plan.md D41): tests/prepare.ts runs
 * the build step on precomputed.html, as a site's build would. The page
 * shows them at once, with no engine downloaded, and a Run replaces them.
 * An image among them is a file of the site in the page's copy (D168).
 */
import { expect, test } from "@playwright/test";
import { FULL, openPage } from "./sites.ts";

test("a precomputed playground shows its outputs before anything runs", async ({ page }) => {
  await openPage(page, `${FULL}/precomputed.html`);
  const el = page.locator("#pre");
  // The code is the element's text; the template's JSON is no part of it.
  await expect(el.locator(".cm-content")).toHaveText('echo "ahead"');
  await expect(el.locator(".pg-output")).toContainText('echo "ahead"');
  await expect(el.locator(".pg-run")).toHaveText(/^Run \(/);
  expect(await page.locator("iframe").count()).toBe(0);
  // Nobody ran it here: a screen reader is not told that a run finished.
  await expect(el.locator('span.pg-sr[role="status"]')).toHaveText("");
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

test("the page's result stays, as an earlier run's, until a run has one, and is back after Reset (D229)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const waiting: (() => void)[] = [];
  let offline = true;
  await page.route("**/blobs/**", async (route) => {
    if (!offline) return route.continue();
    await new Promise<void>((go) => waiting.push(go));
    await route.abort();
  });
  await openPage(page, `${FULL}/precomputed.html`);
  const el = page.locator("#pre");
  const output = el.locator(".pg-output");
  const item = output.locator(".pg-stdout");
  const line = output.locator(".pg-dated");
  const type = async (text: string) => {
    await el.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(text);
  };
  await type(" now");
  // The engine's download: the result is there, and is said to be an earlier one.
  await el.locator(".pg-run").click();
  await expect(line).toContainText("This output is from an earlier run.");
  await expect(item).toHaveText('echo "ahead"');
  // The reader has no network: it is still there, under why there is no new one.
  await expect.poll(() => waiting.length).toBeGreaterThan(0);
  for (const go of waiting) go();
  await expect(output.locator(".pg-status-failed")).toBeVisible();
  offline = false;
  await expect(line).toHaveText("This output is from an earlier run.");
  await expect(item).toHaveText('echo "ahead"');
  await el.locator(".pg-reset").click();
  await expect(output.locator(".pg-status-failed")).toHaveCount(0);
  await expect(line).toHaveText("");
  await expect(item).toHaveText('echo "ahead"');
  // After an edit and a run of the reader's, too.
  await type(" then");
  await el.locator(".pg-run").click();
  await expect(item).toHaveText('echo "ahead" then');
  await expect(line).toHaveText("");
  await el.locator(".pg-reset").click();
  await expect(item).toHaveText('echo "ahead"');
});

test("a precomputed image shows before the element, and nothing moves when it mounts (D168)", {
  tag: "@cross-browser",
}, async ({ browser, page }) => {
  // With no script: the build's file, under the page's `img-src 'self'`.
  const context = await browser.newContext({ javaScriptEnabled: false });
  const plain = await context.newPage();
  await openPage(plain, `${FULL}/precomputed.html`);
  const copy = plain.locator("#picture").getByRole("img", { name: "a blue box" });
  await expect(copy).toBeVisible();
  await expect(copy).toHaveAttribute("src", /^paidia-images\/[0-9a-f]{64}\.png$/);
  expect(await copy.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(40);
  await context.close();

  // With it: the element's height, and where the image that shows is in it, in every frame; and in
  // how many of them the copy showed. An observer reads them, after what the frame's own callbacks
  // write (an item's text) and before the paint: a probe that changes its width calls it.
  await page.addInitScript(() => {
    const seen: Set<string> = new Set();
    const w = window as unknown as { seen: Set<string>; copies: number };
    w.seen = seen;
    w.copies = 0;
    const read = () => {
      const el = document.getElementById("picture");
      const images = [el, el?.shadowRoot].flatMap((r) => [...(r?.querySelectorAll("img") ?? [])]);
      const img = images.find((i) => i.getClientRects().length > 0);
      if (img && el?.contains(img)) w.copies++;
      if (el && document.getElementById("after-picture")) {
        const of = el.getBoundingClientRect();
        const at = img?.getBoundingClientRect();
        const box = at ? [at.left - of.left, at.top - of.top, at.width, at.height] : ["none"];
        seen.add(
          [of.height, ...box].map((n) => (typeof n === "number" ? n.toFixed(1) : n)).join(" "),
        );
      }
    };
    const probe = document.createElement("div");
    probe.style.position = "absolute";
    new ResizeObserver(read).observe(probe);
    const tick = () => {
      if (!probe.parentNode) document.body?.append(probe);
      probe.style.width = probe.style.width === "1px" ? "2px" : "1px";
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await openPage(page, `${FULL}/precomputed.html`);
  const drawn = page.locator("#picture .pg-output").getByRole("img", { name: "a blue box" });
  await expect(drawn).toHaveAttribute("src", /^blob:/);
  await expect(drawn).toBeVisible();
  await expect(page.locator("#picture .cm-content")).toHaveText("image a blue box");
  const seen = await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);
  expect(seen, JSON.stringify(seen)).toHaveLength(1);
  expect(seen[0]).toMatch(/ 40\.0 20\.0$/);

  // A run replaces the copy for good: it does not show again while the run's own image loads.
  const copies = () => page.evaluate(() => (window as unknown as { copies: number }).copies);
  const before = await copies();
  const url = (await drawn.getAttribute("src")) as string;
  await page.locator("#picture .pg-run").click();
  await expect(drawn).not.toHaveAttribute("src", url);
  await expect(drawn).toBeVisible();
  expect(await copies()).toBe(before);
});

test("the page's copy stays when the view of its image cannot load, until a run", async ({
  page,
}) => {
  let refused = 0;
  await page.route(/\/view-image[^/]*\.js$/, (route) => {
    refused++;
    return route.abort();
  });
  await openPage(page, `${FULL}/precomputed.html`);
  await expect(page.locator("#picture .cm-content")).toHaveText("image a blue box");
  await expect.poll(() => refused).toBeGreaterThan(0);
  const copy = page.locator('#picture img[src^="paidia-images/"]');
  // Long enough for the failure to reach the pane.
  await page.waitForTimeout(300);
  await expect(copy).toBeVisible();
  await page.locator("#picture .pg-run").click();
  await expect(copy).toBeHidden();
});
