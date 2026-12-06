/**
 * `<paidia-playground>` on a page under the strict policy: the static code
 * before activation, a Run button that names the download, one engine (one
 * frame) shared by two playgrounds, outputs, and the second editor's
 * diagnostics once the first activated the language.
 */
import { FULL } from "./sites.ts";
import { expect, test } from "@playwright/test";

const SITE = FULL;

test("two playgrounds share one engine, and break no policy", { tag: "@cross-browser" }, async ({
  page,
}) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await page.goto(`${SITE}/element.html`);
  const first = page.locator("#first");
  const second = page.locator("#second");

  // Before activation: highlighted code, a Run button with the download, no frame.
  await expect(first.locator(".pg-t-keyword").first()).toHaveText("echo");
  await expect(first.locator(".pg-run")).toHaveText(/^Run \(\d+ (B|kB)\)$/);
  expect(await page.locator("iframe").count()).toBe(0);

  await first.locator(".pg-run").click();
  await expect(first.locator(".pg-output")).toContainText('hello, echo "one"');
  await expect(first.locator(".pg-run")).toHaveText("Run");
  expect(await page.locator("iframe").count()).toBe(1);

  // Semantic tokens from the server: a class the grammar never gives.
  await expect(first.locator(".pg-t-type")).toHaveText("Shout");

  // The second shares the engine: no download, and its editor gets diagnostics.
  await expect(second.locator(".pg-run")).toHaveText("Run");
  await expect(second.locator(".cm-lintRange-error")).toHaveCount(1);
  await second.locator(".pg-run").click();
  await expect(second.locator(".pg-output")).toContainText('echo "two"\n!wrong');
  expect(await page.locator("iframe").count()).toBe(1);

  // The other output, produced on change: its text cannot give it (a line with "!"), so it
  // answers error with the reason (D64).
  await second.locator(".pg-tab", { hasText: "Lines" }).click();
  await expect(second.locator(".pg-output")).toHaveAttribute("data-status", "error");
  await expect(second.locator(".pg-item-diagnostics")).toContainText("a bang");

  // A graph, laid out by the host and drawn as SVG.
  await second.locator(".pg-tab", { hasText: "Graph" }).click();
  await expect(second.locator("svg.pg-item-graph .pg-graph-node")).toHaveCount(2);
  await expect(second.locator("svg.pg-item-graph .pg-graph-edge")).toHaveCount(1);

  expect(violations, violations.join("\n")).toEqual([]);
});

test("keeps the reader's edits, restores them, and Reset brings the original back", async ({
  page,
}) => {
  await page.goto(`${SITE}/element.html`);
  const second = page.locator("#second");
  await expect(second.locator(".cm-content")).toContainText('echo "two"');
  await second.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" kept");
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(second.locator(".cm-content")).toContainText("!wrong kept");
  await second.locator(".pg-reset").click();
  await expect(second.locator(".cm-content")).not.toContainText("kept");
  await page.waitForTimeout(300);
  await page.reload();
  await expect(second.locator(".cm-content")).not.toContainText("kept");
});

test("a share link pre-fills one playground and runs nothing", async ({ page }) => {
  await page.goto(`${SITE}/element.html`);
  // The fragment's format: deflate-raw, then base64url (core/storage.ts).
  const payload = await page.evaluate(async () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ language: "echo", files: [{ name: "main", text: "echo shared" }] }),
    );
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    return btoa(String.fromCharCode(...out))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  });
  // A fresh load, as a reader opens a link: a same-page fragment change reloads nothing.
  await page.goto("about:blank");
  await page.goto(`${SITE}/element.html#pg.first=${payload}`);
  await expect(page.locator("#first .cm-content")).toContainText("echo shared");
  await expect(page.locator("#second .cm-content")).toContainText('echo "two"');
  await page.waitForTimeout(500);
  expect(await page.locator("iframe").count()).toBe(0);
});

test("the page's own run() of a link's program is refused until the reader has run it (D105)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${SITE}/element.html`);
  const payload = await page.evaluate(async () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ language: "echo", files: [{ name: "main", text: "echo from a link" }] }),
    );
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    return btoa(String.fromCharCode(...out))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  });
  await page.goto("about:blank");
  await page.goto(`${SITE}/element.html#pg.first=${payload}`);
  await expect(page.locator("#first .cm-content")).toContainText("echo from a link");
  type El = HTMLElement & { run(): Promise<unknown> };
  const call = () =>
    page.evaluate(() =>
      (document.getElementById("first") as El).run().then(
        () => "ran",
        (e: { code?: string }) => e.code ?? String(e),
      ),
    );
  expect(await call()).toBe("foreign-code");
  // Nothing started: no frame.
  expect(await page.locator("iframe").count()).toBe(0);
  // The reader's own Run is the consent; the page's calls work after it.
  await page.locator("#first .pg-run").click();
  await expect(page.locator("#first .pg-output")).toContainText("from a link");
  expect(await call()).toBe("ran");
});

test("a check-only language activates instead of running", async ({ page }) => {
  await page.goto(`${FULL}/element.html`);
  const third = page.locator("#third");
  await expect(third.locator(".pg-run")).toHaveText(/^Activate \(\d+ (B|kB)\)$/);
  await expect(third.locator(".pg-tabs")).toHaveCount(0);
  await third.locator(".pg-run").click();
  await expect(third.locator(".pg-run")).toHaveCount(0);
  await expect(third.locator(".cm-lintRange-warning")).toHaveCount(1);
});

test("draws HTML in a renderer frame, where scripts stay put; a package's own kind needs the site's say (D109)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/element.html`);
  const second = page.locator("#second");
  await second.locator(".pg-run").click();
  await expect(second.locator(".pg-output")).toContainText("echo");
  await second.locator(".pg-tab", { hasText: "Rich" }).click();
  const frames = second.locator("iframe.pg-render-frame");
  await expect(frames).toHaveCount(1);
  await expect(second.locator(".pg-item-unknown")).toContainText("needs a renderer");
  await expect(frames.nth(0)).toHaveAttribute("sandbox", "allow-scripts");
  await expect(
    page.frameLocator("#second iframe.pg-render-frame >> nth=0").locator("b"),
  ).toHaveText("bold");
  const ran = await page
    .frameLocator("#second iframe.pg-render-frame >> nth=0")
    .locator("body")
    .evaluate(() => (window as unknown as { ran?: boolean }).ran ?? false);
  expect(ran).toBe(false);
  expect(await page.evaluate(() => (window as unknown as { ran?: boolean }).ran ?? false)).toBe(
    false,
  );
});

test("keymap=vim loads Vim's bindings, and switching back restores the default", async ({
  page,
}) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await page.goto(`${SITE}/element.html`);
  const first = page.locator("#first");
  const content = first.locator(".cm-content");
  await expect(content).toContainText("echo");
  const before = (await content.textContent()) ?? "";

  await first.evaluate((e) => e.setAttribute("keymap", "vim"));
  await expect(first.locator(".cm-vimMode, .cm-fat-cursor").first()).toBeAttached();
  await content.click();
  await page.keyboard.press("Escape");
  await page.keyboard.type("gg");
  await page.keyboard.press("0");
  // Normal mode: `x` deletes the first character instead of typing it.
  await page.keyboard.type("x");
  await expect(content).toHaveText(before.slice(1));
  // Ctrl/⌘+Enter still runs in normal mode.
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(first.locator(".pg-output")).toContainText('cho "one"');

  await first.evaluate((e) => e.setAttribute("keymap", "default"));
  await expect(first.locator(".cm-fat-cursor")).toHaveCount(0);
  await page.keyboard.type("x");
  await expect(content).toContainText("x");
  expect(violations, violations.join("\n")).toEqual([]);
});

test("in dark mode, a token set on an ancestor wins, and the active line is the playgrounds'", async ({
  page,
}) => {
  await page.goto(`${SITE}/element.html`);
  const first = page.locator("#first");
  await expect(first.locator(".cm-content")).toContainText("echo");
  // Dark by `color-scheme`, which every browser here honours (Playwright's
  // Firefox does not emulate prefers-color-scheme).
  await first.evaluate((e) => (e.style.colorScheme = "dark"));
  // A site's token on an ancestor of the element (CSSOM: no style attribute).
  await page.evaluate(() =>
    document.querySelector("main")?.style.setProperty("--pg-code-bg", "rgb(1, 2, 3)"),
  );
  await expect(first.locator(".cm-editor")).toHaveCSS("background-color", "rgb(1, 2, 3)");
  await first.locator(".cm-content").click();
  // A tint of the text colour: 5% of it.
  await expect(first.locator(".cm-activeLine")).toHaveCSS("background-color", /\/ 0\.05\)$/);
  // The Run button's text is dark on the dark theme's light accent.
  await expect(first.locator(".pg-run")).toHaveCSS("color", "rgb(16, 21, 28)");
});
