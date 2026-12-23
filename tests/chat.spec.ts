/**
 * A chat's code block (docs/plan.md D65): the editor alone (`chrome="none"`),
 * run and stopped by the page, its outputs drawn by `<paidia-output>`
 * with working buttons, static code coloured by `highlight()` with the
 * editor's classes, the editor's geometry set by tokens, and items as
 * Markdown. And D66: the language server's answers without a visible
 * editor, highlighting as ranges, typing and focus from the host, and the
 * tooltips' tokens.
 */
import { expect, test } from "@playwright/test";
import { FULL, openPage } from "./sites.ts";

declare global {
  interface Window {
    chat: { events: { output: string; items: unknown[]; final: boolean }[] };
  }
}

test.beforeEach(async ({ page }) => {
  await openPage(page, `${FULL}/chat.html`);
  await page.evaluate(() => {
    window.chat = { events: [] };
    for (const id of ["echo"])
      document.getElementById(id)?.addEventListener("playground-items", (e) => {
        const detail = (e as CustomEvent).detail as {
          output: string;
          items: unknown[];
          final: boolean;
        };
        window.chat.events.push(detail);
      });
  });
});

test("the editor alone: no toolbar, tabs or outputs, and run() still works", async ({ page }) => {
  const echo = page.locator("#echo");
  await expect(echo.locator(".cm-content")).toContainText('echo "chat"');
  await expect(echo.locator(".pg-toolbar, .pg-tabs, .pg-output")).toHaveCount(0);
  await expect(echo.locator(".pg-sr[role=status]")).toHaveCount(1);
  await page.evaluate(() =>
    (document.getElementById("echo") as HTMLElement & { run(): Promise<void> }).run(),
  );
  expect(
    await page.evaluate(() =>
      JSON.stringify(window.chat.events.filter((e) => e.final && e.output === "run")),
    ),
  ).toContain("chat");
});

test("highlight() colours static code with the editor's classes, and loads no engine", async ({
  page,
}) => {
  const html = await page.evaluate(async () => {
    const element = (await import("/element/highlight.js" as string)) as {
      highlight(language: string, code: string, options: { base: string }): Promise<string>;
    };
    const out = await element.highlight("echo", 'echo "x"\nShout', { base: "/" });
    const pre = document.getElementById("static");
    if (pre) pre.innerHTML = out;
    return out;
  });
  expect(html).toContain('class="pg-t-keyword"');
  await expect(page.locator("#static .pg-t-keyword")).toHaveText("echo");
  // Coloured by playground.css, as in the editor; and still no frame: no engine started.
  const colour = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((e) => getComputedStyle(e).color);
  // Polled: a loaded machine may not have applied the style sheet yet.
  await expect
    .poll(
      async () => (await colour("#static .pg-t-keyword")) === (await colour("#echo .pg-t-keyword")),
    )
    .toBe(true);
  expect(await page.locator("iframe").count()).toBe(0);
});

test("the editor's geometry follows the page's tokens", async ({ page }) => {
  const echo = page.locator("#echo");
  await echo.evaluate((e) => {
    (e as HTMLElement).style.setProperty("--pg-editor-padding-block", "0px");
    (e as HTMLElement).style.setProperty("--pg-line-height", "2");
    (e as HTMLElement).style.setProperty("--pg-editor-gutters", "none");
  });
  const content = echo.locator(".cm-content");
  expect(await content.evaluate((e) => getComputedStyle(e).paddingTop)).toBe("0px");
  await expect(echo.locator(".cm-gutters")).toBeHidden();
  const line = await echo
    .locator(".cm-line")
    .first()
    .evaluate((e) => getComputedStyle(e).lineHeight);
  const size = await echo
    .locator(".cm-line")
    .first()
    .evaluate((e) => getComputedStyle(e).fontSize);
  expect(Number.parseFloat(line)).toBeCloseTo(2 * Number.parseFloat(size), 0);
});

test("the editor alone has no frame: as tall as its lines", async ({ page }) => {
  const echo = page.locator("#echo");
  await expect(echo.locator(".cm-content")).toBeVisible();
  await echo.evaluate((e) => {
    for (const token of ["--pg-editor-padding-block", "--pg-editor-gutters"])
      (e as HTMLElement).style.setProperty(token, token.endsWith("gutters") ? "none" : "0px");
  });
  const height = (e: Element) => e.getBoundingClientRect().height;
  await expect
    .poll(async () => {
      const outer = await echo.evaluate(height);
      const lines = await echo.locator(".cm-content").evaluate(height);
      return Math.abs(outer - lines);
    })
    .toBeLessThan(0.5);
});

test("stop() keeps the engine, release() gives it up, and the next run starts it again", async ({
  page,
}) => {
  type El = HTMLElement & { run(): Promise<void>; stop(): void; release(): void };
  await page.evaluate(() => (document.getElementById("echo") as El).run());
  expect(await page.locator("iframe").count()).toBe(1);
  const frame = await page.locator("iframe").elementHandle();
  await page.evaluate(() => (document.getElementById("echo") as El).stop());
  await page.evaluate(() => (document.getElementById("echo") as El).run());
  expect(await frame?.evaluate((f) => f.isConnected)).toBe(true);
  await page.evaluate(() => (document.getElementById("echo") as El).release());
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.evaluate(() => (document.getElementById("echo") as El).run());
  await expect(page.locator("iframe")).toHaveCount(1);
  const finals = await page.evaluate(
    () => window.chat.events.filter((e) => e.final && e.output === "run").length,
  );
  expect(finals).toBe(3);
});

test("items as Markdown, from the element's module", async ({ page }) => {
  const md = await page.evaluate(async () => {
    const element = (await import("/element/items.js" as string)) as {
      itemsToMarkdown(items: unknown[]): string;
    };
    return element.itemsToMarkdown([
      { kind: "text/plain", data: "hi" },
      { kind: "application/vnd.playground.verdicts+json", data: [{ name: "adds", ok: true }] },
    ]);
  });
  expect(md).toBe("```text\nhi\n```\n\n- ✓ adds");
});

type Lsp = {
  hover(p: { line: number; character: number }): Promise<{ text: string; html: string } | null>;
  inlayHints(): Promise<{ position: { line: number }; label: string }[]>;
};
type Analysed = HTMLElement & {
  activate(): Promise<void>;
  ready: Promise<{
    snapshot: { diagnostics: { message: string; range: { start: { line: number } } }[] };
    feature(name: "lsp"): Promise<Lsp>;
  }>;
};

test("the language server answers through an element never shown", async ({ page }) => {
  const hidden = page.locator("#hidden");
  await expect(hidden).toBeHidden();
  // The page asks for the server: a reader's action, so a call that starts it.
  await page.evaluate(() => (document.getElementById("hidden") as Analysed).activate());
  const diagnostics = () =>
    page.evaluate(async () =>
      (await (document.getElementById("hidden") as Analysed).ready).snapshot.diagnostics.map(
        (d) => [d.range.start.line, d.message],
      ),
    );
  await expect.poll(diagnostics, { timeout: 30_000 }).toEqual([[1, "a bang"]]);
  const hover = await page.evaluate(async () => {
    const pg = await (document.getElementById("hidden") as Analysed).ready;
    return (await pg.feature("lsp")).hover({ line: 0, character: 1 });
  });
  expect(hover?.text).toBe("echo: 15 characters");
  expect(hover?.html).toContain("echo: 15 characters");
  const hints = await page.evaluate(async () => {
    const pg = await (document.getElementById("hidden") as Analysed).ready;
    return (await pg.feature("lsp")).inlayHints();
  });
  expect(hints).toEqual([{ position: { line: 0, character: 9 }, label: ": 9", paddingLeft: true }]);
  // A change brings new diagnostics as an event.
  const event = page.evaluate(
    () =>
      new Promise<unknown>((resolve) =>
        document
          .getElementById("hidden")
          ?.addEventListener("playground-diagnostics", (e) => resolve((e as CustomEvent).detail), {
            once: true,
          }),
      ),
  );
  await page.evaluate(() => {
    (document.getElementById("hidden") as HTMLElement & { value: string }).value = "fine";
  });
  expect(await event).toEqual({ diagnostics: [] });
});

test("highlightRanges() gives the editor's classes as ranges", async ({ page }) => {
  const ranges = await page.evaluate(async () => {
    const element = (await import("/element/highlight.js" as string)) as {
      highlightRanges(
        language: string,
        code: string,
        options: { base: string },
      ): Promise<{ from: number; to: number; classes: string }[]>;
    };
    return element.highlightRanges("echo", 'echo "x"\necho', { base: "/" });
  });
  expect(ranges.filter((r) => r.classes === "pg-t-keyword")).toEqual([
    { from: 0, to: 4, classes: "pg-t-keyword" },
    { from: 9, to: 13, classes: "pg-t-keyword" },
  ]);
  expect(ranges.every((r) => r.classes !== "" && r.to > r.from)).toBe(true);
});

test("the host types into an editor just begun, and focuses it", { tag: "@cross-browser" }, async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    type Model = {
      state: { editorReady: boolean };
      insertText(text: string, options?: { at?: "end" | "cursor" }): Promise<boolean>;
    };
    type El = HTMLElement & {
      value: string;
      ready: Promise<Model>;
      playground: Model | undefined;
      focus(options?: { at?: "start" | "end" }): void;
    };
    const el = document.createElement("paidia-playground") as El;
    el.setAttribute("language", "echo");
    el.setAttribute("base", "/");
    el.setAttribute("chrome", "none");
    el.setAttribute("scope", "typing");
    el.textContent = "echo";
    const events: string[] = [];
    const ready = new Promise<void>((resolve) =>
      el.addEventListener("playground-state", () => {
        if (el.playground?.state.editorReady) resolve();
      }),
    );
    el.addEventListener("playground-change", (e) =>
      events.push((e as CustomEvent<{ value: string }>).detail.value),
    );
    document.querySelector("main")?.append(el);
    // Typed before the editor is there: held until it is.
    const pg = await el.ready;
    const typed = pg.insertText(" one");
    const before = pg.state.editorReady;
    await ready;
    await typed;
    await el.focus({ at: "end" });
    await pg.insertText(" two", { at: "cursor" });
    // The editor sits in a shadow root of its own, inside the element's.
    let active: Element | null | undefined = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const focused = active?.classList.contains("cm-content") ?? false;
    return { before, after: pg.state.editorReady, code: el.value, events, focused };
  });
  expect(result).toEqual({
    before: false,
    after: true,
    code: "echo one two",
    events: ["echo one", "echo one two"],
    focused: true,
  });
});

test("tooltips follow the page's tokens", async ({ page }) => {
  const echo = page.locator("#echo");
  await echo.evaluate((e) => {
    (e as HTMLElement).style.setProperty("--pg-tooltip-bg", "rgb(1, 2, 3)");
    (e as HTMLElement).style.setProperty("--pg-tooltip-fg", "rgb(250, 251, 252)");
    (e as HTMLElement).style.setProperty("--pg-tooltip-font", "serif");
    (e as HTMLElement).style.setProperty("--pg-tooltip-radius", "9px");
    (e as HTMLElement).style.setProperty("--pg-tooltip-border", "3px solid rgb(4, 5, 6)");
  });
  // A tooltip as CodeMirror draws one, inside the editor: what the rules apply to,
  // without waiting on the pointer to rest (unreliable in WebKit under the gate).
  await echo.locator(".cm-editor").evaluate((editor) => {
    const tip = document.createElement("div");
    tip.className = "cm-tooltip cm-tooltip-hover";
    const code = document.createElement("code");
    code.textContent = "x";
    tip.append("echo: ", code);
    editor.append(tip);
  });
  const tooltip = echo.locator(".cm-tooltip-hover");
  const style = await tooltip.evaluate((e) => {
    const s = getComputedStyle(e);
    return [
      s.backgroundColor,
      s.color,
      s.fontFamily,
      s.borderTopLeftRadius,
      s.borderTopWidth,
      s.borderTopColor,
    ];
  });
  expect(style).toEqual([
    "rgb(1, 2, 3)",
    "rgb(250, 251, 252)",
    "serif",
    "9px",
    "3px",
    "rgb(4, 5, 6)",
  ]);
  // Code in a tooltip stays monospace.
  const code = await tooltip.locator("code").evaluate((e) => getComputedStyle(e).fontFamily);
  expect(code).not.toBe("serif");
  expect(code).toContain("monospace");
});

test("a playground removed with its panes in one subtree takes them along quietly", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.evaluate(async () => {
    const box = document.createElement("div");
    box.innerHTML = [
      '<paidia-playground id="gone" language="echo" base="/" chrome="none" scope="gone">echo</paidia-playground>',
      '<paidia-output for="gone" output="run"></paidia-output>',
      '<paidia-output for="gone" output="run"></paidia-output>',
    ].join("");
    document.querySelector("main")?.append(box);
    const gone = box.firstElementChild as HTMLElement & {
      playground?: { state: { editorReady: boolean } };
    };
    await new Promise<void>((resolve) =>
      gone.addEventListener("playground-state", () => {
        if (gone.playground?.state.editorReady) resolve();
      }),
    );
    box.remove();
  });
  expect(errors).toEqual([]);
});
