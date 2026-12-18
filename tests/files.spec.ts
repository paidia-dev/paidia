/**
 * The files beside the code on the rungs without CodeMirror (docs/plan.md D96, D164): on
 * `editor="plain"` and `"none"` a row above the code names each `<template data-file>`, and a press
 * shows its text, read only. Its place is held from the static view on, so the code's box stays
 * where it was when the region's chunk arrives; a playground without files fetches no chunk.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { FULL, servePage } from "./sites.ts";

const page = (rung: string, files: boolean, script = true) =>
  [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>files</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    script ? '<script type="module" src="/element/define.js"></script>' : "",
    "</head><body><main>",
    `<paidia-playground id="p" language="echo" base="/" editor="${rung}" notes>`,
    "<pre><code>main line</code></pre>",
    files ? '<template data-file="lib.echo">first\nsecond</template>' : "",
    "</paidia-playground>",
    "</main></body></html>",
  ].join("");

/** Holds back the region's chunk until `release()`; `asked()` says whether a page fetched it. */
async function holdChunk(p: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked = false;
  await p.route(/\/element\/files-region-[\w-]{8}\.js$/, async (route) => {
    asked = true;
    await held;
    await route.continue();
  });
  return { release, asked: () => asked };
}

/** Where the code's box starts. */
const codeTop = async (p: Page) => (await p.locator("#p .pg-editor").boundingBox())?.y;

for (const rung of ["plain", "none"])
  test(`editor="${rung}": the files are a row above the code, and the code does not move when it comes`, {
    tag: "@cross-browser",
  }, async ({ page: p }) => {
    // The static view, before the element is defined: the code's text starts below the row's place.
    await servePage(p, `${FULL}/files-static.html`, page(rung, true, false));
    await p.goto(`${FULL}/files-static.html`);
    const pre = p.locator("#p > pre");
    const staticTop = await pre.evaluate(
      (el) => el.getBoundingClientRect().y + Number.parseFloat(getComputedStyle(el).borderTopWidth),
    );

    const chunk = await holdChunk(p);
    await servePage(p, `${FULL}/files-test.html`, page(rung, true));
    await p.goto(`${FULL}/files-test.html`);
    const el = p.locator("#p");
    await expect(el.locator(".pg-toolbar")).toBeVisible();
    await expect.poll(chunk.asked).toBe(true);
    await expect(el.locator('[data-region="files"][data-held]')).toBeVisible();
    const before = await codeTop(p);
    expect(before).toBeCloseTo(staticTop, 0);
    chunk.release();

    const files = el.getByRole("group", { name: "Files beside the code" });
    const button = files.getByRole("button", { name: "lib.echo" });
    await expect(button).toHaveAttribute("aria-expanded", "false");
    expect(await codeTop(p)).toBe(before);
    // Drawn before the code's box.
    const row = await files.boundingBox();
    expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual(before ?? 0);

    // A press shows the text, read only and in the accessibility tree; a second one hides it.
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    const text = el.getByRole("group", { name: "lib.echo" });
    await expect(text).toHaveText("first\nsecond");
    await expect(text).toBeVisible();
    expect(await text.evaluate((n) => (n as HTMLElement).isContentEditable)).toBe(false);
    const { violations } = await new AxeBuilder({ page: p })
      .include("#p")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    await button.click();
    await expect(text).toBeHidden();
  });

test("a playground without files fetches no region's chunk; basic draws them in CodeMirror", async ({
  page: p,
}) => {
  const chunk = await holdChunk(p);
  // Counted, not held: a fetch would show below.
  chunk.release();
  await servePage(p, `${FULL}/files-none.html`, page("plain", false));
  await p.goto(`${FULL}/files-none.html`);
  await expect(p.locator("#p textarea")).toBeVisible();
  // The notes feature is in and read no files; nothing more is fetched after that.
  await expect
    .poll(() =>
      p
        .locator("#p")
        .evaluate(
          (el) =>
            (el as unknown as { playground: { snapshot: { files?: unknown } } }).playground.snapshot
              .files,
        ),
    )
    .toEqual([]);
  await p.waitForLoadState("networkidle");
  expect(chunk.asked()).toBe(false);
  await expect(p.locator('#p [data-region="files"]')).toHaveCount(0);

  await servePage(p, `${FULL}/files-basic.html`, page("basic", true));
  await p.goto(`${FULL}/files-basic.html`);
  await expect(p.locator("#p .cm-editor details.pg-note-file summary")).toHaveText("lib.echo");
  await expect(p.locator('#p [data-region="files"]')).toHaveCount(0);
  expect(chunk.asked()).toBe(false);
});
