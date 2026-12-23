/**
 * A playground whose code other people write too (docs/plan.md D192), on `shared.html`
 * (tests/pages/shared.ts): Yjs as published, with somebody else's document at the other end.
 *
 * What an editor extension writes is the reader's only where it shows: CodeMirror's `userEvent`
 * says so, or the reader's own key, press, paste or drop in the editor is being handled. Anything
 * else is text from elsewhere, as `applyChanges()` brings it: foreign, and nothing runs it before
 * the reader presses Run. `yCollab`, the CodeMirror binding of Yjs, never says whose an edit is.
 *
 * `bindShared()` binds the code and the outputs of a playground to such a document without an extension.
 */
import { expect, type Page, test } from "@playwright/test";
import type { Shared } from "./pages/shared.ts";
import { FULL, openPage } from "./sites.ts";

/** Calls `window.shared[name](...args)` in the page. */
const call = <N extends keyof Shared>(page: Page, name: N, ...args: Parameters<Shared[N]>) =>
  page.evaluate(
    ([name, args]) =>
      (window as unknown as { shared: Record<string, (...args: unknown[]) => unknown> }).shared[
        name
      ]?.(...args),
    [name, args as unknown[]] as const,
  ) as Promise<Awaited<ReturnType<Shared[N]>>>;

const frames = (page: Page) => page.locator("iframe").count();

test("a stranger's text that yCollab writes into the editor is foreign, and runs only on the reader's press", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/shared.html`);
  await call(page, "make", "a", 'echo "ours"', "yCollab");
  const editor = page.locator("#a .cm-content");
  await expect(editor).toHaveText('echo "ours"');

  await test.step("what the reader types is theirs, and what follows the code runs", async () => {
    await editor.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("1");
    expect(await call(page, "now", "a")).toBe('reader: echo "ours"1');
    expect(await call(page, "run", "a")).toBe("ran");
    // All of them: one that ends later would look like a run of the other person's text below.
    const follow = ["graph", "lines", "rich", "session"].map((id) => `${id}: echo "ours"1`);
    await expect.poll(() => call(page, "ran", "a")).toEqual(expect.arrayContaining(follow));
  });

  await test.step("the other person's text is not", async () => {
    const before = await call(page, "ran", "a");
    const engines = await frames(page);
    await call(page, "write", "a", " evil");
    await expect(editor).toHaveText('echo "ours"1 evil');
    expect(await call(page, "now", "a")).toBe('foreign: echo "ours"1 evil');
    expect(await call(page, "run", "a")).toBe("foreign-code");
    // Longer than an output that follows the code waits.
    await page.waitForTimeout(1200);
    expect(await call(page, "ran", "a")).toEqual(before);
    expect(await frames(page)).toBe(engines);
  });

  await test.step("the reader's press runs it, and their typing carries that, not the stranger's", async () => {
    await page.locator("#a .pg-run").click();
    await expect(page.locator("#a .pg-output")).toContainText('echo "ours"1 evil');
    expect(await call(page, "ran", "a")).toContain('run: echo "ours"1 evil');
    await editor.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("2");
    expect(await call(page, "run", "a")).toBe("ran");
    await call(page, "write", "a", " more");
    await expect(editor).toHaveText('echo "ours"1 evil2 more');
    expect(await call(page, "run", "a")).toBe("foreign-code");
  });
});

test("an edit made on the reader's own key, press or paste in the editor is theirs, whatever makes it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/shared.html`);
  await call(page, "make", "b", 'echo "b"', "extension");
  const editor = page.locator("#b .cm-content");
  await expect(editor).toHaveText('echo "b"');
  await editor.click();
  const keys =
    (...pressed: string[]) =>
    async () => {
      await editor.focus();
      for (const key of pressed) await page.keyboard.press(key);
    };
  const field = page.locator("#b .site-field");
  /** Each way to edit, in turn, and the code after it. */
  const edits: [string, () => Promise<unknown>, string][] = [
    ["CodeMirror's comment key, which names no user event", keys("ControlOrMeta+/"), '// echo "b"'],
    ["the same key back", keys("ControlOrMeta+/"), 'echo "b"'],
    ["a key of the site's extension", keys("ControlOrMeta+Alt+j"), 'echo "b" key'],
    ["undo", keys("ControlOrMeta+z"), 'echo "b"'],
    ["redo", keys("ControlOrMeta+Shift+Z"), 'echo "b" key'],
    ["a button in the editor", () => page.locator("#b .site-button").click(), 'echo "b" key press'],
    [
      "a field in the editor",
      async () => {
        await field.fill("field");
        await field.press("Enter");
      },
      'echo "b" key press field',
    ],
    ["Enter", keys("ControlOrMeta+End", "Enter"), 'echo "b" key press field\n'],
    ["Backspace", keys("Backspace"), 'echo "b" key press field'],
    [
      "cut and paste",
      keys("ControlOrMeta+a", "ControlOrMeta+x", "ControlOrMeta+v", "ControlOrMeta+v"),
      'echo "b" key press fieldecho "b" key press field',
    ],
  ];
  for (const [name, edit, code] of edits)
    await test.step(name, async () => {
      await edit();
      await expect.poll(() => call(page, "now", "b")).toBe(`reader: ${code}`);
    });
  expect(await call(page, "run", "b")).toBe("ran");

  await test.step("an update that the key only sets off, later and in part unnamed, is not", async () => {
    await keys("ControlOrMeta+Alt+k")();
    await expect.poll(() => call(page, "now", "b")).toMatch(/^foreign: .* typed later$/);
    expect(await call(page, "run", "b")).toBe("foreign-code");
  });
});

test("two people's playgrounds bound to one document have one text, and each other's outputs", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/shared.html`);
  await call(page, "bind", "c", "d", 'echo "x"');
  const [c, d] = [page.locator("#c .cm-content"), page.locator("#d .cm-content")];
  await expect(d).toHaveText('echo "x"');

  await test.step("what one types the other reads, their cursor where it was", async () => {
    await d.click();
    await page.keyboard.press("ControlOrMeta+End");
    await c.click();
    await page.keyboard.press("ControlOrMeta+Home");
    await page.keyboard.type("1 ");
    await expect(d).toHaveText('1 echo "x"');
    await d.focus();
    await page.keyboard.type(" 2");
    await expect(c).toHaveText('1 echo "x" 2');
  });

  await test.step("undo takes back one's own edits only", async () => {
    await c.focus();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(c).toHaveText('echo "x" 2');
    await expect(d).toHaveText('echo "x" 2');
    // Nothing of theirs is left to undo.
    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.type("3 ");
    await expect(d).toHaveText('3 echo "x" 2');
  });

  await test.step("a run of one shows for both, and starts no engine for the other", async () => {
    expect(await call(page, "now", "d")).toBe('foreign: 3 echo "x" 2');
    expect(await call(page, "run", "d")).toBe("foreign-code");
    await page.locator("#c .pg-run").click();
    await expect(page.locator("#c .pg-output")).toContainText('3 echo "x" 2');
    const engines = await frames(page);
    await expect(page.locator("#d .pg-output")).toContainText('3 echo "x" 2');
    expect(await call(page, "ran", "d")).toEqual([]);
    expect(await frames(page)).toBe(engines);
  });
});
