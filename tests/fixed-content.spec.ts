/**
 * What a page's content may show beside the reader's code (docs/plan.md D197, D139): the text after
 * the code is hidden code that a run evaluates, so a template with it is read only where the text
 * stands on the page, on every rung. `fixed-content.html` has, for `full`, `plain` and `none`, a
 * playground with a template that carries no flag (`hidden-`), one with `data-shown` (`shown-`) and
 * one with two templates, the flag on the second (`two-`). The echo language prints the document it
 * ran, so the output says what ran.
 */
import { expect, type Locator, test } from "@playwright/test";
import { FULL, openPage } from "./sites.ts";

/** The text the reader sees of the code: the editor's lines, or the blocks and the field. */
const seen = (el: Locator) =>
  el.locator(".cm-content, .pg-fixed, textarea, .pg-static").allInnerTexts();

for (const rung of ["full", "plain", "none"])
  test(`${rung}: only text that stands on the page is run`, { tag: "@cross-browser" }, async ({
    page,
  }) => {
    await openPage(page, `${FULL}/fixed-content.html`);
    const run = async (id: string) => {
      const el = page.locator(`#${id}`);
      await expect(el.locator(".pg-run")).toBeVisible();
      await el.locator(".pg-run").click();
      await expect(el.locator(".pg-output")).toContainText('echo "mine"');
      return [
        (await el.locator(".pg-output").textContent()) ?? "",
        (await seen(el)).join("\n"),
      ] as const;
    };
    // No flag, no `notes`: the template is not read, so it is neither run nor shown.
    const [hiddenRan, hiddenSeen] = await run(`hidden-${rung}`);
    expect(hiddenRan).not.toContain("SECRET");
    expect(hiddenSeen).not.toContain("SECRET");
    // The flag: what runs is on the page, after the code.
    const [shownRan, shownSeen] = await run(`shown-${rung}`);
    expect(shownRan).toContain("VISIBLE");
    expect(shownSeen).toContain("VISIBLE");
    // Two templates: what runs and what is shown are the same text, whichever the element reads.
    const [twoRan, twoSeen] = await run(`two-${rung}`);
    for (const word of ["FIRST", "SECOND"])
      expect(twoRan.includes(word), word).toBe(twoSeen.includes(word));
    expect(twoRan.includes("FIRST") || twoRan.includes("SECOND")).toBe(true);
  });
