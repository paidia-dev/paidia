/**
 * `<paidia-tabs>` (docs/plan.md D196): a group of playgrounds of which one shows and loads, the
 * reader's choice in every group of a name, the row that stays where it was pressed, what a link shows,
 * and the page without scripts and on paper. The pages are the spec's own, on the full-headers server's
 * origin.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { FULL, openPage, serveFile, servePage, shareLink } from "./sites.ts";

const PAGE = `${FULL}/tabs-test.html`;

/** Serves `body` as the page `url`. */
async function serve(page: Page, body: string, url = PAGE): Promise<void> {
  await serveFile(
    page,
    `${FULL}/tabs-test.css`,
    "text/css",
    ".gap { height: 300vh; } .lead { height: 60vh; }",
  );
  await servePage(
    page,
    url,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>tabs</title>',
      '<link rel="stylesheet" href="/element/static.css">',
      '<link rel="stylesheet" href="/tabs-test.css">',
      '<script type="module" src="/element/define.js"></script></head>',
      `<body><main><h1>Tabs</h1>${body}</main></body></html>`,
    ].join("\n"),
  );
}

const playground = (id: string, attributes = "", lines = 1) =>
  `<paidia-playground id="${id}" language="echo" base="/" ${attributes}><pre><code>${`echo "${id}"\n`.repeat(lines)}</code></pre></paidia-playground>`;

const group = (id: string, attributes: string, ...children: string[]) =>
  `<paidia-tabs id="${id}" ${attributes}>${children.join("\n")}</paidia-tabs>`;

const loaded = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      (document.getElementById(id) as { playground?: unknown } | null)?.playground !== undefined,
    id,
  );

/** The group's own row of tabs: a playground's outputs have one too. */
const row = (page: Page, id: string) => page.locator(`#${id} .pg-group`);

const selected = (page: Page, id: string) => row(page, id).getByRole("tab", { selected: true });

test("one playground shows and loads; the tabs are named, the keyboard's, and each keeps its code and its run", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await serve(
    page,
    group("g", 'label="Version"', playground("one"), playground("two", 'label="Second"')),
  );
  await openPage(page, PAGE);
  const g = page.locator("#g");
  // A tab is named by its label, else by its language's name in the index.
  await expect(page.getByRole("tablist", { name: "Version" }).getByRole("tab")).toHaveText([
    "Echo",
    "Second",
  ]);
  await expect.poll(() => loaded(page, "one")).toBe(true);
  // The other is as near to the reader and stays unloaded, also once the page is idle.
  await page.waitForTimeout(1000);
  expect(await loaded(page, "two")).toBe(false);
  await expect(page.locator("#two")).toBeHidden();
  await expect(g.getByRole("tabpanel", { name: "Echo" })).toHaveCount(1);

  await page.locator("#one .cm-content").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" kept");
  await page.locator("#one .pg-run").click();
  await expect(page.locator("#one .pg-output")).toContainText("kept");

  await selected(page, "g").focus();
  await page.keyboard.press("ArrowRight");
  await expect(selected(page, "g")).toHaveText("Second");
  await expect(selected(page, "g")).toBeFocused();
  await expect(page.locator("#one")).toBeHidden();
  await expect(g.getByRole("tabpanel", { name: "Second" })).toHaveCount(1);
  // It loads now that it shows, and the next stop of Tab is in it.
  await expect(page.locator("#two .pg-run")).toBeVisible();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("two");
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" ")}`)).toEqual([]);

  await row(page, "g").getByRole("tab", { name: "Echo" }).click();
  await expect(page.locator("#one .cm-content")).toContainText("kept");
  await expect(page.locator("#one .pg-output")).toContainText("kept");
});

test("a choice holds in each group of its name that has the tab, on this page and the next", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const three = (id: string, attributes: string) =>
    group(
      id,
      attributes,
      ...["A", "B", "C"].map((label) => playground(`${id}-${label}`, `label="${label}"`)),
    );
  await serve(
    page,
    [
      three("first", 'sync="version"'),
      three("second", 'sync="version"'),
      group("lacks", 'sync="version"', playground("lacks-A", 'label="A"'), playground("lacks-D")),
      three("other", 'sync="else"'),
      three("own", ""),
    ].join("\n"),
  );
  await openPage(page, PAGE);
  const choices = async () => {
    const all: (string | null)[] = [];
    for (const id of ["first", "second", "lacks", "other", "own"])
      all.push(await selected(page, id).textContent());
    return all;
  };
  await row(page, "first").getByRole("tab", { name: "C" }).click();
  await expect.poll(choices).toEqual(["C", "C", "A", "A", "A"]);
  await row(page, "second").getByRole("tab", { name: "B" }).click();
  await expect.poll(choices).toEqual(["B", "B", "A", "A", "A"]);
  await openPage(page, PAGE);
  await expect.poll(choices).toEqual(["B", "B", "A", "A", "A"]);
  // The page's address turns the storage off, as for a playground's code.
  const off = `${PAGE}?pg-storage=off`;
  await serve(page, three("first", 'sync="version"'), off);
  await openPage(page, off);
  await expect(selected(page, "first")).toHaveText("A");
});

test("the row pressed stays where it is in the window, with a group above it that changes too, and at the page's end", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const pair = (id: string) =>
    group(
      id,
      'sync="size"',
      playground(`${id}-long`, 'label="Long"', 30),
      playground(`${id}-short`, 'label="Short"'),
    );
  await serve(page, `${pair("above")}<div class="lead"></div>${pair("last")}`);
  await openPage(page, PAGE);
  const last = row(page, "last");
  await expect(page.locator("#above-long .pg-run")).toBeVisible();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator("#last-long .pg-run")).toBeAttached();
  await last.scrollIntoViewIfNeeded();
  const top = async () => (await last.boundingBox())?.y ?? Number.NaN;
  const before = await top();
  await last.getByRole("tab", { name: "Short" }).click();
  await expect(selected(page, "above")).toHaveText("Short");
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  await expect(page.locator("#last-short .pg-run")).toBeVisible();
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  await last.getByRole("tab", { name: "Long" }).click();
  await expect(selected(page, "above")).toHaveText("Long");
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
});

test("a link to a playground that is not shown shows it, and so does a share link; neither is a choice", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await serve(
    page,
    [
      '<p><a href="#hid-two">to the second</a></p><div class="gap"></div>',
      group(
        "hid",
        'sync="s"',
        playground("hid-one", 'label="1"'),
        playground("hid-two", 'label="2"'),
      ),
      group(
        "same",
        'sync="s"',
        playground("same-one", 'label="1"'),
        playground("same-two", 'label="2"'),
      ),
      '<div class="gap"></div>',
    ].join("\n"),
  );
  await openPage(page, PAGE);
  await expect(selected(page, "hid")).toHaveText("1");
  await page.getByRole("link").click();
  await expect(selected(page, "hid")).toHaveText("2");
  await expect(page.locator("#hid-two")).toBeInViewport();
  await expect(page.locator("#hid-one")).toBeHidden();
  await expect(selected(page, "same")).toHaveText("1");
  // From the start, by the address: the fragment of an id, and a share link's.
  await openPage(page, `${FULL}/element.html`);
  await openPage(page, `${PAGE}#hid-two`);
  await expect(selected(page, "hid")).toHaveText("2");
  await expect(page.locator("#hid-two")).toBeInViewport();
  await openPage(page, `${FULL}/element.html`);
  await openPage(page, `${PAGE}#${shareLink("same-two", 'echo "shared"')}`);
  await expect(selected(page, "same")).toHaveText("2");
  await page.locator("#same").scrollIntoViewIfNeeded();
  await expect(page.locator("#same-two")).toBeVisible();
});

test("without scripts and on paper each is there under its name; before the script the row's place is held", {
  tag: "@cross-browser",
}, async ({ browser, page }) => {
  const body = group(
    "g",
    "",
    playground("one", 'data-pg-name="Echo"'),
    playground("two", 'label="Second"'),
  );
  /** What stands above each playground, and whether it is drawn. */
  const names = (at: Page) =>
    at.evaluate(() =>
      ["one", "two"].map((id) => {
        const el = document.getElementById(id) as HTMLElement;
        const panel = el.assignedSlot?.parentElement;
        const own = getComputedStyle(el, "::before").content;
        return el.checkVisibility()
          ? panel
            ? getComputedStyle(panel, "::before").content
            : own
          : "hidden";
      }),
    );
  await test.step("without scripts", async () => {
    const off = await browser.newContext({ javaScriptEnabled: false });
    const still = await off.newPage();
    await serve(still, body);
    await still.goto(PAGE);
    expect(await names(still)).toEqual(['"Echo"', '"Second"']);
    await off.close();
  });
  await test.step("before the script, and after it", async () => {
    await serve(page, body);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/element/define.js", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(PAGE, { waitUntil: "commit" });
    const one = page.locator("#one");
    await expect(one).toBeVisible();
    await expect(page.locator("#two")).toBeHidden();
    const before = await one.boundingBox();
    release();
    await expect(row(page, "g").getByRole("tab")).toHaveCount(2);
    await expect(page.locator("#one .pg-run")).toBeVisible();
    const after = await one.boundingBox();
    expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1);
  });
  await test.step("on paper", async () => {
    await page.emulateMedia({ media: "print" });
    expect(await names(page)).toEqual(['"Echo"', '"Second"']);
    await expect(row(page, "g")).toBeHidden();
  });
});
