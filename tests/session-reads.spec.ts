/**
 * The editor knows what the earlier cells of a session define (docs/plan.md D201): a cell's
 * language server reads the cells of its session that come before it on the page, so a name they
 * define is not marked unknown, although none of them ran. The echo fixture marks `know <name>`
 * where the document has no `def <name>`. The earlier cell's edit reaches the later cell; a cell
 * outside the session, a cell that comes later and a cell whose code is foreign are not read.
 */
import { expect, type Locator, test } from "@playwright/test";
import { FULL, openPage, shareLink } from "./sites.ts";

type Pg = HTMLElement & {
  activate(): void;
  ready: Promise<{ snapshot: { diagnostics: { message: string }[] } }>;
  value: string;
};

/** What the playground's language server says is wrong, once it has been asked for. */
const marks = (p: Locator) => () =>
  p.evaluate(async (e) => {
    (e as Pg).activate();
    const { snapshot } = await (e as Pg).ready;
    return snapshot.diagnostics.map((d) => d.message).sort();
  });

test("a cell reads the earlier cells of its session, and is told of their edits", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/session-reads.html`);
  const b = page.locator("#b");
  await expect(b.locator(".cm-content")).toBeAttached();

  await test.step("a name an earlier cell defines is known, that of a later cell is not", async () => {
    // `w` is in #a and `y` in #f, both before it; `z` is in #d, after it.
    await expect.poll(marks(b), { timeout: 30_000 }).toEqual(["unknown z"]);
  });

  await test.step("a cell outside the session reads none of it", async () => {
    await expect.poll(marks(page.locator("#c")), { timeout: 30_000 }).toEqual(["unknown w"]);
  });

  await test.step("an edit of the earlier cell reaches it,", async () => {
    await page.locator("#a").evaluate((e) => {
      (e as Pg).value = "def q";
    });
    await expect
      .poll(
        () =>
          b.evaluate(async (e) =>
            (await (e as Pg).ready).snapshot.diagnostics.map((d) => d.message),
          ),
        { timeout: 30_000 },
      )
      .toEqual(expect.arrayContaining(["unknown w", "unknown z"]));
  });
});

test("a cell whose code came from a share link is read by none and reads none", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/session-reads.html#${shareLink("f", "def y")}`);
  await expect(page.locator("#f .cm-content")).toContainText("def y");
  // The foreign cell is in an environment of its own: the page's cell does not read `y` from it.
  await expect
    .poll(marks(page.locator("#b")), { timeout: 30_000 })
    .toEqual(["unknown y", "unknown z"]);
});
