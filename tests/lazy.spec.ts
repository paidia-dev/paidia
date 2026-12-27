/**
 * A package's lazy files (docs/plan.md D189), in real frames: the `lazy` test package has two in its
 * outputs worker and one in its language server, and a program says what the worker fetches. The page
 * fetches a lazy file when the program first asks for it, by the manifest's own address, once; asked
 * for anything else it sends nothing. A run waits for one with its time standing still and the page
 * saying so, and one that does not come is the run's error, by name. The `packed` package has files that are
 * stored as brotli (D19), which the frame unpacks before the worker gets them.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { packedTexts } from "./packed.ts";
import { FULL, servePage, openPage } from "./sites.ts";

/** Where the page fetches a file of the package: its blob, by the sha256 of its bytes. */
const blob = (path: string) =>
  `/blobs/${createHash("sha256")
    .update(readFileSync(join(import.meta.dirname, "packages", "lazy", path)))
    .digest("hex")}.txt`;
const ONE = blob("data/one.txt");
const TWO = blob("data/two.txt");

/** A page with one playground on `program`, and every request made after it was there. */
async function open(
  page: Page,
  program: string,
  language = "lazy",
): Promise<{ at: Locator; asked: string[] }> {
  await servePage(
    page,
    `${FULL}/lazy.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Lazy</title><script type="module" src="/element/define.js"></script></head><body><main><h1>Lazy</h1><paidia-playground id="a" language="${language}" base="/">${program}</paidia-playground></main></body></html>`,
  );
  await openPage(page, `${FULL}/lazy.html`);
  const at = page.locator("#a");
  await expect(at.locator(".pg-run")).toBeEnabled();
  const asked: string[] = [];
  page.on("request", (request) => {
    const { origin, pathname } = new URL(request.url());
    if (request.url().startsWith("blob:")) return;
    asked.push(origin === FULL ? pathname : request.url());
  });
  return { at, asked };
}

const texts = (asked: string[]) => asked.filter((path) => path.endsWith(".txt"));

test("a program gets its worker's lazy files alone, each with one request", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const others = [
    // Of this package, and in no list of this worker: not marked, the language server's, no file.
    "data/listed.txt",
    "data/theirs.txt",
    "data/none.txt",
    // Another package's, a way out of this one, and addresses: of the page's site, of the very file, of others.
    "data/greeting.txt",
    "../echo/data/greeting.txt",
    "data/../data/two.txt",
    "../../index.json",
    `${FULL}/index.json`,
    `${FULL}${TWO}`,
    TWO,
    "https://example.invalid/two.txt",
  ];
  const { at, asked } = await open(
    page,
    ["both data/one.txt", ...others.map((what) => `fetch ${what}`)].join("\n"),
  );
  await at.locator(".pg-run").click();
  const output = at.locator(".pg-output");
  await expect(output).toContainText(others.map((what) => `${what}: refused`).join("\n"));
  await expect(output).toContainText(Array(3).fill("the first lazy file").join(" + "));
  expect(texts(asked)).toEqual([ONE]);
  expect(asked.filter((path) => !path.startsWith("/"))).toEqual([]);
  // The next run has it.
  await at.locator(".pg-run").click();
  await expect(at.locator(".pg-run")).toBeEnabled();
  await expect(output).toContainText("the first lazy file");
  expect(texts(asked)).toEqual([ONE]);
});

test("a run waits past its limit for a lazy file and says so; one that fails is named, and tried again", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { at, asked } = await open(page, "loop data/one.txt\nneed data/two.txt");
  const run = at.locator(".pg-run");
  const output = at.locator(".pg-output");
  const lost = (route: { fulfill(response: { status: number }): Promise<void> }) =>
    route.fulfill({ status: 500 });
  await page.route(`**${ONE}`, lost);
  await page.route(`**${TWO}`, lost);
  await run.click();
  await expect(output).toContainText(/data\/two\.txt: HTTP 500/);
  // Twenty times asked for in one run, requested once.
  expect(texts(asked)).toEqual([ONE, TWO]);

  // The next run asks again. The limit is a second; the file takes two.
  await page.unroute(`**${ONE}`);
  await page.unroute(`**${TWO}`);
  await page.route(`**${TWO}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  await run.click();
  await expect(at.locator(".pg-indicator")).toHaveAttribute("aria-label", /^Downloading Lazy…/);
  await expect(output).toContainText("data/one.txt: 20 of 20\nthe second lazy file");
  expect(texts(asked)).toEqual([ONE, TWO, ONE, TWO]);
});

test("files stored as brotli come unpacked, at the start and later, by a frame that then goes", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const paths = ["data/start.bin", "data/late.bin"] as const;
  const { at, asked } = await open(page, paths.map((path) => `end ${path}`).join("\n"), "packed");
  await at.locator(".pg-run").click();
  const said = paths.map((path) => {
    const text = packedTexts()[path];
    return `${path}: ${text.length} ${text.slice(-8)}`;
  });
  await expect(at.locator(".pg-output")).toContainText(said.join("\n"));
  // The first file, and the two parts of the second.
  expect(asked.filter((path) => path.startsWith("/blobs/") && !path.endsWith(".js"))).toHaveLength(
    3,
  );
  await expect(page.locator("iframe")).toHaveCount(1);
});
