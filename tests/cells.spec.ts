/**
 * Cells that build on earlier cells (docs/plan.md D92): `depends-on` names
 * playgrounds of the same root whose documents come before a cell's own. The echo
 * package prints its whole document back on Run, so the output shows what the
 * server saw; tests/prepare.ts builds cells.html, with `built` computed at build time.
 */
import { expect, test } from "@playwright/test";
import { FULL, openPage } from "./sites.ts";

const codeOf = (el: import("@playwright/test").Locator) =>
  el.evaluate((e) => (e as HTMLElement & { value: string }).value);

test("a cell runs after its dependencies' documents, each once, and shows them folded", async ({
  page,
}) => {
  await openPage(page, `${FULL}/cells.html`);
  const third = page.locator("#third");
  const content = third.locator(".cm-content");

  // One toggle folds the dependencies' lines (3) and the prelude (1); the reader's code is the one line.
  const toggle = third.locator(".pg-prelude-toggle");
  await expect(toggle).toHaveText("▸ Prelude (4 lines)");
  await expect(content.locator(".cm-line")).toHaveCount(1);
  expect(await codeOf(third)).toBe('echo "third"');
  // The toolbar links to what it builds on.
  await expect(third.locator(".pg-uses")).toHaveText("Uses: Second cell, First cell");

  await third.locator(".pg-run").click();
  await expect(third.locator(".pg-output")).toContainText(
    'echo "setup of first"\necho "first"\necho "second"\necho "prelude of third"\necho "third"',
  );

  // Unfolded: the dependencies' text and the prelude, read-only; the first cell's setup is part of it.
  await toggle.click();
  await expect(content.locator(".pg-prelude-line")).toHaveCount(4);
  await expect(content).toContainText('echo "first"');
  await expect(content).toContainText('echo "second"');
  // Select all selects the reader's code: typing replaces only that.
  await content.locator(".cm-line").last().click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("echo new");
  await expect(content).toContainText('echo "second"');
  expect(await codeOf(third)).toBe("echo new");

  // The link goes to the cell.
  await third
    .locator(".pg-uses-link", { hasText: "first" })
    .evaluate((link) => (link as HTMLElement).click());
  await expect(page.locator("#first")).toBeInViewport();
});

test("a change in a dependency marks the outputs stale, and runs nothing by itself", async ({
  page,
}) => {
  await openPage(page, `${FULL}/cells.html`);
  const second = page.locator("#second");
  await second.locator(".pg-run").click();
  await expect(second.locator(".pg-output")).toContainText('echo "first"\necho "second"');
  await expect(second.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  expect(await second.evaluate((e) => e.matches(":state(stale)"))).toBe(false);

  const first = page.locator("#first");
  await first.evaluate((e) => {
    (e as HTMLElement & { value: string }).value = 'echo "changed"';
  });
  await expect.poll(() => second.evaluate((e) => e.matches(":state(stale)"))).toBe(true);
  // The old output is still there until the reader runs it again, and then holds the new text.
  await expect(second.locator(".pg-output")).toContainText('echo "first"');
  await second.locator(".pg-run").click();
  await expect(second.locator(".pg-output")).toContainText('echo "changed"\necho "second"');
  await expect.poll(() => second.evaluate((e) => e.matches(":state(stale)"))).toBe(false);
  // The dependency itself never ran.
  expect(await first.evaluate((e) => e.matches(":state(running)"))).toBe(false);
});

test("a cycle and an id with no cell fail a run with their error", async ({ page }) => {
  await openPage(page, `${FULL}/cells.html`);
  const loop = page.locator("#loop-a");
  await expect(loop.locator("p[role=alert]")).toContainText("cells depend on each other");
  const lost = page.locator("#lost");
  await expect(lost.locator("p[role=alert]")).toContainText('depends on "nowhere"');
  const error = await lost.evaluate(async (e) => {
    try {
      await (e as HTMLElement & { run(): Promise<unknown> }).run();
      return "";
    } catch (cause) {
      return (cause as { code?: string }).code ?? String(cause);
    }
  });
  expect(error).toBe("dependency-missing");

  // The cell arrives later: the error goes.
  await page.evaluate(() => {
    const cell = document.createElement("paidia-playground");
    cell.id = "nowhere";
    cell.setAttribute("language", "echo");
    cell.setAttribute("base", "/");
    cell.textContent = 'echo "now here"';
    document.querySelector("main")?.append(cell);
    // An element starts as it comes near the window.
    cell.scrollIntoView();
  });
  await expect(lost.locator("p[role=alert]")).toHaveCount(0);
  await lost.locator(".pg-run").click();
  await expect(lost.locator(".pg-output")).toContainText('echo "now here"\necho "lost"');
});

test("outputs computed at build time follow the cells it builds on", async ({ page }) => {
  await openPage(page, `${FULL}/cells.html`);
  const built = page.locator("#built");
  await expect(built.locator(".pg-output")).toContainText(
    'echo "setup of first"\necho "first"\necho "second"\necho "built"',
  );
});

test("a session's cells show what the build computed, until the reader's edit or Run (D176)", async ({
  page,
}) => {
  await openPage(page, `${FULL}/notebook.html`);
  const one = page.locator("#one");
  const two = page.locator("#two");
  const stale = () => two.evaluate((e) => e.matches(":state(stale)"));

  await test.step("the marked cell's result rests on the one before, and nothing runs here", async () => {
    await expect(two.locator(".pg-output")).toContainText("run 2");
    await expect(two.locator(".pg-output")).toContainText("w: defined");
    await expect(two.locator(".pg-session")).toContainText("Session nb · 0 runs");
    await expect(one.locator(".pg-output")).not.toContainText("run 1");
    expect(await stale()).toBe(false);
    expect(await page.locator("iframe").count()).toBe(0);
  });

  await test.step("an edit of the cell it builds on makes it stale, and runs nothing", async () => {
    await one.evaluate((e) => {
      (e as HTMLElement & { value: string }).value = "def v";
    });
    await expect.poll(stale).toBe(true);
    expect(await page.locator("iframe").count()).toBe(0);
  });

  await test.step("Run runs the cell it builds on first, then this one", async () => {
    await two.locator(".pg-run").click();
    await expect(two.locator(".pg-output")).toContainText("session nb: run 2");
    await expect(two.locator(".pg-output")).toContainText("w: undefined");
    await expect(one.locator(".pg-output")).toContainText("session nb: run 1");
    expect(await stale()).toBe(false);
  });
});

test("the build runs a session's cells as the page reads them, and its results are the page's (D176)", async ({
  page,
}) => {
  await openPage(page, `${FULL}/notebook.html`);
  const exact = page.locator("#exact");
  const unnamed = page.locator("#unnamed");
  // Not the static copy's, which the pane hides.
  const place = exact.locator("[part=item-diagnostics] li");
  const stale = (cell: typeof exact) => cell.evaluate((e) => e.matches(":state(stale)"));

  await test.step("every way to write a cell reached the later ones, and a comment did not", async () => {
    const output = exact.locator(".pg-output");
    await expect(output).toContainText("run 3");
    for (const word of ["w: defined", "v: defined", "x: undefined"])
      await expect(output).toContainText(word);
    // The document's hash is the page's own, blank lines and all.
    expect(await stale(exact)).toBe(false);
    expect(await stale(unnamed)).toBe(false);
  });

  await test.step("a place in the result is the line of the code, whatever it builds on", async () => {
    await expect(place).toHaveText("5:1 Error: no");
    await place.hover();
    await expect(exact.locator(".cm-content .pg-linked")).toHaveText("!");
  });

  await test.step("Run without depends-on runs without the cells before it, as the build said", async () => {
    await expect(unnamed.locator(".pg-output")).toContainText("w: defined");
    await unnamed.locator(".pg-run").click();
    await expect(unnamed.locator(".pg-output")).toContainText("session read: run 1");
    await expect(unnamed.locator(".pg-output")).toContainText("w: undefined");
  });

  await test.step("Run on the reader's page gives what the build gave", async () => {
    await page.reload();
    await exact.locator(".pg-run").click();
    await expect(exact.locator(".pg-output")).toContainText("session read: run 3");
    for (const word of ["w: defined", "v: defined", "x: undefined"])
      await expect(exact.locator(".pg-output")).toContainText(word);
    await expect(place).toHaveText("5:1 Error: no");
  });
});

test("a result from the build turns stale without a session too, and one without a hash still loads (D176)", async ({
  page,
}) => {
  await openPage(page, `${FULL}/notebook.html`);
  const alone = page.locator("#alone");
  const stale = () => alone.evaluate((e) => e.matches(":state(stale)"));
  await expect(alone.locator(".pg-output")).toContainText("session none: run 1");
  // Its comments and what fills a slot are no code, for the build or for the page (as in page.test.ts).
  await expect(alone).toHaveJSProperty("value", "use w");
  await expect(page.locator("#older .pg-output")).toContainText("from a build without a hash");
  expect(await stale()).toBe(false);
  await alone.evaluate((e) => {
    (e as HTMLElement & { value: string }).value = "use v";
  });
  await expect.poll(stale).toBe(true);
  expect(await page.locator("iframe").count()).toBe(0);
});

/** Where an element's box is, relative to its playground's own box. */
const boxIn = async (host: import("@playwright/test").Locator, selector: string) =>
  host.evaluate((e, sel) => {
    const outer = e.getBoundingClientRect();
    const box = (e.shadowRoot ?? e).querySelector(sel)?.getBoundingClientRect();
    return box && { x: box.x - outer.x, y: box.y - outer.y, w: box.width, h: box.height };
  }, selector);

test("the line of what a cell builds on and its error never move the code", async ({ page }) => {
  await openPage(page, `${FULL}/cells.html`);
  const third = page.locator("#third");
  await expect(third.locator(".cm-content")).toBeVisible();
  // "Uses" is in the toolbar's own line: the editor starts right under a toolbar as high as
  // one without it (the lost cell's, whose cell is not found, lists none).
  await expect(third.locator(".pg-uses")).toBeVisible();
  const lone = page.locator("#lost");
  await expect(lone.locator(".pg-uses")).toHaveCount(0);
  const toolbar = await boxIn(third, ".pg-toolbar");
  expect(toolbar?.h).toBe((await boxIn(lone, ".pg-toolbar"))?.h);
  expect((await boxIn(third, ".pg-editor"))?.y).toBe((toolbar?.y ?? 0) + (toolbar?.h ?? 0));

  // A chain error shows below the code, where the output goes; the code stays.
  const lost = page.locator("#lost");
  await lost.scrollIntoViewIfNeeded();
  await expect(lost.locator(".cm-line")).toBeVisible();
  await expect(lost.locator("p[role=alert]")).toBeVisible();
  const editor = await boxIn(lost, ".pg-editor");
  const codeLine = await boxIn(lost, ".cm-line");
  const alert = await boxIn(lost, "p[role=alert]");
  expect((alert?.y ?? 0) >= (editor?.y ?? 0) + (editor?.h ?? 0)).toBe(true);
  await page.evaluate(() => {
    const cell = document.createElement("paidia-playground");
    cell.id = "nowhere";
    cell.setAttribute("language", "echo");
    cell.setAttribute("base", "/");
    cell.textContent = 'echo "now here"';
    document.querySelector("main")?.append(cell);
    // An element starts as it comes near the window.
    cell.scrollIntoView();
  });
  await expect(lost.locator("p[role=alert]")).toHaveCount(0);
  expect(await boxIn(lost, ".pg-editor")).toEqual(editor);
  // The line the prelude's toggle takes was kept free from the start: the code did not move.
  await expect(lost.locator(".pg-prelude-toggle")).toHaveCount(1);
  expect(await boxIn(lost, ".cm-line")).toEqual(codeLine);
});

test("a cell with depends-on keeps the toggle's line free before and after its editor mounts", async ({
  page,
}) => {
  await openPage(page, `${FULL}/cells.html`);
  const lost = page.locator("#lost");
  // Where the code's first line is, from the element's top: the static code first, then the editor.
  const top = () =>
    lost.evaluate((host) => {
      const root = host.shadowRoot as ShadowRoot;
      const own = host.getBoundingClientRect().top;
      const pre = root.querySelector(".pg-static");
      if (pre) {
        const pad = Number.parseFloat(getComputedStyle(pre).paddingTop);
        return pre.getBoundingClientRect().top + pad - own;
      }
      const line = (root.querySelector(".pg-editor")?.shadowRoot ?? root).querySelector(".cm-line");
      return line ? line.getBoundingClientRect().top - own : undefined;
    });
  await expect(lost.locator(".pg-static")).toBeAttached();
  const staticTop = await top();
  expect(staticTop).toBeGreaterThan(30);
  await lost.scrollIntoViewIfNeeded();
  await expect(lost.locator(".cm-line")).toBeVisible();
  const mountedTop = await top();
  expect(Math.abs((staticTop ?? 0) - (mountedTop ?? 1000))).toBeLessThan(0.75);
});

test("a dependency's change updates a dependent's editor in place: undo, fold and code stay", async ({
  page,
}) => {
  await openPage(page, `${FULL}/cells.html`);
  const third = page.locator("#third");
  const content = third.locator(".cm-content");
  await expect(third.locator(".pg-prelude-toggle")).toHaveText("▸ Prelude (4 lines)");
  const line = content.locator(".cm-line");
  const before = await boxIn(third, ".cm-content");

  // The reader types; then a dependency changes (and grows).
  await line.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" # mine");
  expect(await codeOf(third)).toBe('echo "third" # mine');
  await page.locator("#second").evaluate((e) => {
    (e as HTMLElement & { value: string }).value = 'echo "second"\necho "more"';
  });
  await expect(third.locator(".pg-prelude-toggle")).toHaveText("▸ Prelude (5 lines)");
  // The code box is where it was, the code is the reader's, and the selection is kept.
  expect(await boxIn(third, ".cm-content")).toEqual(before);
  expect(await codeOf(third)).toBe('echo "third" # mine');
  await third.locator(".pg-run").click();
  await expect(third.locator(".pg-output")).toContainText('echo "more"\necho "prelude of third"');

  // Undo takes back the reader's typing, not the dependency's text.
  await line.click();
  await page.keyboard.press("ControlOrMeta+z");
  expect(await codeOf(third)).toBe('echo "third"');
  await expect(third.locator(".pg-prelude-toggle")).toHaveText("▸ Prelude (5 lines)");

  // Unfolded stays unfolded through the next change.
  await third.locator(".pg-prelude-toggle").click();
  await expect(third.locator(".pg-prelude-toggle")).toHaveText("▾ Prelude (5 lines)");
  await page.locator("#second").evaluate((e) => {
    (e as HTMLElement & { value: string }).value = 'echo "second"';
  });
  await expect(third.locator(".pg-prelude-toggle")).toHaveText("▾ Prelude (4 lines)");
  await expect(content.locator(".pg-prelude-line")).toHaveCount(4);
});
