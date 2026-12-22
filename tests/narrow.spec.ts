/**
 * The playground on a phone's width (320 CSS px, the narrowest common
 * viewport), on a page with a viewport meta: nothing pushes the page
 * sideways, long code scrolls inside the editor, the default toolbar keeps one row (down to 240 px) and
 * the toolbar otherwise and the tabs wrap instead of squeezing their labels, every control is at least 24 px
 * square (WCAG 2.2, 2.5.8) and 44 px tall with a coarse pointer, and code
 * is 16 px there (smaller text makes iOS zoom in on focus).
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL, hasPackage, openPage, SITE } from "./sites.ts";

const NO_LAMBDA =
  "the λ-calculus template package is not in the e2e directory (PLAYGROUND_PACKAGES)";
test.use({ viewport: { width: 320, height: 640 } });

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/**
 * Lines a button's label takes: the distinct tops of its text. A button's label and size are
 * separate boxes (D106) whose tops may differ by a fraction of a pixel.
 */
const lines = (control: Locator) =>
  control.evaluate((e) => {
    const tops: number[] = [];
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      if (!(node.textContent ?? "").trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) tops.push(r.top);
    }
    tops.sort((x, y) => x - y);
    return tops.filter((top, i) => i === 0 || top - (tops[i - 1] as number) > 4).length;
  });

test("fits a 320 px screen before and after a run, with every output open", {
  tag: "@cross-browser",
}, async ({ page }) => {
  test.skip(!hasPackage("lambda-template"), NO_LAMBDA);
  await page.goto(`${FULL}/narrow.html`);
  const echo = page.locator("#echo");
  const lambda = page.locator("#lambda");
  await expect(lambda.locator(".pg-run")).toBeVisible();
  expect(await overflow(page)).toBe(0);
  for (const run of await page.locator(".pg-run").all()) expect(await lines(run)).toBe(1);

  // A line far wider than the screen scrolls inside the editor.
  await echo.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(` ${"wide ".repeat(40)}`);
  expect(await overflow(page)).toBe(0);

  await lambda.locator(".pg-run").click();
  await expect(lambda.locator(".pg-output")).toContainText("λ");
  for (const tab of await lambda.locator(".pg-tab").all()) {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await page.waitForTimeout(300);
    expect(await overflow(page), (await tab.textContent()) ?? "").toBe(0);
    expect(await lines(tab)).toBe(1);
  }
  // The graph's labels are at least three quarters of their size: it scrolls if it must.
  const graph = lambda.locator("svg.pg-item-graph");
  const scale = await graph.evaluate(
    (svg) => svg.getBoundingClientRect().width / (svg as SVGSVGElement).viewBox.baseVal.width,
  );
  expect(scale).toBeGreaterThanOrEqual(0.75);

  for (const control of await page.locator("button").all()) {
    if (!(await control.isVisible())) continue;
    const box = await control.boundingBox();
    const name = (await control.textContent()) ?? "";
    expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(24);
    expect(box?.width ?? 0, name).toBeGreaterThanOrEqual(24);
  }
});

test("the toolbar keeps its one row down to 240 px", { tag: "@cross-browser" }, async ({
  page,
}) => {
  test.skip(!hasPackage("lambda-template"), NO_LAMBDA);
  const toolbar = (id: string) =>
    page
      .locator(`#${id}`)
      .evaluate(
        (e) => e.shadowRoot?.querySelector(".pg-toolbar")?.getBoundingClientRect().height ?? 0,
      );
  await page.setViewportSize({ width: 800, height: 640 });
  await page.goto(`${FULL}/narrow.html`);
  await expect(page.locator("#lambda .pg-run")).toBeVisible();
  const row = await toolbar("echo");
  for (const width of [320, 280, 240]) {
    await page.setViewportSize({ width, height: 640 });
    for (const id of ["echo", "lambda", "checker"])
      expect(await toolbar(id), `${id} at ${width}`).toBe(row);
    expect(await overflow(page)).toBe(0);
    for (const run of await page.locator(".pg-run").all()) expect(await lines(run)).toBe(1);
  }
  // Undo reset has Reset's box, in a row that has little room for it and in one that wraps (D171).
  const checker = page.locator("#checker");
  const button = checker.locator('[part~="reset"]');
  /** The button's box in its playground: the ones above change with the language too. */
  const box = async () => {
    const [b, host] = [await button.boundingBox(), await checker.boundingBox()];
    return b && host && { ...b, x: b.x - host.x, y: b.y - host.y, row: await toolbar("checker") };
  };
  for (const [lang, name, own] of [
    ["en", "Undo reset"],
    ["de", "Zurücksetzen rückgängig machen"],
    // A site's own label, and both controls named: one button.
    ["de", "Zurücksetzen rückgängig machen", "Neu"],
  ] as const) {
    await page.evaluate((tag) => document.documentElement.setAttribute("lang", tag), lang);
    if (own)
      await checker.evaluate((el, text) => {
        el.setAttribute("toolbar", "run stop reset undo-reset");
        const label = Object.assign(document.createElement("span"), { slot: "reset-label" });
        label.textContent = text;
        el.append(label);
      }, own);
    await checker.locator(".cm-content").click();
    await page.keyboard.type("x");
    await expect(button).not.toHaveAccessibleName(name);
    const before = await box();
    await button.click();
    await expect(button).toHaveAccessibleName(name);
    await expect(checker.locator('[part~="undo-reset"]')).toHaveCount(1);
    expect(await box(), lang).toEqual(before);
    expect(await overflow(page)).toBe(0);
  }
});

test.describe("with a coarse pointer", () => {
  test.use({ hasTouch: true });
  test("the second of two quick taps on Reset does nothing (D171)", {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    test.skip(browserName === "firefox", "Playwright's Firefox does not emulate touch");
    await openPage(page, `${FULL}/narrow.html`);
    const echo = page.locator("#echo");
    const reset = echo.locator(".pg-reset");
    await echo.locator(".cm-content").click();
    await page.keyboard.type("mine ");
    const at = (await reset.boundingBox()) as NonNullable<
      Awaited<ReturnType<typeof reset.boundingBox>>
    >;
    const tap = () => page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
    await tap();
    await tap();
    await expect(reset).toHaveAccessibleName("Undo reset");
    await expect(echo.locator(".cm-content")).not.toContainText("mine");
    await page.waitForTimeout(600);
    await tap();
    await expect(echo.locator(".cm-content")).toContainText("mine");
  });
  test("controls are 44 px tall and code is 16 px", { tag: "@cross-browser" }, async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "Playwright's Firefox does not emulate touch");
    test.skip(!hasPackage("lambda-template"), NO_LAMBDA);
    await page.goto(`${FULL}/narrow.html`);
    await expect(page.locator("#echo .pg-run")).toBeVisible();
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
    for (const control of await page.locator("button").all())
      expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    const size = await page
      .locator("#echo .cm-content")
      .evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  });
});

/**
 * A page's reset sets `pre { white-space: pre; overflow: visible }` outside any layer,
 * which beats the default look's layer (D76). The static code (the copy a build writes
 * beside the element, and the Solid wrapper's before the editor loads) still scrolls inside its own box (`@paidia/core/static.css`).
 */
test.describe("on a page with a reset", () => {
  for (const scripts of [true, false]) {
    test.describe(scripts ? "with scripts" : "without scripts", () => {
      test.use({ javaScriptEnabled: scripts });

      test("the element's static code does not push the page sideways", {
        tag: "@cross-browser",
      }, async ({ page }) => {
        await page.goto(`${FULL}/reset.html`);
        const code = page.locator("paidia-playground pre.pg-static");
        if (scripts) await expect(page.locator("#echo .pg-run")).toBeVisible();
        else {
          await expect(code).toBeVisible();
          // The reset is in force; the code scrolls in its own box.
          expect(
            await code.evaluate((e) => getComputedStyle(e.firstElementChild ?? e).whiteSpace),
          ).toBe("pre");
          expect(await code.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
        }
        expect(await overflow(page)).toBe(0);
      });

      test("the Solid wrapper's static code does not push the page sideways", {
        tag: "@cross-browser",
      }, async ({ page }) => {
        test.skip(!process.env["E2E_CONSUMER"], "no consuming site (E2E_CONSUMER)");
        await page.goto(`${SITE}/reset/`);
        if (scripts) await expect(page.locator(".pg-run")).toBeVisible();
        else await expect(page.locator("paidia-playground pre")).toBeVisible();
        expect(await overflow(page)).toBe(0);
        if (scripts) {
          await page.locator(".cm-content").click();
          expect(await overflow(page)).toBe(0);
        }
      });
    });
  }
});
