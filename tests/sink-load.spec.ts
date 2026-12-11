/**
 * The kernel's parts that a page loads at their first use (docs/plan.md D134): the HTML sink
 * (`element/html-<hash>.js`), for a server's Markdown or an inline frame, and the diagnosis of a
 * frame that never spoke (`element/diagnose-<hash>.js`). A page that needs neither requests
 * neither, and one whose request fails goes on without it: the words of a server are text, and a
 * frame that fails still says so with a frame's code.
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL } from "./sites.ts";

/** The parts the page has requested, in order. */
function partsOf(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const part = /\/element\/(html|diagnose)-[^/]+\.js$/.exec(request.url())?.[1];
    if (part) asked.push(part);
  });
  return asked;
}

test("a frame that fails is diagnosed by a part loaded then, and without it the error says that the cause is not known", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // A host that answers the frame's URL with a page of its own: no script, so no word from it.
  await page.route("**/frame/wasm/*", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><p>not the frame</p>" }),
  );
  const asked = partsOf(page);
  const row = page.locator("#row0");
  const failure = async () => {
    await page.goto(`${FULL}/markup.html`);
    await expect(row.locator(".pg-run")).toBeVisible();
    expect(asked).toEqual([]);
    await row.locator(".pg-run").click();
    await expect(row.locator(".pg-indicator")).toHaveAttribute("data-state", "failed", {
      timeout: 15_000,
    });
    return row.evaluate((el) => {
      type Failed = { state: { error?: { code: string; message: string } } };
      const { code, message } = (el as unknown as Failed).state.error ?? {};
      return `${code}: ${message}`;
    });
  };
  expect(await failure()).toMatch(/^frame-headers: .*without its own Content-Security-Policy/);
  expect(asked).toEqual(["diagnose"]);

  asked.length = 0;
  await page.route("**/element/diagnose-*", (route) => route.abort());
  expect(await failure()).toMatch(
    /^frame-silent: the sandbox frame .*\/frame\/wasm\/.* why is not known: the script that looks/,
  );
  expect(asked).toEqual(["diagnose"]);
});
