/**
 * Code before the reader's (docs/plan.md D49): a setup, never shown, and a
 * prelude, folded and shown on request, both read-only; the language
 * server and a run see them, the code a page reads does not. The echo
 * package prints its whole document back on Run, so the output shows what
 * the server saw.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { FULL, openPage } from "./sites.ts";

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
