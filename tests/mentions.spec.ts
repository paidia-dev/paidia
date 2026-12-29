/**
 * Phrases of the text that point at code (docs/plan.md D261), in real browsers: what the pointer, the
 * keyboard's focus, a press and a finger do, in an editor and where there is none. Which places the
 * notation names after an edit is tested without a browser (`packages/core/features/marks.places.test.ts`).
 */
import { expect, type Page, test } from "@playwright/test";
import { playground } from "../packages/testing/index.ts";
import { FULL, openPage, serveFile, servePage } from "./sites.ts";

const PROGRAM = ["total", "for x in xs:", "    total x", "print total"];
/** The program below as many lines that a press has to scroll to it. */
const LONG = [...Array(60).fill("echo"), ...PROGRAM].join("\n");
const phrase = (id: string, markers: string, words: string) =>
  `<paidia-control for="${id}" name="mark" markers='${markers}'><button type="button">${words}</button></paidia-control>`;

/** A page with the phrases of two playgrounds, far above them; the editor of the second scrolls. */
async function open(page: Page, code: string, attributes = "") {
  const url = `${FULL}/mentions.html`;
  const block = (id: string) =>
    `<paidia-playground id="${id}" language="echo" base="/" ${attributes}><pre><code>${code}</code></pre></paidia-playground>`;
  await serveFile(
    page,
    `${FULL}/mentions.css`,
    "text/css",
    "#q::part(editor-view) { max-height: 8rem }",
  );
  await servePage(
    page,
    url,
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Phrases</title><link rel="stylesheet" href="/mentions.css"><script type="module" src="/element/define.js"></script><main><p>Here ${phrase("p", "{62-63}", "the loop")} adds up ${phrase("p", '"total"', "the sum")}, and ${phrase("q", "{64}", "the other")} does not.</p>${"<p>Text.</p>".repeat(60)}${block("p")}${block("q")}</main></html>`,
  );
  await openPage(page, url);
  const button = (name: string) => page.getByRole("button", { name });
  // What is marked in the playground `id`, drawn by the editor, on its field or on the static code.
  const marks = (id: string, kind: "linked" | "marked") =>
    page.locator(`#${id} :is(.cm-content, .pg-static, .pg-lines) .pg-${kind}`);
  return { button, marks };
}

const LOOP = ["for x in xs:", "total x"];

test("a phrase marks its lines while it is pointed at, and a press goes there and keeps them (D261)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { button, marks } = await open(page, LONG);
  const loop = button("the loop");
  await expect(loop).toHaveAttribute("aria-pressed", "false");
  await expect(loop).toHaveAttribute("aria-description", "Go to line 62");

  // The editor is not there yet, so far below. A script marks the drawn code and moves nothing; a press goes there,
  // and the editor takes the mark over.
  await expect(page.locator("#p .cm-content")).toHaveCount(0);
  await page.evaluate(async () => {
    type Marks = { mark(ranges: unknown, options: unknown): void };
    type Ready = { ready: Promise<{ feature(name: "marks"): Promise<Marks> }> };
    const pg = await (document.querySelector("#p") as unknown as Ready).ready;
    (await pg.feature("marks")).mark([{ from: 0, to: 4 }], { scroll: true });
  });
  await expect(marks("p", "marked")).toHaveText(["echo"]);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await loop.click();
  await expect(loop).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#p .cm-content")).toBeVisible();
  await expect(marks("p", "marked")).toHaveText(LOOP);
  await expect(marks("p", "marked").first()).toBeInViewport();
  await expect(loop).toBeFocused();

  // An edit above moves the lines, and the mark with them.
  await playground(page, "#p").ready();
  await page.locator("#p .cm-content").click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.type("# first\n");
  await page.keyboard.press("ControlOrMeta+End");
  await expect(marks("p", "marked")).toHaveText(LOOP);
  await expect(loop).toHaveAttribute("aria-description", "Go to line 63");

  // Pointed at: by the pointer, then by the keyboard. The other playground has its own.
  await button("the other").hover();
  await expect(marks("q", "linked")).toHaveText(["print total"]);
  await expect(marks("p", "linked")).toHaveCount(0);
  await loop.hover();
  await expect(marks("p", "linked")).toHaveText(LOOP);
  await expect(marks("q", "linked")).toHaveCount(0);
  await page.mouse.move(0, 0);
  await expect(marks("p", "linked")).toHaveCount(0);
  await loop.focus();
  await page.keyboard.press("Tab");
  await expect(button("the sum")).toBeFocused();
  await expect(marks("p", "linked")).toHaveText(["total", "total", "total"]);
  await expect(loop).toHaveAttribute("aria-pressed", "true");

  // A press keeps it in the other's place, and another takes it away.
  await page.keyboard.press("Enter");
  await expect(loop).toHaveAttribute("aria-pressed", "false");
  await expect(marks("p", "marked")).toHaveText(["total", "total", "total"]);
  await page.keyboard.press("Enter");
  await expect(button("the sum")).toHaveAttribute("aria-pressed", "false");
  await expect(marks("p", "marked")).toHaveCount(0);
  await expect(marks("p", "linked")).toHaveCount(0);

  // With its place gone the phrase stays in the sentence and cannot be pressed.
  await page.locator("#p .cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await expect(loop).toBeVisible();
  await expect(loop).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(loop).toBeEnabled();
});

test("it marks the code where there is no editor, and in the browser's own field, and moves none of it (D261)", async ({
  page,
}) => {
  for (const [editor, drawn] of [
    ["none", ".pg-static"],
    ["plain", ".pg-lines"],
  ] as const) {
    const { button, marks } = await open(page, PROGRAM.join("\n"), `editor="${editor}"`);
    const size = () => page.locator("#p").evaluate((el) => el.getBoundingClientRect().height);
    await page.locator("#p").scrollIntoViewIfNeeded();
    if (editor === "plain") await expect(page.locator("#p textarea")).toBeVisible();
    const before = await size();
    await button("the sum").click();
    await expect(page.locator(`#p ${drawn} .pg-marked`)).toHaveText(["total", "total", "total"]);
    await expect(marks("p", "marked").first()).toBeInViewport();
    expect(await size()).toBe(before);
    // Where the reader edits the field, the mark stays with its words.
    if (editor === "none") continue;
    await page.locator("#p textarea").click();
    await page.keyboard.press("ControlOrMeta+Home");
    await page.keyboard.type("total\n");
    await expect(marks("p", "marked")).toHaveText(["total", "total", "total", "total"]);
  }
});

test.describe("under a finger", () => {
  test.use({ hasTouch: true });
  test("a tap marks and goes there, and a second one takes the mark away (D261)", async ({
    page,
  }) => {
    const { button, marks } = await open(page, LONG);
    await button("the other").tap();
    await expect(marks("q", "marked")).toHaveText(["print total"]);
    // The editor that takes the code's place is less high, and starts at its first line.
    await expect(page.locator("#q .cm-content .pg-marked")).toBeInViewport();
    await expect(marks("q", "linked")).toHaveCount(0);
    await button("the other").tap();
    await expect(marks("q", "marked")).toHaveCount(0);
  });
});
