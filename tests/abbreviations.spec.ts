/**
 * Symbols typed by name in real browsers (docs/plan.md D260): the keys, the list and the hover beside a
 * language server that completes too, and an input method. When a name is open and what takes its place is
 * tested without a browser (`packages/core/features/abbreviations.editor.test.ts`).
 */
import { devices, expect, type Page, test } from "@playwright/test";
import { playground } from "../packages/testing/index.ts";
import { FULL, openPage, servePage } from "./sites.ts";

/** A page with a playground of the `symbols` package, its editor there, and the code as it is. */
async function open(page: Page, code: string, attributes = "") {
  const url = `${FULL}/symbols-page.html`;
  await servePage(
    page,
    url,
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>Symbols</title><script type="module" src="/element/define.js"></script><main><paidia-playground language="symbols" base="/" start="edit" ${attributes}><pre><code>${code}</code></pre></paidia-playground></main></html>`,
  );
  await openPage(page, url);
  const el = page.locator("paidia-playground");
  const content = el.locator(".cm-content");
  const { ready, code: now } = playground(page);
  await ready();
  await content.click();
  await page.keyboard.press("ControlOrMeta+End");
  return {
    el,
    content,
    options: el.locator(".cm-tooltip-autocomplete li"),
    code: now,
  };
}

test("a name becomes its symbol as it is typed, from the list and by Tab, and one undo gives it back (D260)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { el, content, options, code } = await open(page, "echo ");
  await page.keyboard.type("\\alpha");
  await expect.poll(code).toBe("echo α");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(code).toBe("echo \\alpha");
  await page.keyboard.press("ControlOrMeta+Shift+Z");

  // The list has the symbols alone, though the language server completes too. It is there after a name that the
  // next one's leader ends.
  await page.keyboard.type(" \\to\\");
  await expect(options).toHaveText(["→\\to", "𝕋\\top", "→\\r", "α\\alpha Greek letter", "⦅⦆\\()"]);
  await expect(el.locator(".pg-symbol-name")).toHaveText("\\");
  await page.keyboard.type("t");
  await expect(options).toHaveText(["→\\to", "𝕋\\top"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect.poll(code).toBe("echo α →𝕋");
  await expect(options).toHaveCount(0);
  // Tab does not wait for the list, and a bracket of a name is not closed.
  await page.keyboard.type("\\t");
  await page.keyboard.press("Tab");
  await page.keyboard.type("\\()x");
  await expect.poll(code).toBe("echo α →𝕋→⦅x⦆");

  // Escape leaves the name as it is. After the leader alone nothing is chosen: Enter is a new line, until the
  // reader moves in the list.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\\to");
  await page.keyboard.press("Escape");
  await page.keyboard.type(" \\");
  await expect(options).toHaveCount(5);
  const chosen = el.locator(".cm-tooltip-autocomplete li[aria-selected]");
  await expect(chosen).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(code).toBe("echo α →𝕋→⦅x⦆\\to \\\n");
  await page.keyboard.type("\\");
  await expect(options).toHaveCount(5);
  await page.keyboard.press("ArrowDown");
  await expect(chosen).toHaveText("→\\to");
  await page.keyboard.press("Enter");
  await expect.poll(code).toBe("echo α →𝕋→⦅x⦆\\to \\\n→");
  // By what it is called, once the reader asks.
  await page.keyboard.type(" gre");
  await page.keyboard.press("Control+Space");
  await expect(options.first()).toHaveText("α\\alpha Greek letter");
  await options.first().click();
  await expect.poll(code).toBe("echo α →𝕋→⦅x⦆\\to \\\n→ α");
  await expect(content).toBeFocused();
});

test("a symbol says how it is typed, under the pointer and to a screen reader (D260)", async ({
  page,
}) => {
  const { el, content } = await open(page, "echo →");
  const last = await content.locator(".cm-line").evaluate((line) => {
    const range = document.createRange();
    range.selectNodeContents(line);
    const { left, right, top, height } = range.getBoundingClientRect();
    return { x: right - (right - left) / 12, y: top + height / 2 };
  });
  await page.mouse.move(last.x, last.y);
  await expect(el.locator(".cm-tooltip-hover")).toHaveText("→ \\to \\r");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ControlOrMeta+i");
  await expect(el.locator(".cm-announced")).toContainText("→ \\to \\r");
});

test("the list goes with `disable`, the names stay, and a table that does not come leaves the editor", async ({
  page,
}) => {
  const { code, options } = await open(page, "echo ", 'disable="completion"');
  await page.keyboard.type("\\top ");
  await expect.poll(code).toBe("echo 𝕋 ");
  await expect(options).toHaveCount(0);

  await page.route("**/symbols.json*", (route) => route.abort());
  const without = await open(page, "echo ");
  await page.keyboard.type("\\top ");
  await expect.poll(without.code).toBe("echo \\top ");
});

test.describe("on a phone", () => {
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  test.use(phone);
  // CodeMirror writes through `EditContext` there, which has composition events of its own.
  test("an input method composes the name to its end first", async ({ page }) => {
    const { code } = await open(page, "echo ");
    expect(
      await page.locator(".cm-content").evaluate((e) => "editContext" in e && !!e.editContext),
    ).toBe(true);
    await page.keyboard.type("\\");
    const cdp = await page.context().newCDPSession(page);
    for (const text of ["a", "alp", "alpha"]) {
      const at = text.length;
      await cdp.send("Input.imeSetComposition", { text, selectionStart: at, selectionEnd: at });
    }
    await expect.poll(code).toBe("echo \\alpha");
    await cdp.send("Input.insertText", { text: "alpha" });
    await expect.poll(code).toBe("echo α");
  });
});
