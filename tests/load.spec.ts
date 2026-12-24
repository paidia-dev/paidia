/**
 * When an element loads its implementation (docs/plan.md D110): its `load` attribute.
 * `visible` (the default) within one viewport of the visible area, `idle`, `click` on the
 * first pointer, focus or key in it, `eager` at once; a method, a view of a playground and a
 * cell built on another load it at once. The page is the spec's own, on the full-headers
 * server's origin, so the element and the echo fixture come from the built directory.
 *
 * And what a second visit asks the server for: the files whose name stays (D218).
 */
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { hasFixedName } from "../packages/build/fixed-names.ts";
import { startTestServer } from "../packages/testing/serve.ts";
import { FULL, serveFile, servePage, openPage, shareLink } from "./sites.ts";

const code = (text: string) => `<pre><code>${text}</code></pre>`;

/** The page: each element given as markup, with gaps between them as tall as `gap` viewports. */
async function open(page: Page, body: string, hash = ""): Promise<void> {
  await serveFile(
    page,
    `${FULL}/load-test.css`,
    "text/css",
    ".gap { height: 400vh; } .near { height: 50vh; } .box { height: 90vh; overflow: auto; }",
  );
  await servePage(
    page,
    `${FULL}/load-test.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>load</title>',
      '<link rel="stylesheet" href="/element/static.css">',
      '<link rel="stylesheet" href="/load-test.css">',
      '<script type="module" src="/element/define.js"></script></head>',
      `<body><main>${body}</main></body></html>`,
    ].join("\n"),
  );
  await openPage(page, `${FULL}/load-test.html${hash}`);
  await page.waitForFunction(() => customElements.get("paidia-playground") !== undefined);
}

/** Whether the element has made its model: its implementation is there. */
const loaded = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      (document.getElementById(id) as { playground?: unknown } | null)?.playground !== undefined,
    id,
  );

const playground = (id: string, attributes = "") =>
  `<paidia-playground id="${id}" language="echo" base="/" ${attributes}>${code(`echo "${id}"`)}</paidia-playground>`;

test("by default an element loads when it comes within one viewport, not before", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    [
      playground("top"),
      '<div class="near"></div>',
      playground("close"),
      '<div class="gap"></div>',
      playground("far"),
    ].join("\n"),
  );
  await expect.poll(() => loaded(page, "top")).toBe(true);
  await expect.poll(() => loaded(page, "close")).toBe(true);
  await page.waitForTimeout(1000);
  expect(await loaded(page, "far")).toBe(false);
  await page.locator("#far").scrollIntoViewIfNeeded();
  await expect.poll(() => loaded(page, "far")).toBe(true);
  await expect(page.locator("#far .pg-toolbar")).toBeVisible();
});

test("`idle` and `eager` load far from view; `click` waits for the reader", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    [
      playground("click", 'load="click"'),
      '<div class="gap"></div>',
      playground("idle", 'load="idle"'),
      playground("eager", 'load="eager"'),
    ].join("\n"),
  );
  await expect.poll(() => loaded(page, "idle")).toBe(true);
  await expect.poll(() => loaded(page, "eager")).toBe(true);
  await page.waitForTimeout(1000);
  expect(await loaded(page, "click")).toBe(false);
  await page.locator("#click pre").click();
  await expect.poll(() => loaded(page, "click")).toBe(true);
});

test("a method, a changed `load`, a view and a cell built on it load an element at once", async ({
  page,
}) => {
  await open(
    page,
    [
      '<paidia-output id="view" for="shown" output="run"></paidia-output>',
      playground("built", 'depends-on="base"'),
      '<div class="gap"></div>',
      playground("shown", "hidden"),
      playground("base"),
      playground("called"),
      playground("changed"),
    ].join("\n"),
  );
  // The view near the top loads the hidden playground it shows; the cell, the one it builds on.
  await expect.poll(() => loaded(page, "shown")).toBe(true);
  await expect
    .poll(() => page.evaluate(() => document.getElementById("view")?.matches(":state(mounted)")))
    .toBe(true);
  await expect.poll(() => loaded(page, "base")).toBe(true);
  await page.waitForTimeout(500);
  expect(await loaded(page, "called")).toBe(false);
  await page.evaluate(() => (document.getElementById("called") as { ready?: unknown }).ready);
  expect(await loaded(page, "called")).toBe(true);
  expect(await loaded(page, "changed")).toBe(false);
  await page.evaluate(() => document.getElementById("changed")?.setAttribute("load", "eager"));
  await expect.poll(() => loaded(page, "changed")).toBe(true);
});

test("a button with `command` loads the playground far below and is the reader's press there", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    [
      '<button type="button" commandfor="far" command="--run">Run it</button>',
      '<div class="gap"></div>',
      playground("far"),
    ].join("\n"),
  );
  test.skip(await page.evaluate(() => !("CommandEvent" in globalThis)), "no Invoker Commands");
  // Who ran it, as the page hears it.
  await page.evaluate(() => {
    const said: string[] = [];
    Object.assign(globalThis, { said });
    document.getElementById("far")?.addEventListener("playground-items", (event) => {
      said.push((event as CustomEvent<{ run: { by: string } }>).detail.run.by);
    });
  });
  await page.waitForTimeout(500);
  expect(await loaded(page, "far")).toBe(false);
  await page.getByRole("button", { name: "Run it" }).click();
  await expect(page.locator("#far .pg-output")).toContainText("far");
  expect(await page.evaluate(() => (globalThis as unknown as { said: string[] }).said)).toContain(
    "reader",
  );
});

test("a share link brings its playground into the window, once, and leaves the focus", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const shared = playground("far", 'share label="Shared"');
  const gap = '<div class="gap"></div>';
  // The address may name several: the first on the page is the one.
  const link = `#${shareLink("after", "echo after")}&${shareLink("far", 'echo "from the link"')}`;
  const far = page.locator("#far");
  for (const [place, body] of [
    ["the page", shared],
    ["above another the address names", `${shared}${gap}${playground("after", "share")}`],
    ["below a read-only one it names", `${playground("after", "share readonly")}${gap}${shared}`],
    ["a box that scrolls", `<div class="box">${gap}${shared}${gap}</div>`],
    ["a closed section", `<details><summary>More</summary>${shared}</details>`],
    ["a tab not shown", `<paidia-tabs>${playground("first")}${shared}</paidia-tabs>`],
  ] as const)
    await test.step(place, async () => {
      // A page of its own each time: the same address with a fragment would load nothing anew.
      await openPage(page, "about:blank");
      await open(page, `${gap}${body}${gap}`, link);
      await expect(far.locator(".cm-content")).toContainText("from the link");
      await expect(far).toBeInViewport();
      expect(await far.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeLessThan(
        80,
      );
      expect(await page.evaluate(() => document.activeElement?.localName)).toBe("body");
      // Once: the reader's own scrolling stands.
      await page.evaluate(() => scrollTo(0, 0));
      await page.evaluate(() => document.getElementById("far")?.setAttribute("scope", "other"));
      await expect(far).not.toBeInViewport();
    });
  await test.step("a reader who has scrolled stays", async () => {
    await openPage(page, "about:blank");
    await serveFile(page, `${FULL}/scrolled.js`, "text/javascript", "scrollTo(0, 50);");
    await open(page, `${gap}${gap}<script src="/scrolled.js"></script>${shared}`, link);
    await expect.poll(() => loaded(page, "far")).toBe(true);
    await expect(far.locator(".pg-toolbar")).toBeAttached();
    expect(await page.evaluate(() => scrollY)).toBe(50);
  });
  await test.step("also one who has scrolled the box it is in", async () => {
    await openPage(page, "about:blank");
    const script = "document.querySelector('.box').scrollTop = 50;";
    await serveFile(page, `${FULL}/scrolled-box.js`, "text/javascript", script);
    const box = `<div class="box">${gap}${shared}</div><script src="/scrolled-box.js"></script>`;
    await open(page, box, link);
    await expect.poll(() => loaded(page, "far")).toBe(true);
    await expect(far.locator(".pg-toolbar")).toBeAttached();
    expect(await page.locator(".box").evaluate((box) => box.scrollTop)).toBe(50);
  });
});

test("a share link opens where the site says `share` for all, and in neither of two with one id (D228)", async ({
  page,
}) => {
  const script = `import { configure } from "/element/define.js"; configure({ defaults: { share: true } });`;
  await serveFile(page, `${FULL}/share-all.js`, "text/javascript", script);
  const all = `<script type="module" src="/share-all.js"></script><div class="gap"></div>`;
  const no = playground("no", 'share="false"');
  const [far, twin] = [playground("far"), playground("twin")];
  const names = ["no", "far", "twin"].map((id) => shareLink(id, 'echo "from the link"'));
  await open(page, `${all}${no}${far}${twin}${twin}`, `#${names.join("&")}`);
  await expect(page.locator("#far .cm-content")).toContainText("from the link");
  await expect(page.locator("#far")).toBeInViewport();
  for (const one of [page.locator("#twin").first(), page.locator("#twin").last()]) {
    await expect(one.locator(".cm-content")).toContainText("twin");
    await expect(one.locator(".cm-content")).not.toContainText("from the link");
  }
  await expect(page.locator("#no .cm-content")).toContainText('echo "no"');
});

test("an empty view in a rounded clip inside a flex item still loads when near", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // WebKit reports a zero-area target there as not intersecting, though it is in view.
  await open(
    page,
    [
      "<style>",
      ".lead { height: 200.4px; }",
      ".row { display: flex; flex-wrap: wrap; gap: 4px 12px; }",
      ".tag { flex: 0 0 4.5rem; }",
      ".clip { flex: 1 1 16rem; overflow: hidden; border: 1px solid; border-radius: 6px; min-width: 0; }",
      ".fill { height: 142.2px; }",
      ".rule { border-top: 1px solid; }",
      "</style>",
      playground("shown", 'load="click"'),
      '<div class="lead"></div>',
      '<div class="row"><div class="tag">In</div><div class="clip"><div class="fill"></div>',
      '<div class="rule"><paidia-output id="view" for="shown" output="run" controls></paidia-output></div></div></div>',
      '<div class="gap"></div>',
    ].join("\n"),
  );
  await expect(page.locator("#view .pg-run")).toBeVisible();
});

test("a second visit asks the server only for files with a name that stays", async ({
  context,
}) => {
  // In Chromium alone: `openPage` listens to requests, for which Playwright's Firefox passes its cache by, and
  // its WebKit keeps no file that a script fetched. A server of its own: its log holds this page's requests alone.
  const dir = process.env["E2E_DIR"] ?? join(import.meta.dirname, "..", ".cache", "e2e");
  const server = await startTestServer({ dir });
  const visit = async () => {
    const page = await context.newPage();
    await openPage(page, `${server.url}/element.html`);
    await page.locator("#first .pg-run").click();
    await expect(page.locator("#first .pg-output")).toContainText("one");
    await page.close();
    return server.requests().map((line) => line.replace(/^\w+ \//, ""));
  };
  try {
    const first = await visit();
    for (const directory of ["blobs/", "chunks/", "frame/"])
      expect(
        first.some((path) => path.startsWith(directory)),
        directory,
      ).toBe(true);
    const second = await visit();
    expect(second).toContain("element/define.js");
    expect(second.filter((path) => !hasFixedName(path))).toEqual([]);
  } finally {
    await server.close();
  }
});
