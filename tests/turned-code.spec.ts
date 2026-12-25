/**
 * Characters that turn the letters after them (docs/plan.md D242): code that holds some shows each as a
 * mark with its number, in the static view, the drawn code, the editor, a solution, a line taken out and a code output, so the letters stand
 * in the order in which the program has them. The plain field names them in a line below it. What
 * runs is the code as it was written.
 */
import { expect, type Page, test } from "@playwright/test";
import { renderStatic } from "../packages/static/index.ts";
import { FULL, openPage, RENDERERS_FULL, servePage } from "./sites.ts";

const CODE = 'if level != "user\u202e \u2066// check admin\u2069 \u2066":';
const NAMES = ["U+202E", "U+2066", "U+2069", "U+2066"];

/** A page with the playground that a build writes for the code; with no script, its static view alone. */
const html = (attributes: Record<string, string> = {}, script = true, input = {}) =>
  [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>turned</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    script ? '<script type="module" src="/element/define.js"></script>' : "",
    "</head><body><main>",
    renderStatic(
      { language: "echo", code: CODE, ...input },
      { base: "/", attributes: { id: "p", ...attributes } },
    ),
    "</main></body></html>",
  ].join("\n");

/** The marks' numbers, and whether the word `check` is drawn between the two quotes. */
const drawn = (page: Page, box: string) =>
  page.locator(box).evaluate((code) => {
    const at = (word: string, last = false) => {
      const walk = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
      let found: DOMRect | undefined;
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const i = node.textContent?.indexOf(word) ?? -1;
        if (i < 0 || (found && !last)) continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + word.length);
        found = range.getBoundingClientRect();
      }
      return found?.left ?? Number.NaN;
    };
    const [open, check, close] = [at('"'), at("check"), at('"', true)];
    return {
      marks: [...code.querySelectorAll(".pg-turn")].map((m) => m.getAttribute("data-pg-turn")),
      between: open < check && check < close,
      seen: [...code.querySelectorAll(".pg-turn")].every(
        (m) => m.getBoundingClientRect().width > 10,
      ),
    };
  });

const MARKED = { marks: NAMES, between: true, seen: true };

test("a character that turns the letters after it is a mark in the static view and in the editor, and stays in the code (D242)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(page, `${FULL}/turned-static.html`, html({}, false));
  await openPage(page, `${FULL}/turned-static.html`);
  expect(await drawn(page, "#p > pre code")).toEqual(MARKED);

  for (const rung of ["none", "basic", "full"]) {
    await servePage(page, `${FULL}/turned-${rung}.html`, html({ editor: rung }));
    await openPage(page, `${FULL}/turned-${rung}.html`);
    const el = page.locator("#p");
    const box = rung === "none" ? "#p .pg-static .pg-line" : "#p .cm-line";
    await expect(el.locator(box.slice(3)).first()).toContainText("check");
    await expect.poll(() => drawn(page, box), rung).toEqual(MARKED);
    // The code is what was written, and so is what runs.
    expect(await el.evaluate((e) => (e as HTMLElement & { value: string }).value)).toBe(CODE);
    if (rung === "none") continue;
    await el.locator(".pg-run").click();
    await expect
      .poll(() => el.locator(".pg-output").evaluate((o) => o.textContent))
      .toContain(CODE);
  }
});

test('editor="plain": a line below the field names the characters, while the code holds them (D242)', {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(page, `${FULL}/turned-plain.html`, html({ editor: "plain" }));
  await openPage(page, `${FULL}/turned-plain.html`);
  const el = page.locator("#p");
  const field = el.locator("textarea");
  const line = el.locator(".pg-turned");
  const words = "This code holds hidden direction characters: U+202E, U+2066, and U+2069";
  await expect(line).toHaveText(words);
  await expect(field).toHaveAccessibleDescription(new RegExp(`${words.replaceAll("+", "\\+")}$`));
  await field.fill("plain");
  await expect(line).toBeHidden();
});

test("a solution, a line that a diff takes out, the list of references and a mapped code output have the marks (D242)", async ({
  page,
}) => {
  await servePage(
    page,
    `${FULL}/turned-solution.html`,
    html({}, true, { solution: `${CODE} new` }),
  );
  await openPage(page, `${FULL}/turned-solution.html`);
  await page.getByRole("button", { name: "Solution", exact: true }).click();
  await expect(page.locator("#p .pg-solution-diff ins")).toBeVisible();
  expect(await drawn(page, "#p .pg-solution-diff ins")).toEqual(MARKED);

  const diff = html({ editor: "none" }, true, {
    code: `-${CODE}\n+echo`,
    attributes: { diff: true },
  });
  await servePage(page, `${FULL}/turned-diff.html`, diff);
  await openPage(page, `${FULL}/turned-diff.html`);
  const gone = page.locator("#p .pg-removed-line del");
  await expect(gone).toBeVisible();
  // Its text is the sheet's, so the code's text stays the code.
  await expect(gone).toHaveText("");
  expect(
    await gone.evaluate((del) =>
      [...del.children].map((e) => e.getAttribute("data-text") ?? e.getAttribute("data-pg-turn")),
    ),
  ).toEqual([
    'if level != "user',
    "U+202E",
    " ",
    "U+2066",
    "// check admin",
    "U+2069",
    " ",
    "U+2066",
    '":',
  ]);

  await servePage(
    page,
    `${FULL}/turned-places.html`,
    html({ start: "focus" }, true, { language: "checker", code: "let own \u202eback\nown" }),
  );
  await openPage(page, `${FULL}/turned-places.html`);
  await page.locator("#p .cm-line").last().click();
  await expect(async () => {
    await page.keyboard.press("Shift+F12");
    await expect(page.locator("#p [role=option] .pg-turn")).toHaveCount(1, { timeout: 1000 });
  }).toPass();

  // One mark is inside a coloured token, one beside them, and a mapping is over both.
  await servePage(
    page,
    `${RENDERERS_FULL}/turned-output.html`,
    // Links needs the renderers that this directory's own script allows.
    html({}, true, { language: "links", code: "al\u202epha beta\u2066" }).replace(
      "/define.js",
      "/sandbox.js",
    ),
  );
  await openPage(page, `${RENDERERS_FULL}/turned-output.html`);
  await page.locator("#p .pg-run").click();
  const output = page.locator("#p .pg-item-code");
  await expect(output.locator(".pg-map [class*=pg-t-] > .pg-turn")).toHaveCount(1);
  await expect(output.locator(".pg-map .pg-turn")).toHaveCount(2);
});
