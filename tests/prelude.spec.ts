/**
 * Code before the reader's (docs/plan.md D49, D242): a setup and a prelude,
 * folded and shown on request, both read-only; the line that shows them says
 * when a setup is in it, on every rung; the language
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
  await expect(toggle).toHaveText("▸ Hidden code runs first (3 lines)");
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

  // Unfolded on request: the setup's line, then the prelude's.
  await toggle.click();
  await expect(toggle).toHaveText("▾ Hidden code runs first (3 lines)");
  await expect(content.locator(".pg-prelude-line")).toHaveText([
    'echo "from the setup"',
    'echo "from the prelude"',
    "!prelude",
  ]);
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

test("a place in the folded code unfolds it, in the setup as in the prelude (D213, D242)", async ({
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

  // A list of places: the number the gutter shows, none for a line that has none.
  await on(0);
  await page.keyboard.press("Shift+F12");
  await expect(places).toHaveText(["1: let own", "2: own deep given"]);
  await page.keyboard.press("Escape");
  await on(2);
  await page.keyboard.press("Shift+F12");
  await expect(places).toHaveText(["let deep", "2: own deep given"]);
  await page.keyboard.press("Escape");
  await on(3);
  await page.keyboard.press("Shift+F12");
  await expect(places).toHaveText(["let given", "2: own deep given"]);
  await page.keyboard.press("Enter");
  await expect(active).toHaveText("let given");
  await expect(active).toBeInViewport();
  await toggle.click();
  await expect(code).not.toContainText("let given");

  // F12: the setup's line comes into sight, and the prelude's.
  await on(2);
  await page.keyboard.press("F12");
  await expect(active).toHaveText("let deep");
  await toggle.click();
  await on(3);
  await page.keyboard.press("F12");
  await expect(active).toHaveText("let given");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
});

for (const [rung, shown] of [
  ["basic", true],
  ["plain", false],
  ["none", false],
] as const)
  test(`editor="${rung}": a line above the code says that hidden code runs first and shows it, in a place free from the start (D242)`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const html = (script: boolean) =>
      [
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>setup</title>',
        '<link rel="stylesheet" href="/element/static.css">',
        script ? '<script type="module" src="/element/define.js"></script>' : "",
        `</head><body><main><paidia-playground id="p" language="echo" base="/" editor="${rung}">`,
        '<template data-setup>echo "first"</template>',
        `<template data-prelude${shown ? " data-shown" : ""}>echo "given"</template>`,
        shown
          ? '<pre class="pg-static pg-fixed" data-part="prelude"><code>echo "given"\n</code></pre>'
          : "",
        '<pre class="pg-static"><code>echo "own"\n</code></pre></paidia-playground></main></body></html>',
      ].join("\n");
    const el = page.locator("#p");
    const word = shown ? "given" : "own";
    /** Where the letters of the first line are, in a field from its box: its text has no place. */
    const top = async (line: Locator) => {
      let at = 0;
      await expect(async () => {
        at = await line.evaluate((e) => {
          if (e instanceof HTMLTextAreaElement)
            return (
              e.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(e).paddingTop)
            );
          const range = document.createRange();
          range.selectNodeContents(e);
          const box = range.getBoundingClientRect();
          // The line's box: half of what its height has over the letters' is above them.
          const { lineHeight } = getComputedStyle(e);
          return box.top - (Number.parseFloat(lineHeight) - box.height) / 2;
        });
        expect(at).toBeGreaterThan(0);
      }).toPass();
      return at;
    };
    await servePage(page, `${FULL}/setup-static.html`, html(false));
    await openPage(page, `${FULL}/setup-static.html`);
    const before = await top(el.locator("pre code", { hasText: word }));

    await servePage(page, `${FULL}/setup.html`, html(true));
    await openPage(page, `${FULL}/setup.html`);
    const toggle = el.locator(".pg-prelude-toggle");
    await expect(toggle).toHaveText(`▸ Hidden code runs first (${shown ? "1 line" : "2 lines"})`);
    const line = {
      basic: el.locator(".cm-line", { hasText: word }),
      plain: el.locator("textarea"),
      none: el.locator(".pg-line", { hasText: word }),
    }[rung];
    await expect(line).toBeVisible();
    expect(Math.abs((await top(line)) - before)).toBeLessThanOrEqual(1);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(el.getByText('echo "first"').first()).toBeVisible();
    // It is no part of the reader's code.
    expect(await el.evaluate((e) => (e as HTMLElement & { value: string }).value)).toBe(
      'echo "own"',
    );
  });

for (const [attributes, line] of [
  ['editor="plain"', false],
  ['editor="none"', false],
  ['editor="plain" chrome="none"', false],
  ["", true],
] as const)
  test(`a cell that builds on another, ${attributes || "in CodeMirror"}: ${line ? "a line shows that code" : "no line, and no place for one"} (D92, D242)`, async ({
    page,
  }) => {
    const html = (script: boolean) =>
      [
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>cells</title>',
        '<link rel="stylesheet" href="/element/static.css">',
        script ? '<script type="module" src="/element/define.js"></script>' : "",
        '</head><body><main><paidia-playground id="p" language="echo" base="/" depends-on="a"',
        ` ${attributes}><pre class="pg-static"><code>echo "own"\n</code></pre></paidia-playground>`,
        '<paidia-playground id="a" language="echo" base="/"><pre><code>echo "a"</code></pre>',
        "</paidia-playground></main></body></html>",
      ].join("\n");
    const el = page.locator("#p");
    const height = async () => (await el.boundingBox())?.height ?? 0;
    await servePage(page, `${FULL}/cells-static.html`, html(false));
    await openPage(page, `${FULL}/cells-static.html`);
    const before = await height();
    await servePage(page, `${FULL}/cells-drawn.html`, html(true));
    await openPage(page, `${FULL}/cells-drawn.html`);
    await expect(
      el.locator(".pg-editor").locator("textarea, .pg-line, .cm-line").first(),
    ).toBeVisible();
    await expect(el.locator(".pg-prelude-toggle")).toHaveCount(line ? 1 : 0);
    expect(Math.abs((await height()) - before)).toBeLessThanOrEqual(1);
  });
