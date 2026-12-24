/**
 * The kernel's parts that a page loads at their first use (docs/plan.md D134): the HTML sink
 * (`chunks/html-<hash>.js`), for a server's Markdown or an inline frame, and the diagnosis of a
 * frame that never spoke (`chunks/diagnose-<hash>.js`). A page that needs neither requests
 * neither, and one whose request fails goes on without it: the words of a server are text, and a
 * frame that fails still says so with a frame's code.
 */
import { expect, type Page, test } from "@playwright/test";
import { ROWS } from "./markup-rows.ts";
import { FULL, NONE, openPage } from "./sites.ts";

/** The parts the page has requested, in order. */
function partsOf(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const part = /\/chunks\/(html|diagnose)-[^/]+\.js$/.exec(request.url())?.[1];
    if (part) asked.push(part);
  });
  return asked;
}

test("a server's Markdown loads the sink, and without it the words are text", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  const asked = partsOf(page);
  const names = Object.keys(ROWS);
  const hover = async (name: string) => {
    const row = page.locator(`#row${names.indexOf(name)}`);
    await row.locator(".pg-run").click();
    await expect(row.locator(".pg-output")).toContainText("from roles");
    return row.evaluate(async (el) => {
      type Lsp = { hover(at: number): Promise<{ text: string; html: string } | null> };
      type Ready = { ready: Promise<{ feature(name: "lsp"): Promise<Lsp> }> };
      const lsp = await (await (el as unknown as Ready).ready).feature("lsp");
      const { text = "", html = "" } = (await lsp.hover(1)) ?? {};
      const parsed = new DOMParser().parseFromString(html, "text/html").body;
      const elements = [...parsed.querySelectorAll("*")].map((e) => e.localName);
      return { text, elements, words: parsed.textContent };
    });
  };
  await openPage(page, `${FULL}/markup.html`);
  await page.locator("#row0 .pg-run").click();
  await expect(page.locator("#row0 .pg-output")).toContainText("from roles");
  expect(asked).toEqual([]);
  expect((await hover("bold and emphasis")).elements).toEqual(["p", "strong", "em"]);
  expect(asked).toEqual(["html"]);

  await page.route("**/chunks/html-*", (route) => route.abort());
  await page.reload();
  for (const name of ["bold and emphasis", "an image with a handler"]) {
    const words = ROWS[name] as string;
    expect(await hover(name), name).toEqual({ text: words, elements: ["p"], words });
  }

  // What the reader sees; resting the pointer is reliable in one browser.
  if (browserName !== "chromium") return;
  const row = page.locator(`#row${names.indexOf("an image with a handler")}`);
  await row
    .locator(".cm-line")
    .first()
    .hover({ position: { x: 20, y: 8 } });
  const tooltip = row.locator(".cm-lsp-documentation");
  await expect(tooltip).toHaveText(ROWS["an image with a handler"] as string);
  await expect(tooltip.locator(":not(p)")).toHaveCount(0);
});

test("an inline frame loads the sink, and without it has no document and starts nothing", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { frames } = (await (await page.request.get(`${NONE}/index.json`)).json()) as {
    frames: Record<string, string>;
  };
  const script = `
    import { configure } from "/element/define.js";
    const frames = ${JSON.stringify(frames)};
    const frameDocument = async (kind) => (await fetch("/" + frames[kind])).text();
    configure({ base: "/", frames: "inline", frameDocument });
    document.body.innerHTML = '<paidia-playground id="p" language="echo">echo "hi"</paidia-playground>';
  `;
  await page.route("**/inline.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: script }),
  );
  // The no-headers server: its pages have no headers to keep, so the page is served bare.
  await page.route("**/inline.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><title>inline</title><body><script type="module" src="/inline.js"></script>',
    }),
  );
  const asked = partsOf(page);
  const p = page.locator("#p");
  await openPage(page, `${NONE}/inline.html`);
  await p.locator(".pg-run").click();
  await expect(p.locator(".pg-output")).toContainText('hello, echo "hi"');
  expect(asked).toEqual(["html"]);

  const said: string[] = [];
  page.on("console", (m) => said.push(m.text()));
  await page.route("**/chunks/html-*", (route) => route.abort());
  await page.reload();
  await p.locator(".pg-run").click();
  const indicator = p.locator(".pg-indicator");
  await expect(indicator).toHaveAttribute("data-state", "failed", { timeout: 15_000 });
  // The reader's sentence; the load's own error, which each browser words, is on the console.
  const sentence = "The download failed. Check your connection and try again.";
  await expect(indicator).toHaveAttribute("title", sentence);
  await expect(p.locator(".pg-output .pg-status")).toHaveText(sentence);
  expect(said.filter((text) => /inline frame its document did not load/.test(text))).toHaveLength(
    1,
  );
  await expect(page.locator("iframe")).toHaveCount(0);
});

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
    await openPage(page, `${FULL}/markup.html`);
    await expect(row.locator(".pg-run")).toBeVisible();
    expect(asked).toEqual([]);
    await row.locator(".pg-run").click();
    await expect(row.locator(".pg-indicator")).toHaveAttribute("data-state", "failed", {
      timeout: 15_000,
    });
    return row.evaluate((el) => {
      type Failed = { playground: { state: { error?: { code: string; message: string } } } };
      const { code, message } = (el as unknown as Failed).playground.state.error ?? {};
      return `${code}: ${message}`;
    });
  };
  expect(await failure()).toMatch(/^frame-headers: .*without its own Content-Security-Policy/);
  expect(asked).toEqual(["diagnose"]);

  asked.length = 0;
  await page.route("**/chunks/diagnose-*", (route) => route.abort());
  expect(await failure()).toMatch(
    /^frame-silent: the sandbox frame .*\/frame\/wasm\/.* why is not known: the script that looks/,
  );
  expect(asked).toEqual(["diagnose"]);
});
