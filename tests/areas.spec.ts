/**
 * The areas of a picture (docs/plan.md D268): each lies over its part of the picture at any size, also one that a
 * site's sheet gives it, and none over the page beside the item; the smaller is on top; the pointer, the keyboard and a press on one work as on a part of any item, and the cursor in the code
 * marks it. The `links` test package makes two pictures of a document that begins with `areas`.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL, openPage, serveFile, servePage } from "./sites.ts";

test.use({ actionTimeout: 15_000 });

async function run(page: Page, attributes = "", css = ""): Promise<Locator> {
  await serveFile(page, `${FULL}/areas.css`, "text/css", css);
  await servePage(
    page,
    `${FULL}/areas.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>areas</title><link rel="stylesheet" href="/areas.css"><script type="module" src="/element/define.js"></script></head><body><main><paidia-playground id="p" language="links" base="/" ${attributes}><pre><code>areas\nbeta\ngamma\nbeta</code></pre></paidia-playground><a href="#bought">Buy</a></main></body></html>`,
  );
  await openPage(page, `${FULL}/areas.html`);
  const el = page.locator("#p");
  await el.locator(".pg-run").click();
  await expect(el.locator(".pg-area")).toHaveCount(4);
  return el;
}

/** The document text the editor marks as linked. */
const linked = (el: Locator) => el.locator(".cm-content .pg-linked");

test("an area lies over its part of the picture and nowhere else, and works by pointer, key and cursor (D268)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const el = await run(page);
  const words = el.getByRole("group", { name: "The words" });
  const word = (name: string) => words.getByRole("button", { name: `the word ${name}` });
  const marked = el.locator(".pg-area.pg-linked");
  /** Where an area is, in the units of the drawing. */
  const place = (name: string) =>
    word(name).evaluate((area) => {
      const box = area.getBoundingClientRect();
      const img = area.closest(".pg-picture")?.querySelector("img")?.getBoundingClientRect();
      if (!img) return undefined;
      const unit = 1600 / img.width;
      return [box.x - img.x, box.y - img.y, box.width, box.height].map((n) => Math.round(n * unit));
    });

  // As in the static copy, so that nothing below moves when the playground takes its place.
  await expect(el.locator(".pg-picture > img").last()).toHaveCSS("margin-bottom", "0px");
  await test.step("over its part, also at the full size", async () => {
    await expect.poll(() => place("beta")).toEqual([200, 20, 200, 60]);
    await el.getByRole("button", { name: "Full size" }).click();
    await expect(el.locator(".pg-picture-full")).toHaveCount(1);
    await expect.poll(() => place("gamma")).toEqual([900, 20, 200, 60]);
  });
  await test.step("the pointer, and the smaller on top", async () => {
    await word("beta").hover();
    await expect(linked(el)).toHaveText(["beta", "beta"]);
    // What the browser shows there, to a reader who sees the picture.
    await expect(word("beta")).toHaveAttribute("title", "the word beta");
    await words.hover({ position: { x: 20, y: 50 } });
    await expect(linked(el)).toHaveText(["areas"]);
  });
  await test.step("one tab stop, and the keys", async () => {
    await word("areas").focus();
    await page.keyboard.press("End");
    await expect(word("gamma")).toBeFocused();
    await expect(word("gamma")).toBeInViewport({ ratio: 1 });
    await expect(linked(el)).toHaveText(["gamma"]);
    // The same line's part of the other picture shows it too.
    await expect(marked).toHaveCount(2);
    await page.keyboard.press("ArrowLeft");
    await expect(word("beta")).toBeFocused();
    await expect(words.locator("[tabindex='0']")).toHaveCount(1);
    await page.keyboard.press("Tab");
    await expect(
      el.getByRole("group", { name: "A green square" }).getByRole("button"),
    ).toBeFocused();
  });
  await test.step("the cursor in the code, at any of its places", async () => {
    await el.locator(".cm-line").nth(3).click();
    await expect(marked).toHaveCount(1);
    await expect(word("beta")).toHaveClass(/pg-linked/);
    await page.mouse.move(0, 0);
    await page.keyboard.press("ArrowUp");
    await expect(word("gamma")).toHaveClass(/pg-linked/);
    await expect(word("beta")).not.toHaveClass(/pg-linked/);
    // The picture is of the code before the edit.
    await page.keyboard.type("!");
    await expect(marked).toHaveCount(0);
  });
  const { violations } = await new AxeBuilder({ page }).include("#p").analyze();
  expect(violations).toEqual([]);

  await test.step("where a site's sheet sizes the picture", async () => {
    const box = "box-sizing: border-box; width: 432px; height: 232px; padding: 16px";
    const sized = await run(page, "", `#p::part(item-svg), #p::part(item-image) { ${box} }`);
    const beside = (index: number) =>
      sized.locator(".pg-picture").evaluateAll((pictures, index) => {
        const [img, area] = ["img", ".pg-area:last-child"].map((of) =>
          pictures[index]?.querySelector(of)?.getBoundingClientRect(),
        );
        if (!img || !area) return undefined;
        const place = [area.x - img.x, area.y - img.y, area.width, area.height];
        return place.map((n) => Math.round(n * 2) / 2);
      }, index);
    // 400 by 200 pixels inside the padding: the drawing of 1600 by 100 takes 25 in their middle, the square 200.
    await expect.poll(() => beside(0)).toEqual([241, 108.5, 50, 15]);
    await expect.poll(() => beside(1)).toEqual([216, 16, 100, 200]);
  });
  await test.step("without the default look, and never over the page beside it", async () => {
    const columns = "main { display: grid; grid-template-columns: 300px 300px }";
    const bare = await run(page, "unstyled", `${columns} #p::part(item-svg) { width: 5000px }`);
    const area = bare.locator(".pg-area").first();
    await area.hover({ position: { x: 100, y: 20 } });
    await expect(linked(bare)).toHaveText(["areas"]);
    const { x = 0, y = 0 } = (await area.boundingBox()) ?? {};
    await page.mouse.click(x + 400, y + 20);
    await expect(page).toHaveURL(/#bought$/);
  });
});
