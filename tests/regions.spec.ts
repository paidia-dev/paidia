/**
 * The view's places and tables (docs/plan.md D106, D140): the toolbar keeps a control's line while
 * its controls load, and a region (the input fields) comes below the code, so neither moves the
 * code's box when its chunk arrives. The site's item view draws its kind for the site's own code
 * only: a foreign program's item of that kind gets the built-in drawing (D109, D124).
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, serveFile, servePage } from "./sites.ts";

const PAGE = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>regions</title>',
  '<link rel="stylesheet" href="/element/static.css">',
  '<script type="module" src="/element/define.js"></script></head>',
  "<body><main>",
  '<paidia-playground id="p" language="echo" base="/" inputs toolbar="copy"><pre><code>hello</code></pre></paidia-playground>',
  "</main></body></html>",
].join("\n");

test("a lazy control's and a region's chunks arrive late: the code's box stays where it was", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(page, `${FULL}/regions-test.html`, PAGE);
  // Copy's chunk and the fields' chunk are held until the code's box is measured.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const holding = new Set<string>();
  const chunk = /\/element\/(copy|input-fields)-[\w-]{8}\.js$/;
  await page.route(chunk, async (route) => {
    holding.add(chunk.exec(route.request().url())?.[1] ?? "");
    await held;
    await route.continue();
  });
  await page.goto(`${FULL}/regions-test.html`);
  const p = page.locator("#p");
  await expect(p.locator(".pg-toolbar")).toBeVisible();
  await expect.poll(() => [...holding].sort()).toEqual(["copy", "input-fields"]);
  // Where the code starts: the editor may replace the page's text meanwhile, as tall or not.
  const code = async () => {
    const box = await p.locator(".pg-editor").boundingBox();
    return [box?.x, box?.y];
  };
  const before = await code();
  await expect(p.getByRole("button", { name: "Copy", exact: true })).toHaveCount(0);
  await expect(p.locator(".pg-input")).toHaveCount(0);
  release();
  await expect(p.getByRole("button", { name: "Copy", exact: true })).toBeVisible();
  await expect(p.locator(".pg-input")).toBeVisible();
  expect(await code()).toEqual(before);
});

/** A share link's fragment: deflate-raw, then base64url (core/storage.ts). */
async function payload(page: Page, text: string): Promise<string> {
  return page.evaluate(async (code) => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ language: "echo", files: [{ name: "main", text: code }] }),
    );
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    return btoa(String.fromCharCode(...out))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  }, text);
}

// The site draws echo's own kind itself, in a script of its own.
const SITE_VIEW_SCRIPT = [
  'import { defineItemView } from "/element/index.js";',
  'import { schema } from "/element/items.js";',
  "defineItemView({",
  '  kind: "application/vnd.echo.shout+json",',
  "  schema: schema.object({ text: schema.string() }),",
  "  view(host, item) {",
  '    const line = document.createElement("p");',
  '    line.className = "site-shout";',
  "    line.textContent = item.data.text;",
  "    host.append(line);",
  "    return { update: (next) => { line.textContent = next.data.text; }, destroy: () => line.remove() };",
  "  },",
  "});",
].join("\n");

// The page: the site's view, and `f` takes a share link.
const SITE_VIEW = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>site view</title>',
  '<script type="module" src="/site-view.js"></script>',
  '<script type="module" src="/element/define.js"></script></head>',
  "<body><main>",
  '<paidia-playground id="own" language="echo" base="/"><pre><code>echo "own"</code></pre></paidia-playground>',
  '<paidia-playground id="f" language="echo" base="/" share="f"><pre><code>echo "page"</code></pre></paidia-playground>',
  "</main></body></html>",
].join("\n");

test("a foreign program's item of the site's kind never reaches the site's view", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await serveFile(page, `${FULL}/site-view.js`, "text/javascript", SITE_VIEW_SCRIPT);
  await servePage(page, `${FULL}/site-view-test.html`, SITE_VIEW);
  await page.goto(`${FULL}/site-view-test.html`);
  const link = await payload(page, 'echo "from the link"');
  await page.goto("about:blank");
  await page.goto(`${FULL}/site-view-test.html#pg.f=${link}`);
  // A press agrees only to the text it saw (D115): Run is pressed once the code is the one meant,
  // the link's after its chunk has read it.
  const rich = async (id: string, code: string) => {
    const p = page.locator(`#${id}`);
    await expect
      .poll(() => p.evaluate((el) => (el as unknown as { value: string }).value))
      .toContain(code);
    await p.locator(".pg-run").click();
    await expect(p.locator(".pg-output")).toContainText("echo");
    await p.locator(".pg-tab", { hasText: "Rich" }).click();
    return p;
  };
  // The site's own code: its view draws the item, in the element's light DOM.
  await rich("own", 'echo "own"');
  await expect(page.locator("#own > [data-pg-item] .site-shout")).toHaveText('echo "own"');
  // The link's code: the built-in drawing, the item's text alternative; the site's view never runs.
  const foreign = await rich("f", "from the link");
  await expect(foreign.locator(".pg-item-unknown")).toContainText("needs a renderer");
  await expect(page.locator(".site-shout")).toHaveCount(1);
});
