/**
 * The view's places (docs/plan.md D106, D140): the toolbar keeps a control's line while its
 * controls load, and a region (the input fields) comes below the code, so neither moves the code's
 * box when its chunk arrives.
 */
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

const PAGE = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>regions</title>',
  '<link rel="stylesheet" href="/element/static.css">',
  '<script type="module" src="/element/define.js"></script></head>',
  "<body><main>",
  '<paidia-playground id="p" language="echo" base="/" inputs toolbar="copy"><pre><code>hello</code></pre></paidia-playground>',
  "</main></body></html>",
].join("\n");

test("a lazy control's and a region's chunks arrive late: the code's box stays where it was", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.route(`${FULL}/regions-test.html`, (route) =>
    route.fulfill({ contentType: "text/html", body: PAGE }),
  );
  // Copy's chunk and the fields' chunk are held until the code's box is measured.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const holding = new Set<string>();
  const chunk = /\/element\/(copy|input-fields)-[\w-]{8}\.js$/;
  await page.route(chunk, async (route) => {
    holding.add(chunk.exec(route.request().url())?.[1] ?? "");
    await held;
    await route.continue();
  });
  await page.goto(`${FULL}/regions-test.html`);
  const p = page.locator("#p");
  await expect(p.locator(".pg-toolbar")).toBeVisible();
  await expect.poll(() => [...holding].sort()).toEqual(["copy", "input-fields"]);
  // Where the code starts: the editor may replace the page's text meanwhile, as tall or not.
  const code = async () => {
    const box = await p.locator(".pg-editor").boundingBox();
    return [box?.x, box?.y];
  };
  const before = await code();
  await expect(p.getByRole("button", { name: "Copy", exact: true })).toHaveCount(0);
  await expect(p.locator(".pg-input")).toHaveCount(0);
  release();
  await expect(p.getByRole("button", { name: "Copy", exact: true })).toBeVisible();
  await expect(p.locator(".pg-input")).toBeVisible();
  expect(await code()).toEqual(before);
});
