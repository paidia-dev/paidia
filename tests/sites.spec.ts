/**
 * `servePage` of `tests/sites.ts`, which every spec's own page goes through: the page gets the
 * server's headers with its own body, and a server with no policy fails it.
 */
import { expect, test } from "@playwright/test";
import { FULL, NONE, openPage, servePage } from "./sites.ts";

const BODY =
  '<!doctype html><html lang="en"><title>own</title><main><p id="own">own</p></main></html>';

test("a spec's own page keeps the server's headers, and only those of the server", async ({
  page,
}) => {
  const built = await page.request.get(`${FULL}/element.html`);
  await servePage(page, `${FULL}/own-page.html`, BODY);
  // biome-ignore lint/plugin/no-bare-goto: the test reads the response's headers, which openPage does not give
  const response = await page.goto(`${FULL}/own-page.html`);
  const headers = response?.headers() ?? {};
  expect(headers["content-security-policy"]).toBe(built.headers()["content-security-policy"]);
  expect(headers["content-type"]).toBe("text/html; charset=utf-8");
  // The built page's length and tag describe its own body, not this one.
  expect(headers["content-length"] ?? String(Buffer.byteLength(BODY))).toBe(
    String(Buffer.byteLength(BODY)),
  );
  expect(headers["etag"]).toBeUndefined();
  await expect(page.locator("#own")).toHaveText("own");
});

test("a page on a server that sends no policy is not served", async ({ page }) => {
  await servePage(page, `${NONE}/own-page.html`, BODY);
  await expect(openPage(page, `${NONE}/own-page.html`)).rejects.toThrow();
});
