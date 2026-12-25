/**
 * Code the page fixes beside the reader's (docs/plan.md D197): the prelude and the text after the
 * code, shown, on every rung, with a script and without. `fixed.html` has one playground per rung
 * (`full`, `basic`, `plain`, `none`); `fixed-static.html` is the same page with no script. The
 * setup is folded behind a line above them (D242). The
 * prelude is `echo "head"` and `!bad`, the code `echo "yours"` and `!wrong`, the text after it
 * `echo "tail"` and `!worse`: the echo language's server calls each `!` line an error.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { pixelAt } from "./pixel.ts";
import { FULL, openPage, servePage } from "./sites.ts";

const CODE = 'echo "yours"\n!wrong';
const FIXED = ['echo "head"', "!bad", 'echo "tail"', "!worse"];

/** The colour at the empty right end of the middle of an element: what is drawn. */
const paint = async (page: Page, selector: string): Promise<number[]> => {
  await page.locator(selector).first().scrollIntoViewIfNeeded();
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} has no box`);
  return pixelAt(page, box.x + box.width - 40, box.y + box.height / 2 - 3);
};
/** Two grounds the eye cannot tell apart: layers rounded in a different order may differ by one. */
const alike = (a: number[], b: number[]) => a.every((c, i) => Math.abs(c - (b[i] ?? 0)) <= 1);
const differ = (a: number[], b: number[]) => a.some((c, i) => Math.abs(c - (b[i] ?? 0)) > 3);

const value = (el: Locator) => el.evaluate((e) => (e as HTMLElement & { value: string }).value);
/** The text of the editor's lines, the fixed ones marked. */
const lines = (el: Locator) =>
  el
    .locator(".cm-content .cm-line")
    .evaluateAll((all) =>
      all.map(
        (l) => `${l.classList.contains("pg-fixed-line") ? "fixed" : "code"}: ${l.textContent}`,
      ),
    );
const WHOLE = [
  'fixed: echo "head"',
  "fixed: !bad",
  'code: echo "yours"',
  "code: !wrong",
  'fixed: echo "tail"',
  "fixed: !worse",
];

test.describe("on CodeMirror", () => {
  for (const rung of ["full", "basic"]) {
    test(`${rung}: the fixed parts are lines of the document, numbered through, and the value is the reader's alone`, {
      tag: "@cross-browser",
    }, async ({ page }) => {
      await openPage(page, `${FULL}/fixed.html`);
      const el = page.locator(`#${rung}`);
      const content = el.locator(".cm-content");
      await expect(content).toBeVisible();
      // The setup alone is folded.
      await expect(el.locator(".pg-prelude-toggle")).toHaveText(
        "▸ Hidden code runs first (1 line)",
      );
      expect(await lines(el)).toEqual(WHOLE);
      await expect(content).not.toContainText("from the setup");
      // One run of numbers, 1 to 6, and no widget in the text.
      // (The first cell of the gutter is its spacer.)
      expect(
        (await el.locator(".cm-lineNumbers .cm-gutterElement").allTextContents()).slice(1),
      ).toEqual(["1", "2", "3", "4", "5", "6"]);
      await expect(content.locator(".pg-sr, .cm-widgetBuffer")).toHaveCount(0);
      expect(await value(el)).toBe(CODE);
      // What a screen reader is told of the field.
      await expect(el.locator(".cm-content")).toHaveAccessibleDescription(
        /Fixed code before yours\..*Fixed code after yours\./,
      );
    });
  }

  test("nothing the reader does changes a fixed part, and the code is theirs alone", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await openPage(page, `${FULL}/fixed.html`);
    const el = page.locator("#full");
    const content = el.locator(".cm-content");
    await expect(content).toBeVisible();
    const line = (n: number) => content.locator(".cm-line").nth(n);
    const holds = async (code: string) => {
      expect(await lines(el)).toEqual([
        ...WHOLE.slice(0, 2),
        ...code.split("\n").map((l) => `code: ${l}`),
        ...WHOLE.slice(4),
      ]);
      expect(await value(el)).toBe(code);
    };
    // Typing, in each fixed line.
    for (const n of [0, 1, 4, 5]) {
      await line(n).click();
      await page.keyboard.press("End");
      await page.keyboard.type("XYZ");
    }
    await holds(CODE);
    // Backspace at the start of the code, Delete at the end of it, and Delete and Backspace in the
    // fixed lines.
    await line(2).click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Backspace");
    await line(3).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Delete");
    await line(4).click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Backspace");
    await holds(CODE);
    // A paste and a drop onto a fixed line.
    for (const type of ["paste", "drop"])
      await line(5).evaluate((node, type) => {
        const data = new DataTransfer();
        data.setData("text/plain", "PASTED");
        node.dispatchEvent(
          new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true }),
        );
      }, type);
    await holds(CODE);
    // Enter at the end of the code's last line is the code's; Ctrl+End goes where the code ends.
    await line(3).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("more");
    await holds(`${CODE}\nmore`);
    await page.keyboard.press("ControlOrMeta+Home");
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("!");
    await holds(`${CODE}\nmore!`);
    // Undo and redo go through the code only.
    for (let i = 0; i < 20; i++) await page.keyboard.press("ControlOrMeta+z");
    await holds(CODE);
    for (let i = 0; i < 20; i++) await page.keyboard.press("ControlOrMeta+y");
    await holds(`${CODE}\nmore!`);
    // Replace all reaches the code alone, though the fixed lines hold the word too.
    await page.keyboard.press("ControlOrMeta+f");
    await el.locator('.cm-search input[name="search"]').fill("echo");
    await el.locator('.cm-search input[name="replace"]').fill("say");
    await el.locator('.cm-search button[name="replaceAll"]').click();
    await expect(line(2)).toHaveText('say "yours"');
    await page.keyboard.press("Escape");
    expect(await lines(el)).toEqual([
      ...WHOLE.slice(0, 2),
      'code: say "yours"',
      "code: !wrong",
      "code: more!",
      ...WHOLE.slice(4),
    ]);
    // The site's own edit and a shared text's are the code's: offsets count from it.
    // One letter of what it replaces is selected: the reader types on in front of the new text.
    await line(2).click();
    for (const key of ["Home", "ArrowRight", "Shift+ArrowRight"]) await page.keyboard.press(key);
    await el.evaluate((e) => {
      const { playground: model } = e as unknown as {
        playground: { applyChanges(changes: { from: number; to: number; insert: string }[]): void };
      };
      model.applyChanges([{ from: 0, to: 3, insert: "site" }]);
    });
    await page.keyboard.type("!");
    await expect(line(2)).toHaveText('!site "yours"');
    expect((await lines(el)).filter((l) => l.startsWith("fixed"))).toEqual(
      FIXED.map((l) => `fixed: ${l}`),
    );
    // Select all and type: the code is replaced, the fixed parts are not; Reset brings the code
    // back.
    await line(3).click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("only");
    await holds("only");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Delete");
    await holds("");
    await el.locator(".pg-reset").click();
    await holds(CODE);
  });

  test("an empty code has a line of its own between the fixed parts", async ({ page }) => {
    await openPage(page, `${FULL}/fixed.html`);
    const el = page.locator("#full");
    await expect(el.locator(".cm-content")).toBeVisible();
    await el.locator(".cm-content .cm-line").nth(3).click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Delete");
    expect((await lines(el)).slice(1, 4)).toEqual(["fixed: !bad", "code: ", 'fixed: echo "tail"']);
    await page.keyboard.type("x");
    expect(await value(el)).toBe("x");
  });

  test("an error, a hover and the problems are there, and the number is the line the reader sees", async ({
    page,
  }) => {
    await openPage(page, `${FULL}/fixed.html`);
    const el = page.locator("#full");
    const content = el.locator(".cm-content");
    await expect(content).toBeVisible();
    await el.locator(".pg-run").click();
    // One error in each: `!bad` (line 2), `!wrong` (4), `!worse` (6).
    await expect(content.locator(".cm-lintRange-error")).toHaveCount(3);
    for (const [n, text] of [
      [1, "!bad"],
      [3, "!wrong"],
      [5, "!worse"],
    ] as const)
      await expect(content.locator(".cm-line").nth(n).locator(".cm-lintRange-error")).toHaveText(
        text,
      );
    // Hover in the text after the code is the server's: it holds the whole document, that text too.
    // (Ctrl+I says the hover at the cursor.)
    const hover = async (n: number) => {
      await content.locator(".cm-line").nth(n).click();
      await page.keyboard.press("ControlOrMeta+i");
      const said = el.locator(".cm-announced");
      await expect(said).toHaveText(/echo: \d+ characters/);
      return (await said.textContent()) ?? "";
    };
    const inCode = await hover(2);
    const inAfter = await hover(4);
    expect(inAfter).toBe(inCode);
    // The setup, the prelude, the code, the text after it, and one line break after each.
    expect(inCode).toBe(
      `echo: ${'echo "setup"\n'.length + 'echo "head"\n!bad\n'.length + CODE.length + '\necho "tail"\n!worse\n'.length} characters`,
    );
    // The list of problems names the lines as they are numbered.
    await content.locator(".cm-line").nth(2).click();
    await page.keyboard.press("ControlOrMeta+Shift+M");
    await expect(el.getByRole("option")).toHaveText([
      "2:1 Error: a bang",
      "4:1 Error: a bang",
      "6:1 Error: a bang",
    ]);
  });

  test("go to definition goes to a fixed line, and from one", async ({ page }) => {
    await openPage(page, `${FULL}/fixed-definition.html`);
    const el = page.locator("#full");
    const content = el.locator(".cm-content");
    await el.locator(".pg-run").click();
    await expect(content.locator(".cm-lintRange-error")).toHaveCount(3);
    // Every name is defined on the document's first line: the prelude's.
    for (const from of [2, 4]) {
      await content.locator(".cm-line").nth(from).click();
      await page.keyboard.press("F12");
      await expect(content.locator(".cm-activeLine")).toHaveText('echo "head"');
    }
  });

  test("a rename, the references, the fixes and a format keep to the code between the fixed parts", async ({
    page,
  }) => {
    await servePage(
      page,
      `${FULL}/fixed-requests.html`,
      [
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>fixed requests</title>',
        '<script type="module" src="/element/define.js"></script></head><body><main>',
        '<paidia-playground id="r" language="checker" base="/" start="focus" shown="prelude after">',
        "<template data-prelude>let given \nTODO</template><template data-after>given \nwhole </template>",
        "<pre><code>let own  \nTODO own  \ngiven</code></pre></paidia-playground></main></body></html>",
      ].join("\n"),
    );
    await openPage(page, `${FULL}/fixed-requests.html`);
    const el = page.locator("#r");
    const line = (n: number) => el.locator(".cm-content .cm-line").nth(n);
    await expect(line(0)).toBeVisible();
    await el.locator(".cm-content").click();
    await expect(el.locator(".cm-lintRange-warning")).toHaveCount(2, { timeout: 15000 });
    const options = el.getByRole("option");

    // The key and the lists: each place has the number the gutter shows.
    await line(4).click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+F12");
    await expect(options).toHaveText(["1: let given", "5: given", "6: given"]);
    await page.keyboard.press("Escape");
    // The name stands in the fixed parts too: half a rename would break the program, and it is said.
    await page.keyboard.press("F2");
    await el.locator(".pg-rename-input").fill("other");
    await page.keyboard.press("Enter");
    const refused = el.locator(".pg-refused");
    await expect(refused).toHaveText(
      "Nothing changed: this would also change code you cannot edit",
    );
    await page.keyboard.press("Escape");
    await expect(refused).toHaveCount(0);
    expect(await value(el)).toBe("let own  \nTODO own  \ngiven");
    // One of the code alone is renamed.
    await line(2).click();
    await page.keyboard.press("End");
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("F2");
    await el.locator(".pg-rename-input").fill("my");
    await page.keyboard.press("Enter");
    await expect.poll(() => value(el)).toBe("let my  \nTODO my  \ngiven");
    await line(3).click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Control+.");
    await expect(options).toHaveText(["Replace TODO with DONE"]);
    await page.keyboard.press("Enter");
    await expect.poll(() => value(el)).toBe("let my  \nDONE my  \ngiven");
    // The server writes the whole document anew: the code of it is taken, in one step to undo.
    await page.keyboard.press("Shift+Alt+f");
    await expect.poll(() => value(el)).toBe("let my\nDONE my\ngiven");
    await expect(el.locator(".cm-line.pg-fixed-line").first()).toHaveText("let given ");
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => value(el)).toBe("let my  \nDONE my  \ngiven");
  });

  test("the fixed ground is the same on the editor and on the drawn code", async ({ page }) => {
    await openPage(page, `${FULL}/fixed.html`);
    await expect(page.locator("#full .cm-content")).toBeVisible();
    const fixed = await paint(page, "#full .cm-line.pg-fixed-line");
    const code = await paint(page, "#full .cm-line:not(.pg-fixed-line)");
    expect(alike(fixed, await paint(page, "#plain .pg pre.pg-fixed"))).toBe(true);
    expect(differ(fixed, code)).toBe(true);
    // The code's ground is the same, too, before the editor and in it.
    expect(alike(code, await paint(page, "#none .pg pre.pg-static:not(.pg-fixed)"))).toBe(true);
  });
});

test("a prelude that comes after the editor is fixed, not folded; it changes and goes", async ({
  page,
}) => {
  await openPage(page, `${FULL}/fixed-later.html`);
  const el = page.locator("#later");
  await expect(el.locator(".cm-content")).toBeVisible();
  const model = (prelude: string | undefined) =>
    el.evaluate((e, text) => {
      type Pg = { playground: { update(changes: { prelude: string | undefined }): void } };
      (e as unknown as Pg).playground.update({ prelude: text });
    }, prelude);
  const numbers = () =>
    el.locator(".cm-lineNumbers .cm-gutterElement:not([style*='height: 0'])").allTextContents();
  const described = () =>
    el
      .locator("[id]")
      .evaluateAll((all) =>
        all
          .filter((e) => (e as HTMLElement).hidden && /code/i.test(e.textContent ?? ""))
          .map((e) => e.textContent),
      );
  await expect(el.locator(".cm-line")).toHaveCount(1);
  await expect(el.locator(".pg-prelude-toggle")).toHaveCount(0);
  expect((await described()).join(" ")).not.toContain("Fixed code before");

  await model('echo "a"');
  await expect(el.locator(".cm-line.pg-fixed-line")).toHaveCount(1);
  await expect(el.locator(".pg-prelude-toggle")).toHaveCount(0);
  await expect(el.locator(".cm-line.pg-prelude-line")).toHaveCount(0);
  expect((await numbers()).slice(0, 2)).toEqual(["1", "2"]);
  expect((await described()).join(" ")).toContain("Fixed code before yours.");

  await model('echo "a"\n!b');
  await expect(el.locator(".cm-line.pg-fixed-line")).toHaveCount(2);
  await expect(el.locator(".pg-prelude-toggle")).toHaveCount(0);
  expect((await numbers()).slice(0, 3)).toEqual(["1", "2", "3"]);

  await model(undefined);
  await expect(el.locator(".cm-line.pg-fixed-line")).toHaveCount(0);
  await expect(el.locator(".cm-line")).toHaveCount(1);
  await expect(el.locator(".pg-prelude-toggle")).toHaveCount(0);
  expect((await described()).join(" ")).not.toContain("Fixed code before");
  expect(await numbers()).toEqual(["1"]);
});

test.describe("without CodeMirror", () => {
  for (const rung of ["plain", "none"]) {
    test(`${rung}: two named blocks, one before and one after the code, in reading order`, {
      tag: "@cross-browser",
    }, async ({ page }) => {
      await openPage(page, `${FULL}/fixed.html`);
      const el = page.locator(`#${rung}`);
      const before = el.locator(".pg pre.pg-fixed-before");
      const after = el.locator(".pg pre.pg-fixed-after");
      await expect(before).toHaveAccessibleName("Fixed code before yours");
      await expect(after).toHaveAccessibleName("Fixed code after yours");
      await expect(before).toContainText('echo "head"');
      await expect(after).toContainText('echo "tail"');
      const order = await el
        .locator(
          ".pg pre.pg-fixed-before, .pg textarea, .pg pre.pg-static:not(.pg-fixed), .pg pre.pg-fixed-after",
        )
        .evaluateAll((nodes) =>
          nodes.map((n) =>
            n.className.includes("pg-fixed-")
              ? n.className.split(" ").find((c: string) => c.startsWith("pg-fixed-"))
              : "code",
          ),
        );
      expect(order).toEqual(["pg-fixed-before", "code", "pg-fixed-after"]);
      if (rung === "plain") {
        await expect(el.locator("textarea")).toHaveValue(CODE);
        await el.locator("textarea").fill("changed");
        await expect(before).toContainText('echo "head"');
        await expect(after).toContainText('echo "tail"');
      }
    });
  }
});

test("a narrow page does not scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openPage(page, `${FULL}/fixed.html`);
  await expect(page.locator("#full .cm-content")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test("dark: the fixed ground differs from the code's and is the same, in the editor and in the drawn code", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openPage(page, `${FULL}/fixed.html`);
  await expect(page.locator("#full .cm-content")).toBeVisible();
  const fixed = await paint(page, "#full .cm-line.pg-fixed-line");
  expect(alike(fixed, await paint(page, "#none .pg pre.pg-fixed"))).toBe(true);
  expect(differ(fixed, await paint(page, "#full .cm-line:not(.pg-fixed-line)"))).toBe(true);
});

test.describe("with no script", () => {
  test.use({ javaScriptEnabled: false });
  test("the page has the code and both fixed blocks, on screen and in print", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await openPage(page, `${FULL}/fixed-static.html`);
    const blocks = page.locator("pre.pg-fixed");
    await expect(blocks).toHaveCount(2);
    await expect(blocks.first()).toContainText('echo "head"');
    await expect(blocks.last()).toContainText('echo "tail"');
    // The setup stands folded above them, in the order in which they run.
    const setup = page.locator("details.pg-static-prelude");
    await expect(setup).toContainText('Hidden code runs firstecho "setup"');
    await expect(setup.locator("pre")).toBeHidden();
    const [folded, first] = [await setup.boundingBox(), await blocks.first().boundingBox()];
    expect(folded?.y).toBeLessThan(first?.y ?? 0);
    const texts = await page.locator("paidia-playground > pre").allTextContents();
    expect(texts.map((t) => t.trim().split("\n")[0])).toEqual([
      'echo "head"',
      'echo "yours"',
      'echo "tail"',
    ]);
    await page.emulateMedia({ media: "print" });
    await expect(blocks.first()).toBeVisible();
    await expect(blocks.last()).toBeVisible();
  });
});

/** Where each paragraph after a playground sits, in every frame, and what moved of the code. */
async function watch(page: Page, ids: string[]): Promise<void> {
  await page.addInitScript((ids) => {
    const w = window as unknown as { tops: Record<string, number[]> };
    w.tops = {};
    const tick = () => {
      for (const id of ids) {
        const element = document.getElementById(id);
        if (!element) continue;
        const top = Math.round((element.getBoundingClientRect().top + scrollY) * 10) / 10;
        w.tops[id] ??= [];
        if (w.tops[id]?.at(-1) !== top) w.tops[id]?.push(top);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ids);
}

const SIZES = ["n9", "n10", "n99", "n100", "wrapped", "wrapped100", "wide"];

test("nothing moves, and each part starts where it was drawn, when the editor comes", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 9000 });
  await watch(
    page,
    SIZES.map((id) => `after-${id}`),
  );
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/manifest.json", async (route) => {
    await held;
    await route.continue();
  });
  await openPage(page, `${FULL}/fixed-sizes.html`);
  await expect(page.locator("paidia-playground:state(mounted)")).toHaveCount(SIZES.length);
  /** Where the first character of each part is: the drawn blocks, or the editor's lines. */
  const places = (live: boolean) =>
    page.evaluate(
      ([ids, live]) => {
        const at = (element: Element) => {
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode())
            if ((n.nodeValue ?? "").trim() !== "") {
              const range = document.createRange();
              range.setStart(n, 0);
              range.setEnd(n, 1);
              const { left, top } = range.getBoundingClientRect();
              return [Math.round(left * 2) / 2, Math.round(top * 2) / 2];
            }
          return [-1, -1];
        };
        return Object.fromEntries(
          (ids as string[]).map((id) => {
            const host = document.getElementById(id) as Element;
            // The view and the editor are in shadow roots, the editor's in the view's.
            const deep = (root: ParentNode, selector: string): Element[] => [
              ...root.querySelectorAll(selector),
              ...[...root.querySelectorAll("*")].flatMap((e) =>
                e.shadowRoot ? deep(e.shadowRoot, selector) : [],
              ),
            ];
            const found = deep(host.shadowRoot ?? host, live ? ".cm-line" : ".pg pre.pg-static");
            // The drawn code has one block for each part; the editor, a line for the first of each.
            const parts = live ? [found[0], found[2], found[found.length - 2]] : found;
            return [id, parts.map((e) => (e ? at(e) : [-2, -2]))];
          }),
        );
      },
      [SIZES, live] as const,
    );
  const drawn = await places(false);
  release();
  for (const id of SIZES) await expect(page.locator(`#${id} .cm-editor`)).toBeVisible();
  await page.waitForTimeout(500);
  const seen = await page.evaluate(
    () => (window as unknown as { tops: Record<string, number[]> }).tops,
  );
  for (const id of SIZES)
    expect(seen[`after-${id}`], `${id}: ${JSON.stringify(seen[`after-${id}`])}`).toHaveLength(1);
  const live = await places(true);
  for (const id of SIZES) {
    const [before, now] = [drawn[id] ?? [], live[id] ?? []];
    expect(before.length, id).toBe(3);
    // Each part's first line is where the drawn one was, from the top of the page.
    expect(
      now.map((p) => p[1]),
      id,
    ).toEqual(before.map((p) => p[1]));
    // Where the code wraps, the text starts at the same place too: the gutter is as wide.
    if (id.startsWith("wrapped"))
      expect(
        now.map((p) => p[0]),
        id,
      ).toEqual(before.map((p) => p[0]));
  }
});
