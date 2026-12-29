/**
 * A pack in real browsers (docs/plan.md D251): the page `tests/embed-pack/page.html`, opened from a disk, where
 * no module script and no `fetch` reaches a file. `tests/embed-prepare.ts` writes it twice into `E2E_EMBED`: beside
 * a pack's folder, and as one file.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { playground } from "../packages/testing/index.ts";
import { checkAttempts, escapeRows, escapeTable } from "./escape-table.ts";
import { openPage } from "./sites.ts";

const dir = process.env["E2E_EMBED"] ?? "";
test.skip(dir === "", "E2E_EMBED names the directory tests/embed-prepare.ts built");

// Playwright turns off what a reader's Firefox has on: each file is an origin of its own.
test.use({
  launchOptions: { firefoxUserPrefs: { "security.fileuri.strict_origin_policy": true } },
});

const FORMS = {
  "beside a pack's folder": {
    page: "page.html",
    loads: ["a/page.html", "a/harness.js", "paidia/pack.js", "paidia/element/static.css"],
  },
  "as one file": { page: "one.html", loads: ["a/one.html", "a/harness.js"] },
};

/** Opens the page, and keeps the address of each request that is no `blob:` or `data:`. */
async function opened(page: Page, name: string): Promise<Set<string>> {
  const asked = new Set<string>();
  page.on("request", (request) => {
    if (!/^(?:blob|data|about):/.test(request.url())) asked.add(request.url());
  });
  await openPage(page, pathToFileURL(join(dir, "offline", "a", name)).href);
  return asked;
}

for (const [form, { page: name, loads }] of Object.entries(FORMS)) {
  test(`a page from a disk runs its languages, ${form}`, async ({ page }) => {
    const asked = await opened(page, name);
    const echo = playground(page, "#echo");
    await echo.ready();
    // A catalogue of the pack: the page asks for German here.
    const de = JSON.parse(readFileSync("locales/de.json", "utf8")) as { run: string };
    await expect(page.locator("#echo .pg-run")).toContainText(de.run);
    await page.locator("#echo .pg-run").click();
    await expect(page.locator("#echo .pg-output")).toContainText('hello, echo "from a disk"');
    // The page's own view, and its classic script, have the one copy that is in the pack.
    expect((await echo.run("rich")).status).toBe("ok");
    await expect(page.locator("paidia-output")).toContainText(
      'the page\'s own: echo "from a disk"',
    );
    expect(await page.evaluate("globalThis.fromScript")).toBe(true);
    // A package whose files are stored as brotli, one in parts.
    expect((await playground(page, "#packed").run("run")).status).toBe("ok");
    // Nothing but these; Firefox does not tell Playwright of a file.
    const files = new Set(loads.map((path) => pathToFileURL(join(dir, "offline", path)).href));
    expect([...asked].filter((url) => !files.has(url))).toEqual([]);
  });

  test(`a hostile package gets nothing of a page from a disk, ${form}`, async ({ page }) => {
    await opened(page, name);
    await page.evaluate(() => localStorage.setItem("secret", "1"));
    checkAttempts(await escapeRows(page, "#hostile"), escapeTable("frame"));
    expect(await page.locator("iframe").getAttribute("sandbox")).toBe("allow-scripts");
  });
}
