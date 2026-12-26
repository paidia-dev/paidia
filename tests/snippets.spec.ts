/**
 * Going on in what a completion put in (docs/plan.md D207): the places of a language server's snippet, by
 * the keys, in the list and to a screen reader. The test language `checker` completes `print`, a call with
 * two arguments that brings an import, `class`, an attribute, `tag`, a name that comes twice, and
 * `mode`, a choice.
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, openPage, servePage } from "./sites.ts";

/** The playground `#p`, its server started: `code` is the reader's, after the page's `prelude`. */
async function started(page: Page, code: string, prelude?: string) {
  await servePage(
    page,
    `${FULL}/snippets.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>snippets</title>',
      '<link rel="stylesheet" href="/element/static.css">',
      '<script type="module" src="/element/define.js"></script></head><body><main>',
      `<paidia-playground id="p" language="checker" base="/" scope="p" start="focus"${prelude ? ` prelude="${prelude}"` : ""}><pre><code>${code}</code></pre></paidia-playground>`,
      '<button type="button">after</button></main></body></html>',
    ].join("\n"),
  );
  await openPage(page, `${FULL}/snippets.html`);
  const p = page.locator("#p");
  await p.locator(".cm-content").click();
  // The server's underline under TODO: its part of the editor is there.
  await expect(p.locator(".cm-lintRange").first()).toBeVisible({ timeout: 15000 });
  await page.keyboard.press("ControlOrMeta+End");
  return {
    p,
    value: () => page.evaluate(() => (document.getElementById("p") as { value?: string }).value),
    /** Types `word` and takes the item that the list then shows. */
    complete: async (word: string) => {
      await page.keyboard.type(word);
      await expect(p.locator(".cm-tooltip-autocomplete li")).toHaveCount(1);
      await page.waitForTimeout(200); // the list ignores Enter for a moment after it opens
      await page.keyboard.press("Enter");
    },
  };
}

test("Tab goes through a call that a completion wrote, and Escape, then Tab, leaves the editor (D207)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { p, value, complete } = await started(page, "TODO");
  const signature = p.locator(".cm-lsp-signature-tooltip");
  const said = p.locator(".cm-announced");

  await test.step("the first argument is selected, the import is in, the signature open", async () => {
    await page.keyboard.press("Enter");
    await complete("pri");
    await expect.poll(value).toBe("use std\nTODO\nprint(text, )");
    await expect(said).toHaveText("1/3 text");
    await expect(p.locator(".pg-goes-on")).toHaveText("text");
    await expect(signature.locator(".cm-lsp-active-parameter")).toHaveText("one");
    await expect(signature).toContainText("1/2");
  });

  await test.step("Tab goes on, Shift+Tab back, and the signature follows", async () => {
    await page.keyboard.type("a");
    await page.keyboard.press("Tab");
    await expect(said).toHaveText("2/3");
    await expect(signature.locator(".cm-lsp-active-parameter")).toHaveText("two");
    await page.keyboard.type("b");
    await page.keyboard.press("Shift+Tab");
    await expect(said).toHaveText("1/3 a");
    await page.keyboard.type("c");
    await expect.poll(value).toBe("use std\nTODO\nprint(c, b)");
  });

  await test.step("behind the call Tab indents again", async () => {
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(signature).toHaveCount(0);
    await expect(p.locator(".pg-goes-on, .pg-goes-on-empty")).toHaveCount(0);
    await page.keyboard.type(";");
    await page.keyboard.press("Tab");
    await expect.poll(value).toBe("use std\nTODO\n  print(c, b);");
  });

  await test.step("the bracket that came with the call is typed over, once", async () => {
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("TODO ");
    await complete("pri");
    await page.keyboard.type("a");
    await page.keyboard.press("Tab");
    await page.keyboard.type("b)");
    await expect.poll(value).toBe("use std\nTODO print(a, b)");
    await page.keyboard.type(")");
    await expect.poll(value).toBe("use std\nTODO print(a, b))");
  });

  await test.step("one undo takes the item and its import back", async () => {
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("TODO ");
    await complete("pri");
    await expect.poll(value).toBe("use std\nTODO print(text, )");
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(value).toBe("TODO pri");
    await expect(p.locator(".pg-goes-on")).toHaveCount(0);
  });

  await test.step("Escape ends the places, and Tab leaves", async () => {
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("TODO ");
    await complete("cla");
    await expect.poll(value).toBe('TODO class=""');
    await page.keyboard.type("x");
    await page.keyboard.press("Escape");
    await expect(p.locator(".pg-goes-on, .pg-goes-on-empty")).toHaveCount(0);
    await page.keyboard.press("Tab");
    await expect(p.locator(".cm-content")).not.toBeFocused();
    expect(await value()).toBe('TODO class="x"');
    // Nor is Escape lost on a list that has nothing to show for the word before it.
    await p.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(" word");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    await expect(p.locator(".cm-content")).not.toBeFocused();
    expect(await value()).toBe('TODO class="x" word');
  });
});

test("a name that comes twice is typed once, and a choice opens its list, after a prelude (D207)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { p, value, complete } = await started(page, "  TODO ", "let foo = 1");

  await complete("tag");
  // The further lines are indented as the line, a tab as the language's step.
  await expect.poll(value).toBe("  TODO <>\n    \n  </>");
  await page.keyboard.type("ab");
  await page.keyboard.press("Backspace");
  await expect.poll(value).toBe("  TODO <a>\n    \n  </a>");
  await page.keyboard.press("Tab");
  await complete("mod");
  await expect.poll(value).toBe("  TODO <a>\n    mode fast;\n  </a>");
  const options = p.locator(".cm-tooltip-autocomplete li");
  await expect(options).toHaveText(["fast", "slow"]);
  await page.waitForTimeout(200); // the list ignores the keys for a moment after it opens
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect.poll(value).toBe("  TODO <a>\n    mode slow;\n  </a>");
  await expect(options).toHaveCount(0);
  await page.keyboard.press("Tab");
  await page.keyboard.type(" ");
  await expect.poll(value).toBe("  TODO <a>\n    mode slow; \n  </a>");
});
