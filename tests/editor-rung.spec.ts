/**
 * The editor ladder and read-only code (docs/plan.md D114, D120): `editor="none"` keeps the
 * page's `<pre>` and downloads no editor, `plain` is the browser's own text field, `basic` is
 * CodeMirror alone, `full` adds the language
 * server's session and what it draws; the attribute is live (a higher rung loads its chunk
 * then, a lower one keeps the text), and `readonly` changes the editor in place. A control's key
 * presses it on every rung, and a site's control's key is never the reader's act (D138).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import type { ModuleName } from "../packages/element/modules.ts";
import { requestsOf } from "./rows.ts";
import { FULL, servePage, openPage } from "./sites.ts";

const BODY = 'echo "one"\n!wrong';

/** A page with one playground; the script files the page fetches are collected. */
async function open(page: Page, attributes: string, body = BODY): Promise<string[]> {
  const scripts: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/(element|chunks)\/.*\.js$/.test(path)) scripts.push(path);
  });
  await servePage(
    page,
    `${FULL}/rung-test.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>rung</title>',
      '<link rel="stylesheet" href="/element/static.css">',
      '<script type="module" src="/element/define.js"></script></head>',
      `<body><main><paidia-playground id="p" language="echo" base="/" ${attributes}><pre><code>${body}</code></pre></paidia-playground></main></body></html>`,
    ].join("\n"),
  );
  await openPage(page, `${FULL}/rung-test.html`);
  await expect(page.locator("#p .pg-toolbar")).toBeVisible();
  return scripts;
}

/** WCAG 2.2 A and AA (axe-core, a test tool: no built file holds it): the playground has no violation. */
const accessible = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page })
    .include("#p")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
};

/** Whether the page fetched a file of one of the `rows`; it throws for a row not built. */
const fetched = (scripts: string[], ...rows: ModuleName[]) =>
  requestsOf(process.env["E2E_DIR"] ?? ".cache/e2e", ...rows).some((file) =>
    scripts.includes(file),
  );
const text = (page: Page) =>
  page.evaluate(() => (document.getElementById("p") as { value?: string }).value);

test("code wider than the box is the keyboard's before the editor is there, and the editor takes the focus", {
  tag: "@cross-browser",
}, async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/chunks\/editor-[\w-]{8}\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await open(page, 'editor="full"', `echo "${"wide ".repeat(80)}"`);
  const code = page.locator("#p .pg-static");
  expect(await code.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  await expect(code).toHaveAttribute("aria-label", "Echo code");
  await accessible(page);
  // By key, so that the ring shows; inside the frame, which clips what is outside it.
  await code.press("ArrowRight");
  await expect(code).toBeFocused();
  await expect(code).toHaveCSS("outline-style", "solid");
  await expect(code).toHaveCSS("outline-offset", "-2px");
  release();
  await expect(page.locator("#p .cm-content")).toBeFocused();
  await expect(code).toHaveCount(0);
});

test("editor=none keeps the page's code and downloads no editor, and the rung is live", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const scripts = await open(page, 'editor="none"');
  // The page's code is shown by the element, as text, with no editor.
  await expect(page.locator("#p .pg-static")).toContainText("!wrong");
  await expect(page.locator("#p .cm-editor")).toHaveCount(0);
  await test.step("none: no accessibility violation", () => accessible(page));
  await page.waitForTimeout(500);
  expect(fetched(scripts, "editor-basic")).toBe(false);
  // Read-only is implied: nothing the reader does changes the code.
  expect(
    await page.evaluate(
      () =>
        (
          document.getElementById("p") as never as {
            playground: { state: { editorReady: boolean } };
          }
        ).playground.state.editorReady,
    ),
  ).toBe(false);

  // basic: CodeMirror, and no language server.
  await page.locator("#p").evaluate((el) => el.setAttribute("editor", "basic"));
  await expect(page.locator("#p .cm-editor")).toHaveCount(1);
  await page.evaluate(() =>
    (document.getElementById("p") as unknown as { activate(): Promise<void> }).activate(),
  );
  await page.waitForTimeout(500);
  expect(fetched(scripts, "editor-basic")).toBe(true);
  await test.step("basic: no accessibility violation", () => accessible(page));
  expect(fetched(scripts, "editor-lsp", "lsp", "markdown")).toBe(false);
  await expect(page.locator("#p .cm-lintRange-error")).toHaveCount(0);

  // The reader's edit is kept through every change of rung.
  await page.locator("#p .cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" typed");

  // full: the session and its diagnostics, the chunks loaded now.
  await page.locator("#p").evaluate((el) => el.setAttribute("editor", "full"));
  await expect(page.locator("#p .cm-lintRange-error")).toHaveCount(1);
  expect(fetched(scripts, "editor-lsp")).toBe(true);
  expect(fetched(scripts, "lsp")).toBe(true);
  await test.step("full: no accessibility violation", () => accessible(page));
  expect(await text(page)).toBe(`${BODY} typed`);

  // Back to basic: the underlines go, the text and the editor stay.
  const editor = await page.locator("#p .cm-editor").elementHandle();
  await page.locator("#p").evaluate((el) => el.setAttribute("editor", "basic"));
  await expect(page.locator("#p .cm-lintRange-error")).toHaveCount(0);
  expect(
    await page
      .locator("#p .cm-editor")
      .elementHandle()
      .then((h) => h?.evaluate((a, b) => a === b, editor)),
  ).toBe(true);
  expect(await text(page)).toBe(`${BODY} typed`);

  // Down to none: the editor goes, the code shows as text again.
  await page.locator("#p").evaluate((el) => el.setAttribute("editor", "none"));
  await expect(page.locator("#p .cm-editor")).toHaveCount(0);
  await expect(page.locator("#p .pg-static")).toContainText("typed");
  // Shown: through the slot the editor's shadow root keeps.
  await expect(page.locator("#p .pg-static")).toBeVisible();
  expect(await text(page)).toBe(`${BODY} typed`);

  // And up again: an editor with the text.
  await page.locator("#p").evaluate((el) => el.setAttribute("editor", "full"));
  await expect(page.locator("#p .cm-content")).toContainText("typed");
});

test("the features' parts draw again after each change of rung and in a remade editor: the session's diagnostics and the page's marks (D138)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(page, 'editor="full" markers="{1}"');
  const p = page.locator("#p");
  await p.evaluate((el) => (el as unknown as { activate(): Promise<void> }).activate());
  const drawn = async (diagnostics: number) => {
    await expect(p.locator(".cm-lintRange-error")).toHaveCount(diagnostics);
    await expect(p.locator(".cm-line.pg-line-mark")).toContainText('echo "one"');
  };
  await drawn(1);
  // basic keeps the editor and the marks; the session's part leaves with the session.
  await p.evaluate((el) => el.setAttribute("editor", "basic"));
  await drawn(0);
  await p.evaluate((el) => el.setAttribute("editor", "full"));
  await drawn(1);
  // plain is the browser's field: no part is drawn there.
  await p.evaluate((el) => el.setAttribute("editor", "plain"));
  await expect(p.locator(".cm-editor")).toHaveCount(0);
  // full again: a new editor, which takes both parts from its first frame.
  await p.evaluate((el) => el.setAttribute("editor", "full"));
  await drawn(1);
});

test("a change back to full while the plain field's chunk loads gives CodeMirror and the session's parts", async ({
  page,
}) => {
  await open(page, 'editor="full"');
  const p = page.locator("#p");
  await p.evaluate((el) => (el as unknown as { activate(): Promise<void> }).activate());
  await expect(p.locator(".cm-lintRange-error")).toHaveCount(1);
  // The plain field's chunk is held until the rung is full again.
  const plain = requestsOf(process.env["E2E_DIR"] ?? ".cache/e2e", "editor-plain");
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked = () => {};
  const requested = new Promise<void>((resolve) => {
    asked = resolve;
  });
  await page.route(
    (url) => plain.includes(url.pathname),
    async (route) => {
      asked();
      await held;
      await route.continue();
    },
  );
  await p.evaluate((el) => el.setAttribute("editor", "plain"));
  await requested;
  await p.evaluate((el) => el.setAttribute("editor", "full"));
  release();
  await expect(p.locator(".cm-editor")).toHaveCount(1);
  await expect(p.locator(".cm-lintRange-error")).toHaveCount(1);
});

test("readonly changes the editor in place and refuses edits, format and rename", async ({
  page,
}) => {
  await open(page, 'editor="full" readonly');
  const content = page.locator("#p .cm-content");
  await expect(content).toBeVisible();
  const first = page.locator("#p .cm-line").first();
  await first.click();
  await page.keyboard.type("nope");
  await expect(content).not.toContainText("nope");
  await expect(content).toHaveAttribute("aria-readonly", "true");

  // Selection works, and survives the switch to editable.
  await page.keyboard.press("ControlOrMeta+a");
  const selected = () =>
    page.evaluate(() => {
      const { from, to } = (
        document.getElementById("p") as unknown as {
          playground: { editor?: { selection(): { from: number; to: number } } };
        }
      ).playground.editor?.selection() ?? { from: 0, to: 0 };
      return to - from;
    });
  await page.locator("#p").evaluate((el) => {
    (window as unknown as { kept: Element | null }).kept =
      el.shadowRoot?.querySelector(".cm-editor") ?? null;
  });
  const model = () =>
    page.evaluate(async () => {
      const el = document.getElementById("p") as unknown as {
        playground: {
          feature(name: "lsp"): Promise<{
            format(): Promise<boolean>;
            rename(at: number, name: string): Promise<number>;
          }>;
          readonly code: string;
        };
        activate(): Promise<void>;
      };
      await el.activate();
      const lsp = await el.playground.feature("lsp");
      return {
        format: await lsp.format(),
        rename: await lsp.rename(0, "x"),
        code: el.playground.code,
      };
    });
  expect(await model()).toEqual({ format: false, rename: 0, code: BODY });
  expect(await selected()).toBeGreaterThan(0);

  await page.locator("#p").evaluate((el) => el.removeAttribute("readonly"));
  await expect(content).not.toHaveAttribute("aria-readonly", "true");
  // The same editor, not a new one; the selection is still there.
  expect(
    await page.evaluate(() => {
      const el = document.getElementById("p");
      return (
        el?.shadowRoot?.querySelector(".cm-editor") ===
        (window as unknown as { kept: Element | null }).kept
      );
    }),
  ).toBe(true);
  expect(await selected()).toBeGreaterThan(0);
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("!");
  await expect(content).toContainText("!wrong!");

  // And read-only again, in place: history stays, edits stop.
  await page.locator("#p").evaluate((el) => el.setAttribute("readonly", ""));
  await page.keyboard.type("more");
  await expect(content).not.toContainText("more");
});

test("editor=plain: the browser's own field, named, run by its key, Tab and Escape, read-only, a label, the same box", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const scripts = await open(page, 'editor="none"');
  const box = () => page.locator("#p .pg-editor").boundingBox();
  const field = page.locator("#p textarea");
  await page.evaluate(() => {
    const label = document.createElement("label");
    label.id = "l";
    label.htmlFor = "p";
    label.textContent = "Code";
    document.querySelector("main")?.prepend(label);
  });
  const before = await box();

  await test.step("raising the rung loads the field's chunk and no CodeMirror, and the box does not move", async () => {
    await page.locator("#p").evaluate((el) => el.setAttribute("editor", "plain"));
    await expect(field).toBeVisible();
    await expect(page.locator("#p .pg-static")).toHaveCount(0);
    await expect(page.locator("#p .cm-editor")).toHaveCount(0);
    expect(fetched(scripts, "editor-plain")).toBe(true);
    expect(fetched(scripts, "editor-basic")).toBe(false);
    expect(await box()).toEqual(before);
    await expect(field).toHaveValue(BODY);
    // The accessibility tree names the field, and its description says how to leave it.
    await expect(field).toHaveAccessibleName("Echo code");
    await expect(field).toHaveAccessibleDescription(/Escape/);
  });

  await test.step("plain: no accessibility violation", () => accessible(page));

  await test.step("a click on the label focuses the field; typing is the reader's, and the field grows", async () => {
    await page.locator("#l").click();
    await expect(field).toBeFocused();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(" typed\nmore");
    expect(await text(page)).toBe(`${BODY} typed\nmore`);
    expect((await box())?.height).toBeGreaterThan(before?.height ?? Infinity);
  });

  await test.step("the run key runs", async () => {
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.locator("#p .pg-output")).toContainText('echo "one"');
  });

  await test.step("Tab indents; Escape, then Tab, leaves the field", async () => {
    await page.keyboard.press("Tab");
    await expect(field).toBeFocused();
    expect(await text(page)).toBe(`${BODY} typed\nmore  `);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    await expect(field).not.toBeFocused();
    expect(await text(page)).toBe(`${BODY} typed\nmore  `);
  });

  await test.step("Enter starts the next line where this one starts, and undo takes it back", async () => {
    await field.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("\n  a\nb");
    expect(await text(page)).toBe(`${BODY} typed\nmore  \n  a\n  b`);
    for (let i = 0; i < 12 && (await text(page)) !== `${BODY} typed\nmore  `; i++)
      await page.keyboard.press("ControlOrMeta+z");
    expect(await text(page)).toBe(`${BODY} typed\nmore  `);
  });

  await test.step("read-only refuses input, in place", async () => {
    await page.locator("#p").evaluate((el) => el.setAttribute("readonly", ""));
    await expect(field).toHaveJSProperty("readOnly", true);
    await field.click();
    await page.keyboard.type("nope");
    expect(await text(page)).toBe(`${BODY} typed\nmore  `);
    await page.locator("#p").evaluate((el) => el.removeAttribute("readonly"));
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("!");
    expect(await text(page)).toBe(`${BODY} typed\nmore  !`);
  });

  await test.step("a change of rung keeps the text, and no field is left behind", async () => {
    await page.locator("#p").evaluate((el) => el.setAttribute("editor", "basic"));
    await expect(page.locator("#p .cm-content")).toContainText("typed");
    await expect(field).toHaveCount(0);
    expect(await text(page)).toBe(`${BODY} typed\nmore  !`);
    await page.locator("#p").evaluate((el) => el.setAttribute("editor", "plain"));
    await expect(field).toHaveValue(`${BODY} typed\nmore  !`);
    await expect(page.locator("#p .cm-editor")).toHaveCount(0);
  });
});

/**
 * Defines a site's control `test.keyed` with the key `Mod-Shift-9`, through `@paidia/core/controls` of
 * the page's own build. Each press is recorded in
 * `window.pressed`; with `run`, `test.keyed` also asks the playground to run, as the site's own
 * call, and records "ran" or the refusal's code.
 */
async function keyedControl(page: Page, run: boolean): Promise<void> {
  await page.evaluate(async (run) => {
    const { defineControl } = (await import("/element/controls.js" as string)) as {
      defineControl(control: unknown): void;
    };
    const w = window as unknown as { pressed: Record<string, unknown>[] };
    w.pressed = [];
    defineControl({
      name: "test.keyed",
      key: "Mod-Shift-9",
      state: () => ({ label: "Keyed" }),
      press: async (
        pg: { run(outputs: undefined, options: { by: Event }): Promise<unknown> },
        event: KeyboardEvent,
      ) => {
        const seen: Record<string, unknown> = { type: event.type, trusted: event.isTrusted };
        w.pressed.push(seen);
        // The key's own event is handed on: a site's key is no act of the reader's.
        if (run)
          seen["run"] = await pg.run(undefined, { by: event }).then(
            () => "ran",
            (e: { code?: string }) => e.code ?? String(e),
          );
      },
    });
  }, run);
}

const pressed = (page: Page) =>
  page.evaluate(() => (window as unknown as { pressed: unknown[] }).pressed);

test("a control's key presses it in the editor with the key press, and a key that types still types, on plain and basic (D138)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(page, 'editor="plain"');
  await keyedControl(page, false);
  for (const [rung, field] of [
    ["plain", "#p textarea"],
    ["basic", "#p .cm-content"],
  ] as const)
    await test.step(rung, async () => {
      await page.locator("#p").evaluate((el, rung) => el.setAttribute("editor", rung), rung);
      await page.locator(field).click();
      const before = await text(page);
      await page.evaluate(() => {
        (window as unknown as { pressed: unknown[] }).pressed = [];
      });
      await page.keyboard.press("ControlOrMeta+Shift+9");
      await expect.poll(() => pressed(page)).toEqual([{ type: "keydown", trusted: true }]);
      // The key went to the control, not into the code.
      expect(await text(page)).toBe(before);
      // A letter is the editor's: it types and presses nothing.
      await page.keyboard.type("a");
      await expect.poll(() => text(page)).toHaveLength((before ?? "").length + 1);
      expect(await pressed(page)).toEqual([{ type: "keydown", trusted: true }]);
    });
});

/** A share link's fragment that puts `text` in the playground `id`: a foreign document (D105). */
async function link(page: Page, id: string, text: string): Promise<string> {
  const fragment = await page.evaluate(async (code) => {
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
  return `pg.${id}=${fragment}`;
}

test("a site's control's key is not the reader's act: on a foreign document it runs nothing (D138)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  for (const rung of ["plain", "basic", "full"] as const)
    await test.step(rung, async () => {
      await open(page, `editor="${rung}" share`);
      const fragment = await link(page, "p", "echo from a link");
      await page.goto("about:blank");
      await openPage(page, `${FULL}/rung-test.html#${fragment}`);
      const field = page.locator(rung === "plain" ? "#p textarea" : "#p .cm-content");
      await expect.poll(() => text(page)).toBe("echo from a link");
      await keyedControl(page, true);
      await field.click();
      await page.keyboard.press("ControlOrMeta+Shift+9");
      await expect
        .poll(() => pressed(page))
        .toEqual([{ type: "keydown", trusted: true, run: "foreign-code" }]);
      // Nothing started: no frame.
      expect(await page.locator("iframe").count()).toBe(0);
    });
});

test("a feature's lines part marks and hides lines on plain and none, and again after each change of rung (D152)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // A site's feature whose part marks the first line and hides the second, at every drawing.
  const script = `
    import { configure } from "/element/define.js";
    const feature = {
      name: "acme.lines",
      install(host) {
        host.editor.part({
          lines: {
            load: async () => (lines) => {
              const mark = () => lines.elements()[0]?.classList.add("acme-first");
              const show = lines.hide(1, 1);
              mark();
              const off = lines.onChange(mark);
              return () => { off(); show(); };
            },
          },
        });
        return {};
      },
    };
    configure({ base: "/", features: { "acme.lines": { when: { option: () => true }, load: async () => ({ default: feature }) } } });
    document.querySelector("main").innerHTML = ${JSON.stringify(
      `<paidia-playground id="p" language="echo" base="/" editor="plain"><pre><code>${BODY}</code></pre></paidia-playground>`,
    )};
  `;
  await page.route(`${FULL}/lines.js`, (route) =>
    route.fulfill({ contentType: "text/javascript", body: script }),
  );
  await servePage(
    page,
    `${FULL}/lines.html`,
    '<!doctype html><html lang="en"><title>lines</title><link rel="stylesheet" href="/element/static.css"><main></main><script type="module" src="/lines.js"></script></html>',
  );
  await openPage(page, `${FULL}/lines.html`);
  const p = page.locator("#p");
  const plain = async () => {
    await expect(p.locator(".pg-lines > .acme-first")).toHaveText('echo "one"');
    // The hidden line is not in the field; the code keeps it.
    await expect(p.locator("textarea")).toHaveValue('echo "one"');
    expect(await text(page)).toBe(BODY);
  };
  await plain();
  await p.evaluate((el) => el.setAttribute("editor", "none"));
  await expect(p.locator(".pg-static > .pg-line.acme-first")).toHaveText('echo "one"\n');
  await expect(p.locator(".pg-static > .pg-line").nth(1)).toBeHidden();
  await expect(p.locator(".pg-static > .pg-line").first()).toBeVisible();
  await expect(p.locator(".pg-static")).not.toContainText("!wrong", { useInnerText: true });
  await p.evaluate((el) => el.setAttribute("editor", "plain"));
  await plain();
});
