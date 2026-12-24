/**
 * A consuming site in three browsers (docs/plan.md D35): the Astro site of
 * tests/consumer, built against the npm package `paidia` from the store
 * (modules/dev/consumer.nix), under its own strict policy (a meta element with
 * hashes) and with `X-Frame-Options: DENY` on every response. Its Solid
 * island (the Solid wrapper, D127) hydrates and runs; its Markdown fence's element runs.
 *
 * Needs E2E_CONSUMER (the built site), which the `e2e-sites` check and the `e2e` command set.
 */
import { expect, test } from "@playwright/test";
import { SITE, openPage } from "./sites.ts";

test.skip(!process.env["E2E_CONSUMER"], "no consuming site (E2E_CONSUMER)");

const violations = (page: import("@playwright/test").Page) => {
  const found: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      found.push(text);
  });
  return found;
};

test("a Solid island hydrates, runs, and takes its props", { tag: "@cross-browser" }, async ({
  page,
}) => {
  const found = violations(page);
  await openPage(page, `${SITE}/`);
  const island = page.locator("astro-island").first();
  await expect(island.locator(".pg-run")).toHaveText(/^Run \(\d+ (B|kB)\)$/);
  // keymap="vim" reached the editor.
  await expect(island.locator(".cm-fat-cursor, .cm-vimMode").first()).toBeAttached();
  await island.locator(".pg-run").click();
  await expect(island.locator(".pg-output")).toContainText('echo "island"');
  expect(found, found.join("\n")).toEqual([]);
});

/** Marks each island's children as the server sent them: hydration keeps them, a render in their place does not. */
const markServerHtml = (page: import("@playwright/test").Page) =>
  page.addInitScript(() =>
    document.addEventListener("DOMContentLoaded", () => {
      for (const island of document.querySelectorAll("astro-island"))
        for (const child of island.children) (child as Element & { mark?: number }).mark = 1;
    }),
  );

const keptServerHtml = (island: import("@playwright/test").Locator) =>
  island.evaluate((el) =>
    [...el.children].every((c) => (c as Element & { mark?: number }).mark === 1),
  );

test("a second island, hydrated later, runs; the first keeps the server's HTML", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const found = violations(page);
  await markServerHtml(page);
  await openPage(page, `${SITE}/`);
  const first = page.locator("astro-island").first();
  await expect(first.locator(".pg-run")).toHaveText(/^Run \(/);
  expect(await keptServerHtml(first)).toBe(true);
  const island = page.locator("astro-island").nth(1);
  await island.scrollIntoViewIfNeeded();
  await expect(island.locator(".pg-run")).toHaveText(/^Run \(\d+ (B|kB)\)$/);
  await island.locator(".pg-run").click();
  await expect(island.locator(".pg-output")).toContainText('echo "second"');
  await expect(island.locator("paidia-playground")).toHaveCount(1);
  expect(found, found.join("\n")).toEqual([]);
});

test("a Markdown fence becomes a playground that runs", { tag: "@cross-browser" }, async ({
  page,
}) => {
  const found = violations(page);
  await openPage(page, `${SITE}/fence/`);
  const element = page.locator("paidia-playground").first();
  await expect(element.locator(".pg-run")).toBeVisible();
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText('echo "fence"');
  expect(found, found.join("\n")).toEqual([]);
});

test("a fence in an MDX page is the same playground, and runs", { tag: "@cross-browser" }, async ({
  page,
}) => {
  const found = violations(page);
  await openPage(page, `${SITE}/mdx/`);
  await expect(page.getByText("The value 2 is computed")).toBeVisible();
  await page.locator("#mdx .pg-run").click();
  await expect(page.locator("#mdx .pg-output")).toContainText('echo "{braces} <tags>"');
  expect(found, found.join("\n")).toEqual([]);
});

test("a precompute fence shows outputs computed when the site was built", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const found = violations(page);
  await openPage(page, `${SITE}/fence/`);
  const element = page.locator("paidia-playground").nth(1);
  await expect(element.locator(".pg-output")).toContainText('echo "computed at build time"');
  expect(await page.locator("iframe").count()).toBe(0);
  expect(found, found.join("\n")).toEqual([]);
});

test("neighbouring fences with the word tab are one group (D196)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const found = violations(page);
  await openPage(page, `${SITE}/fence/`);
  const group = page.locator('paidia-tabs[label="Version"][sync="version"]');
  await expect(group.locator("> paidia-playground")).toHaveCount(2);
  await group.scrollIntoViewIfNeeded();
  await group.getByRole("tab", { name: "New" }).click();
  await page.locator("#new .pg-run").click();
  await expect(page.locator("#new .pg-output")).toContainText('echo "new"');
  expect(found, found.join("\n")).toEqual([]);
});

test.describe("an exercise written in Markdown (D172)", () => {
  const help = /Look at|solved/;

  test("shows its hint and solution when the reader asks, the hint read as Markdown", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const found = violations(page);
    await openPage(page, `${SITE}/fence/`);
    const element = page.locator("#exercise");
    await expect(element).toHaveAttribute("wrap");
    const hint = element.getByRole("button", { name: /^Hint/ });
    await expect(hint).toBeVisible();
    await expect(page.locator("body")).not.toContainText(help, { useInnerText: true });
    await hint.click();
    const shown = element.getByRole("listitem");
    await expect(shown).toHaveText(/^Look at line two\.\s*$/);
    await expect(shown.locator("em")).toHaveText("line");
    await expect(shown.locator("code")).toHaveText("two");
    await element.getByRole("button", { name: "Solution", exact: true }).click();
    await expect(element.getByRole("group", { name: "Solution", exact: true })).toContainText(
      "echo solved",
    );
    expect(found, found.join("\n")).toEqual([]);
  });

  test.describe("with scripts off", () => {
    test.use({ javaScriptEnabled: false });

    test("shows its code and neither of them", { tag: "@cross-browser" }, async ({ page }) => {
      await openPage(page, `${SITE}/fence/`);
      await expect(page.locator("#exercise pre.pg-static")).toContainText("echo two");
      await expect(page.locator("body")).not.toContainText(help, { useInnerText: true });
    });
  });
});

test.describe("the Astro component", () => {
  test.describe("with scripts off", () => {
    test.use({ javaScriptEnabled: false });

    test("renders the static view at build time: code and marks", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      await openPage(page, `${SITE}/component/`);
      const element = page.locator("paidia-playground");
      await expect(element).toHaveAttribute("id", "comp");
      await expect(element.locator("pre.pg-static")).toContainText('echo "one"');
      await expect(element.locator("mark.pg-line-mark")).toContainText('echo "two"');
      await expect(element.locator("mark.pg-word-mark")).toHaveText("one");
    });
  });

  test("the element upgrades it and runs", { tag: "@cross-browser" }, async ({ page }) => {
    const found = violations(page);
    await openPage(page, `${SITE}/component/`);
    const element = page.locator("paidia-playground");
    await expect(element.locator(".pg-run")).toBeVisible();
    await element.locator(".pg-run").click();
    await expect(element.locator(".pg-output")).toContainText("two");
    expect(found, found.join("\n")).toEqual([]);
  });
});
