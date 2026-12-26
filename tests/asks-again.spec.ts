/**
 * What did not load is asked for again (docs/plan.md D247), in the page: the element's code, the
 * package, the editor, its colours and a feature. Each file is refused once or for a while; then the
 * reader's next turn, or the browser's `online`, brings it, and nothing runs that nobody pressed for.
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, openPage, servePage } from "./sites.ts";

/** Refuses the requests for the paths that `which` names, until `back()`; `asked` lists them. */
async function refuse(page: Page, which: RegExp) {
  const asked: string[] = [];
  let away = true;
  await page.route(
    (url) => which.test(url.pathname),
    (route) => {
      asked.push(new URL(route.request().url()).pathname);
      return away ? route.abort() : route.fallback();
    },
  );
  return {
    asked,
    back: () => {
      away = false;
    },
  };
}

/** Opens a page with one playground; `online()` is what the browser says when the network is back. */
async function open(page: Page, attributes: string, before = "") {
  await servePage(
    page,
    `${FULL}/asks-again.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>again</title>',
      '<link rel="stylesheet" href="/element/static.css">',
      '<script type="module" src="/element/define.js"></script></head><body><main>',
      `${before}<paidia-playground id="a" language="echo" base="/" ${attributes}>`,
      '<pre><code>echo "a"</code></pre></paidia-playground></main></body></html>',
    ].join("\n"),
  );
  await openPage(page, `${FULL}/asks-again.html`);
}
const online = (page: Page) => page.evaluate(() => void dispatchEvent(new Event("online")));
const run = (page: Page) => page.locator("#a .pg-run");
const output = (page: Page) => page.locator("#a .pg-output");

test("an element whose code did not load asks again at a press in it, or once at online, and runs nothing", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const said: string[] = [];
  page.on("console", (m) => m.type() === "error" && said.push(m.text()));
  const net = await refuse(page, /\/chunks\/playground-[^/]*\.js$/);
  await open(page, 'load="eager"');
  await expect
    .poll(() => said.filter((t) => t.includes('<paidia-playground id="a">')))
    .toHaveLength(1);
  const first = net.asked.length;
  await page.waitForTimeout(700);
  // Nothing asks by itself.
  expect(net.asked).toHaveLength(first);
  await online(page);
  await expect.poll(() => net.asked.length).toBeGreaterThan(first);
  net.back();
  await page.locator("#a code").click();
  await expect(run(page)).toBeEnabled();
  expect(said.filter((t) => t.includes("<paidia-playground"))).toHaveLength(1);
  // The press that brought the playground is no press of Run.
  await page.waitForTimeout(300);
  await expect(output(page)).not.toHaveAttribute("data-status", /ok|running/);
  await run(page).click();
  await expect(output(page)).toHaveAttribute("data-status", "ok");
});

test("a package that did not come is asked for at the next Run, and the editor comes with it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const net = await refuse(page, /\/index\.json$/);
  await open(page, 'load="eager"');
  await expect(page.locator("#a .pg > .pg-status-failed")).toHaveText(
    "The download failed. Check your connection and try again.",
  );
  net.back();
  await run(page).click();
  await expect(output(page)).toHaveAttribute("data-status", "ok");
  await expect(page.locator("#a .cm-content")).toBeVisible();
  await expect(page.locator("#a .pg > .pg-status-failed")).toHaveCount(0);
});

test("the editor is asked for at each turn to the code, and the reader reads why it is not there", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const net = await refuse(page, /\/chunks\/editor-[^/]*\.js$/);
  await open(page, 'load="eager"');
  const failure = page.locator("#a .pg > .pg-status-failed");
  await expect(failure).toHaveText("The download failed. Check your connection and try again.");
  const code = page.locator("#a .pg-editor");
  for (let i = 0; i < 4; i++) {
    const before = net.asked.length;
    await code.click();
    await expect.poll(() => net.asked.length).toBeGreaterThan(before);
    await expect(failure).toBeVisible();
  }
  net.back();
  await code.click();
  await expect(page.locator("#a .cm-content")).toBeVisible();
  await expect(failure).toHaveCount(0);
});

test("a grammar that does not come leaves an editor without colours, which gets them at a later turn", async ({
  page,
}) => {
  const net = await refuse(page, /tmLanguage/);
  await open(page, 'load="eager"');
  const text = page.locator("#a .cm-content");
  await expect(text).toBeVisible();
  await expect(text.locator("[class*='tok-'], [class*='pg-t']")).toHaveCount(0);
  net.back();
  await text.click();
  await page.keyboard.type("echo 1\n");
  await expect.poll(() => text.locator(".cm-line span").count()).toBeGreaterThan(0);
});

test("a feature that did not come is asked for again: the reader's kept code shows and new code is kept", async ({
  page,
}) => {
  await open(page, 'load="eager" storage="local"');
  const text = page.locator("#a .cm-content");
  await text.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type('echo "kept"');
  const stored = () => page.evaluate(() => JSON.stringify({ ...localStorage }));
  await expect.poll(stored).toContain("kept");
  const net = await refuse(page, /\/chunks\/stored-[^/]*\.js$/);
  await page.reload();
  await expect(text).toContainText('echo "a"');
  net.back();
  await text.click();
  await expect(text).toContainText('echo "kept"');
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type('echo "newer"');
  await expect.poll(stored).toContain("newer");
});

test("a store that comes after the reader typed asks which to keep, and writes nothing over what it holds", async ({
  page,
}) => {
  await open(page, 'load="eager" storage="local"');
  const text = page.locator("#a .cm-content");
  const stored = () => page.evaluate(() => JSON.stringify({ ...localStorage }));
  await text.click();
  await page.keyboard.type("an hour's work");
  await expect.poll(stored).toContain("an hour's work");
  const net = await refuse(page, /\/chunks\/stored-[^/]*\.js$/);
  await page.reload();
  await expect(text).toContainText('echo "a"');
  await text.click();
  await page.keyboard.type("x");
  const missed = net.asked.length;
  net.back();
  await online(page);
  await expect.poll(() => net.asked.length).toBeGreaterThan(missed);
  await expect(page.getByRole("button", { name: "Keep this one" })).toBeVisible();
  await page.keyboard.type("y");
  // Long enough for what is typed now to be saved.
  await page.waitForTimeout(1500);
  expect(await stored()).toContain("an hour's work");
  await page.reload();
  await expect(text).toContainText("an hour's work");
});

test("a router that replaces the body leaves the engine warm, and a frame taken out is replaced at once", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const said: string[] = [];
  page.on("console", (m) => m.type() === "error" && said.push(m.text()));
  await open(page, 'load="eager"');
  await run(page).click();
  await expect(output(page)).toHaveAttribute("data-status", "ok");
  const frames = () => page.evaluate(() => document.querySelectorAll("iframe[title]").length);
  /** Runs the playground of a page that a script made, and says how long that took. */
  const again = async (id: string) => {
    await expect(page.locator(`#${id} .pg-run`)).toBeEnabled();
    return page.evaluate(async (name) => {
      const element = document.getElementById(name) as HTMLElement & {
        ready: Promise<{ run(): Promise<{ outputs: Record<string, { status: string }> }> }>;
      };
      const model = await element.ready;
      const began = performance.now();
      const { outputs } = await model.run();
      return { took: performance.now() - began, status: Object.values(outputs)[0]?.status };
    }, id);
  };
  const next = (id: string) =>
    page.evaluate((name) => {
      const body = document.createElement("body");
      const element = document.createElement("paidia-playground");
      for (const [key, value] of Object.entries({ language: "echo", base: "/", load: "eager" }))
        element.setAttribute(key, value);
      element.id = name;
      element.innerHTML = '<pre><code>echo "b"</code></pre>';
      body.append(element);
      document.body.replaceWith(body);
    }, id);
  await next("b");
  expect(await frames()).toBe(1);
  const warm = await again("b");
  expect(warm.status).toBe("ok");
  expect(warm.took).toBeLessThan(500);
  // One that takes the frame out as well.
  await page.evaluate(() => {
    for (const frame of document.querySelectorAll("iframe[title]")) frame.remove();
  });
  const anew = await again("b");
  expect(anew.status).toBe("ok");
  expect(anew.took).toBeLessThan(1_900);
  expect(said).toEqual([]);
});
