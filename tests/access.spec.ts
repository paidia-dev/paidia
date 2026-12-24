/**
 * The keyboard and screen readers, a language server started by the reader's
 * first edit, and edits kept in localStorage (docs/plan.md D61): Escape, then
 * Tab, leaves the editor, which says so; Ctrl/⌘+I says the hover at the
 * cursor; the toolbar's status line says what happens; the server's inlay
 * hints show after their lines. The keys of the code's problems and of the
 * search (D169).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { requestsOf } from "./rows.ts";
import { FULL, openPage, servePage } from "./sites.ts";

test("Escape, then Tab, leaves the editor, and the editor says so", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/access.html`);
  const keys = page.locator("#keys");
  const content = keys.locator(".cm-content");
  await expect(content).toContainText("keys");
  const described = await content.getAttribute("aria-describedby");
  expect(described).toBeTruthy();
  await expect(keys.locator(`[id="${described}"]`)).toHaveText(
    /Escape, then Tab, leaves the editor/,
  );

  // Selected code is black, or white on a dark page: the colours of the syntax are too faint there
  // (WCAG 1.4.3). Firefox's white is 251 of 255.
  for (const scheme of ["dark", "light"]) {
    await page.evaluate((s) => (document.documentElement.style.colorScheme = s), scheme);
    for (const text of [".cm-line", "[class*=pg-t-]"]) {
      const colour = await content
        .locator(text)
        .first()
        .evaluate((e) => getComputedStyle(e, "::selection").color);
      const parts = (colour.match(/\d+/g) ?? []).map(Number);
      const extreme = parts.map((part) => (scheme === "dark" ? part > 250 : part < 5));
      expect(extreme, `${text}, ${scheme}: ${colour}`).toEqual([true, true, true]);
    }
  }
  await page.evaluate(() => (document.documentElement.style.colorScheme = ""));

  await content.click();
  // Tab alone indents: focus stays.
  await page.keyboard.press("Tab");
  await expect(content).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(content).not.toBeFocused();
  // Shift+Tab after Escape goes back the other way, out of the editor too.
  await content.click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+Tab");
  await expect(content).not.toBeFocused();

  await test.step("Vim's keys take the first Escape, and the description says so (WCAG 2.1.2)", async () => {
    await keys.evaluate((el) => el.setAttribute("keymap", "vim"));
    await expect(keys.locator(".cm-vimMode, .cm-fat-cursor").first()).toBeAttached();
    await expect(content).toHaveAccessibleDescription(/Escape twice, then Tab, leaves the editor/);
    await content.click();
    await page.keyboard.type("i");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    await expect(content).not.toBeFocused();
  });
});

test("the first edit starts the server: hints, Ctrl/⌘+I, the status line, kept edits", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/access.html`);
  const keys = page.locator("#keys");
  const content = keys.locator(".cm-content");
  await expect(keys.locator(".pg-run")).toHaveText(/^Run \(/);
  expect(await page.locator("iframe").count()).toBe(0);

  // An edit, not Run, starts the engine (start="edit").
  await content.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" more");
  await expect(keys.locator(".pg-run")).toHaveText("Run");
  // The server's inlay hint: the line's length after it.
  await expect(keys.locator(".pg-inlay-hint").first()).toHaveText(/: \d+/);

  // Ctrl/⌘+I says the hover at the cursor to a screen reader.
  await page.keyboard.press("ControlOrMeta+i");
  await expect(keys.locator(".cm-announced")).toHaveText(/echo: \d+ characters/);

  // The toolbar's status line says how the run ended.
  await keys.locator(".pg-run").click();
  await expect(keys.locator(".pg-output")).toContainText("more");
  await expect(keys.locator(".pg-sr[role=status]")).toHaveText("Finished.");

  // The edits were kept in localStorage, under the page's path and the element's id.
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(localStorage).find((k) => k.startsWith("paidia:") && k.endsWith("#keys")),
      ),
    )
    .toBeTruthy();
});

/** Keeps all that the editor's live region says: CodeMirror empties it after 200 ms. */
const listen = (playground: Locator) =>
  playground.locator(".cm-announced").evaluate((live) => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    new MutationObserver(() => {
      const text = live.textContent?.trim();
      if (text) heard.push(text);
    }).observe(live, { childList: true });
  });

/** The last thing the live region said is `text`, the `count`th in all, and the cursor is in `line`. */
const heard = async (playground: Locator, count: number, text: string, line: string) => {
  const said = () => playground.evaluate(() => (window as unknown as { heard: string[] }).heard);
  await expect.poll(async () => (await said()).length).toBe(count);
  expect((await said()).at(-1)).toBe(text);
  await expect(playground.locator(".cm-activeLineGutter")).toHaveText(line);
};

/** The panel lies inside the editor's box, the code stands where it stood (`before`), and axe finds nothing. */
const panelInside = async (page: Page, playground: Locator, panel: Locator, before: unknown) => {
  const box = await playground.locator(".cm-editor").boundingBox();
  const inside = await panel.boundingBox();
  if (!box || !inside) throw new Error("no box");
  expect(inside.y).toBeGreaterThanOrEqual(box.y);
  expect(inside.y + inside.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
  if (before) expect(await playground.locator(".cm-line").first().boundingBox()).toEqual(before);
  const { violations } = await new AxeBuilder({ page }).include("#keys").analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
};

test("F8 goes through the problems, Ctrl/⌘+I reads one, Ctrl/⌘+Shift+M lists them, Ctrl/⌘+F searches", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const scripts: string[] = [];
  page.on("request", (request) => scripts.push(new URL(request.url()).pathname));
  const fetched = (row: "editor-problems" | "editor-search") =>
    requestsOf(process.env["E2E_DIR"] ?? ".cache/e2e", row).some((file) => scripts.includes(file));
  await openPage(page, `${FULL}/access.html`);
  const keys = page.locator("#keys");
  const content = keys.locator(".cm-content");
  type Pg = {
    update(changes: { prelude: string }): void;
    snapshot: { diagnostics: readonly unknown[] };
    applyChanges(changes: { from: number; to: number; insert: string }[], as: object): void;
  };
  // Hidden code with a problem and a line of its own that the search would find: no key reaches either.
  await keys.evaluate(async (el) => {
    const pg = await (el as unknown as { ready: Promise<Pg> }).ready;
    pg.update({ prelude: "echo two\n!hidden" });
  });
  await expect(keys.locator(".pg-prelude-toggle")).toBeVisible();
  await content.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("!one\necho two\n!three");
  await expect(keys.locator(".cm-lintRange-error")).toHaveText(["!one", "!three"]);
  expect(
    await keys.evaluate(
      (el) => (el as unknown as { playground: Pg }).playground.snapshot.diagnostics.length,
    ),
  ).toBe(3);
  const line = await keys.locator(".cm-line").first().boundingBox();
  await listen(keys);

  await test.step("F8 and Shift+F8 go round the problems, and each is said", async () => {
    await page.keyboard.press("F8");
    await heard(keys, 1, "Error: a bang", "1");
    await expect(keys.locator(".cm-tooltip-lint")).toHaveText("Error: a bang");
    await page.keyboard.press("F8");
    await heard(keys, 2, "Error: a bang", "3");
    await page.keyboard.press("F8");
    await heard(keys, 3, "Error: a bang", "1");
    await page.keyboard.press("Shift+F8");
    await heard(keys, 4, "Error: a bang", "3");
  });

  await test.step("Ctrl/⌘+I reads the problem at the cursor, and the hover where there is none", async () => {
    const said = keys.locator(".cm-announced");
    await page.keyboard.press("ControlOrMeta+i");
    await expect(said).toHaveText("Error: a bang");
    // The first press only leaves the selection.
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ControlOrMeta+i");
    await expect(said).toHaveText(/echo: \d+ characters/);
  });

  const problems = keys.getByRole("listbox", { name: "Problems" });
  const options = problems.getByRole("option");
  const chosen = problems.getByRole("option", { selected: true });

  await test.step("Ctrl/⌘+Shift+M opens the list on the next problem; Enter goes to the one chosen", async () => {
    expect(fetched("editor-problems")).toBe(false);
    await page.keyboard.press("ControlOrMeta+Shift+M");
    await expect(problems).toBeFocused();
    expect(fetched("editor-problems")).toBe(true);
    await expect(options).toHaveText(["1:1 Error: a bang", "3:1 Error: a bang"]);
    await expect(chosen).toHaveText("3:1 Error: a bang");
    await expect(problems).toHaveAttribute(
      "aria-activedescendant",
      (await chosen.getAttribute("id")) ?? "",
    );
    await panelInside(page, keys, keys.locator(".pg-problems"), line);
    for (const [key, text] of [
      ["ArrowUp", "1:1"],
      ["End", "3:1"],
      ["Home", "1:1"],
      ["ArrowDown", "3:1"],
      ["ArrowDown", "3:1"],
      ["PageUp", "1:1"],
      ["PageDown", "3:1"],
    ] as const) {
      await page.keyboard.press(key);
      await expect(chosen).toContainText(text);
    }
    await expect(keys.locator(".cm-lintRange-active")).toHaveText("!three");
    await page.keyboard.press("Enter");
    await expect(content).toBeFocused();
    await heard(keys, 7, "Error: a bang", "3");
  });

  await test.step("the list keeps its problem as the code changes", async () => {
    const change = (from: number, to: number, insert: string) =>
      keys.evaluate(
        (el, c) =>
          (el as unknown as { playground: Pg }).playground.applyChanges([c], {
            provenance: "reader",
          }),
        { from, to, insert },
      );
    // What a screen reader is told is chosen: it reads the option when this is another one.
    const active = async () => {
      const id = await problems.getAttribute("aria-activedescendant");
      expect(await chosen.getAttribute("id")).toBe(id);
      return id;
    };
    await page.keyboard.press("ControlOrMeta+Shift+M");
    await expect(chosen).toHaveText("3:1 Error: a bang");
    const third = await active();
    await change(0, 0, "!zero\n");
    await expect(options).toHaveCount(3);
    await expect(chosen).toHaveText("4:1 Error: a bang");
    await expect(problems).toBeFocused();
    expect(await active()).toBe(third);
    await change(0, 6, "");
    await expect(options).toHaveText(["1:1 Error: a bang", "3:1 Error: a bang"]);
    // The chosen problem goes: another is chosen, and read.
    await change(14, 20, "three");
    await expect(options).toHaveText(["1:1 Error: a bang"]);
    expect(await active()).not.toBe(third);
    await expect(keys.locator(".cm-lintRange-active")).toHaveText("!one");
    await change(14, 19, "!three");
    await expect(options).toHaveCount(2);
  });

  await test.step("Escape, the list's key and the button close the list and give the focus back", async () => {
    await page.keyboard.press("Escape");
    for (const close of [
      () => page.keyboard.press("Escape"),
      () => page.keyboard.press("ControlOrMeta+Shift+M"),
      () => keys.locator(".pg-problems [name=close]").click(),
    ]) {
      await page.keyboard.press("ControlOrMeta+Shift+M");
      await expect(problems).toBeFocused();
      await close();
      await expect(problems).toHaveCount(0);
      await expect(content).toBeFocused();
      await expect(keys.locator(".cm-lintRange-active")).toHaveCount(0);
    }
  });

  await test.step("Ctrl/⌘+F opens the search; pressed in its field, it is the browser's", async () => {
    await page.evaluate(() =>
      window.addEventListener("keydown", (e) => {
        document.body.dataset["taken"] = String(e.defaultPrevented);
      }),
    );
    const taken = () => page.evaluate(() => document.body.dataset["taken"]);
    const replace = keys.locator(".cm-search [name^=replace]:visible");
    expect(fetched("editor-search")).toBe(false);
    await page.keyboard.press("ControlOrMeta+f");
    const field = keys.getByRole("textbox", { name: "Find" });
    await expect(field).toBeFocused();
    expect(fetched("editor-search")).toBe(true);
    expect(await taken()).toBe("true");
    await panelInside(page, keys, keys.locator(".cm-search"), undefined);
    await expect(keys.locator(".cm-search button:visible")).toHaveText([
      "next",
      "previous",
      "replace",
      "replace all",
      "×",
    ]);
    // The prelude's line that says the same is not found, and does not count.
    await field.press("ControlOrMeta+a");
    await field.pressSequentially("two");
    for (const count of [8, 9]) {
      await page.keyboard.press("Enter");
      await heard(keys, count, "current match. echo two on line 2.", "2");
    }
    // In the code, Escape is the editor's: the next Tab leaves the code as it is.
    const text = await content.textContent();
    await content.focus();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    await expect(content).not.toBeFocused();
    expect(await content.textContent()).toBe(text);

    // Read-only code is searched, not replaced, also once it becomes so.
    await expect(replace).toHaveCount(3);
    await keys.evaluate((el) => el.setAttribute("readonly", ""));
    await expect(content).toHaveAttribute("aria-readonly", "true");
    await expect(replace).toHaveCount(0);
    await field.focus();
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);
    await expect(content).toBeFocused();
    await page.keyboard.press("ControlOrMeta+f");
    await expect(field).toBeFocused();
    await expect(replace).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+f");
    expect(await taken()).toBe("false");
  });
});

test("F8 while the language server starts says so, not that there is no problem (D169)", async ({
  page,
}) => {
  // The package's language server is a file of its own, which waits until the test lets it go.
  let release: (() => void) | undefined;
  await page.route("**/blobs/**", async (route) => {
    const response = await route.fetch();
    if ((await response.text()).includes("roles-lsp"))
      await new Promise<void>((go) => {
        release = go;
      });
    await route.fulfill({ response });
  });
  await openPage(page, `${FULL}/markup.html`);
  const row = page.locator("#row0");
  await row.locator(".cm-content").click();
  await listen(row);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("!one");
  await row.locator(".pg-run").click();
  await expect.poll(() => release).toBeDefined();
  await row.locator(".cm-content").focus();
  await page.keyboard.press("F8");
  await heard(row, 1, "The language server is starting.", "1");
  release?.();
  await expect(row.locator(".cm-lintRange-error")).toHaveText("!one");
  await page.keyboard.press("F8");
  await heard(row, 2, "Error: a bang", "1");
});

test("while the search's code does not load, Ctrl/⌘+F is the browser's from the second press on", async ({
  page,
}) => {
  for (const file of requestsOf(process.env["E2E_DIR"] ?? ".cache/e2e", "editor-search"))
    await page.route(`**${file}`, (route) => route.abort());
  await openPage(page, `${FULL}/access.html`);
  const keys = page.locator("#keys");
  await keys.locator(".cm-content").click();
  await page.evaluate(() =>
    window.addEventListener("keydown", (e) => {
      document.body.dataset["taken"] = String(e.defaultPrevented);
    }),
  );
  const failed = page.waitForEvent("console", (m) => m.text().includes("the search did not load"));
  await page.keyboard.press("ControlOrMeta+f");
  await failed;
  await expect(page.locator("body")).toHaveAttribute("data-taken", "true");
  await page.keyboard.press("ControlOrMeta+f");
  await expect(page.locator("body")).toHaveAttribute("data-taken", "false");
});

test("with Vim's keys, the editor describes neither Ctrl+I nor Ctrl+F, which are Vim's (D169)", async ({
  page,
}) => {
  await openPage(page, `${FULL}/access.html`);
  const keys = page.locator("#keys");
  const content = keys.locator(".cm-content");
  await expect(content).toHaveAccessibleDescription(/\+I reads .*F8 goes .*\+F searches/);
  await keys.evaluate((el) => el.setAttribute("keymap", "vim"));
  await expect(content).not.toHaveAccessibleDescription(/\+[IF] /);
  await expect(content).toHaveAccessibleDescription(/F8 goes /);
});

test("a playground with a label is a group of its name, unless the page gave it a role", async ({
  page,
}) => {
  const playground = (attributes: string) =>
    `<paidia-playground language="echo" base="/" ${attributes}><pre><code>x</code></pre></paidia-playground>`;
  await servePage(
    page,
    `${FULL}/groups.html`,
    `<!doctype html><html lang="en"><head><title>groups</title><script type="module" src="/element/define.js"></script></head><body><main>${[
      playground('label="First"'),
      playground('label="Second"'),
      playground(""),
      playground('label="Mine" role="region"'),
    ].join("")}</main></body></html>`,
  );
  await openPage(page, `${FULL}/groups.html`);
  const session = await page.context().newCDPSession(page);
  // The browser's own tree: what internals say is in no attribute.
  const roles = async () => {
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    const main = nodes.find((node) => node.role?.value === "main");
    const hosts = nodes.filter((node) => main?.childIds?.includes(node.nodeId));
    return hosts.map((node) => [node.role?.value, node.name?.value]);
  };
  await expect
    .poll(async () => (await roles()).filter(([role]) => role === "group" || role === "region"))
    .toEqual([
      ["group", "First"],
      ["group", "Second"],
      ["region", "Mine"],
    ]);
  // The label is live.
  await page
    .locator("paidia-playground")
    .first()
    .evaluate((el) => el.setAttribute("label", "Third"));
  await expect.poll(async () => (await roles())[0]).toEqual(["group", "Third"]);
});
