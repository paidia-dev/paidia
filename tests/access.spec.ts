/**
 * The keyboard and screen readers, a language server started by the reader's
 * first edit, and edits kept in localStorage (docs/plan.md D61): Escape, then
 * Tab, leaves the editor, which says so; Ctrl/⌘+I says the hover at the
 * cursor; the toolbar's status line says what happens; the server's inlay
 * hints show after their lines.
 */
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

test("Escape, then Tab, leaves the editor, and the editor says so", async ({ page }) => {
  await page.goto(`${FULL}/access.html`);
  const keys = page.locator("#keys");
  const content = keys.locator(".cm-content");
  await expect(content).toContainText("keys");
  const described = await content.getAttribute("aria-describedby");
  expect(described).toBeTruthy();
  await expect(keys.locator(`[id="${described}"]`)).toHaveText(
    /Escape, then Tab, leaves the editor/,
  );

  await content.click();
  // Tab alone indents: focus stays.
  await page.keyboard.press("Tab");
  await expect(content).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(content).not.toBeFocused();
  // Shift+Tab after Escape goes back the other way, out of the editor too.
  await content.click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+Tab");
  await expect(content).not.toBeFocused();
});

// Once on the library client, once on the model's session (docs/plan.md D85).
for (const lsp of ["client", "session"] as const)
  test(`${lsp}: the first edit starts the server: hints, Ctrl/⌘+I, the status line, kept edits`, async ({
    page,
  }) => {
    await page.goto(`${FULL}/${lsp === "session" ? "access-session" : "access"}.html`);
    const keys = page.locator("#keys");
    const content = keys.locator(".cm-content");
    await expect(keys.locator(".pg-run")).toHaveText(/^Run \(Echo/);
    expect(await page.locator("iframe").count()).toBe(0);

    // An edit, not Run, starts the engine (start="edit").
    await content.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" more");
    await expect(keys.locator(".pg-run")).toHaveText("Run");
    // The server's inlay hint: the line's length after it.
    await expect(keys.locator(".pg-inlay-hint").first()).toHaveText(/: \d+/);

    // Ctrl/⌘+I says the hover at the cursor to a screen reader.
    await page.keyboard.press("ControlOrMeta+i");
    await expect(keys.locator("div.pg-sr[aria-live]")).toHaveText(/echo: \d+ characters/);

    // The toolbar's status line says how the run ended.
    await keys.locator(".pg-run").click();
    await expect(keys.locator(".pg-output")).toContainText("more");
    await expect(keys.locator(".pg-sr[role=status]")).toHaveText("Finished.");

    // The edits were kept in localStorage, under the page's path and the element's id.
    await expect
      .poll(() =>
        page.evaluate(() =>
          Object.keys(localStorage).find((k) => k.startsWith("paidia:") && k.endsWith("#keys")),
        ),
      )
      .toBeTruthy();
  });
