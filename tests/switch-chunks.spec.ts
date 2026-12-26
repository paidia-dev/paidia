/**
 * When a page downloads a security switch (docs/plan.md D119, D134). Each switch's page side is a
 * chunk of its own, `chunks/sandbox-<switch>-<hash>.js`. A page requests it for the values that
 * need it (`loads` of the switch's `validate.ts`) and at the moment the switch names (`at`):
 * before an engine, or at the first use. Each switch is run at its default and lowered, on the
 * directory built for that value (tests/prepare.ts).
 *
 * A chunk that does not arrive stops what asked for it: the engine does not start, a marked
 * playground does not run, a hover has no HTML. It never falls back to a start without the switch.
 */
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";
import {
  AUTORUN_FULL,
  FULL,
  loseScripts,
  NETWORK_FULL,
  RENDERERS_FULL,
  openPage,
} from "./sites.ts";

const dir = `${process.env["E2E_DIR"] ?? join(import.meta.dirname, "..", ".cache", "e2e")}-markup`;
let markup: TestServer;
test.beforeAll(async () => {
  markup = await startTestServer({ dir });
});
test.afterAll(async () => {
  await markup.close();
});

/** The switches whose chunk the page has requested, in order. */
function switchesOf(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const id = /\/chunks\/sandbox-([a-z]+)-[^/]+\.js$/.exec(request.url())?.[1];
    if (id) asked.push(id);
  });
  return asked;
}

async function run(playground: Locator, text: string): Promise<void> {
  await playground.locator(".pg-run").click();
  await expect(playground.locator(".pg-output")).toContainText(text);
}

/** The HTML of the language server's answer at the start of the text; the error's words if it failed. */
const hover = (playground: Locator) =>
  playground.evaluate(async (el) => {
    type Lsp = { hover(at: number): Promise<{ html: string } | null> };
    type Ready = { ready: Promise<{ feature(name: "lsp"): Promise<Lsp> }> };
    const lsp = await (await (el as unknown as Ready).ready).feature("lsp");
    return lsp.hover(1).then(
      (found) => found?.html ?? "",
      (error: Error) => `error: ${error.message}`,
    );
  });

test("a page at the default loads no switch, before and after an engine and a server's Markdown", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const asked = switchesOf(page);
  await openPage(page, `${FULL}/markup.html`);
  await run(page.locator("#row0"), "from roles");
  expect(await hover(page.locator("#row0"))).not.toBe("");
  expect(asked).toEqual([]);
});

test("autorun loads for a playground that carries the mark, and never where the site is off", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const asked = switchesOf(page);
  await openPage(page, `${FULL}/autorun.html`);
  await expect(page.locator("#first .pg-output")).toContainText('echo "first"');
  expect(asked).toEqual(["autorun"]);

  asked.length = 0;
  await openPage(page, `${AUTORUN_FULL}/autorun.html`);
  await run(page.locator("#first"), 'echo "first"');
  expect(asked).toEqual([]);
});

for (const { id, url, at, output } of [
  { id: "network", url: `${NETWORK_FULL}/network.html`, at: "#own", output: "listed" },
  { id: "renderers", url: `${RENDERERS_FULL}/renderers.html`, at: "#rich", output: "rich" },
]) {
  test(`${id}, lowered, loads before the engine, which does not start without it`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const asked = switchesOf(page);
    await openPage(page, url);
    await expect(page.locator(`${at} .pg-run`)).toBeVisible();
    expect(asked).toEqual([]);
    await run(page.locator(at), output);
    expect(asked).toEqual([id]);

    // The same page, its chunk refused. The console says why, the page that the engine did not start.
    const said: string[] = [];
    page.on("console", (m) => said.push(m.text()));
    const frames: string[] = [];
    page.on("request", (request) => {
      if (/\/frame\//.test(request.url())) frames.push(request.url());
    });
    await loseScripts(page, `**/chunks/sandbox-${id}-*`);
    await page.reload();
    await page.locator(`${at} .pg-run`).click();
    const indicator = page.locator(`${at} .pg-indicator`);
    await expect(indicator).toHaveAttribute("data-state", "failed", { timeout: 15000 });
    await expect(indicator).toHaveAttribute("title", /^The download failed\./);
    expect(said.filter((text) => text.includes(`"${id}" did not load`))).toHaveLength(1);
    expect(frames).toEqual([]);
  });
}

test("markup at text loads at the first Markdown answer, and without it there is no HTML", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const asked = switchesOf(page);
  await openPage(page, `${markup.url}/markup.html`);
  const row = page.locator("#row0");
  await run(row, "from roles");
  expect(asked).toEqual([]);
  expect(await hover(row)).not.toMatch(/^error/);
  expect(asked).toEqual(["markup"]);

  await page.route("**/chunks/sandbox-markup-*", (route) => route.abort());
  await page.reload();
  await run(row, "from roles");
  expect(await hover(row)).toMatch(/^error: .*"markup" did not load/);
});
