/**
 * Marks, bands, a diff fence and compare (docs/plan.md D90), on the renderers site's `marks.html`:
 * the page's marks in the static view and in the editor alike, a `diff` fence that runs its after
 * text, bands that link a line of the code and a part of an output, a compare of two runs, and the
 * code's box that never moves.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { RENDERERS_FULL } from "./sites.ts";

test.use({ actionTimeout: 15_000 });

test.describe("with scripts off", () => {
  test.use({ javaScriptEnabled: false });

  test("a marked line is drawn in the static view", { tag: "@cross-browser" }, async ({ page }) => {
    await page.goto(`${RENDERERS_FULL}/marks.html`);
    const background = await page
      .locator("#mk .pg-line-ins")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(background).not.toBe("rgba(0, 0, 0, 0)");
    // A bar in the full green and a sign that is no part of the text tell it (WCAG 1.4.1).
    expect(
      await page.locator("#mk .pg-line-ins").evaluate((el) => {
        const { borderInlineStart } = getComputedStyle(el);
        return [borderInlineStart, getComputedStyle(el, "::before").content, el.textContent];
      }),
    ).toEqual(["3px solid rgb(35, 114, 59)", '"+"', "gamma"]);
  });
});

test("marks, a diff fence, bands and compare", { tag: "@cross-browser" }, async ({ page }) => {
  await page.addInitScript(() => {
    // The code's box, in every frame: the static block first, then the editor that replaces it.
    const boxes: Record<string, string[]> = { mk: [], df: [] };
    (window as unknown as { boxes: typeof boxes }).boxes = boxes;
    const tick = () => {
      for (const id of Object.keys(boxes)) {
        const host = document.getElementById(id);
        const code = host?.querySelector("pre.pg-static, .cm-editor");
        if (!host || !code) continue;
        const rect = code.getBoundingClientRect();
        if (rect.height === 0) continue;
        const box = `${Math.round(rect.top - host.getBoundingClientRect().top)},${Math.round(rect.height)}`;
        const seen = boxes[id] as string[];
        if (seen[seen.length - 1] !== box) seen.push(box);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.goto(`${RENDERERS_FULL}/marks.html`);
  const mk = page.locator("#mk");
  const df = page.locator("#df");

  await test.step("the editor draws the marks, and the code's box does not move", async () => {
    await expect(mk.locator(".cm-content")).toBeVisible();
    await expect(mk.locator(".cm-line.pg-line-ins")).toContainText("gamma");
    await expect(mk.locator(".cm-line.pg-line-mark")).toContainText("alpha");
    await expect(mk.locator(".pg-word-mark")).toHaveText("beta");
    // The mark of the line that has the cursor, not the current line's tint.
    const ground = (selector: string) =>
      mk.locator(selector).evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(await ground(".cm-activeLine.pg-line-mark")).toBe(await ground(".pg-word-mark"));
    // A bar and a line tell the marks without a colour (WCAG 1.4.1).
    for (const mark of ["mark", "ins"])
      expect(
        await mk
          .locator(`.cm-line.pg-line-${mark}`)
          .evaluate((e) => getComputedStyle(e, "::before").borderInlineStartStyle),
      ).toBe("solid");
    await expect(mk.locator(".pg-word-mark")).toHaveCSS("border-block-end-style", "solid");
    // The signs are as dark as the line numbers, whose colour the token test holds (WCAG 1.4.3).
    const colour = (selector: string, hasText: string | RegExp) =>
      mk
        .locator(selector, { hasText })
        .first()
        .evaluate((e) => getComputedStyle(e).color);
    expect(await colour(".pg-marks-cell", "+")).toBe(
      await colour(".cm-lineNumbers .cm-gutterElement:not(.cm-activeLineGutter)", /^2$/),
    );
    // In sight, not only in the page: the column has no width and must not cut what is in it.
    await expect(mk.locator(".pg-marks-cell:visible", { hasText: "+" })).toBeInViewport();
    await expect(df.locator(".cm-content")).toBeVisible();
    const boxes = await page.evaluate(
      () => (window as unknown as { boxes: Record<string, string[]> }).boxes,
    );
    for (const [id, seen] of Object.entries(boxes)) {
      const heights = seen.map((box) => Number(box.split(",")[1]));
      expect(Math.max(...heights) - Math.min(...heights), `${id}: ${seen}`).toBeLessThan(2);
    }
  });

  await test.step("a diff fence shows deleted lines and runs the after text", async () => {
    await expect(df.locator(".cm-line")).toContainText(["alpha", "BETAX", "gamma"]);
    await expect(df.locator(".cm-line.pg-line-ins")).toContainText("BETAX");
    await expect(df.locator(".pg-removed")).toContainText("beta");
    await df.locator(".pg-run").click();
    await expect(df.locator(".pg-item-code")).toHaveText(/ALPHA\s+BETAX\s+GAMMA/);
  });

  await test.step("bands link a line of the code and a part of an output", async () => {
    await mk.locator(".pg-run").click();
    const part = mk.locator(".pg-item-code .pg-map[data-pg-band]").first();
    await expect(part).toContainText("ALPHA");
    const n = await part.getAttribute("data-pg-band");
    await expect(mk.locator(`.cm-content .pg-band-${n}`).first()).toHaveText("alpha");
    const number = mk.locator(`.pg-marks-band.pg-band-${n}:visible`);
    await expect(number).toHaveText(String(n));
    await expect(number).toBeInViewport();
  });

  await test.step("compare shows what a second run changed", async () => {
    const cmp = page.locator("#cmp");
    await expect(cmp).toContainText(/Nothing to compare/);
    await mk.getByRole("button", { name: /pin/i }).click();
    await mk.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("x");
    await mk.locator(".pg-run").click();
    await expect(cmp.locator(".pg-diff-ins").first()).toContainText("GAMMAX");
    await expect(cmp.locator(".pg-diff-del").first()).toContainText("GAMMA");
    // A bar tells them without a colour, as in the code (WCAG 1.4.1).
    for (const side of ["ins", "del"])
      expect(
        await cmp
          .locator(`.pg-diff-${side}`)
          .first()
          .evaluate((e) => getComputedStyle(e, "::before").borderInlineStartStyle),
      ).toBe("solid");
  });

  // WCAG 2.2 A and AA (axe-core, a test tool): the marked editor with its band numbers, the
  // diff fence's deleted lines and the compare pane have no violation.
  await test.step("axe finds no violation in the new views", async () => {
    const { violations } = await new AxeBuilder({ page })
      .include("#mk")
      .include("#df")
      .include("#cmp")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      violations.map(
        (v) =>
          `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ""}`).join(" | ")}`,
      ),
    ).toEqual([]);
  });
});
