/**
 * Cells that build on earlier cells (docs/plan.md D92): `depends-on` names
 * playgrounds of the same root whose documents come before a cell's own. The echo
 * package prints its whole document back on Run, so the output shows what the
 * server saw; tests/prepare.ts builds cells.html, with `built` computed at build time.
 */
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

const codeOf = (el: import("@playwright/test").Locator) =>
  el.evaluate((e) => (e as HTMLElement & { code: string }).code);

test("a cell runs after its dependencies' documents, each once, and shows them folded", async ({
  page,
}) => {
  await page.goto(`${FULL}/cells.html`);
  const third = page.locator("#third");
  const content = third.locator(".cm-content");

  // One toggle folds the dependencies' lines (3) and the prelude (1); the reader's code is the one line.
  const toggle = third.locator(".pg-prelude-toggle");
  await expect(toggle).toHaveText("▸ Prelude (4 lines)");
  await expect(content.locator(".cm-line")).toHaveCount(1);
  expect(await codeOf(third)).toBe('echo "third"');
  // The line above the editor links to what it builds on.
  await expect(third.locator(".pg-uses")).toHaveText("Uses: Second cell, First cell");

  await third.locator(".pg-run").click();
  await expect(third.locator(".pg-output")).toContainText(
    'echo "setup of first"\necho "first"\necho "second"\necho "prelude of third"\necho "third"',
  );

  // Unfolded: the dependencies' text and the prelude, read-only; the first cell's setup is part of it.
  await toggle.click();
  await expect(content.locator(".pg-prelude-line")).toHaveCount(4);
  await expect(content).toContainText('echo "first"');
  await expect(content).toContainText('echo "second"');
  // Select all selects the reader's code: typing replaces only that.
  await content.locator(".cm-line").last().click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("echo new");
  await expect(content).toContainText('echo "second"');
  expect(await codeOf(third)).toBe("echo new");

  // The link goes to the cell.
  await third
    .locator(".pg-uses-link", { hasText: "first" })
    .evaluate((link) => (link as HTMLElement).click());
  await expect(page.locator("#first")).toBeInViewport();
});

test("a change in a dependency marks the outputs stale, and runs nothing by itself", async ({
  page,
}) => {
  await page.goto(`${FULL}/cells.html`);
  const second = page.locator("#second");
  await second.locator(".pg-run").click();
  await expect(second.locator(".pg-output")).toContainText('echo "first"\necho "second"');
  await expect(second.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  expect(await second.evaluate((e) => e.matches(":state(stale)"))).toBe(false);

  const first = page.locator("#first");
  await first.evaluate((e) => {
    (e as HTMLElement & { code: string }).code = 'echo "changed"';
  });
  await expect.poll(() => second.evaluate((e) => e.matches(":state(stale)"))).toBe(true);
  // The old output is still there until the reader runs it again, and then holds the new text.
  await expect(second.locator(".pg-output")).toContainText('echo "first"');
  await second.locator(".pg-run").click();
  await expect(second.locator(".pg-output")).toContainText('echo "changed"\necho "second"');
  await expect.poll(() => second.evaluate((e) => e.matches(":state(stale)"))).toBe(false);
  // The dependency itself never ran.
  expect(await first.evaluate((e) => e.matches(":state(running)"))).toBe(false);
});

test("a cycle and an id with no cell fail a run with their error", async ({ page }) => {
  await page.goto(`${FULL}/cells.html`);
  const loop = page.locator("#loop-a");
  await expect(loop.locator("p[role=alert]")).toContainText("cells depend on each other");
  const lost = page.locator("#lost");
  await expect(lost.locator("p[role=alert]")).toContainText('depends on "nowhere"');
  const error = await lost.evaluate(async (e) => {
    try {
      await (e as HTMLElement & { run(): Promise<unknown> }).run();
      return "";
    } catch (cause) {
      return (cause as { code?: string }).code ?? String(cause);
    }
  });
  expect(error).toBe("dependency-missing");

  // The cell arrives later: the error goes.
  await page.evaluate(() => {
    const cell = document.createElement("paidia-playground");
    cell.id = "nowhere";
    cell.setAttribute("language", "echo");
    cell.setAttribute("base", "/");
    cell.textContent = 'echo "now here"';
    document.querySelector("main")?.append(cell);
  });
  await expect(lost.locator("p[role=alert]")).toHaveCount(0);
  await lost.locator(".pg-run").click();
  await expect(lost.locator(".pg-output")).toContainText('echo "now here"\necho "lost"');
});

test("outputs computed at build time follow the cells it builds on", async ({ page }) => {
  await page.goto(`${FULL}/cells.html`);
  const built = page.locator("#built");
  await expect(built.locator(".pg-output")).toContainText(
    'echo "setup of first"\necho "first"\necho "second"\necho "built"',
  );
});
