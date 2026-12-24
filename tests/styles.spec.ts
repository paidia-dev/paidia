/**
 * Styling from the page (docs/plan.md D76): a stylesheet added with
 * `addStyleSheet()` reaches the shadow roots of playgrounds that exist and
 * that come later, the editor's nested root included, and wins over the
 * default look without specificity tricks (the default is in a cascade
 * layer); a `::part()` rule of the page reaches the editor's insides through
 * `exportparts`; `unstyled` and `setDefaultStyles(false)` drop the default
 * look and keep what function needs.
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, openPage } from "./sites.ts";

const make = (page: Page, id: string, attributes: Record<string, string> = {}) =>
  page.evaluate(
    ([id, attributes]) => {
      const el = document.createElement("paidia-playground");
      el.id = id;
      el.setAttribute("language", "echo");
      el.setAttribute("base", "/");
      for (const [k, v] of Object.entries(attributes ?? {})) el.setAttribute(k, v);
      el.textContent = "\n    echo one\n    Shout\n";
      document.querySelector("main")?.append(el);
    },
    [id, attributes] as const,
  );

test.beforeEach(async ({ page }) => {
  await openPage(page, `${FULL}/host.html`);
});

test("an added sheet reaches existing and later playgrounds, the editor's root too", async ({
  page,
}) => {
  await make(page, "a");
  const a = page.locator("#a");
  await expect(a.locator(".cm-content")).toContainText("echo");
  const toolbar = a.locator(".pg-toolbar");
  await expect(toolbar).toHaveCSS("display", "flex");

  await page.evaluate(async () => {
    const { addStyleSheet } = await import(String("/element/index.js"));
    (window as unknown as { remove: () => void }).remove = addStyleSheet(
      ".pg-toolbar { display: grid } .cm-editor { background-color: rgb(9, 8, 7) }",
    );
  });
  // Equal specificity, and the default is in a layer: the page's rule wins.
  await expect(toolbar).toHaveCSS("display", "grid");
  await expect(a.locator(".cm-editor")).toHaveCSS("background-color", "rgb(9, 8, 7)");

  await make(page, "b");
  const b = page.locator("#b");
  await expect(b.locator(".cm-editor")).toHaveCSS("background-color", "rgb(9, 8, 7)");
  await expect(b.locator(".pg-toolbar")).toHaveCSS("display", "grid");

  await page.evaluate(() => (window as unknown as { remove: () => void }).remove());
  await expect(toolbar).toHaveCSS("display", "flex");
});

test("a sheet added through a second copy of the library reaches the elements", async ({
  page,
}) => {
  await make(page, "a");
  const a = page.locator("#a");
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "flex");
  // The harness bundle holds its own copy of `core/styles.ts`: two copies on one page.
  const distinct = await page.evaluate(async () => {
    const first = await import(String("/element/index.js"));
    await import(String("/harness.js"));
    window.harness.addStyleSheet(".pg-toolbar { display: grid }");
    return first.addStyleSheet !== window.harness.addStyleSheet;
  });
  expect(distinct).toBe(true);
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "grid");
  // The default look is dropped from the other copy too: the toolbar is no longer a flex row.
  await page.evaluate(() => {
    window.harness.setDefaultStyles(false);
    window.harness.addStyleSheet(".pg-toolbar { display: block }");
  });
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "block");
});

test("define.js exports addStyleSheet, for a page without a bundler", async ({ page }) => {
  await make(page, "a");
  const a = page.locator("#a");
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "flex");
  await page.evaluate(async () => {
    const { addStyleSheet, setDefaultStyles, configure } = await import(
      String("/element/define.js")
    );
    if (typeof setDefaultStyles !== "function" || typeof configure !== "function")
      throw new Error("define.js does not export them");
    addStyleSheet(".pg-toolbar { display: grid }");
  });
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "grid");
});

test("a ::part rule of the page reaches the editor's insides", async ({ page }) => {
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      "paidia-playground::part(editor-content) { padding-top: 33px } paidia-playground::part(run) { background-color: rgb(1, 2, 3) } paidia-playground::part(root) { display: grid }",
    );
    document.adoptedStyleSheets = [sheet];
  });
  await make(page, "a");
  const a = page.locator("#a");
  await expect(a.locator(".cm-content")).toHaveCSS("padding-top", "33px");
  await expect(a.locator(".pg-run")).toHaveCSS("background-color", "rgb(1, 2, 3)");
  await expect(a.locator(".pg")).toHaveCSS("display", "grid");
  // The editor's other parts are named too.
  for (const part of ["editor-view", "editor-scroller", "editor-gutters", "editor-line-numbers"])
    await expect(a.locator(`[part~="${part}"]`)).toHaveCount(1);
});

test("`unstyled` and setDefaultStyles(false) drop the default look, not what function needs", async ({
  page,
}) => {
  await make(page, "a", { unstyled: "", toolbar: "run copy" });
  await make(page, "b");
  const a = page.locator("#a");
  const b = page.locator("#b");
  await expect(a.locator(".cm-content")).toContainText("echo");
  await expect(b.locator(".cm-content")).toContainText("echo");
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "block");
  // What a button may say later is not drawn beside its label (D143).
  await expect(a.locator(".pg-toolbar .pg-ghost").first()).toHaveCSS("visibility", "hidden");
  await expect(b.locator(".pg-toolbar")).toHaveCSS("display", "flex");
  // Hidden text for screen readers stays hidden, in both roots.
  await expect(a.locator(".pg-sr").first()).toHaveCSS("position", "absolute");

  await page.evaluate(async () => {
    const { setDefaultStyles } = await import(String("/element/index.js"));
    setDefaultStyles(false);
  });
  await expect(b.locator(".pg-toolbar")).toHaveCSS("display", "block");
  await expect(b.locator(".pg-sr").first()).toHaveCSS("position", "absolute");
  // The editor's default look is gone too: no frame colour for the gutters, and CodeMirror still lays out.
  await expect(b.locator(".cm-gutters")).toBeVisible();

  await page.evaluate(async () => {
    const { setDefaultStyles } = await import(String("/element/index.js"));
    setDefaultStyles(true);
  });
  await expect(b.locator(".pg-toolbar")).toHaveCSS("display", "flex");
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "block");
  await a.evaluate((e) => e.removeAttribute("unstyled"));
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "flex");

  // The status ring is a small drawing by itself, while a download goes on.
  await a.evaluate((e) => e.setAttribute("unstyled", ""));
  await page.route("**/blobs/**", () => {});
  await a.locator(".pg-run").click();
  const ring = a.locator(".pg-indicator svg");
  await expect(ring).toBeVisible();
  expect(await ring.boundingBox()).toMatchObject({ width: 16, height: 16 });
  await expect(ring.locator("circle").last()).not.toHaveCSS("stroke", "none");
});

test("a page's container query reaches a part: the playground can be re-laid out by width", async ({
  page,
}) => {
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      "paidia-playground { container-type: inline-size } @container (min-width: 600px) { paidia-playground::part(root) { display: grid } }",
    );
    document.adoptedStyleSheets = [sheet];
  });
  await make(page, "a");
  const a = page.locator("#a");
  await expect(a.locator(".pg-run")).toBeVisible();
  await page.setViewportSize({ width: 900, height: 700 });
  await expect(a.locator(".pg")).toHaveCSS("display", "grid");
  await page.setViewportSize({ width: 400, height: 700 });
  await expect(a.locator(".pg")).toHaveCSS("display", "block");
});
