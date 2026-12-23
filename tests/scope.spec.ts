/**
 * Scopes (docs/plan.md D63): one engine runs the code of every playground of
 * its language in its scope; playgrounds in another scope have an engine of
 * their own. An engine is one sandbox frame.
 */
import { expect, test } from "@playwright/test";
import { FULL, openPage } from "./sites.ts";

test("playgrounds of one scope share an engine, those of another have their own", async ({
  page,
}) => {
  await openPage(page, `${FULL}/scope.html`);
  const run = async (id: string) => {
    const element = page.locator(`#${id}`);
    await element.locator(".pg-run").click();
    await expect(element.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  };
  await run("a");
  expect(await page.locator("iframe").count()).toBe(1);
  await run("b");
  expect(await page.locator("iframe").count()).toBe(2);
  // The same scope as `a`: its engine, no third frame.
  await run("c");
  expect(await page.locator("iframe").count()).toBe(2);
  // Their engine ends once both have given it up, not before; the other scope's stays.
  const release = (id: string) =>
    page.evaluate(
      (its) => (document.getElementById(its) as HTMLElement & { release(): void }).release(),
      id,
    );
  await release("a");
  expect(await page.locator("iframe").count()).toBe(2);
  await release("c");
  await expect(page.locator("iframe")).toHaveCount(1);
  await run("a");
  expect(await page.locator("iframe").count()).toBe(2);
});
