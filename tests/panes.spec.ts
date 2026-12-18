/**
 * Outputs as panes of their own (docs/plan.md D40): `<paidia-output>`
 * before and after its playground, with and without controls, styled on its
 * own; `tabs="none"` and a list of outputs on `<paidia-playground>`. An item in
 * a renderer frame gets the page's tokens where it is shown (D13, D140).
 */
import { expect, test } from "@playwright/test";
import { FULL, serveFile, servePage } from "./sites.ts";

test("panes show a playground's outputs wherever they are, and run from their own button", async ({
  page,
}) => {
  await page.goto(`${FULL}/panes.html`);
  const p = page.locator("#p");
  const out = page.locator("#out");
  const lines = page.locator("#lines");

  // The playground shows no outputs itself; its toolbar and editor stay. Run says its key.
  await expect(p.locator(".cm-content")).toContainText('echo "pane"');
  await expect(p.locator(".pg-run")).toHaveAttribute("aria-keyshortcuts", "Control+Enter");
  await expect(p.locator(".pg-tabs")).toHaveCount(0);
  await expect(p.locator(".pg-output")).toHaveCount(0);

  // A pane with controls: the output's title and a Run button.
  await expect(out.locator(".pg-pane-title")).toHaveText("Output");
  await expect(out.locator(".pg-output")).toHaveAttribute("data-output", "run");
  await expect(out.locator(".pg-output")).toHaveAttribute("data-status", "idle");
  expect(await page.locator("iframe").count()).toBe(0);

  await out.locator(".pg-run").click();
  await expect(out.locator(".pg-output")).toContainText('echo "pane"');
  await expect(out.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  expect(await out.evaluate((e) => e.matches(":state(ok)"))).toBe(true);

  // The pane placed before its playground shows a change-triggered output
  // once the engine runs; no tab had to be opened.
  await expect(lines.locator(".pg-item-table td").first()).toHaveText('echo "pane"');
  await expect(lines.locator(".pg-pane-toolbar")).toHaveCount(0);

  // The playground's own Run button fills the panes too.
  await p.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" again");
  await p.locator(".pg-run").click();
  await expect(out.locator(".pg-output")).toContainText('echo "pane" again');
  await expect(lines.locator(".pg-item-table td").first()).toHaveText('echo "pane" again');

  // A pane with no `output` shows the playground's first output.
  const first = await p.evaluate(
    (e) =>
      (e as unknown as { playground: { outputs: { id: string }[] } }).playground.outputs[0]?.id,
  );
  await page.evaluate(() => {
    const pane = document.createElement("paidia-output");
    pane.id = "first";
    pane.setAttribute("for", "p");
    document.querySelector("main, body")?.append(pane);
  });
  const pane = page.locator("#first");
  await expect(pane.locator(".pg-output")).toHaveAttribute("data-output", first ?? "");
  await expect(pane.locator(".pg-output")).toContainText('echo "pane" again');
  expect(await pane.evaluate((e) => e.matches(":state(bound)"))).toBe(true);
});

test("a pane is styled on its own, and follows its playground out and back", async ({ page }) => {
  await page.goto(`${FULL}/panes.html`);
  const out = page.locator("#out");
  await expect(out.locator(".pg-pane-title")).toHaveText("Output");

  // A token set on one pane (through CSSOM: the page's policy has no inline styles).
  await out.evaluate((e) => (e as HTMLElement).style.setProperty("--pg-bg", "rgb(1, 2, 3)"));
  await expect(out.locator(".pg-pane")).toHaveCSS("background-color", "rgb(1, 2, 3)");
  await expect(page.locator("#lines .pg-pane")).not.toHaveCSS("background-color", "rgb(1, 2, 3)");

  // The playground leaves: the pane empties. It comes back: the pane shows it again.
  await page.evaluate(() => {
    const p = document.getElementById("p");
    p?.remove();
    (window as unknown as { kept: Element | null }).kept = p;
  });
  await expect(out.locator(".pg-pane")).toHaveCount(0);
  expect(await out.evaluate((e) => e.matches(":state(bound)"))).toBe(false);
  await page.evaluate(() => {
    const p = (window as unknown as { kept: Element }).kept;
    document.querySelector("main")?.append(p);
  });
  await expect(out.locator(".pg-pane-title")).toHaveText("Output");
});

test("outputs lists the tabs a playground shows", async ({ page }) => {
  await page.goto(`${FULL}/panes.html`);
  const q = page.locator("#q");
  await expect(q.locator(".pg-tab")).toHaveText(["Output", "Graph"]);
  await q.locator(".pg-run").click();
  await expect(q.locator(".pg-output")).toContainText('echo "q"');
  await q.evaluate((e) => e.setAttribute("tabs", "all"));
  await expect(q.locator(".pg-tab")).toHaveText(["Output", "Lines", "Graph", "Rich", "Session"]);
});

test("tabs follow the tabs pattern: one tab stop, arrow keys, panel named by its tab", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/panes.html`);
  const q = page.locator("#q");
  await q.evaluate((e) => e.setAttribute("tabs", "all"));
  const tabs = q.locator(".pg-tab");
  await expect(tabs).toHaveCount(5);
  await expect(tabs.nth(0)).toHaveAttribute("tabindex", "0");
  await expect(tabs.nth(1)).toHaveAttribute("tabindex", "-1");
  const panel = q.locator('[role="tabpanel"]');
  const first = await tabs.nth(0).getAttribute("id");
  await expect(panel).toHaveAttribute("aria-labelledby", first ?? "");
  await expect(tabs.nth(0)).toHaveAttribute(
    "aria-controls",
    (await panel.getAttribute("id")) ?? "",
  );

  await tabs.nth(0).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(panel).toHaveAttribute(
    "aria-labelledby",
    (await tabs.nth(1).getAttribute("id")) ?? "",
  );
  await page.keyboard.press("End");
  await expect(tabs.nth(4)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.nth(4)).toBeFocused();
});

test("a renderer frame gets the page's tokens where its item is shown, each at most 200 characters", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const long = "a".repeat(250);
  await serveFile(
    page,
    `${FULL}/tokens-test.css`,
    "text/css",
    `#p { --pg-accent: rgb(1, 2, 3); --pg-font: ${long}; }`,
  );
  await servePage(
    page,
    `${FULL}/tokens-test.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>tokens</title>',
      '<link rel="stylesheet" href="/tokens-test.css">',
      '<script type="module" src="/element/define.js"></script></head>',
      '<body><main><paidia-playground id="p" language="echo" base="/"><pre><code>echo "t"</code></pre></paidia-playground></main></body></html>',
    ].join("\n"),
  );
  await page.goto(`${FULL}/tokens-test.html`);
  const p = page.locator("#p");
  await p.locator(".pg-run").click();
  await expect(p.locator(".pg-output")).toContainText("echo");
  await p.locator(".pg-tab", { hasText: "Rich" }).click();
  await expect(p.locator("iframe.pg-render-frame")).toHaveCount(1);
  const root = page
    .frameLocator("#p iframe.pg-render-frame")
    .frameLocator("iframe")
    .locator("html");
  await expect(root.locator("b")).toHaveText("bold");
  const tokens = await root.evaluate((el) => ({
    accent: el.style.getPropertyValue("--pg-accent").trim(),
    font: el.style.getPropertyValue("--pg-font").trim(),
  }));
  expect(tokens).toEqual({ accent: "rgb(1, 2, 3)", font: "a".repeat(200) });
});

test("a renderer frame gets only the reader's own text values, and none if the reader throws", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  const seen = await page.evaluate(() => window.harness.tokenFrames());
  // The list of names is the kernel's: a reader that pushes to it throws, and changes nothing.
  expect(seen).toEqual({ pushes: 12, own: 12 });
  const tokens = async (reader: string) => {
    const root = page.frameLocator(`#tok-${reader} iframe`).frameLocator("iframe").locator("html");
    await expect(root.locator("b")).toHaveText("bold");
    return root.evaluate((el) => ({
      accent: el.style.getPropertyValue("--pg-accent").trim(),
      fg: el.style.getPropertyValue("--pg-fg").trim(),
    }));
  };
  expect(await tokens("own")).toEqual({ accent: "rgb(1, 2, 3)", fg: "" });
  expect(await tokens("number")).toEqual({ accent: "", fg: "rgb(1, 1, 1)" });
  for (const reader of ["pushes", "inherited", "throws"])
    expect(await tokens(reader), reader).toEqual({ accent: "", fg: "" });
});
