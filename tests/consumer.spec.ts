/**
 * A consuming site in three browsers (docs/plan.md D35): the Astro site of
 * tests/consumer, built against the npm package `paidia` from the store
 * (modules/dev/consumer.nix), under its own strict policy (a meta element with
 * hashes) and with `X-Frame-Options: DENY` on every response. Its Solid
 * island hydrates and runs; its Markdown fence's element runs.
 *
 * Needs E2E_CONSUMER (the built site), which the `e2e` check and command set.
 */
import { expect, test } from "@playwright/test";
import { SITE } from "./sites.ts";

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
  await page.goto(`${SITE}/`);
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
  await page.goto(`${SITE}/`);
  const first = page.locator("astro-island").first();
  await expect(first.locator(".pg-run")).toHaveText(/^Run \(/);
  expect(await keptServerHtml(first)).toBe(true);
  const island = page.locator("astro-island").nth(1);
  await island.scrollIntoViewIfNeeded();
  await expect(island.locator(".pg-run")).toHaveText(/^Run \(\d+ (B|kB)\)$/);
  await island.locator(".pg-run").click();
  await expect(island.locator(".pg-output")).toContainText('echo "second"');
  await expect(island.locator(".pg")).toHaveCount(1);
  expect(found, found.join("\n")).toEqual([]);
});

// @astrojs/solid-js 8.0.0 with @solidjs/web 2.0.4: once the first island has
// hydrated, `hydrate` sees `_$HY.done` and renders a later island over its
// server HTML instead (D55). Expected to fail until the integration is fixed;
// when it passes, drop `test.fail`.
test("a second island, hydrated later, keeps the server's HTML", { tag: "@cross-browser" }, async ({
  page,
}) => {
  test.fail();
  await markServerHtml(page);
  await page.goto(`${SITE}/`);
  await expect(page.locator("astro-island").first().locator(".pg-run")).toHaveText(/^Run \(/);
  const island = page.locator("astro-island").nth(1);
  await island.scrollIntoViewIfNeeded();
  await expect(island.locator(".pg-run")).toHaveText(/^Run \(/);
  expect(await keptServerHtml(island)).toBe(true);
});

test("a Run pressed before the island hydrates is answered once it has", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // Hold the islands' own modules, so the reader presses the server's button.
  const html = await (await page.request.get(`${SITE}/`)).text();
  const modules = new Set(
    [...html.matchAll(/(?:component|renderer)-url="([^"]+)"/g)].map((m) => m[1] ?? ""),
  );
  let release = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route(
    (url) => modules.has(url.pathname),
    async (route) => {
      await held;
      await route.continue();
    },
  );
  await page.goto(`${SITE}/`, { waitUntil: "domcontentloaded" });
  const island = page.locator("astro-island").first();
  await island.locator(".pg-run").click();
  release();
  await expect(island.locator(".pg-output")).toContainText('echo "island"');
});

test("a Run pressed on a later island before it hydrates is kept on the island, and answered (D61)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // Hold the islands' own modules; the integration's page script still loads.
  const html = await (await page.request.get(`${SITE}/`)).text();
  const held = new Set(
    [...html.matchAll(/(?:component|renderer)-url="([^"]+)"/g)].map((m) => m[1] ?? ""),
  );
  let release = () => {};
  const waiting = new Promise<void>((r) => {
    release = r;
  });
  await page.route(
    (url) => held.has(url.pathname),
    async (route) => {
      await waiting;
      await route.continue();
    },
  );
  await page.goto(`${SITE}/`, { waitUntil: "domcontentloaded" });
  const island = page.locator("astro-island").nth(1);
  await island.scrollIntoViewIfNeeded();
  await island.locator(".pg-run").click();
  await expect(island).toHaveAttribute("data-pg-pressed", "");
  release();
  await expect(island.locator(".pg-output")).toContainText('echo "second"');
  await expect(island).not.toHaveAttribute("data-pg-pressed");
});

test("a Markdown fence becomes a playground that runs", { tag: "@cross-browser" }, async ({
  page,
}) => {
  const found = violations(page);
  await page.goto(`${SITE}/fence/`);
  const element = page.locator("paidia-playground").first();
  await expect(element.locator(".pg-run")).toBeVisible();
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText('echo "fence"');
  expect(found, found.join("\n")).toEqual([]);
});

test("a precompute fence shows outputs computed when the site was built", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const found = violations(page);
  await page.goto(`${SITE}/fence/`);
  const element = page.locator("paidia-playground").nth(1);
  await expect(element.locator(".pg-output")).toContainText('echo "computed at build time"');
  expect(await page.locator("iframe").count()).toBe(0);
  expect(found, found.join("\n")).toEqual([]);
});

test.describe("the Astro component", () => {
  test.describe("with scripts off", () => {
    test.use({ javaScriptEnabled: false });

    test("renders the static view at build time: code and marks", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      await page.goto(`${SITE}/component/`);
      const element = page.locator("paidia-playground");
      await expect(element).toHaveAttribute("id", "comp");
      await expect(element.locator("pre.pg-static")).toContainText('echo "one"');
      await expect(element.locator("mark.pg-line-mark")).toContainText('echo "two"');
      await expect(element.locator("mark.pg-word-mark")).toHaveText("one");
    });
  });

  test("the element upgrades it and runs", { tag: "@cross-browser" }, async ({ page }) => {
    const found = violations(page);
    await page.goto(`${SITE}/component/`);
    const element = page.locator("paidia-playground");
    await expect(element.locator(".pg-run")).toBeVisible();
    await element.locator(".pg-run").click();
    await expect(element.locator(".pg-output")).toContainText("two");
    expect(found, found.join("\n")).toEqual([]);
  });
});
