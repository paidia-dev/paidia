/**
 * The engine's code (docs/plan.md D141): one chunk, fetched when the pointer or the focus comes to
 * Run, or at the first admitted start; on the way to Run, nothing of the package with it: no
 * package file, frame document or socket. The press is judged before the chunk loads: a chunk that
 * takes longer than the 5 s a press counts for still runs a foreign text the reader pressed Run on.
 * The pages are the spec's own and the harness's, on the full-headers server's origin.
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, servePage, openPage } from "./sites.ts";

/** The engine's chunk, by its name less the hash. */
const isEngine = (path: string) => /\/start-[\w-]{8}\.js$/.test(path);

/** Opens a page with one playground, and lists the paths it fetches and the sockets it opens. */
async function open(page: Page, more = ""): Promise<{ paths: string[]; sockets: string[] }> {
  const paths: string[] = [];
  const sockets: string[] = [];
  page.on("request", (request) => paths.push(new URL(request.url()).pathname));
  page.on("websocket", (ws) => sockets.push(ws.url()));
  await servePage(
    page,
    `${FULL}/engine-code.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>engine</title>',
      '<link rel="stylesheet" href="/element/static.css">',
      '<script type="module" src="/element/define.js"></script></head>',
      '<body><main><paidia-playground id="a" language="echo" base="/" load="eager">',
      `<pre><code>echo "a"</code></pre></paidia-playground>${more}</main></body></html>`,
    ].join("\n"),
  );
  await openPage(page, `${FULL}/engine-code.html`);
  await expect(page.locator("#a .pg-run")).toBeEnabled();
  return { paths, sockets };
}

for (const way of ["pointer", "focus"] as const)
  test(`the ${way} on Run fetches the engine's code and nothing else; the press starts the rest`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const { paths, sockets } = await open(page);
    await page.waitForTimeout(500);
    expect(paths.filter(isEngine)).toEqual([]);
    const before = paths.length;
    const run = page.locator("#a .pg-run");
    if (way === "pointer") await run.hover();
    else await run.focus();
    await expect.poll(() => paths.filter(isEngine)).toHaveLength(1);
    await page.waitForTimeout(500);
    // The chunk and the elements' files it imports: no package file and no frame document.
    expect(paths.slice(before).filter((path) => !path.startsWith("/chunks/"))).toEqual([]);
    expect(page.frames()).toHaveLength(1);
    expect(sockets).toEqual([]);
    await run.click();
    await expect(page.locator("#a .pg-output")).toHaveAttribute("data-status", "ok");
    expect(paths.filter(isEngine)).toHaveLength(1);
  });

test("without a connection the reader gets a sentence in their language, and the console what failed", {
  tag: "@cross-browser",
}, async ({ page, context }) => {
  const said: string[] = [];
  page.on("console", (m) => m.type() === "error" && said.push(m.text()));
  const { paths } = await open(
    page,
    '<paidia-playground id="b" language="echo" lang="de" base="/" load="eager"><pre><code>echo "b"</code></pre></paidia-playground>',
  );
  const run = page.locator("#a .pg-run");
  const german = page.locator("#b .pg-run");
  await expect(german).toHaveText(/^Ausführen \(.+\)$/);
  const size = (await run.textContent()) ?? "";
  const other = (await german.textContent()) ?? "";
  expect(size).toMatch(/^Run \(.+\)$/);
  expect(paths.filter(isEngine)).toEqual([]);

  await context.setOffline(true);
  const failed = "The download failed. Check your connection and try again.";
  await run.click();
  await expect(page.locator("#a .pg-output .pg-status")).toHaveText(failed);
  await expect(page.locator('#a span.pg-sr[role="status"]')).toHaveText(failed);
  await german.click();
  await expect(page.locator("#b .pg-output .pg-status")).toHaveText(
    "Der Download ist fehlgeschlagen. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.",
  );
  // Nothing came: what the press downloads is as large as before.
  await expect(run).toHaveText(size);
  await expect(german).toHaveText(other);
  for (const id of ["#a", "#b"])
    await expect(page.locator(id)).not.toContainText(/http|fetch|import|the engine/i);
  expect(said.filter((text) => text.startsWith("the engine's code did not load"))).not.toEqual([]);

  await context.setOffline(false);
  await run.click();
  await expect(page.locator("#a .pg-output")).toHaveAttribute("data-status", "ok");
  await expect(page.locator("#a .pg-output")).toContainText("a");
});

/** A share link's fragment: deflate-raw, then base64url (core/storage.ts). */
const payload = (page: Page, text: string): Promise<string> =>
  page.evaluate(async (code) => {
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

test("a press on Run admits a foreign text though the engine's code takes 6 s", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // Tall enough for every playground of the page to be seen, so each asks for its editor.
  await page.setViewportSize({ width: 1280, height: 2400 });
  await openPage(page, `${FULL}/provenance.html`);
  const link = await payload(page, 'echo "from the link"');
  await page.goto("about:blank");
  // The chunk outlives the press's 5 s: the press must have been judged before it was asked for.
  await page.route(/\/start-[\w-]{8}\.js$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 6_000));
    await route.continue();
  });
  await openPage(page, `${FULL}/provenance.html#pg.kept=${link}`);
  const kept = page.locator("#kept");
  await expect(kept.locator(".cm-content")).toContainText("from the link");
  await kept.locator(".pg-run").click();
  await expect(kept.locator(".pg-output")).toHaveAttribute("data-status", "ok", {
    timeout: 20_000,
  });
  await expect(kept.locator(".pg-output")).toContainText("from the link");
});
