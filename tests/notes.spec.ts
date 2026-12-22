/**
 * Notes in the editors (docs/plan.md D96), on `notes.html`: tests/prepare.ts answers them as
 * `paidia annotate` would, with a stand-in's text. Each rung draws the boxes and the highlight and
 * hides the hidden span, its text kept in the code; CodeMirror's gutter counts the lines shown; a
 * remade editor keeps the notes; an edit that touches a hidden span is made and shows it; the
 * language server's answer replaces a hover's; a foreign document hides nothing; the attribute is
 * live; a file beside the code is folded above it.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL } from "./sites.ts";

test.use({ actionTimeout: 15_000 });

/** The code a block's lines are, hidden span included. */
const CODE = "alpha\nbeta e\nhidden\ngamma";

type Pg = HTMLElement & {
  value: string;
  playground: {
    code: string;
    prelude: string | undefined;
    loadText(text: string, options?: { provenance?: "page" | "foreign" }): void;
    feature(name: "notes"): Promise<{ list(): { kind: string }[] }>;
  };
};

/** The page's notes drawn on a block's highlight: how many ranges the shared highlight holds. */
const highlights = (page: Page) =>
  page.evaluate(
    () =>
      (CSS as unknown as { highlights?: Map<string, Set<unknown>> }).highlights?.get("pg-note")
        ?.size ?? 0,
  );

/** CodeMirror's notes: the boxes, the highlight, the hidden line and the gutter. */
async function basic(el: Locator): Promise<void> {
  const content = el.locator(".cm-content");
  await expect(el.locator(".cm-editor .pg-note-hover")).toHaveText("built answer");
  await expect(el.locator(".cm-editor .pg-note-completion")).toHaveText("echo-back  echo-twice");
  await expect(el.locator(".cm-editor .pg-note-hl")).toHaveText("a e");
  await expect(content).not.toContainText("hidden");
  await expect(content).toContainText("gamma");
  // The gutter counts the lines shown: gamma is the third.
  await expect(el.locator(".cm-lineNumbers .cm-gutterElement:visible")).toHaveText(["1", "2", "3"]);
}

test("each rung draws the notes, hides the span and keeps its text (D96)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/notes.html`);
  const code = (id: string) => page.locator(`#${id}`).evaluate((el) => (el as Pg).playground?.code);

  await test.step("basic", async () => {
    await basic(page.locator("#noted-basic"));
    await expect.poll(() => code("noted-basic")).toBe(CODE);
  });

  await test.step("plain: a box after its line's end, said with the field, the hidden line out of it", async () => {
    const el = page.locator("#noted-plain");
    await expect(el.locator("textarea")).toHaveValue("alpha\nbeta e\ngamma");
    await expect(el.locator(".pg-lines > .pg-noted").first()).toHaveAttribute(
      "data-pg-note",
      "built answer",
    );
    await expect(el.locator(".pg-lines > .pg-noted").nth(1)).toHaveAttribute(
      "data-pg-note",
      "echo-back  echo-twice",
    );
    // Seen, in the colour the static code's notes have: the lines around them are transparent.
    const fill = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((e) => getComputedStyle(e, "::after").webkitTextFillColor);
    expect(await fill("#noted-plain .pg-noted")).toBe(
      await fill("#noted-none .pg-editor .pg-note"),
    );
    // A screen reader hears the notes with the field, by the numbers of the lines shown.
    await expect(el.locator("textarea")).toHaveAccessibleDescription(
      /Line 1: built answer\. Line 2: echo-back echo-twice\.$/,
    );
    await expect.poll(() => code("noted-plain")).toBe(CODE);
  });

  await test.step("none: the static view's boxes, the hidden line hidden", async () => {
    const el = page.locator("#noted-none");
    const lines = el.locator(".pg-editor > .pg-static > .pg-line");
    await expect(lines.nth(0).locator("small.pg-note-hover")).toHaveAttribute(
      "aria-label",
      "built answer",
    );
    await expect(lines.nth(1).locator("small.pg-note-completion")).toBeVisible();
    await expect(lines.nth(2)).toBeHidden();
    await expect(lines.nth(3)).toBeVisible();
    await expect.poll(() => code("noted-none")).toBe(CODE);
  });

  // A highlight in CodeMirror is a mark; the other two rungs give the shared highlight a range each.
  expect(await highlights(page)).toBe(2);

  await test.step("a prelude remakes the editor, and the notes stay", async () => {
    const el = page.locator("#noted-basic");
    const before = await el.locator(".cm-content").elementHandle();
    await el.evaluate((e) => {
      (e as Pg).playground.prelude = "pre";
    });
    await expect
      .poll(async () =>
        (await el.locator(".cm-content").elementHandle())?.evaluate((n, b) => n !== b, before),
      )
      .toBe(true);
    await basic(el);
  });

  await test.step("a file beside the code is folded above it", async () => {
    const el = page.locator("#noted-files");
    // Below the fold: its editor loads once it is seen.
    await el.scrollIntoViewIfNeeded();
    const file = el.locator(".cm-editor details.pg-note-file");
    await expect(file.locator("summary")).toHaveText("lib.echo");
    await expect(file).not.toHaveAttribute("open", "");
    await expect(el.locator(".cm-line")).toHaveText(["main line"]);
  });

  await test.step("axe finds no violation in the notes", async () => {
    const { violations } = await new AxeBuilder({ page })
      .include("#noted-basic")
      .include("#noted-none")
      .include("#noted-files")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual(
      [],
    );
  });
});

test("an edit that touches a hidden span is made whole and shows the span from then on (D96)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/notes.html`);
  const code = (id: string) => page.locator(`#${id}`).evaluate((el) => (el as Pg).playground.code);
  /** The kinds of the notes the feature still draws. */
  const kinds = (id: string) =>
    page
      .locator(`#${id}`)
      .evaluate(async (el) =>
        (await (el as Pg).playground.feature("notes")).list().map((n) => n.kind),
      );

  await test.step("basic: Backspace after the span takes the line break and shows the span", async () => {
    const el = page.locator("#noted-basic");
    await basic(el);
    await el.locator(".cm-line", { hasText: "gamma" }).click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Backspace");
    await expect(el.locator(".cm-line", { hasText: "hiddengamma" })).toBeVisible();
    expect(await code("noted-basic")).toBe("alpha\nbeta e\nhiddengamma");
    // An editor made again draws the span no more: the feature keeps it shown.
    const before = await el.locator(".cm-content").elementHandle();
    await el.evaluate((e) => {
      (e as Pg).playground.prelude = "pre";
    });
    await expect
      .poll(async () =>
        (await el.locator(".cm-content").elementHandle())?.evaluate((n, b) => n !== b, before),
      )
      .toBe(true);
    await expect(el.locator(".cm-editor .pg-note-hover")).toHaveText("built answer");
    await expect(el.locator(".cm-line", { hasText: "hiddengamma" })).toBeVisible();
  });

  await test.step("plain: Backspace over the line break above the hidden line keeps its text and shows it", async () => {
    const el = page.locator("#noted-plain");
    const field = el.locator("textarea");
    await expect(field).toHaveValue("alpha\nbeta e\ngamma");
    // The caret before `gamma`: the line break before it is, in the code, the one above the hidden line.
    await field.focus();
    await field.evaluate((f) => (f as HTMLTextAreaElement).setSelectionRange(13, 13));
    await page.keyboard.press("Backspace");
    await expect(field).toHaveValue("alpha\nbeta ehidden\ngamma");
    expect(await code("noted-plain")).toBe("alpha\nbeta ehidden\ngamma");
    // The caret is where the reader deleted, and the feature draws the span no more.
    await page.keyboard.type("!");
    await expect(field).toHaveValue("alpha\nbeta e!hidden\ngamma");
    expect(await kinds("noted-plain")).not.toContain("hidden");
  });
});

test("select all, then type: CodeMirror replaces the hidden line with the code, plain keeps and shows it (D96)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/notes.html`);
  const code = (id: string) => page.locator(`#${id}`).evaluate((el) => (el as Pg).playground.code);

  await test.step("basic: the selection is the code, the folded line in it, as a fold's", async () => {
    const el = page.locator("#noted-basic");
    await basic(el);
    await el.locator(".cm-line", { hasText: "gamma" }).click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("z");
    await expect.poll(() => code("noted-basic")).toBe("z");
  });

  await test.step("plain: the selection is the lines shown; the hidden line keeps its text, shown", async () => {
    const el = page.locator("#noted-plain");
    const field = el.locator("textarea");
    await expect(field).toHaveValue("alpha\nbeta e\ngamma");
    await field.focus();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("z");
    await expect.poll(() => code("noted-plain")).toBe("zhidden\n");
    await expect(field).toHaveValue("zhidden\n");
  });
});

test("a foreign document hides nothing, another program draws no notes, and the attribute is live (D96)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/notes.html`);
  const basicEl = page.locator("#noted-basic");
  const plainEl = page.locator("#noted-plain");
  const noneEl = page.locator("#noted-none");
  await expect(basicEl.locator(".cm-editor .pg-note-hover")).toBeVisible();
  await expect(plainEl.locator(".pg-lines > .pg-noted")).toHaveCount(2);
  await expect(noneEl.locator(".pg-editor > .pg-static > .pg-line").nth(2)).toBeHidden();

  await test.step("the page's own lines, as foreign text: the span shows on every rung", async () => {
    for (const el of [basicEl, plainEl, noneEl])
      await el.evaluate(
        (e, code) => (e as Pg).playground.loadText(code, { provenance: "foreign" }),
        CODE,
      );
    await expect(basicEl.locator(".cm-content")).toContainText("hidden");
    await expect(plainEl.locator("textarea")).toHaveValue(CODE);
    await expect(noneEl.locator(".pg-editor > .pg-static > .pg-line").nth(2)).toBeVisible();
  });

  await test.step("another program: no box", async () => {
    for (const el of [basicEl, plainEl, noneEl])
      await el.evaluate((e) => (e as Pg).playground.loadText("other\nlines"));
    await expect(basicEl.locator(".cm-editor .pg-note")).toHaveCount(0);
    await expect(plainEl.locator(".pg-lines > .pg-noted")).toHaveCount(0);
    await expect(noneEl.locator(".pg-editor > .pg-static small.pg-note")).toHaveCount(0);
  });

  await test.step("the page's own text again, with other line breaks: its notes, not edited (D38)", async () => {
    const edited = () => basicEl.evaluate((e) => e.matches(":state(edited)"));
    expect(await edited()).toBe(true);
    await basicEl.evaluate(
      (e, code) => {
        (e.querySelector("pre code, pre") as Element).textContent = `${code}\r\n`;
        (e as Pg).playground.loadText(code, { provenance: "page" });
      },
      CODE.replaceAll("\n", "\r\n"),
    );
    await expect(basicEl.locator(".cm-editor .pg-note-hover")).toBeVisible();
    await expect(basicEl.locator(".cm-content")).not.toContainText("hidden");
    await expect.poll(edited).toBe(false);
    // Written by script too, as a `<textarea>`'s `value`.
    expect(
      await basicEl.evaluate((e, code) => {
        (e as Pg).value = `${code}\r\n`;
        return (e as Pg).value;
      }, CODE),
    ).toBe(`${CODE}\n`);
  });

  await test.step("the attribute off and on", async () => {
    // The page's own text again: it was a stranger's above, so the page says whose it is (D115).
    await basicEl.evaluate(
      (e, code) => (e as Pg).playground.loadText(code, { provenance: "page" }),
      CODE,
    );
    await expect(basicEl.locator(".cm-editor .pg-note-hover")).toBeVisible();
    await expect(basicEl.locator(".cm-content")).not.toContainText("hidden");
    await basicEl.evaluate((e) => e.removeAttribute("notes"));
    await expect(basicEl.locator(".cm-editor .pg-note")).toHaveCount(0);
    await expect(basicEl.locator(".cm-content")).toContainText("hidden");
    await basicEl.evaluate((e) => e.setAttribute("notes", ""));
    await expect(basicEl.locator(".cm-editor .pg-note-hover")).toBeVisible();
    await expect(basicEl.locator(".cm-content")).not.toContainText("hidden");
  });
});

test("a note's text is text, and the element reads its notes again when the page changes them (D96)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/notes.html`);
  const hostile = '<img src="x" onerror="window.pwned = 1">';
  const ids = ["noted-basic", "noted-plain", "noted-none"];
  for (const id of ids) {
    const el = page.locator(`#${id}`);
    await expect(el.locator(".pg-note-hover, .pg-noted").first()).toBeAttached();
    await el.evaluate((e, text) => {
      const at = { line: 0, character: 1 };
      const template = document.createElement("template");
      template.setAttribute("data-notes", "");
      template.content.append(
        JSON.stringify([{ kind: "hover", range: { start: at, end: at }, text }]),
      );
      e.querySelector(":scope > template[data-notes]")?.replaceWith(template);
    }, hostile);
  }
  await expect(page.locator("#noted-basic .cm-editor .pg-note-hover")).toHaveText(hostile);
  await expect(page.locator("#noted-plain .pg-lines > .pg-noted")).toHaveAttribute(
    "data-pg-note",
    hostile,
  );
  await expect(page.locator("#noted-none .pg-editor small.pg-note-hover")).toHaveAttribute(
    "data-text",
    hostile,
  );
  // The page's notes now hide nothing: the line comes back on every rung.
  await expect(page.locator("#noted-basic .cm-content")).toContainText("hidden");
  await expect(page.locator("#noted-plain textarea")).toHaveValue(CODE);
  await expect(page.locator("#noted-none .pg-editor > .pg-static > .pg-line").nth(2)).toBeVisible();
  for (const id of ids) await expect(page.locator(`#${id} img`)).toHaveCount(0);
  expect(await page.evaluate(() => (window as { pwned?: number }).pwned)).toBeUndefined();
});

test("a hover note is asked again once the server runs, and after the reader types (D96)", async ({
  page,
}) => {
  await page.goto(`${FULL}/notes.html`);
  // The language server runs with the full editor only.
  const el = page.locator("#noted-full");
  // Below the fold: its editor loads once it is seen.
  await el.scrollIntoViewIfNeeded();
  const box = el.locator(".cm-editor .pg-note-hover");
  await expect(box).toHaveText("built answer");
  // The reader's Run starts the engine; its server then answers: the document is the code, the
  // text after it and its line breaks.
  await el.locator(".pg-run").click();
  await expect(box).toHaveText(/^echo: \d+ characters$/, { timeout: 15_000 });
  const first = await box.textContent();
  await el.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" more");
  await expect(box).not.toHaveText(first ?? "", { timeout: 15_000 });
  await expect(box).toHaveText(/^echo: \d+ characters$/);
});
