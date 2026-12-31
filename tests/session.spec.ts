/**
 * The editor's language-server features on the model's session, the only client
 * (docs/plan.md D85, D114): diagnostics, hover, completion, signature help, semantic
 * tokens and inlay hints; and the requests that ask the reader (D94): format, highlights,
 * folding, references, rename and code actions, and the note when a fallback variant lacks
 * a feature; a completion's import and the definitions a click or F12 goes to (D187); what an inlay hint
 * says and leads to (D253).
 */
import { createHash } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL, serveFile, servePage, openPage } from "./sites.ts";

test("the editor shows diagnostics, hover, completion, signature help, tokens and hints", async ({
  page,
  browserName,
}) => {
  await openPage(page, `${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("echo"));
  await page.evaluate(() =>
    window.harness.editor("echo", "playground:///s/main.echo", 'Echo keys\n"Name"\n!wrong'),
  );
  const editor = page.locator("#editor-echo");

  // Diagnostics, drawn as plain underlines (no data: image).
  await expect(editor.locator(".cm-lintRange-error")).toHaveCount(1);
  // A capitalised word is a type, which only the server says.
  await expect(editor.locator(".pg-t-type").first()).toHaveText("Echo");
  // What the server says of a name lies inside what the grammar guessed: its colour is seen.
  await expect(editor.locator("[class^=pg-t-string] .pg-t-type")).toHaveText("Name");
  // The server's inlay hint: the line's length after it.
  await expect(editor.locator(".pg-inlay-hint").first()).toHaveText(": 9");

  // Hover with a real pointer (WebKit's headless pointer does not reach the editor's hover
  // handler in the check's sandbox; its hover text is covered by access.spec.ts and the harness).
  if (browserName !== "webkit")
    await expect(async () => {
      await editor
        .locator(".cm-line")
        .first()
        .hover({ position: { x: 20, y: 8 } });
      await page.mouse.move(24, 0, { steps: 1 });
      await editor
        .locator(".cm-line")
        .first()
        .hover({ position: { x: 22, y: 8 } });
      await expect(editor.locator(".cm-tooltip-hover")).toContainText(/echo: \d+ characters/, {
        timeout: 2000,
      });
      // It stays while the pointer is on it. Escape closes it, though the focus is not in the code
      // (WCAG 1.4.13).
      await editor.locator(".cm-tooltip-hover").hover();
      await page.waitForTimeout(500);
      await expect(editor.locator(".cm-tooltip-hover")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(editor.locator(".cm-tooltip-hover")).toHaveCount(0);
    }).toPass({ timeout: 15000 });

  // Completion filters the server's list by the word typed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\nsh");
  const options = editor.locator(".cm-tooltip-autocomplete li");
  // The list opens by itself as the word is typed; Control+Space asks for it where it did not.
  await expect(async () => {
    if ((await options.count()) === 0) await page.keyboard.press("Control+Space");
    await expect(options).toContainText("shout", { timeout: 1500 });
  }).toPass({ timeout: 15000 });
  await page.waitForTimeout(200); // the list ignores Enter for a moment after it opens
  await page.keyboard.press("Enter");
  await expect(editor.locator(".cm-line").last()).toHaveText("shout");

  // Signature help, by its key.
  await page.keyboard.press("ControlOrMeta+Shift+Space");
  await expect(editor.locator(".cm-lsp-signature-tooltip")).toContainText("echo(text)");
  await page.keyboard.press("Escape");
  await expect(editor.locator(".cm-lsp-signature-tooltip")).toHaveCount(0);

  // Typing moves the diagnostics with the text: the bang line stays marked after an insert above it.
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.type("new line\n");
  await expect(editor.locator(".cm-lintRange-error")).toHaveCount(1);
  await expect
    .poll(() => editor.locator(".cm-lintRange-error").evaluate((el) => el.textContent))
    .toBe("!wrong");
});

test("text that the page inserts opens no completion and is a step of its own to undo (D213)", async ({
  page,
}) => {
  await requestsPage(page);
  const e = page.locator("#e");
  const value = () => e.evaluate((el) => (el as HTMLElement & { value: string }).value);
  const list = e.locator(".cm-tooltip-autocomplete");
  await e.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await expect(e.locator("button[part~=format]")).toBeHidden();
  await page.keyboard.press("Enter");
  // The server is there once a list opens.
  await expect(async () => {
    await page.keyboard.type(" e");
    await expect(list).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  const typed = await value();
  await e.evaluate((el) =>
    (
      el as unknown as { playground: { insertText(text: string, at: object): Promise<boolean> } }
    ).playground.insertText(" ec", { at: "cursor" }),
  );
  await expect.poll(value).toBe(`${typed} ec`);
  await page.waitForTimeout(400); // the time a list needs
  await expect(list).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(value).toBe(typed);
});

/** A page with the toolbars that name the language server's requests (D94), for a server that offers them and one that does not. */
const requestsHtml = (attributes = "") =>
  [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>requests</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head><body><main>',
    `<paidia-playground id="r" language="checker" base="/" scope="r" start="focus" toolbar="pin copy download format rename code-actions" ${attributes}><pre><code>let foo = 1   \nfn {\n  foo\n}\nTODO later</code></pre></paidia-playground>`,
    '<paidia-playground id="e" language="echo" base="/" scope="e" start="focus" toolbar="run pin copy download format rename code-actions"><pre><code>echo "x"</code></pre></paidia-playground>',
    "</main></body></html>",
  ].join("\n");

async function requestsPage(page: Page, attributes = ""): Promise<void> {
  await servePage(page, `${FULL}/requests.html`, requestsHtml(attributes));
  await openPage(page, `${FULL}/requests.html`);
}

test("the server's format, highlights, folding, references, rename and code actions, by key and by control (D94)", async ({
  page,
}) => {
  await requestsPage(page);
  const r = page.locator("#r");
  const value = () =>
    page.evaluate(() => (document.getElementById("r") as { value?: string }).value);
  await expect(r.locator(".cm-editor")).toBeVisible();
  await r.evaluate((el) => (el as unknown as { activate(): Promise<void> }).activate());
  // The controls wait for the server, then open.
  for (const name of ["format", "rename", "code-actions"])
    await expect(r.locator(`button[part~=${name}]`)).toBeEnabled({ timeout: 15000 });

  // Highlights: none before the reader turns to the code, though its cursor stands on a name.
  const ringed = r.locator(".pg-highlight-read, .pg-highlight-write");
  await page.waitForTimeout(400); // the time the rings need
  await expect(ringed).toHaveCount(0);
  await r.locator(".cm-content").focus();
  await expect(ringed).not.toHaveCount(0);
  // With the cursor on `foo` in `let foo`, the write and the read are marked.
  await page.keyboard.press("ControlOrMeta+Home");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect(r.locator(".pg-highlight-write")).toHaveCount(1, { timeout: 5000 });
  await expect(r.locator(".pg-highlight-read")).toHaveCount(1);

  // Folding: on the line `fn {` the key folds up to its `}`, and unfolds.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Home");
  // A real keyboard sends `{` and `}` for Shift with the bracket keys.
  await page.keyboard.press("Control+Shift+{");
  await expect(r.locator(".cm-foldPlaceholder")).toHaveCount(1);
  await page.keyboard.press("Control+Shift+}");
  await expect(r.locator(".cm-foldPlaceholder")).toHaveCount(0);

  // References: a list of the name's places; Escape closes it and the focus returns to the code.
  await page.keyboard.press("ControlOrMeta+Home");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+F12");
  await expect(r.locator(".pg-list li")).toHaveText(["1: let foo = 1", "3: foo"]);
  await page.keyboard.press("Escape");
  await expect(r.locator(".pg-list")).toHaveCount(0);

  // The server's tags: unused code is faint, deprecated code struck out, and a hint has no line below it too.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\nUNUSED OLD");
  await expect(r.locator(".pg-unnecessary")).toHaveText("UNUSED");
  await expect(r.locator(".pg-deprecated")).toHaveText("OLD");
  await expect(r.locator(".pg-deprecated")).toHaveCSS("text-decoration-line", "line-through");
  await expect(r.locator(".cm-lintRange-hint")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+Home");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");

  // Rename: F2 asks for the new name, starting from the name; every place changes at once, one undo.
  await page.keyboard.press("F2");
  const input = r.locator(".pg-rename-input");
  await expect(input).toHaveValue("foo");
  // A name that the server refuses is said, and mended in the same box.
  await input.fill("1bar");
  await input.press("Enter");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAccessibleDescription("This name was not accepted");
  expect(await value()).toContain("let foo = 1");
  await input.fill("bar");
  await expect(input).toHaveAttribute("aria-invalid", "false");
  await input.press("Enter");
  await expect(input).toHaveCount(0);
  await expect.poll(value).toContain("let bar = 1");
  expect(await value()).toContain("\n  bar\n");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(value).toContain("let foo = 1");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(value).toContain("let bar = 1");

  // Code actions: on the flagged word, Ctrl+. lists the fix, Enter applies it.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Home");
  await expect(r.locator(".cm-lintRange-warning")).toHaveCount(1);
  await page.keyboard.press("Control+.");
  await expect(r.locator(".pg-list li")).toHaveText(["Replace TODO with DONE"]);
  await page.keyboard.press("Enter");
  await expect.poll(value).toContain("DONE later");

  // Signature help: of two signatures the key goes to the other, which stays while the call is typed.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\nfoo(");
  const signature = r.locator(".cm-lsp-signature-tooltip");
  await expect(signature).toHaveText("1/2call(one)With one.");
  await page.keyboard.press("ControlOrMeta+Shift+ArrowDown");
  await expect(signature).toHaveText("2/2call(one, two)With two.");
  await page.keyboard.type("a");
  await page.waitForTimeout(300); // the server is asked again
  await expect(signature).toHaveText("2/2call(one, two)With two.");
  await page.keyboard.press("Escape");

  // Format, by its control: the trailing spaces go. The control is the reader's press, a server's edit, not
  // typing: it opens nothing, and one undo takes it back alone (D213).
  await page.keyboard.type("b)");
  const typed = await value();
  await r.locator("button[part~='format']").click();
  await expect.poll(value).toMatch(/^let bar = 1\n/);
  await expect(r.locator(".cm-tooltip")).toHaveCount(0);
  await r.locator(".cm-content").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(value).toBe(typed);

  // Read-only: the controls refuse.
  await r.evaluate((el) => el.setAttribute("readonly", ""));
  for (const name of ["format", "rename", "code-actions"])
    await expect(r.locator(`button[part~=${name}]`)).toBeDisabled();
});

/** The page of `requests.html` hears the answers to a rename a second late, as from a busy server, or an error with this code in place of the last. */
const slowRenames = (page: Page) =>
  page.addInitScript(() => {
    const its = window as unknown as { renames: "late" | number };
    its.renames = "late";
    const own = Object.getOwnPropertyDescriptor(MessagePort.prototype, "onmessage");
    Object.defineProperty(MessagePort.prototype, "onmessage", {
      ...own,
      set(hear) {
        own?.set?.call(this, function (this: MessagePort, event: MessageEvent) {
          const { message } = event.data ?? {};
          // Asked now: a frame has no address yet as this script begins, in Firefox.
          const here = location.pathname.endsWith("/requests.html");
          if (!here || typeof message !== "string" || !/"(changes|placeholder)"/.test(message))
            return hear?.call(this, event);
          const { jsonrpc, id } = JSON.parse(message);
          const error = { code: its.renames, message: "the server is down" };
          const failed = { ...event.data, message: JSON.stringify({ jsonrpc, id, error }) };
          if (its.renames === "late") setTimeout(() => hear?.call(this, event), 1000);
          else if (message.includes('"placeholder"')) hear?.call(this, event);
          else hear?.call(this, new MessageEvent("message", { data: failed }));
        });
      },
    });
  });

/** Asks for the new name of the `foo` in the first line, by its key. */
const askRename = async (r: Locator, page: Page) => {
  await r.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Home");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("F2");
};

test("the server's late answer to a rename leaves the focus where the reader went, also in a frame, and no answer is no refusal", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await slowRenames(page);
  await requestsPage(page);
  await page.evaluate(() => {
    const field = Object.assign(document.createElement("input"), { id: "other" });
    const srcdoc = '<input aria-label="comment">';
    const frame = Object.assign(document.createElement("iframe"), { id: "frame", srcdoc });
    document.querySelector("main")?.prepend(field, frame);
  });
  const [r, other] = [page.locator("#r"), page.locator("#other")];
  const value = () =>
    page.evaluate(() => (document.getElementById("r") as { value?: string }).value);
  const rename = async (name: string) => {
    await askRename(r, page);
    await r.locator(".pg-rename-input").fill(name);
    await page.keyboard.press("Enter");
  };
  await r.locator(".cm-content").click();
  await expect(r.locator("button[part~=rename]")).toBeEnabled({ timeout: 15_000 });
  // The box itself opens over no field that the reader writes in meanwhile.
  for (const field of [other, page.frameLocator("#frame").locator("input")]) {
    await askRename(r, page);
    await field.click();
    await page.keyboard.type("my secret words", { delay: 120 });
    await expect(field).toHaveValue("my secret words");
    await expect(r.locator(".pg-rename-input")).toHaveCount(0);
    await field.fill("");
  }
  await rename("bar");
  await other.click();
  await expect(r.locator(".pg-rename-input")).toHaveCount(1);
  await page.keyboard.type("my secret words", { delay: 120 });
  await expect(r.locator(".pg-rename-input")).toHaveCount(0);
  await expect(other).toHaveValue("my secret words");
  expect(await value()).toContain("let bar = 1");
  expect(await value()).not.toContain("words");
  // The box closes, and says nothing of the name; the code has the focus again. So it is where the server restarts.
  for (const code of [-32603, -32801]) {
    await page.evaluate((renames) => Object.assign(window, { renames }), code);
    await rename("baz");
    await expect(r.locator(".pg-rename-input")).toHaveCount(0);
    await expect(r.locator(".cm-content")).toBeFocused();
    expect(await value()).toContain("let bar = 1");
  }
});

test("the box for a new name opens over no field of the page around a frame that the reader went to meanwhile", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await slowRenames(page);
  // Both bare: the policy that the server sends with its pages lets no page frame them.
  const serve = (name: string, body: string) =>
    serveFile(page, `${FULL}/${name}.html`, "text/html; charset=utf-8", body);
  await serve("requests", requestsHtml());
  const frame = '<iframe title="requests" src="/requests.html" width="800" height="600"></iframe>';
  const head = '<meta charset="utf-8"><title>around</title>';
  const body = `<input id="other" aria-label="comment">${frame}`;
  await serve(
    "around",
    `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`,
  );
  await openPage(page, `${FULL}/around.html`);
  const [r, other] = [page.frameLocator("iframe").locator("#r"), page.locator("#other")];
  await r.locator(".cm-content").click();
  await expect(r.locator("button[part~=rename]")).toBeEnabled({ timeout: 15_000 });
  // Who stays gets the box, so its absence below says something.
  await askRename(r, page);
  await expect(r.locator(".pg-rename-input")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(r.locator(".pg-rename-input")).toHaveCount(0);
  await askRename(r, page);
  await other.click();
  await page.keyboard.type("my secret words", { delay: 120 });
  await expect(other).toHaveValue("my secret words");
  await expect(r.locator(".pg-rename-input")).toHaveCount(0);
});

test("a completion brings its import, and a definition is gone to in the code and in a library (D187)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await requestsPage(page);
  const r = page.locator("#r");
  const value = () =>
    page.evaluate(() => (document.getElementById("r") as { value?: string }).value);
  const code = r.locator(".cm-content").first();
  await code.click();
  // The server's underline: the editor's own part of the session is there, which a control does not wait for.
  await expect(r.locator(".cm-lintRange")).toBeVisible({ timeout: 15000 });

  // The item chosen in the list is asked for: its words show, and its import goes in with the name.
  await page.keyboard.press("ControlOrMeta+End");
  // The server has nothing for the first two letters.
  await page.keyboard.type("\nlat");
  const words = r.locator(".cm-completionInfo .cm-lsp-documentation");
  await expect(words.locator("p")).toHaveText("Not now.");
  // Code in the playground's own language has its colours, other code has none (D227).
  await expect(words.locator("pre")).toHaveText(["TODO later", "TODO"]);
  await expect(words.locator(".pg-t-keyword")).toHaveText(["TODO"]);
  await page.waitForTimeout(200); // the list ignores Enter for a moment after it opens
  await page.keyboard.press("Enter");
  await expect.poll(value).toMatch(/^use std\nlet foo = 1 .*\nlater$/s);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(value).toMatch(/^let foo = 1 .*\nlat$/s);
  await page.keyboard.press("ControlOrMeta+Shift+Z"); // with "z" CodeMirror undoes once more
  await expect.poll(value).toMatch(/^use std\n.*\nlater$/s);

  // A click with the key held goes from the use of a name to where it is written.
  const use = r.locator(".cm-line", { hasText: /^ {2}foo$/ });
  const name = await use.evaluate((line) => {
    const range = document.createRange();
    range.selectNodeContents(line);
    const { right, top, height } = range.getBoundingClientRect();
    return { x: right - 4, y: top + height / 2 };
  });
  await page.keyboard.down("ControlOrMeta");
  await page.mouse.move(name.x - 2, name.y);
  await page.mouse.move(name.x, name.y);
  await expect(r.locator(".pg-definition")).toHaveText("foo");
  await page.mouse.click(name.x, name.y);
  await expect(r.locator(".cm-activeLine")).toHaveText(/^let foo = 1/);
  await page.keyboard.up("ControlOrMeta");
  await expect(r.locator(".pg-definition")).toHaveCount(0);

  // A definition in the library opens its file below the code, at its place, and nobody writes in it.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("F12");
  const library = r.locator(".pg-library");
  await expect(library).toContainText("std/list.checker");
  await expect(library.locator(".cm-activeLine")).toHaveText("let later");
  await expect(library.locator(".cm-activeLine")).toBeInViewport();
  await expect(library.locator(".cm-content")).toBeFocused();
  await page.keyboard.type("x");
  await expect(library.locator(".cm-activeLine")).toHaveText("let later");
  await page.keyboard.press("Escape");
  await expect(library).toHaveCount(0);
  await expect(code).toBeFocused();
  expect(await value()).toMatch(/\nlater$/);
});

test("an inlay hint says what the server says of it, and a part of it leads to the name it is of (D253)", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  await requestsPage(page);
  const r = page.locator("#r");
  await r.locator(".cm-content").first().click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\nlet like");
  const hint = r.locator(".pg-inlay-hint");
  await expect(hint).toHaveText(": foo", { timeout: 15000 });
  const part = hint.locator("span", { hasText: "foo" });
  // Of the part under the pointer first, then of the whole; WebKit's headless pointer opens no box, as above.
  if (browserName !== "webkit") {
    const said = page.locator(".cm-tooltip .cm-lsp-documentation p");
    await part.hover();
    await expect(said).toHaveText(["The first name.", "What like is like."]);
    // The next part has a box of its own, though it is at the same place in the code.
    await hint.locator("span", { hasText: ":" }).hover();
    await expect(said).toHaveText(["What like is like."]);
  }
  // The pointer over a hint is at its place in the code, for a page that follows it.
  const hovered = () =>
    page.evaluate(async () => {
      type Marks = {
        snapshot: { hovered?: { start: unknown } };
        feature(name: string): Promise<unknown>;
      };
      const { playground } = document.getElementById("r") as { playground?: Marks };
      await playground?.feature("marks");
      return playground?.snapshot.hovered?.start;
    });
  await hovered();
  await expect(async () => {
    await part.hover({ position: { x: 2, y: 4 } });
    await part.hover({ position: { x: 4, y: 4 } });
    expect(await hovered()).toEqual({ line: 5, character: 8 });
  }).toPass({ timeout: 10_000 });
  // Ctrl+I reads it at the cursor, to whom does not see the box.
  await page.keyboard.press("ControlOrMeta+i");
  await expect(r.locator("[aria-live]", { hasText: "What like is like." })).toBeAttached();
  // With the key held the part is a link to the name.
  await page.keyboard.down("ControlOrMeta");
  await part.hover({ position: { x: 2, y: 4 } });
  await part.hover({ position: { x: 4, y: 4 } });
  await expect(hint.locator(".pg-definition")).toHaveText("foo");
  await part.click();
  const active = r.locator(".cm-activeLine");
  await expect(active).toHaveText(/^let foo = 1/);
  await page.keyboard.up("ControlOrMeta");
  await expect(r.locator(".pg-definition")).toHaveCount(0);
  // F12 at a name that is written here goes where its hint leads.
  await page.keyboard.press("ControlOrMeta+End");
  await expect(active).toHaveText(/^let like/);
  await page.keyboard.press("F12");
  await expect(active).toHaveText(/^let foo = 1/);
});

test("a control the server cannot answer is not there, and the toolbar keeps its line with every control declared (D94, D106)", async ({
  page,
}) => {
  // The toolbar's height at every frame from the first one that has it.
  await page.addInitScript(() => {
    const seen: Record<string, number[]> = { r: [], e: [] };
    (window as unknown as { __bars: typeof seen }).__bars = seen;
    const tick = () => {
      for (const id of ["r", "e"]) {
        const bar = document.getElementById(id)?.shadowRoot?.querySelector(".pg-toolbar");
        if (bar) seen[id]?.push(Math.round(bar.getBoundingClientRect().height * 10) / 10);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await requestsPage(page);
  const e = page.locator("#e");
  await expect(e.locator(".cm-editor")).toBeVisible();
  // The servers start when the reader first focuses the code (`start="focus"`).
  await e.locator(".cm-content").click();
  await page.locator("#r .cm-content").click();
  await expect(page.locator("#r").locator("button[part~='format']")).toBeEnabled({
    timeout: 15000,
  });
  // The echo package's server offers none of them: the buttons are gone once it has answered, Run stays.
  await expect(e.locator(".pg-run")).toBeVisible();
  for (const name of ["format", "rename", "code-actions"])
    await expect(e.locator(`button[part~=${name}]`)).toHaveCount(0, { timeout: 15000 });
  const bars = await page.evaluate(
    () => (window as unknown as { __bars: Record<string, number[]> }).__bars,
  );
  for (const id of ["r", "e"])
    expect(new Set(bars[id]).size, id + JSON.stringify([...new Set(bars[id])])).toBe(1);
});

test("a browser that runs the fallback variant is told what it lacks, once, below the code (D94, D97)", async ({
  page,
}) => {
  // The package's first variant needs JSPI; this browser has none.
  await page.addInitScript(() => {
    delete (WebAssembly as unknown as Record<string, unknown>)["Suspending"];
  });
  await servePage(
    page,
    `${FULL}/degrade.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>degrade</title>',
      '<script type="module" src="/element/define.js"></script></head><body><main>',
      '<paidia-playground id="d" language="degrade" base="/" scope="d" inputs>print</paidia-playground>',
      "</main></body></html>",
    ].join("\n"),
  );
  await openPage(page, `${FULL}/degrade.html`);
  const d = page.locator("#d");
  await expect(d.locator(".cm-editor")).toBeVisible();
  await expect(d.locator(".pg-note-line")).toHaveCount(0);
  const code = await d.locator(".pg-editor").boundingBox();
  await d.locator(".pg-run").click();
  await expect(d.locator(".pg-note-line")).toHaveText("Here Degrade runs without input.");
  await expect(d.locator(".pg-output")).toContainText("print");
  // The field for typed-ahead input says why the program cannot ask (D97).
  await expect(d.locator("[part=stdin-note]")).toHaveText(
    "Here a program cannot pause for input: type it before Run.",
  );
  await expect(d.locator("[part=stdin]")).toHaveAttribute("placeholder", "");
  // Below the code: the editor's box did not move.
  expect(await d.locator(".pg-editor").boundingBox()).toEqual(code);
  const note = d.locator("[part=note]");
  await expect(note).toHaveText("JavaScript fallback");
  await expect(note).toHaveAttribute("title", "This browser lacks jspi");

  // The same package with a second variant of WebAssembly: the note says only what is true of it (D8).
  // The index names the manifest by its hash.
  const files = `${FULL}/packages/degrade.*/manifest.json`;
  const index = await (await page.request.get(`${FULL}/index.json`)).json();
  const entry = index.packages.find((p: { id: string }) => p.id === "degrade");
  const manifest = await page.request.get(`${FULL}/${entry.path}manifest.json`);
  const text = (await manifest.text()).replace(/"runtime":\s*"js"/, '"runtime":"wasm"');
  entry.hash = createHash("sha256").update(text).digest("hex");
  await page.route(files, (route) =>
    route.fulfill({ contentType: "application/json", body: text }),
  );
  await page.route(`${FULL}/index.json`, (route) => route.fulfill({ json: index }));
  await openPage(page, `${FULL}/degrade.html`);
  await d.locator(".pg-run").click();
  await expect(d.locator(".pg-output")).toContainText("print");
  await expect(note).toHaveText("This browser lacks jspi");
});
