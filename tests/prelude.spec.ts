/**
 * Code before the reader's (docs/plan.md D49): a setup, never shown, and a
 * prelude, folded and shown on request, both read-only; the language
 * server and a run see them, the code a page reads does not. The echo
 * package prints its whole document back on Run, so the output shows what
 * the server saw.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, test } from "@playwright/test";
import { FULL, openPage, servePage } from "./sites.ts";

test("a setup and a prelude run before the code, folded and read-only, out of the code", async ({
  page,
}) => {
  await openPage(page, `${FULL}/prelude.html`);
  const el = page.locator("#pre");
  const content = el.locator(".cm-content");

  // Folded: one toggle, then the reader's two lines, numbered from 1.
  const toggle = el.locator(".pg-prelude-toggle");
  await expect(toggle).toHaveText("▸ Prelude (2 lines)");
  await expect(content.locator(".cm-line")).toHaveCount(2);
  await expect(content).not.toContainText("from the");
  await expect(
    el.locator(".cm-lineNumbers .cm-gutterElement").filter({ hasText: /^1$/ }),
  ).toHaveCount(1);
  expect(await el.evaluate((e) => (e as HTMLElement & { value: string }).value)).toBe(
    'echo "code"\n!wrong',
  );

  // The language server sees the prefix: its error line is in the document too.
  await el.locator(".pg-run").click();
  await expect(el.locator(".pg-output")).toContainText(
    'echo "from the setup"\necho "from the prelude"\n!prelude\necho "code"\n!wrong',
  );
  await expect(el.locator(".cm-lintRange-error")).toHaveCount(1);

  // Unfolded on request: the prelude's lines, but never the setup.
  await toggle.click();
  await expect(toggle).toHaveText("▾ Prelude (2 lines)");
  await expect(content.locator(".pg-prelude-line")).toHaveCount(2);
  await expect(content).toContainText('echo "from the prelude"');
  await expect(content).not.toContainText("from the setup");
  await expect(el.locator(".cm-lintRange-error")).toHaveCount(2);
  // Shown, it is read as the code is: no opacity takes its contrast (WCAG 1.4.3).
  const { violations } = await new AxeBuilder({ page })
    .withRules(["color-contrast"])
    .include("#pre")
    .analyze();
  expect(violations.flatMap((v) => v.nodes.map((n) => n.html))).toEqual([]);

  // Read-only: typing in the prelude changes nothing.
  await content.locator(".pg-prelude-line").first().click();
  await page.keyboard.type("XYZ");
  await expect(content).not.toContainText("XYZ");

  // Select all selects the code: typing replaces only the code.
  await content.locator(".cm-line").last().click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("echo new");
  await expect(content).toContainText('echo "from the prelude"');
  expect(await el.evaluate((e) => (e as HTMLElement & { value: string }).value)).toBe("echo new");

  // Reset brings the code back, and leaves the prefix alone.
  await el.locator(".pg-reset").click();
  await expect
    .poll(() => el.evaluate((e) => (e as HTMLElement & { value: string }).value))
    .toBe('echo "code"\n!wrong');
  await expect(content).toContainText('echo "from the prelude"');
});

test("the line that unfolds a prelude is 24 px high, and its place is free before the editor is there (D106, D227)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/chunks\/editor-[\w-]{8}\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await servePage(
    page,
    `${FULL}/prelude-place.html`,
    [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>place</title>',
      '<link rel="stylesheet" href="/element/static.css">',
      '<script type="module" src="/element/define.js"></script></head><body><main>',
      '<paidia-playground id="p" language="echo" base="/">',
      '<template data-prelude>echo "given"</template>',
      '<pre><code>echo "own"</code></pre></paidia-playground></main></body></html>',
    ].join("\n"),
  );
  await openPage(page, `${FULL}/prelude-place.html`);
  const el = page.locator("#p");
  /** Where the code's first letters are drawn; a line that is just being drawn anew has no place. */
  const top = async (line: Locator) => {
    let at = 0;
    await expect(async () => {
      at = await line.evaluate((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        return Math.round(range.getBoundingClientRect().top);
      });
      expect(at).toBeGreaterThan(0);
    }).toPass();
    return at;
  };
  const drawn = el.locator(".pg-static");
  await expect(drawn).toContainText("own");
  const before = await top(drawn.locator(".pg-line").first());
  const box = await el.locator(".pg-editor").boundingBox();
  release();
  const toggle = el.locator(".pg-prelude-toggle");
  await expect(toggle).toBeVisible();
  expect((await toggle.boundingBox())?.height).toBeGreaterThanOrEqual(24);
  expect(Math.abs((await top(el.locator(".cm-line"))) - before)).toBeLessThanOrEqual(1);
  expect(await el.locator(".pg-editor").boundingBox()).toEqual(box);
});

test("a place in the folded prelude unfolds it, and one in the setup is nowhere (D213)", async ({
  page,
}) => {
  await servePage(
    page,
    `${FULL}/prelude-places.html`,
    [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>places</title>',
      '<script type="module" src="/element/define.js"></script></head><body><main>',
      '<paidia-playground id="p" language="checker" base="/" start="focus">',
      "<template data-setup>one\nlet deep</template><template data-prelude>let given</template>",
      "<pre><code>let own\nown deep given\nTODO</code></pre></paidia-playground></main></body></html>",
    ].join("\n"),
  );
  await openPage(page, `${FULL}/prelude-places.html`);
  const el = page.locator("#p");
  const code = el.locator(".cm-content");
  await code.click();
  await expect(el.locator(".cm-lintRange-warning")).toHaveCount(1, { timeout: 15000 });
  const places = el.getByRole("option");
  const active = el.locator(".cm-line.cm-activeLine");
  const toggle = el.locator(".pg-prelude-toggle");
  /** Puts the cursor on the word `word` of the code's second line. */
  const on = async (word: number) => {
    await code.locator(".cm-line", { hasText: "own deep given" }).click();
    await page.keyboard.press("Home");
    for (let i = 0; i < word; i++) await page.keyboard.press("ControlOrMeta+ArrowRight");
    await page.keyboard.press("ArrowLeft");
    if (word === 0) await page.keyboard.press("ArrowRight");
  };

  // A list of places: the number the gutter shows, none for a line that has none, none of the setup.
  await on(0);
  await page.keyboard.press("Shift+F12");
  await expect(places).toHaveText(["1: let own", "2: own deep given"]);
  await page.keyboard.press("Escape");
  await on(2);
  await page.keyboard.press("Shift+F12");
  await expect(places).toHaveText(["2: own deep given"]);
  await page.keyboard.press("Escape");
  await on(3);
  await page.keyboard.press("Shift+F12");
  await expect(places).toHaveText(["let given", "2: own deep given"]);
  await page.keyboard.press("Enter");
  await expect(active).toHaveText("let given");
  await expect(active).toBeInViewport();
  await toggle.click();
  await expect(code).not.toContainText("let given");

  // F12: the setup's line is hidden always, so the cursor stays. The server answers in turn: once the
  // list of references is there, the definition was answered.
  await on(2);
  await page.keyboard.press("F12");
  await page.keyboard.press("Shift+F12");
  await expect(places).toHaveText(["2: own deep given"]);
  await page.keyboard.press("Escape");
  await expect(active).toHaveText("own deep given");
  // The prelude's line comes into sight.
  await on(3);
  await page.keyboard.press("F12");
  await expect(active).toHaveText("let given");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
});
