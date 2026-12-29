/**
 * The npm package's `dist/` in a site's own bundle (docs/plan.md D135; the pages are
 * tests/consumers/vite/src/bundle): one kernel and one CodeMirror for the model, the elements and
 * the site, the default's escape table where another bundler built the kernel, a second copy that
 * does not start, a page that a reader opens from a disk, and a wrapper beside a script tag, which works. And two
 * sites of the Vite plugin whose playgrounds are not at `/paidia/` (src/moved).
 *
 * Needs E2E_FRAMEWORKS (the built site), which the `e2e-sites` check and the `e2e` command set.
 */
import { expect, type Page, test } from "@playwright/test";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { playground } from "../packages/testing/index.ts";
import { startTestServer } from "../packages/testing/serve.ts";
import { checkAttempts, escapeRows, escapeTable } from "./escape-table.ts";
import { FRAMEWORKS, isIconNotice, openPage } from "./sites.ts";

test.skip(!process.env["E2E_FRAMEWORKS"], "no wrapper site (E2E_FRAMEWORKS)");

/** What the page's console said, but for the browsers' own notes on frames and their request for an icon. */
const consoleOf = (page: Page) => {
  const found: string[] = [];
  const benign = /Layout was forced before the page was fully loaded|Ignoring .x-frame-options./i;
  page.on("console", (m) => {
    if (benign.test(m.text()) || isIconNotice(m)) return;
    if (m.type() === "error" || m.type() === "warning" || /Content.Security.Policy/i.test(m.text()))
      found.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => found.push(`pageerror: ${e.message}`));
  return found;
};

test("a bundle of the model, the elements and the site's CodeMirror holds one of each", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const said = consoleOf(page);
  // By address: WebKit reports a script once for its preload and once for its import.
  const scripts = new Map<string, Promise<string>>();
  page.on("response", (r) => {
    if (r.url().includes("/assets/") && !scripts.has(r.url())) scripts.set(r.url(), r.text());
  });
  await openPage(page, `${FRAMEWORKS}/bundle/`);

  await test.step("the model runs", async () => {
    await expect(page.locator("#model")).toHaveText("ok");
    // `bindShared()` of the package put its result into the page's map.
    await expect(page.locator("#model")).toHaveAttribute("data-shared", "run");
  });

  await test.step("the elements read what `configure` of `paidia` set", async () => {
    await expect(page.locator("#remote .pg-run")).toContainText("Run on run.example.org");
  });

  await test.step("the site's extension acts in the editor", async () => {
    const editor = page.locator("#lesson .cm-content");
    await editor.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(" typed");
    await expect(editor).toHaveText('echo "lesson" TYPED');
  });

  await test.step("one file holds the kernel's settings", async () => {
    // A text that only `kernel/config.ts` has.
    const settings = "name the site's remotes once, before any playground runs";
    const texts = await Promise.all(scripts.values());
    expect(texts.filter((text) => text.includes(settings))).toHaveLength(1);
    expect(texts.join("\n").split(settings)).toHaveLength(2);
  });

  // Trusted Types are enforced with the framework's one policy: a violation is a console error.
  expect(said).toEqual([]);
});

for (const [name, path] of [
  ["a bundle of the model and the elements", "bundle"],
  ["the page of a wrapper", "react"],
] as const)
  test(`${name}: a hostile package cannot get out (the default's table)`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await openPage(page, `${FRAMEWORKS}/${path}/`);
    await page.evaluate(() => customElements.whenDefined("paidia-playground"));
    await page.evaluate(() => {
      const element = document.createElement("paidia-playground");
      element.id = "hostile";
      element.setAttribute("language", "escape");
      element.setAttribute("base", "/paidia/");
      element.textContent = "attempts";
      document.body.prepend(element);
    });
    const table = escapeTable("frame");
    checkAttempts(await escapeRows(page, "#hostile"), table);
    expect(await page.locator("iframe").first().getAttribute("sandbox")).toBe("allow-scripts");
    const seen = await page.evaluate(async () => ({
      caches: "caches" in window ? await caches.keys() : [],
      databases: (await indexedDB.databases()).map((d) => d.name),
    }));
    expect(seen.caches).not.toContain(table.pageMustNotSee.caches);
    expect(seen.databases).not.toContain(table.pageMustNotSee.databases);
  });

test("a bundle with the languages of a pack runs from a disk, with the site's own extension (D251)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const said = consoleOf(page);
  const elsewhere: string[] = [];
  page.on("request", (request) => {
    if (!/^(?:file|blob|data|about):/.test(request.url())) elsewhere.push(request.url());
  });
  const file = join(process.env["E2E_FRAMEWORKS"] ?? "", "offline", "index.html");
  await openPage(page, pathToFileURL(file).href);
  expect((await playground(page, "#lesson").run("run")).status).toBe("ok");
  await expect(page.locator('#lesson .cm-editor[data-own="yes"]')).toBeVisible();
  // Before the hostile package runs: some browsers name its attempts on the console. Firefox tells of the order of its
  // own microtasks where a page's modules are one script.
  expect(said.filter((line) => !line.includes("execution of microtasks"))).toEqual([]);
  checkAttempts(await escapeRows(page, "#hostile"), escapeTable("frame"));
  expect(elsewhere).toEqual([]);
});

test("a second copy on the page does not start, and the first runs on", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const said = consoleOf(page);
  await openPage(page, `${FRAMEWORKS}/two-copies/`);
  const first = playground(page, "#first");
  await page.locator("#first .pg-run").click();
  expect(await first.settled("run")).toMatchObject({ status: "ok" });

  await page.locator("#second").click();
  const refused =
    /^two-copies: Paidia \S+ from cdn\/ runs on this page, and a second copy \(\S+ from dist\/\) does not start/;
  await expect(page.locator("#configured")).toHaveText(refused);
  await expect(page.locator("#ran")).toHaveText(refused);

  await page.locator("#first .pg-run").click();
  expect(await first.settled("run")).toMatchObject({ status: "ok" });
  expect(said).toEqual([
    expect.stringMatching(/^warning: paidia: another copy of the framework defined <paidia-/),
    expect.stringMatching(
      /^error: Paidia .+ runs on this page, and a second copy .+ does not start/,
    ),
  ]);
});

test("a wrapper from npm beside a script tag uses the elements the page has", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const said = consoleOf(page);
  await openPage(page, `${FRAMEWORKS}/tag-and-wrapper/`);
  await page.locator("#lesson .pg-run").click();
  expect(await playground(page, "#lesson").settled("run")).toMatchObject({ status: "ok" });
  await expect(page.locator("#engine")).not.toHaveText("none");
  // It is the script tag's kernel that runs.
  const kernel = await page.evaluate(
    () =>
      (globalThis as unknown as Record<symbol, { tree: string }>)[Symbol.for("paidia.kernel")]
        ?.tree,
  );
  expect(kernel).toBe("cdn/");
  expect(said).toEqual([expect.stringMatching(/^warning: paidia: another copy of the framework/)]);
});

for (const [name, at, playgrounds] of [
  ["below Vite's own base", "vite-base/docs/", "/docs/paidia/"],
  ["at the plugin's base", "plugin-base/", "/play/"],
] as const)
  test(`a bundle of the Vite plugin's finds the playgrounds ${name}`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const [site = "", path = ""] = at.split("/");
    const server = await startTestServer({
      dir: join(process.env["E2E_FRAMEWORKS"] ?? "", "moved", site),
      mode: "site",
    });
    try {
      const said = consoleOf(page);
      await openPage(page, `${server.url}/${path === "" ? "" : `${path}/`}`);
      await page.locator("#lesson .pg-run").click();
      expect(await playground(page, "#lesson").settled("run")).toMatchObject({ status: "ok" });
      const asked = server.requests();
      expect(asked).toContain(`GET ${playgrounds}index.json`);
      expect(asked.filter((request) => request.startsWith("GET /paidia/"))).toEqual([]);
      expect(said).toEqual([]);
    } finally {
      await server.close();
    }
  });
