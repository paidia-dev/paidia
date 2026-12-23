/**
 * The view's places and tables (docs/plan.md D106, D140): the toolbar keeps a control's line while
 * its controls load, and a region (the input fields) comes below the code, so neither moves the
 * code's box when its chunk arrives. The site's item view draws its kind for the site's own code
 * only: a foreign program's item of that kind gets the built-in drawing (D109, D124).
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, serveFile, servePage, openPage } from "./sites.ts";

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
  await openPage(page, `${FULL}/regions-test.html`);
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

// The site draws one kind of a package itself, in a script of its own: `text` is what it shows of
// `item`.
const siteViewScript = (kind: string, schema: string, text: string) =>
  [
    'import { defineItemView } from "/element/index.js";',
    'import { schema } from "/element/items.js";',
    "defineItemView({",
    `  kind: ${JSON.stringify(kind)},`,
    `  schema: ${schema},`,
    "  view(host, item) {",
    '    const line = document.createElement("p");',
    '    line.className = "site-shout";',
    `    line.textContent = ${text};`,
    "    host.append(line);",
    `    return { update: (item) => { line.textContent = ${text}; }, destroy: () => line.remove() };`,
    "  },",
    "});",
  ].join("\n");

// The page: the site's view and the playgrounds.
const siteViewPage = (...playgrounds: string[]) =>
  [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>site view</title>',
    '<script type="module" src="/site-view.js"></script>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    ...playgrounds,
    "</main></body></html>",
  ].join("\n");

test("a foreign program's item of the site's kind never reaches the site's view", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const script = siteViewScript(
    "application/vnd.echo.shout+json",
    "schema.object({ text: schema.string() })",
    "item.data.text",
  );
  await serveFile(page, `${FULL}/site-view.js`, "text/javascript", script);
  // `f` takes a share link.
  const html = siteViewPage(
    '<paidia-playground id="own" language="echo" base="/"><pre><code>echo "own"</code></pre></paidia-playground>',
    '<paidia-playground id="f" language="echo" base="/" share><pre><code>echo "page"</code></pre></paidia-playground>',
  );
  await servePage(page, `${FULL}/site-view-test.html`, html);
  await openPage(page, `${FULL}/site-view-test.html`);
  const link = await payload(page, 'echo "from the link"');
  await page.goto("about:blank");
  await openPage(page, `${FULL}/site-view-test.html#pg.f=${link}`);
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

test("a foreign program's output stays foreign once the site gives its own code, until it is run again (D115)", async ({
  page,
}) => {
  const script = siteViewScript(
    "application/vnd.links.steps+json",
    "schema.object({ rows: schema.array(schema.unknown()) })",
    'item.data.rows.length + " steps"',
  );
  await serveFile(page, `${FULL}/site-view.js`, "text/javascript", script);
  const html = siteViewPage(
    '<paidia-playground id="l" language="links" base="/"><pre><code>one</code></pre></paidia-playground>',
  );
  await servePage(page, `${FULL}/site-view-test.html`, html);
  await openPage(page, `${FULL}/site-view-test.html`);
  const l = page.locator("#l");
  type El = HTMLElement & {
    ready: Promise<{ loadText(text: string, options?: { provenance: "foreign" }): void }>;
  };
  await l.evaluate(async (el) =>
    (await (el as El).ready).loadText("a\nb", { provenance: "foreign" }),
  );
  await expect(l.locator(".cm-content")).toContainText("b");
  await l.locator(".pg-run").click();
  await expect(l.locator(".pg-item-unknown")).toContainText("needs a renderer");
  await l.evaluate(async (el) => (await (el as El).ready).loadText("a\nb\nc"));
  await expect(l.locator(".cm-content")).toContainText("c");
  // The pane is made again, and so is each item's view.
  await l.evaluate((el) => el.setAttribute("tabs", "none"));
  await expect(l.locator(".pg-item-unknown")).toHaveCount(0);
  await l.evaluate((el) => el.removeAttribute("tabs"));
  await expect(l.locator(".pg-item-unknown")).toContainText("needs a renderer");
  await expect(l.locator(".site-shout")).toHaveCount(0);
  await l.locator(".pg-run").click();
  await expect(l.locator(".site-shout")).toHaveText("3 steps");
});
