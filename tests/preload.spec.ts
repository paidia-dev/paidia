/**
 * A language made ready ahead of the reader (docs/plan.md D175), on pages of the spec's own and the
 * echo package: what the browser decides of it. A playground far below the page's text has its files
 * once the page is idle, with no frame; Run's label drops the size and nothing moves; the press uses
 * what came. Content, foreign code and a directory the site does not list get nothing, and the site's
 * remote is not reached. An engine started ahead is a row of the autorun switch's table
 * (`tests/autorun.spec.ts`).
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, serveFile, servePage, shareLink, openPage } from "./sites.ts";

/**
 * Opens a page of the spec's own, whose script calls `configure` with `settings`; lists the package's
 * files it fetches, once each time.
 */
async function open(
  page: Page,
  body: readonly string[],
  { hash = "", settings = {} }: { hash?: string; settings?: object } = {},
): Promise<string[]> {
  const files: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (/\/blobs\/|worker[^/]*\.js$/.test(pathname)) files.push(pathname);
  });
  const script = `import { configure } from "/element/define.js";
    globalThis.configure = configure;
    configure(${JSON.stringify(settings)});`;
  await serveFile(page, `${FULL}/ahead.js`, "text/javascript", script);
  await servePage(
    page,
    `${FULL}/ahead.html`,
    [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ahead</title>',
      '<link rel="stylesheet" href="/element/static.css"><link rel="stylesheet" href="/autorun.css">',
      '<script type="module" src="/ahead.js"></script>',
      '<script type="module" src="/element/define.js" data-upgrade></script></head><body><main>',
      ...body,
      "</main></body></html>",
    ].join("\n"),
  );
  await openPage(page, `${FULL}/ahead.html${hash}`);
  return files;
}
const run = (page: Page, id: string) => page.locator(`#${id} .pg-run`);

test("downloads a language below the page's text once the page is idle, and Run uses it where it stands", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The files come once Run's size has been seen.
  let look = () => {};
  const looked = new Promise<void>((resolve) => {
    look = resolve;
  });
  await page.route(/\/blobs\//, async (route) => {
    await looked;
    await route.fallback();
  });
  const files = await open(
    page,
    [
      '<paidia-playground id="near" language="echo" base="/" editor="none">echo "near"</paidia-playground>',
      '<div class="spacer"></div>',
      '<paidia-playground id="a" language="echo" base="/" editor="none">echo "a"</paidia-playground>',
      '<paidia-playground id="off" language="echo" base="/" editor="none" preload="none">echo "off"</paidia-playground>',
    ],
    { settings: { defaults: { preload: "files" } } },
  );
  const size = page.locator("#near .pg-run .pg-size");
  await expect(size).toBeVisible();
  const width = async () => (await run(page, "near").boundingBox())?.width;
  const before = await width();
  look();
  // The one the reader sees shares the engine, and its label says so.
  await expect(size).toBeHidden();
  expect(await width()).toBe(before);
  expect(page.frames()).toHaveLength(1);
  // The site's default loads the code of one far below too, but not of one that says `none`.
  await expect(run(page, "a")).toBeAttached();
  await expect(run(page, "off")).toHaveCount(0);
  // Each file once for the page's playgrounds, and none again at the press.
  expect(files.length).toBeGreaterThan(0);
  expect(new Set(files).size).toBe(files.length);
  const came = files.length;
  await run(page, "a").click();
  await expect(page.locator("#a .pg-output")).toContainText('echo "a"');
  expect(files).toHaveLength(came);
});

test("fetches nothing for content that names it, a program of someone else's or a package of a directory the site does not list", async ({
  page,
}) => {
  const warnings: string[] = [];
  page.on("console", (m) => {
    if (m.text().includes("preload=")) warnings.push(m.text());
  });
  const files = await open(
    page,
    [
      '<paidia-playground id="shared" language="echo" base="/" share editor="plain" preload="engine">echo "page"</paidia-playground>',
      '<paidia-playground id="alien" language="echo" base="/chat/paidia/" editor="none" preload="engine">echo "alien"</paidia-playground>',
      '<paidia-playground id="off" language="echo" base="/" editor="none" preload="eager">echo "off"</paidia-playground>',
      '<pre data-pg-preload="engine" data-pg-editor="none"><code class="language-echo">echo "block"</code></pre>',
    ],
    { hash: `#${shareLink("shared", 'echo "from the link"')}` },
  );
  await expect(page.locator("paidia-playground .pg-run")).toHaveCount(4);
  // Nothing happens to wait for: the page is idle long before this.
  await page.waitForTimeout(1500);
  expect(files).toEqual([]);
  expect(page.frames()).toHaveLength(1);
  // A word it does not know is said once.
  expect(warnings).toEqual([expect.stringContaining('preload="eager"')]);
  // From a script it is the same call with the same answer.
  const asked = page.evaluate(async () => {
    const made = (id: string) =>
      (
        document.getElementById(id) as HTMLElement & {
          ready: Promise<{ preload(s: string): unknown }>;
        }
      ).ready;
    return [
      await (await made("shared")).preload("engine"),
      await (await made("alien")).preload("files"),
      await (await made("off")).preload("files"),
    ];
  });
  expect(await asked).toEqual([false, false, true]);
});

test("opens no socket to the site's remote ahead of the press, though the site agreed and leaves no variant that runs here", {
  tag: "@cross-browser",
}, async ({ page }) => {
  let sockets = 0;
  await page.routeWebSocket("wss://remote.test/**", () => void sockets++);
  let asked = () => {};
  let go = () => {};
  const downloading = new Promise<void>((resolve) => (asked = resolve));
  const gate = new Promise<void>((resolve) => (go = resolve));
  await page.route("**/blobs/**", async (route) => {
    asked();
    await gate;
    await route.continue();
  });
  const element =
    '<paidia-playground id="a" language="echo" base="/" editor="none" preload="engine">echo "a"</paidia-playground>';
  await open(page, [element], {
    settings: {
      sandbox: { consent: "site" },
      remotes: { default: { url: "wss://remote.test/" } },
    },
  });
  await downloading;
  await page.evaluate(() =>
    (globalThis as unknown as { configure(options: object): void }).configure({
      variants: { echo: "threads" },
    }),
  );
  go();
  // Nothing happens to wait for: the engine would start as soon as the files are there.
  await page.waitForTimeout(1500);
  expect(sockets).toBe(0);
  // The press goes there: the site agreed.
  await run(page, "a").click();
  await expect.poll(() => sockets).toBeGreaterThan(0);
});
