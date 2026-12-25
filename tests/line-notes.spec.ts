/**
 * An author's notes on lines of code (docs/plan.md D206), on every rung, with a script and without.
 * `line-notes.html` has one playground per rung (`full`, `basic`, `plain`, `none`), each with a note on
 * the prelude and on the text after the code (D197) and two on the code, the second on a line wider
 * than a phone; `line-notes-static.html` is the same page with no script.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { spreadIn } from "./pixel.ts";
import { FULL, openPage } from "./sites.ts";

const RUNGS = ["full", "basic", "plain", "none"];
const NAMES = ["Note 1", "Note 2", "Note 3", "Note 4"];
const FIRST = 'echo "yours"';

type Pg = HTMLElement & { value: string; playground: { code: string; reset(): Promise<void> } };

const buttons = (el: Locator) => el.locator(".pg-line-note-button");
const note = (el: Locator, n: number) => el.getByRole("button", { name: `Note ${n}`, exact: true });
const code = (el: Locator) => el.evaluate((e) => (e as Pg).value);

/** Opens the page and waits for each rung's editor and its notes. */
async function open(page: Page): Promise<void> {
  await openPage(page, `${FULL}/line-notes.html`);
  for (const id of ["full", "basic"])
    await expect(page.locator(`#${id} .cm-content`)).toBeVisible();
  await expect(page.locator("#plain textarea")).toBeVisible();
  for (const id of RUNGS) await expect(buttons(page.locator(`#${id}`))).toHaveCount(4);
}

/** The text of the row that button `n` stands at the end of: the line whose box is as high as its own. */
const lineOf = (el: Locator, n: number): Promise<string | undefined> =>
  el.evaluate((host, n) => {
    const all = (selector: string): Element[] =>
      [host.shadowRoot, host.shadowRoot?.querySelector(".pg-editor")?.shadowRoot].flatMap((r) => [
        ...(r?.querySelectorAll(selector) ?? []),
      ]);
    const button = all(`.pg-line-note-button[data-n="${n}"]`)[0]?.getBoundingClientRect();
    if (!button) return undefined;
    const middle = (button.top + button.bottom) / 2;
    return all(".cm-line, .pg-line, .pg-lines > div")
      .find((line) => {
        const rows = [...line.getClientRects()];
        const { top, bottom } = rows.at(-1) ?? { top: 0, bottom: 0 };
        return top <= middle && middle <= bottom;
      })
      ?.textContent?.trimEnd();
  }, n);

test("each rung has the numbers where the page had them, and nothing moves when the elements start (D106)", {
  tag: "@cross-browser",
}, async ({ page, context }) => {
  await open(page);
  // Scripts are on and none of the elements' runs: the page as it is before they start.
  const before = await context.newPage();
  await openPage(before, `${FULL}/line-notes-static.html`);
  await expect(before.locator(".pg-note-list").first()).toBeHidden();
  const heights = (on: Page) =>
    on
      .locator("paidia-playground")
      .evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().height)));
  // From a phone on, a character at a time: somewhere a number starts a row of its own.
  for (let width = 320; width <= 380; width += 6) {
    for (const on of [page, before]) await on.setViewportSize({ width, height: 900 });
    expect.soft(await heights(page), `${width}px`).toEqual(await heights(before));
  }
  for (const id of RUNGS) {
    const el = page.locator(`#${id}`);
    expect(await lineOf(el, 1)).toBe('echo "head"');
    expect(await lineOf(el, 2)).toBe(FIRST);
    expect(await lineOf(el, 4)).toBe('echo "tail"');
    // On a phone too, no number is out of sight, nor makes the page wider.
    for (const box of await buttons(el).evaluateAll((all) =>
      all.map((b) => b.getBoundingClientRect().toJSON()),
    )) {
      expect(box.right).toBeLessThanOrEqual(380);
      expect(box.left).toBeGreaterThanOrEqual(0);
    }
    expect(await code(el)).not.toContain("@note");
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(380);
});

test("code that runs under a number at the edge ends before it, on a ground of any colour (D227)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await open(page);
  // A ground the editor does not know of: the page's own.
  await page.evaluate(() => {
    document.body.style.background = "rgb(255, 214, 170)";
  });
  for (const id of ["full", "basic"]) {
    const el = page.locator(`#${id}`);
    // The line wider than the box, whose number stands over it.
    const button = note(el, 3);
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    if (!box) throw new Error("no number");
    const { height, y } = box;
    const pill = await button.evaluate((b) => {
      const { marginInlineStart } = getComputedStyle(b, "::after");
      return Number.parseFloat(marginInlineStart);
    });
    // Right before the number nothing is left of a letter, wherever the line is scrolled to; further
    // away the code is as it was.
    const beside = { x: box.x + pill - 3, y: y + 2, width: 2, height: height - 4 };
    for (const left of [0, 3, 6, 9]) {
      await el.locator(".cm-scroller").evaluate((scroller, to) => {
        scroller.scrollLeft = to;
      }, left);
      await expect.poll(() => spreadIn(page, beside), `${id}, ${left}`).toBeLessThan(10);
    }
    const code = { x: box.x - 60, y: y + 2, width: 40, height: height - 4 };
    expect(await spreadIn(page, code), id).toBeGreaterThan(100);
    // The cursor that walks along the line stays left of the number, and the letter before it is drawn.
    await el.locator(".cm-scroller").evaluate((scroller) => {
      scroller.scrollLeft = 0;
    });
    await el.locator(".cm-line:has(.pg-line-note-button[data-n='3'])").click({
      position: { x: 40, y: height / 2 },
    });
    for (let i = 0; i < 45; i++) {
      await page.keyboard.press("ArrowRight");
      const [cursor, number] = await el.locator(".cm-editor").evaluate(async (editor) => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const at = editor.querySelector(".cm-cursor-primary")?.getBoundingClientRect();
        const pill = editor.querySelector(".pg-line-note-button[data-n='3']") as Element;
        const margin = Number.parseFloat(getComputedStyle(pill, "::after").marginInlineStart);
        return [at?.left ?? Infinity, pill.getBoundingClientRect().left + margin] as const;
      });
      expect(cursor, `${id}, press ${i + 1}`).toBeLessThan(number);
    }
  }
});

test("a note opens with the keyboard at its line, one at a time, and Escape gives the focus back", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(page);
  for (const id of RUNGS) {
    const el = page.locator(`#${id}`);
    const button = note(el, 2);
    if (id === "none") await note(el, 1).focus();
    else {
      // From the reader's code: Escape, then Tab, leaves the editor's own keys.
      await el.locator(id === "plain" ? "textarea" : ".cm-content").focus();
      await page.keyboard.press("Escape");
    }
    await page.keyboard.press("Tab");
    // In the editor the prelude's note is the first after the code's start; on plain the code's.
    if (id === "full" || id === "basic") {
      await expect(note(el, 1)).toBeFocused();
      await page.keyboard.press("Tab");
    }
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    const text = el.getByRole("dialog", { name: "Note 2" });
    await expect(text).toBeFocused();
    await expect(text).toHaveText(/^Where it starts: see the docs/);
    await expect(text.locator("strong")).toHaveText("starts");
    // The renderer has come: its link can be pressed.
    const link = text.getByRole("link", { name: "the docs" });
    await expect(link).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    await expect(link).toHaveAttribute("href", "https://example.com/start");
    await expect(link).toHaveAttribute("rel", /noopener/);
    await page.keyboard.press("Escape");
    await expect(text).toBeHidden();
    await expect(button).toBeFocused();

    // By the pointer; the next one closes it.
    await button.click();
    await expect(text).toBeVisible();
    await note(el, 3).click();
    await expect(text).toBeHidden();
    const third = el.getByRole("dialog", { name: "Note 3" });
    await expect(third.locator("p")).toHaveText([
      "Too wide for a phone.",
      "A second paragraph, with markup.",
    ]);
    await page.keyboard.press("Escape");
    await expect(third).toBeHidden();
  }
});

test("the numbers are there before the editor, and a note open then stays open when it comes (D182)", {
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
  await openPage(page, `${FULL}/line-notes.html`);
  const el = page.locator("#full");
  await expect(buttons(el.locator(".pg-static"))).toHaveCount(4);
  await note(el, 2).click();
  const text = el.getByRole("dialog", { name: "Note 2" });
  await expect(text).toBeVisible();
  release();
  await expect(el.locator(".cm-content")).toBeVisible();
  await expect(buttons(el.locator(".cm-content"))).toHaveCount(4);
  await expect(text).toHaveCount(1);
  await expect(text).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(note(el, 2)).toBeFocused();
});

test("a note keeps the reader's caret, moves with its line, goes with it and comes back with Reset", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(page);
  for (const id of ["full", "basic", "plain"]) {
    const el = page.locator(`#${id}`);
    const field = el.locator(id === "plain" ? "textarea" : ".cm-content");
    const was = await code(el);
    if (id === "plain")
      await field.evaluate(
        (f, at) => (f as HTMLTextAreaElement).setSelectionRange(at, at),
        FIRST.length,
      );
    else await el.locator(".cm-line", { hasText: FIRST }).click({ position: { x: 100, y: 8 } });
    await field.focus();
    if (id !== "plain") await page.keyboard.press("End");
    // The caret is at the end of the line, before the number; a note read does not move it.
    await note(el, 2).click();
    await expect(el.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await field.focus();
    await page.keyboard.type("!");
    expect(await code(el)).toBe(was.replace(FIRST, `${FIRST}!`));
    await page.keyboard.press("Home");
    // The letters of the line it goes above: only the caret tells which of the two is new.
    await page.keyboard.type("echo");
    await page.keyboard.press("Enter");
    await expect.poll(() => lineOf(el, 2)).toBe(`${FIRST}!`);
    await expect.poll(() => lineOf(el, 1)).toBe('echo "head"');
    await expect.poll(() => lineOf(el, 4)).toBe('echo "tail"');
    // The line's text goes: its note too, and the others keep their numbers.
    await page.keyboard.press("Shift+End");
    await page.keyboard.press("Delete");
    await expect(note(el, 2)).toHaveCount(0);
    await expect(note(el, 3)).toHaveCount(1);
    await el.evaluate((e) => (e as Pg).playground.reset());
    await expect(buttons(el)).toHaveCount(4);
    await expect.poll(() => lineOf(el, 2)).toBe(FIRST);
  }
  // Text the reader selects over the numbers has none of them.
  const selected = await page.locator("#none").evaluate((el) => {
    const pre = el.shadowRoot?.querySelector(".pg-editor .pg-static") as Element;
    getSelection()?.selectAllChildren(pre);
    return getSelection()?.toString() ?? "";
  });
  expect(selected).not.toMatch(/[0-9]/);
});

test("in the full window Escape closes the note, not the window", async ({ page }) => {
  await open(page);
  const el = page.locator("#full");
  await el.evaluate((e) => e.setAttribute("toolbar", "run reset expand"));
  await el.getByRole("button", { name: "Expand" }).click();
  const root = el.locator(".pg");
  await expect(root).toHaveAttribute("popover", "manual");
  await note(el, 2).click();
  await expect(el.getByRole("dialog", { name: "Note 2" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(el.getByRole("dialog", { name: "Note 2" })).toBeHidden();
  await expect(root).toHaveAttribute("popover", "manual");
});

for (const scheme of ["light", "dark"] as const)
  test(`axe finds nothing with a note open, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    await page.evaluate(() => {
      document.documentElement.style.colorScheme = "light dark";
      // Said, since axe takes the browser's own dark ground for white.
      document.body.style.background = "light-dark(#ffffff, #121212)";
    });
    for (const id of RUNGS) {
      await note(page.locator(`#${id}`), 2).click();
      const { violations } = await new AxeBuilder({ page }).include(`#${id}`).analyze();
      expect(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
    }
  });

test("on paper the numbers stand and the texts are listed below the code", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(page);
  await page.emulateMedia({ media: "print" });
  for (const id of RUNGS) {
    const list = page.locator(`#${id} .pg-line-note-list`);
    await expect(list).toBeVisible();
    await expect(list.locator("li")).toHaveCount(4);
    await expect(list.locator("li").nth(1).locator("strong")).toHaveText("starts");
    await expect(list.locator("li").nth(1).locator("u")).toHaveText("the docs");
    await expect(list.locator("li").nth(2)).toContainText("A second paragraph");
    await expect(
      page
        .locator(`#${id}`)
        .locator(".pg-line-note-button, .pg-line-note-mark")
        .filter({ visible: true }),
    ).toHaveCount(4);
  }
});

test.describe("with no script", () => {
  test.use({ javaScriptEnabled: false });
  test("the numbers stand at the lines and the texts are a list below the code", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await openPage(page, `${FULL}/line-notes-static.html`);
    for (const id of RUNGS) {
      const el = page.locator(`#${id}`);
      const list = el.getByRole("list");
      await expect(list).toBeVisible();
      await expect(list.getByRole("listitem")).toHaveCount(NAMES.length);
      await expect(list.getByRole("link", { name: "the docs" })).toBeVisible();
      await expect(el.locator("[data-pg-label]")).toHaveCount(NAMES.length);
      await expect(el.locator('[data-pg-label="[2]"]')).toBeVisible();
    }
  });
});

test("two playgrounds that a script puts into one document open each its own note", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/`);
  await page.evaluate(async () => {
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 8 } };
    for (const host of ["one", "two"]) {
      await window.harness.playground("echo", host, { code: 'echo "a"' });
      window.harness.update(host, {
        editor: "none",
        notes: [{ kind: "note", range, text: `Of ${host}.` }],
      });
    }
  });
  for (const id of ["one", "two"]) {
    const el = page.locator(`#${id}`);
    await note(el, 1).click();
    const text = el.getByRole("dialog", { name: "Note 1" });
    await expect(text).toHaveText(`Of ${id}.`);
    const [at, box] = [await note(el, 1).boundingBox(), await text.boundingBox()];
    expect(Math.abs((box?.y ?? 0) - ((at?.y ?? 0) + (at?.height ?? 0)))).toBeLessThan(3);
    await page.keyboard.press("Escape");
  }
});
