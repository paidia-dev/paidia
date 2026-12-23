/**
 * A playground that fills the window (docs/plan.md D173): the `expand` control puts its view in
 * the browser's top layer and back without moving a node, so the run, the renderers' frames, the
 * focus and the selection stay; the page behind is inert, does not move and is as it was after,
 * also when what goes is the playground (a dialog that closes around it, a rule that hides it).
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, serveFile, servePage, openPage } from "./sites.ts";

/** What a page can put in the way: a sticky header over everything, an ancestor that clips and transforms. */
const SHEET = `
body { margin: 0; background: rgb(250, 240, 230); }
#bar { position: sticky; top: 0; z-index: 2147483647; height: 50px; background: white; }
#clip { transform: translateX(10px) scale(0.9); overflow: hidden; width: 600px; }
.tall { height: 1500px; }
#p::part(root) { margin-block: 20px; max-width: 500px; }
#p:state(expanded)::part(toolbar) { letter-spacing: 1px; }
@media (max-width: 500px) { dialog #clip { display: none; } }
`;

async function open(
  page: Page,
  attributes = 'toolbar="run stop reset expand"',
  after = "",
): Promise<void> {
  await serveFile(page, `${FULL}/expand-test.css`, "text/css", SHEET);
  await servePage(
    page,
    `${FULL}/expand-test.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>expand</title>',
      '<link rel="stylesheet" href="/expand-test.css">',
      '<script type="module" src="/element/define.js"></script></head><body>',
      '<header id="bar"><a href="#p">Site</a></header><main><p class="tall">Before</p>',
      // Around it a stop of the keyboard, beside it a drawing with a link: neither can be inert.
      '<div id="clip" role="group" aria-label="Lesson" tabindex="0"><svg width="10" height="10"><a href="#next"><rect width="10" height="10"/></a></svg>',
      `<paidia-playground id="p" class="lesson" language="echo" base="/" ${attributes}><pre><code>one two\nthree</code></pre></paidia-playground><p id="next">Next</p></div>`,
      '<paidia-control id="far" for="p" name="expand"></paidia-control>',
      `<p class="tall">After <button id="b" type="button">A button</button></p>${after}</main></body></html>`,
    ].join("\n"),
  );
  await openPage(page, `${FULL}/expand-test.html`);
  await page.locator("#p").scrollIntoViewIfNeeded();
}

/** What the page and the playground look like now. */
const look = (page: Page) =>
  page.evaluate(() => {
    const p = document.getElementById("p") as HTMLElement;
    const box = (e: Element | null | undefined) => {
      const { x, y, width, height } = (e as Element).getBoundingClientRect();
      return { x, y, width, height };
    };
    const at = (s: string) => box(p.shadowRoot?.querySelector(s));
    let focus: Element | null = document.activeElement;
    while (focus?.shadowRoot?.activeElement) focus = focus.shadowRoot.activeElement;
    return {
      root: at(".pg"),
      editor: at(".pg-editor"),
      output: at(".pg-output"),
      window: { x: 0, y: 0, width: innerWidth, height: innerHeight },
      next: box(document.getElementById("next")),
      scroll: scrollY,
      top: document.elementFromPoint(20, 20)?.id,
      expanded: p.matches(":state(expanded)"),
      inside: p.contains(document.activeElement) || document.activeElement === document.body,
      focus: focus?.getAttribute("class")?.split(" ")[0],
      // The engine's own frame comes with its first start, wherever the playground is drawn.
      page: document.documentElement.outerHTML.replace(/<iframe[^>]*><\/iframe>/, ""),
    };
  });

test("fills the window and goes back: the run, the frames, the focus and the page stay", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // A slow download: the run is still in progress when the playground expands.
  await page.route("**/blobs/**", async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.fulfill({ response });
  });
  await open(page);
  const p = page.locator("#p");
  const button = p.locator("button[part~=expand]");
  await expect(button).toHaveText("Expand");
  await expect(page.locator("#far button")).toHaveText("Expand");

  await p.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Home");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(p.locator(".pg-run")).toHaveAttribute("aria-busy", "true");
  const before = await look(page);
  expect(before.focus).toBe("cm-content");
  expect(before.expanded).toBe(false);

  await test.step("over the page, the code beside the output, the page behind unmoved", async () => {
    // A script's click fills nothing: the window is the reader's to give.
    await button.evaluate((b: HTMLElement) => b.click());
    await button.click();
    await expect(button).toHaveText("Leave full window");
    const now = await look(page);
    expect(now.root).toEqual(now.window);
    expect(now.top).toBe("p");
    expect(now.expanded).toBe(true);
    expect(now.next).toEqual(before.next);
    expect(now.output.x).toBeGreaterThanOrEqual(now.editor.x + now.editor.width);
    expect(now.output.y + now.output.height).toBeLessThanOrEqual(now.window.height);
    expect(now.editor.y + now.editor.height).toBe(now.window.height);
    // The ground is the page's, not the browser's white.
    expect(
      await p.evaluate(
        (e) =>
          getComputedStyle(e.shadowRoot?.querySelector(".pg") as Element, "::backdrop")
            .backgroundColor,
      ),
    ).toBe("rgb(250, 240, 230)");
    // The selection is still there: what is typed replaces it.
    await p.locator(".cm-content").evaluate((e: HTMLElement) => e.focus());
    await page.keyboard.type("1");
    await expect(p.locator(".cm-line").first()).toHaveText("1 two");
    await expect(p.locator(".pg-output")).toContainText("three", { timeout: 15000 });
  });

  await test.step("in a narrow window the output is below the code", async () => {
    const size = page.viewportSize() as { width: number; height: number };
    await page.setViewportSize({ width: 400, height: 700 });
    const now = await look(page);
    expect(now.root).toEqual({ x: 0, y: 0, width: 400, height: 700 });
    expect(now.editor.width).toBe(400);
    expect(now.output.y).toBeGreaterThan(now.editor.y + now.editor.height);
    expect(now.output.y + now.output.height).toBe(700);
    await page.setViewportSize(size);
  });

  await p.locator(".pg-tab", { hasText: "Rich" }).click();
  const frame = p.locator("iframe.pg-render-frame").first();
  await expect(
    page.frameLocator("#p iframe.pg-render-frame").frameLocator("iframe").locator("b"),
  ).toHaveText("bold");
  const loads = await frame.evaluateHandle((f) => {
    const seen = { count: 0 };
    f.addEventListener("load", () => seen.count++);
    return seen;
  });

  await test.step("the keyboard stays inside, and Escape is the editor's first", async () => {
    await p.locator(".cm-content").click();
    await page.keyboard.press("Escape");
    expect((await look(page)).expanded).toBe(true);
    // Escape, then Tab: out of the editor (WCAG 2.1.2), never to the page behind.
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press("Tab");
      const now = await look(page);
      if (i === 0) expect(now.focus).not.toBe("cm-content");
      expect(now.inside).toBe(true);
    }
    // The page behind may scroll under the pointer; it comes back.
    await p.locator(".cm-content").click();
    await page.evaluate(() => scrollBy(0, 300));
    // Two in a row, with nothing between them.
    await page.keyboard.press("Escape");
    await p.locator(".cm-content").click();
    await page.keyboard.press("Escape");
    expect((await look(page)).expanded).toBe(true);
    await page.keyboard.press("Escape");
    await expect(button).toHaveText("Expand");
  });

  const after = await look(page);
  expect(after.focus).toBe("cm-content");
  expect(after.scroll).toBe(before.scroll);
  expect(after.root.width).toBe(before.root.width);
  expect(after.expanded).toBe(false);
  expect(after.page).toBe(before.page);
  // The renderer's frame, there from the start this time.
  await button.click();
  await expect(button).toHaveText("Leave full window");
  await button.click();
  await expect(button).toHaveText("Expand");
  expect(await loads.evaluate((seen) => seen.count)).toBe(0);

  await test.step("a press that began before does not turn it back: the reader read the other label", async () => {
    await button.hover();
    await page.mouse.down();
    await page.locator("#far button").press("Enter");
    await expect.poll(async () => (await look(page)).expanded).toBe(true);
    await expect(button).toHaveText("Expand");
    await page.mouse.up();
    await expect(button).toHaveText("Leave full window");
    await button.hover();
    await page.mouse.down();
    await button.press("Escape");
    expect((await look(page)).expanded).toBe(false);
    await page.mouse.up();
    await expect(button).toHaveText("Expand");
    expect((await look(page)).expanded).toBe(false);
  });
});

test("a control elsewhere on the page expands it, and gets the focus back", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // A phone's Back is a close request, which no test can press: this makes the one it would.
  await page.addInitScript(() => {
    type Closer = new () => { requestClose(): void };
    const w = window as unknown as { CloseWatcher: Closer; back(): void };
    const Real = w.CloseWatcher;
    w.CloseWatcher = class extends Real {
      constructor() {
        super();
        w.back = () => this.requestClose();
      }
    };
  });
  // The toolbar does not name it: while the playground fills the window, the button to leave is there.
  await open(
    page,
    'depends-on="base"',
    '<paidia-playground id="base" language="echo" base="/"><pre><code>zero</code></pre></paidia-playground><dialog id="note"><form method="dialog"><button>OK</button></form></dialog>',
  );
  const p = page.locator("#p");
  const far = page.locator("#far button");
  await expect(far).toHaveText("Expand");
  await expect(p.locator("button[part~=expand]")).toHaveCount(0);
  await far.focus();
  await page.keyboard.press("Enter");
  const leave = p.locator("button[part~=expand]");
  await expect(leave).toHaveText("Leave full window");
  await expect(leave).toBeFocused();
  // Vim's keys take every Escape in the editor; outside it one leaves.
  await p.evaluate((e) => e.setAttribute("keymap", "vim"));
  await p.locator(".cm-content").click();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
  await expect(leave).toHaveText("Leave full window");
  await leave.focus();
  await page.keyboard.press("Escape");
  await expect(leave).toHaveCount(0);
  await expect(far).toBeFocused();

  // What the page shows over the window is not behind it. Back leaves.
  await page.keyboard.press("Enter");
  await expect(leave).toBeFocused();
  await page.evaluate(() => (document.getElementById("note") as HTMLDialogElement).showModal());
  await page.getByRole("button", { name: "OK" }).click({ trial: true });
  await page.keyboard.press("Escape");
  await expect(page.locator("#note")).toHaveJSProperty("open", false);
  await expect(leave).toBeVisible();
  await page.evaluate(() => (window as unknown as { back(): void }).back());
  await expect(leave).toHaveCount(0);

  // A link to a cell of the page behind goes there.
  await far.focus();
  await page.keyboard.press("Enter");
  await p.locator(".pg-uses-link").click();
  await expect(leave).toHaveCount(0);
  await expect(page.locator("#base")).toBeInViewport();

  // A box of the page's own that keeps the focus, as focus traps do: the two do not take turns.
  await far.focus();
  await page.keyboard.press("Enter");
  await expect(leave).toBeFocused();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.evaluate(() => {
    const trap = Object.assign(document.createElement("div"), { tabIndex: -1 });
    const pull = (event: Event) => event.target !== trap && trap.focus();
    document.body.append(trap);
    document.addEventListener("focusin", pull);
    trap.focus();
    document.removeEventListener("focusin", pull);
    trap.remove();
  });
  await leave.click();

  // An element that leaves its place while it fills the window gives the page back: into a part of
  // the page that is inert by now, and by the way that keeps its state, where the browser has it.
  for (const [to, keeping] of [
    [".tall:last-of-type", false],
    ["#clip", true],
  ] as const) {
    await far.focus();
    await page.keyboard.press("Enter");
    await expect(leave).toBeVisible();
    await p.evaluate(
      (e, [to, keeping]) => {
        const into = document.querySelector(to) as Element;
        if (keeping && "moveBefore" in into) into.moveBefore(e, null);
        else into.append(e);
      },
      [to, keeping] as const,
    );
    await expect(leave).toHaveCount(0);
    await expect(page.locator("[inert]")).toHaveCount(0);
  }
  expect(errors).toEqual([]);

  // Nothing to leave by: no control.
  await p.evaluate((e) => e.setAttribute("chrome", "none"));
  await expect(page.locator("#far")).toBeHidden();
});

test("what stops it from being drawn gives the page back", { tag: "@cross-browser" }, async ({
  page,
}) => {
  await open(page, 'toolbar="run expand" editor="plain"');
  const p = page.locator("#p");
  const button = p.locator("button[part~=expand]");
  const back = async () => {
    await expect(page.locator("[inert]")).toHaveCount(0);
    expect((await look(page)).expanded).toBe(false);
  };
  const expand = async () => {
    await button.click();
    await expect(button).toHaveText("Leave full window");
  };
  const show = () =>
    page.evaluate(() => {
      const dialog = document.querySelector("dialog") ?? document.createElement("dialog");
      if (!dialog.isConnected) {
        document.body.append(dialog);
        dialog.append(document.getElementById("clip") as HTMLElement);
      }
      if (!dialog.open) dialog.showModal();
    });
  const dialog = page.locator("dialog");

  await test.step("a dialog around it, closed by a close request; not by the field's Escape", async () => {
    await show();
    await expand();
    await p.locator("textarea").click();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveJSProperty("open", true);
    expect((await look(page)).expanded).toBe(true);
    await dialog.evaluate((d: HTMLDialogElement) => d.requestClose());
    await back();
    await page.locator("#b").click();
  });

  await test.step("a media query that hides what is around it", async () => {
    await show();
    await expand();
    const size = page.viewportSize() as { width: number; height: number };
    await page.setViewportSize({ width: 400, height: 700 });
    await back();
    await page.setViewportSize(size);
    await dialog.evaluate((d: HTMLDialogElement) => d.close());
  });

  await test.step("a closed <details>: it does not fill the window, and leaves it", async () => {
    const details = await page.evaluateHandle(() => {
      const made = document.createElement("details");
      document.body.append(made);
      made.append(document.getElementById("clip") as HTMLElement);
      return made;
    });
    const far = page.locator("#far button");
    // Not for a moment either: nothing was ever inert.
    const inert = await page.evaluateHandle(() => {
      const seen: MutationRecord[] = [];
      new MutationObserver((records) => seen.push(...records)).observe(document, {
        subtree: true,
        attributeFilter: ["inert"],
      });
      return seen;
    });
    // The press is over once the playground has seen that it is not drawn: only then does it open.
    const asked = await p.evaluateHandle((e) => {
      const root = e.shadowRoot?.querySelector(".pg") as HTMLElement;
      const told = { drawn: undefined as boolean | undefined };
      root.checkVisibility = (options) => {
        const drawn = Element.prototype.checkVisibility.call(root, options);
        if (!options) told.drawn = drawn;
        return drawn;
      };
      return told;
    });
    await far.click();
    await expect.poll(() => asked.evaluate((told) => told.drawn)).toBe(false);
    await back();
    await details.evaluate((d) => {
      d.open = true;
    });
    expect(await inert.evaluate((seen) => seen.length)).toBe(0);
    await far.click();
    await expect(button).toHaveText("Leave full window");
    await details.evaluate((d) => {
      d.open = false;
    });
    await back();
  });
});
