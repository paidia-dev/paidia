/**
 * The React, Preact, Vue and Svelte wrappers (docs/plan.md D87, D89) and Angular's signals over
 * the bare element, on a page a server rendered and the browser hydrates: tests/consumers/vite
 * and tests/consumers/angular, built against the npm package from the store
 * (modules/dev/consumer.nix), each under its own strict policy. The server's HTML has the code;
 * hydration logs nothing; `code` is controlled and round-trips; each event arrives; the
 * properties that are not text are set after hydration.
 *
 * Needs E2E_FRAMEWORKS (the built site), which the `e2e` check and command set.
 */
import { expect, type Page, test } from "@playwright/test";
import { FRAMEWORKS } from "./sites.ts";

test.skip(!process.env["E2E_FRAMEWORKS"], "no wrapper site (E2E_FRAMEWORKS)");

/** Console messages that are errors, warnings or policy reports: hydration reports through them. */
const problems = (page: Page) => {
  const found: string[] = [];
  // WebKit reports "ResizeObserver loop completed with undelivered notifications" when a layout
  // settles under load (a page's handler changed the page while an observer was delivering).
  // The browser's own notice about timing, no script error and no hydration problem: Angular's
  // error handler prints it to the console, the other frameworks leave it to `pageerror`.
  const benign = /ResizeObserver loop/;
  page.on("console", (m) => {
    const text = m.text();
    if (benign.test(text)) return;
    if (m.type() === "error" || m.type() === "warning" || /Content.Security.Policy/i.test(text))
      if (!/Ignoring .x-frame-options./i.test(text)) found.push(`${m.type()}: ${text}`);
  });
  page.on("pageerror", (e) => {
    if (!benign.test(e.message)) found.push(`pageerror: ${e.message}`);
  });
  return found;
};

for (const framework of ["react", "preact", "vue", "svelte", "angular"] as const) {
  test.describe(framework, () => {
    const url = `${FRAMEWORKS}/${framework}/`;
    const code = `echo "${framework}"`;

    test("the server's HTML holds the code, and the setup and the example where they are children", {
      tag: "@cross-browser",
    }, async ({ request }) => {
      const html = await (await request.get(url)).text();
      expect(html).toContain("<paidia-playground ");
      expect(html).toMatch(/<pre><code class="language-echo">echo (&quot;|")/);
      expect(html).toContain(framework);
      // Angular binds the setup and the examples as properties; the wrappers print templates.
      if (framework !== "angular") {
        expect(html).toContain("<template data-setup");
        expect(html).toContain("data-example");
      }
      expect(html).toContain("<paidia-output ");
    });

    test("hydration logs no warning, and the wrapper takes over", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      const found = problems(page);
      await page.goto(url);
      const element = page.locator("paidia-playground");
      // The elements' definition loads after hydration; the editor mounts.
      await expect(element.locator(".pg-run")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-hydrated", "");
      // A property that is not text, set after hydration: the button reads the message.
      await expect(element.locator(".pg-run")).toContainText("[");
      await expect(page.locator("#phase")).not.toHaveText("none");
      expect(found, found.join("\n")).toEqual([]);
    });

    test("the controlled code round-trips, from the page and from the reader", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      const found = problems(page);
      await page.goto(url);
      const element = page.locator("paidia-playground");
      await expect(element.locator(".cm-content")).toContainText(code);
      // The page writes: the editor shows it.
      await page.locator("#set").click();
      await expect(element.locator(".cm-content")).toContainText('echo "set by the page"');
      expect(await element.evaluate((el) => (el as unknown as { value: string }).value)).toBe(
        'echo "set by the page"',
      );
      // The reader writes: the page's state follows.
      await element.locator(".cm-content").click();
      await page.keyboard.press("End");
      await page.keyboard.type(" # typed");
      await expect(page.locator("#mirror")).toHaveText('echo "set by the page" # typed');
      await expect(page.locator("#events li", { hasText: "code" }).first()).toBeVisible();
      // The write the page made did not come back as an edit: the editor keeps what the reader typed.
      await expect(element.locator(".cm-content")).toContainText("# typed");
      expect(found, found.join("\n")).toEqual([]);
    });

    test("each event reaches its handler, and the output element follows", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      const found = problems(page);
      await page.goto(url);
      const element = page.locator("paidia-playground");
      const events = page.locator("#events li");
      await expect(element.locator(".pg-run")).toBeVisible();
      await page.locator("#run").click();
      await expect(events.filter({ hasText: /^items$/ }).first()).toBeAttached();
      await expect(events.filter({ hasText: /^state$/ }).first()).toBeAttached();
      // The output and the editor draw after the events: they move the buttons below them. A click
      // aimed at a button that moves a frame later lands on nothing, so wait until the page is
      // as it will stay (the `link` event was never lost: the click was).
      await expect(page.locator("paidia-output .pg-output")).toContainText(framework);
      await expect(element.locator(".cm-content")).toBeVisible();
      await page.locator("#mark").click();
      await expect(events.filter({ hasText: /^link$/ }).first()).toBeAttached();
      await element.locator(".cm-content").click();
      await page.keyboard.type("x");
      await expect(events.filter({ hasText: /^code$/ }).first()).toBeAttached();
      await expect(page.locator("paidia-output .pg-output")).toContainText(framework);
      expect(found, found.join("\n")).toEqual([]);
    });
  });
}
