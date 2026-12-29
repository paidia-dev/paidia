/**
 * The files beside the code on the rungs without CodeMirror (docs/plan.md D96, D164): on
 * `editor="plain"` and `"none"` a row above the code names each `<template data-file>`, and a press
 * shows its text, read only. Its place is held from the static view on, so the code's box stays
 * where it was when the region's chunk arrives; a playground without files fetches no chunk. On
 * `"full"` the language server is told the files with the code (D179).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { FULL, servePage, openPage } from "./sites.ts";

const page = (rung: string, files: boolean, script = true) =>
  [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>files</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    script ? '<script type="module" src="/element/define.js"></script>' : "",
    "</head><body><main>",
    `<paidia-playground id="p" language="echo" base="/" editor="${rung}" notes>`,
    "<pre><code>main line</code></pre>",
    files ? '<template data-file="lib.echo">first\nsecond</template>' : "",
    "</paidia-playground>",
    "</main></body></html>",
  ].join("");

/** Holds back a chunk, the region's, until `release()`; `asked()` says whether a page fetched it. */
async function holdChunk(p: Page, chunk = /\/chunks\/files-region-[\w-]{8}\.js$/) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked = false;
  await p.route(chunk, async (route) => {
    asked = true;
    await held;
    await route.continue();
  });
  return { release, asked: () => asked };
}

/** Where the code's box starts. */
const codeTop = async (p: Page) => (await p.locator("#p .pg-editor").boundingBox())?.y;

for (const rung of ["plain", "none"])
  test(`editor="${rung}": the files are a row above the code, and the code does not move when it comes`, {
    tag: "@cross-browser",
  }, async ({ page: p }) => {
    // The static view, before the element is defined: the code's text starts below the row's place.
    await servePage(p, `${FULL}/files-static.html`, page(rung, true, false));
    await openPage(p, `${FULL}/files-static.html`);
    const pre = p.locator("#p > pre");
    const staticTop = await pre.evaluate(
      (el) => el.getBoundingClientRect().y + Number.parseFloat(getComputedStyle(el).borderTopWidth),
    );

    const chunk = await holdChunk(p);
    await servePage(p, `${FULL}/files-test.html`, page(rung, true));
    await openPage(p, `${FULL}/files-test.html`);
    const el = p.locator("#p");
    // The first drawing of a fresh browser, which waits for the chunk of the notes too (D182).
    await expect(el.locator(".pg-toolbar")).toBeVisible({ timeout: 15_000 });
    await expect.poll(chunk.asked).toBe(true);
    await expect(el.locator('[data-region="files"][data-held]')).toBeVisible();
    const before = await codeTop(p);
    expect(before).toBeCloseTo(staticTop, 0);
    chunk.release();

    const files = el.getByRole("group", { name: "Files beside the code" });
    const button = files.getByRole("button", { name: "lib.echo" });
    await expect(button).toHaveAttribute("aria-expanded", "false");
    expect(await codeTop(p)).toBe(before);
    // Drawn before the code's box.
    const row = await files.boundingBox();
    expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual(before ?? 0);

    // A press shows the text, read only and in the accessibility tree; a second one hides it.
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    const text = el.getByRole("group", { name: "lib.echo" });
    await expect(text).toHaveText("first\nsecond");
    await expect(text).toBeVisible();
    expect(await text.evaluate((n) => (n as HTMLElement).isContentEditable)).toBe(false);
    const { violations } = await new AxeBuilder({ page: p })
      .include("#p")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    await button.click();
    await expect(text).toBeHidden();
  });

test("a playground without files fetches no region's chunk; basic draws them in CodeMirror", async ({
  page: p,
}) => {
  const chunk = await holdChunk(p);
  // Counted, not held: a fetch would show below.
  chunk.release();
  await servePage(p, `${FULL}/files-none.html`, page("plain", false));
  await openPage(p, `${FULL}/files-none.html`);
  await expect(p.locator("#p textarea")).toBeVisible();
  type El = HTMLElement & {
    afterCode: string | undefined;
    playground: { snapshot: { files?: unknown } };
  };
  const files = () => p.locator("#p").evaluate((el) => (el as El).playground.snapshot.files);
  // `notes` with nothing in it asks for no feature (D220).
  await p.waitForLoadState("networkidle");
  expect(await files()).toBeUndefined();
  expect(chunk.asked()).toBe(false);
  // A text after the code does; the feature read no files, and nothing more is fetched after that.
  await p.locator("#p").evaluate((el) => {
    (el as El).afterCode = "end";
  });
  await expect.poll(files).toEqual([]);
  await p.waitForLoadState("networkidle");
  expect(chunk.asked()).toBe(false);
  await expect(p.locator('#p [data-region="files"]')).toHaveCount(0);

  await servePage(p, `${FULL}/files-basic.html`, page("basic", true));
  await openPage(p, `${FULL}/files-basic.html`);
  await expect(p.locator("#p .cm-editor details.pg-note-file summary")).toHaveText("lib.echo");
  await expect(p.locator('#p [data-region="files"]')).toHaveCount(0);
  expect(chunk.asked()).toBe(false);
});

test("full: the language server knows the files, and F12 opens the one a name is in (D179)", {
  tag: "@cross-browser",
}, async ({ page: p }) => {
  const name = "lib/a b.echo";
  const code = [...Array.from({ length: 80 }, (_, i) => `line ${i}`), `include ${name}`, "! end"];
  await servePage(
    p,
    `${FULL}/files-full.html`,
    page("full", true)
      .replace("main line", code.join("\n"))
      .replace("<template data-file", "<template data-setup>hidden</template><template data-file")
      .replace("lib.echo", name),
  );
  const places = await holdChunk(p, /\/chunks\/other-places-[\w-]{8}\.js$/);
  await openPage(p, `${FULL}/files-full.html`);
  const el = p.locator("#p");
  // Its name says the download too, once the language is known.
  await el.getByRole("button", { name: /^Run/ }).click();
  type Pg = HTMLElement & {
    files: object[];
    playground: {
      feature(name: "lsp"): Promise<{ definition(at: number): Promise<unknown> }>;
      snapshot: { diagnostics: { range: { start: { line: number } }; message: string }[] };
    };
  };
  const errors = () =>
    el.evaluate((e) =>
      (e as Pg).playground.snapshot.diagnostics.map((d) => `${d.range.start.line}: ${d.message}`),
    );
  const give = (files: object[]) =>
    el.evaluate((e, given) => {
      (e as Pg).files = given;
    }, files);
  // The line that uses the file is no error, while another line is.
  await expect.poll(errors).toEqual(["81: a bang"]);

  // What is wrong in a file is said where the code names it, else at the code's start, by its name.
  await give([{ name, text: "fine\n!" }]);
  await expect.poll(errors).toEqual(["81: a bang", `80: ${name}: a bang`]);
  // The problem names the place in the file (D267). An open list and an open tooltip get it where they are, once
  // the chunk that says it is there.
  await el.locator(".cm-content").click();
  await p.keyboard.press("ControlOrMeta+Shift+M");
  const listed = el.getByRole("listbox").getByRole("option");
  await listed.first().click();
  const tooltip = el.locator(".cm-tooltip-lint");
  await expect(tooltip).toHaveText(`Error: ${name}: a bang`);
  await expect(listed).toHaveCount(2);
  places.release();
  const line = tooltip.getByRole("button", { name: "a b.echo:2 the bang" });
  await expect(line).toBeVisible();
  // The list has it after the problem, and Enter opens the file.
  await expect(listed).toHaveText([
    `81:1 Error: ${name}: a bang`,
    "a b.echo:2 the bang",
    "82:1 Error: a bang",
  ]);
  await el.getByRole("listbox").focus();
  await p.keyboard.press("Home");
  await p.keyboard.press("ArrowDown");
  await expect(listed.nth(1)).toHaveAttribute("aria-selected", "true");
  await p.keyboard.press("Enter");
  const opened = el.locator("details.pg-note-file[open] summary");
  await expect(opened).toBeFocused();
  // So does its line in the problem's tooltip.
  await opened.press("Enter");
  await expect(opened).toHaveCount(0);
  await listed.first().click();
  await line.click();
  await expect(opened).toBeFocused();
  await expect(tooltip).toHaveCount(0);
  await p.keyboard.press("Enter");
  await give([
    { name, text: "fine" },
    { name: "other.echo", text: "!" },
  ]);
  await expect.poll(errors).toEqual(["81: a bang", "0: other.echo: a bang"]);

  // A name from a file the page does not show: F12 leaves the reader where they are.
  await give([{ name: "other.echo", text: "" }]);
  await el.locator(".cm-content").click();
  await p.keyboard.press("ControlOrMeta+End");
  await p.keyboard.press("ArrowUp");
  await p.keyboard.press("F12");
  // A later request is answered after it.
  await el.evaluate(async (e) => (await (e as Pg).playground.feature("lsp")).definition(0));
  await expect(el.locator(".cm-line", { hasText: "! end" })).toBeInViewport();
  await expect(el.locator(".cm-content")).toBeFocused();

  // One it shows is far above the line: its box comes into view, open, though it is a tall one.
  await give([{ name, text: "fine\n".repeat(100) }]);
  await expect.poll(errors).toEqual(["81: a bang"]);
  const box = el.locator("details.pg-note-file", { hasText: name });
  await p.keyboard.press("F12");
  await expect(box).toHaveAttribute("open", "");
  await expect(box.locator("summary")).toBeFocused();
  await expect(box.locator("summary")).toBeInViewport();
});
