/**
 * Outputs as panes of their own (docs/plan.md D40): `<paidia-output>`
 * before and after its playground, with and without controls, styled on its
 * own; `tabs="none"` and a list of outputs on `<paidia-playground>`. An item in
 * a renderer frame gets the page's tokens where it is shown (D13, D140). Text that comes in
 * pieces is one block, whose nodes stay (D177).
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

test("text that comes in pieces is drawn as if it came at once, and what is drawn stays", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${FULL}/pieces-test.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>pieces</title>',
      '<script type="module" src="/element/define.js"></script></head>',
      "<body><main></main></body></html>",
    ].join("\n"),
  );
  await page.goto(`${FULL}/pieces-test.html`);
  const wrong = await page.evaluate(async () => {
    type Items = HTMLElement & { items: unknown[] };
    // The Arabic word is of letters that join, two of them into one glyph; the emoji is of three.
    const text =
      "one\ntwo \u001b[1;31mred\u001b[0m \u001b]8;;https://a.b\u001b\\link\u001b]8;;\u001b\\ e\u0301\u{1F600}.\n" +
      "\u0633\u0644\u0627\u0645\n\u{1F468}\u200d\u{1F469}\u200d\u{1F467}\n";
    const items = (...pieces: string[]) =>
      pieces.map((piece) => ({ kind: "text/x-ansi", data: { stream: "stdout", text: piece } }));
    const show = (piece: string): Items => {
      const view = document.createElement("paidia-items") as Items;
      view.items = items(piece);
      document.querySelector("main")?.append(view);
      return view;
    };
    const blocks = (view: Items) => [...(view.shadowRoot?.querySelectorAll("pre") ?? [])];
    /** How far each line of the block goes: letters that do not join take another width. */
    const widths = (block: Element) => {
      const range = document.createRange();
      range.selectNodeContents(block);
      const lines = new Map<number, number>();
      for (const { bottom, right } of range.getClientRects()) {
        const line = Math.round(bottom - block.getBoundingClientRect().top);
        lines.set(line, Math.max(lines.get(line) ?? 0, Math.round(right)));
      }
      return [...lines];
    };
    /** The number of blocks, the text of the first by style, whatever its nodes, and its size. */
    const read = (view: Items) => {
      const runs: { style: string; text: string }[] = [];
      for (const node of blocks(view)[0]?.childNodes ?? []) {
        const style = (node as Element).className ?? "";
        const text = node.textContent ?? "";
        // Two halves of a character in two nodes would be drawn as two characters.
        if (/[\ud800-\udbff]$/.test(text)) return "half a character";
        const last = runs.at(-1);
        if (last?.style === style) last.text += text;
        else runs.push({ style, text });
      }
      const [block] = blocks(view);
      return JSON.stringify([blocks(view).length, runs, view.offsetHeight, block && widths(block)]);
    };
    const drawn = async (views: Items[]) => {
      while (!views.every((view) => blocks(view).length > 0))
        await new Promise((next) => setTimeout(next, 20));
      await new Promise((next) => requestAnimationFrame(() => setTimeout(next)));
    };
    const whole = show(text);
    const cuts = Array.from({ length: text.length - 1 }, (_, i) => i + 1);
    const views = cuts.map((cut) => show(text.slice(0, cut)));
    await drawn([whole, ...views]);
    const first = views.map((view) => blocks(view)[0]?.firstChild);
    // The next character, then the rest: each goes on where the one before it ended.
    for (const count of [2, 3]) {
      cuts.forEach((cut, i) => {
        const pieces = [text.slice(0, cut), text.slice(cut, cut + 1), text.slice(cut + 1)];
        (views[i] as Items).items = items(...pieces.slice(0, count));
      });
      await drawn(views);
    }
    return cuts.flatMap((cut, i) => {
      const view = views[i] as Items;
      const kept = blocks(view)[0]?.firstChild === first[i];
      return read(view) === read(whole) && kept ? [] : [{ cut, kept, read: read(view) }];
    });
  });
  expect(wrong).toEqual([]);
});
