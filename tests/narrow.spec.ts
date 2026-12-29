/**
 * The playground on a phone's width (320 CSS px, the narrowest common
 * viewport), on a page with a viewport meta: nothing pushes the page
 * sideways, long code scrolls inside the editor, the default toolbar keeps one row in every language
 * and never moves the code (D106), a page's own toolbar and the tabs wrap instead of squeezing their
 * labels, every control is at least 24 px
 * square (WCAG 2.2, 2.5.8) and 44 px tall with a coarse pointer, and code
 * is 16 px there (smaller text makes iOS zoom in on focus). A box that scrolls sideways is a tab
 * stop while it does, no word is cut with the text at 200 % or spaced out, and every tab stop shows a
 * ring (WCAG 2.1.1, 1.4.4, 1.4.12, 2.4.7).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL, hasPackage, openPage, SITE, serveFile, servePage } from "./sites.ts";

const NO_LAMBDA =
  "the λ-calculus template package is not in the e2e directory (PLAYGROUND_PACKAGES)";
test.use({ viewport: { width: 320, height: 640 } });

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** The words that a box which does not scroll cuts, in every playground of the page. */
const cut = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("paidia-playground")].flatMap((el) => {
      const words: string[] = [];
      const root = el.shadowRoot as ShadowRoot;
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const parent = node.parentElement;
        if (!node.textContent?.trim() || !parent || parent.closest("style, .pg-sr")) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const text = range.getBoundingClientRect();
        // A ghost keeps a button's place for its other word and is not seen.
        if (!text.width || getComputedStyle(parent).visibility !== "visible") continue;
        for (let box: Element | null = parent; box; box = box.parentElement) {
          const { overflowX, overflowY } = getComputedStyle(box);
          if (/auto|scroll/.test(overflowX + overflowY)) break;
          if (overflowX === "visible" && overflowY === "visible") continue;
          const r = box.getBoundingClientRect();
          if (text.right > r.right + 1 || text.left < r.left - 1 || text.bottom > r.bottom + 2)
            words.push(`${el.id}: ${node.textContent} in ${box.className}`);
        }
      }
      return words;
    }),
  );

/**
 * Lines a button's label takes: the distinct tops of its text. The words of one label may be
 * separate boxes (D106) whose tops differ by a fraction of a pixel.
 */
const lines = (control: Locator) =>
  control.evaluate((e) => {
    const tops: number[] = [];
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      if (!(node.textContent ?? "").trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) tops.push(r.top);
    }
    tops.sort((x, y) => x - y);
    return tops.filter((top, i) => i === 0 || top - (tops[i - 1] as number) > 4).length;
  });

test("fits a 320 px screen before and after a run, with every output open and a wide picture at its full size", {
  tag: "@cross-browser",
}, async ({ page }) => {
  test.skip(!hasPackage("lambda-template"), NO_LAMBDA);
  await openPage(page, `${FULL}/narrow.html`);
  const echo = page.locator("#echo");
  const lambda = page.locator("#lambda");
  await expect(lambda.locator(".pg-run")).toBeVisible();
  expect(await overflow(page)).toBe(0);
  for (const label of await page.locator("[part=run-label]").all())
    expect(await lines(label)).toBe(1);

  // A line far wider than the screen scrolls inside the editor.
  await echo.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(` ${"wide ".repeat(40)}`);
  expect(await overflow(page)).toBe(0);

  await lambda.locator(".pg-run").click();
  await expect(lambda.locator(".pg-output")).toContainText("λ");
  for (const tab of await lambda.locator(".pg-tab").all()) {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await page.waitForTimeout(300);
    expect(await overflow(page), (await tab.textContent()) ?? "").toBe(0);
    expect(await lines(tab)).toBe(1);
  }
  // The graph's labels are at least three quarters of their size: it scrolls if it must.
  const graph = lambda.locator("svg.pg-item-graph");
  const scale = await graph.evaluate(
    (svg) => svg.getBoundingClientRect().width / (svg as SVGSVGElement).viewBox.baseVal.width,
  );
  expect(scale).toBeGreaterThanOrEqual(0.75);

  await test.step("a table or a graph wider than the screen is a tab stop while it scrolls", async () => {
    await page.evaluate(() => {
      const view = document.createElement("paidia-output") as HTMLElement & { items: unknown[] };
      const names = Array.from({ length: 9 }, (_, i) => `column ${i}`);
      view.items = [
        { kind: "application/vnd.playground.table+json", data: { columns: names, rows: [names] } },
        {
          kind: "application/vnd.playground.graph+json",
          data: {
            nodes: ["top", ...names].map((id) => ({ id, label: id })),
            edges: names.map((to) => ({ from: "top", to })),
          },
        },
        { kind: "text/x-ansi", data: { stream: "stdout", text: "long".repeat(100) } },
      ];
      document.querySelector("main")?.append(view);
    });
    const items = page.locator("paidia-output");
    const wide = [
      items.getByRole("table", { name: /^column 0, column 1/ }),
      items.getByRole("img", { name: /10/ }),
    ];
    // The graph's first node stands in the middle of a wide picture: it opens there.
    await items.getByRole("img", { name: /10/ }).scrollIntoViewIfNeeded();
    await expect(items.locator(".pg-graph-node", { hasText: "top" })).toBeInViewport({ ratio: 1 });
    for (const box of wide) {
      await expect(box).toHaveAttribute("tabindex", "0");
      await box.focus();
      const from = await box.evaluate((e) => e.scrollLeft);
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => box.evaluate((e) => e.scrollLeft)).toBeGreaterThan(from);
    }
    // A long word of a text wraps.
    expect(await overflow(page)).toBe(0);
    expect(await items.locator("pre").evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    await page.setViewportSize({ width: 2000, height: 640 });
    await expect(items.locator("[tabindex]")).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(items.locator(".pg-item[tabindex]")).toHaveCount(2);
  });

  await test.step("a picture wider than the screen is seen whole, and at its full size by key (WCAG 1.4.5, 1.4.10)", async () => {
    await page.evaluate(() => {
      const view = document.createElement("paidia-output") as HTMLElement & { items: unknown[] };
      view.id = "pictures";
      view.setAttribute("chrome", "none");
      const canvas = Object.assign(document.createElement("canvas"), { width: 800, height: 100 });
      canvas.getContext("2d")?.fillRect(0, 0, 700, 90);
      const base64 = canvas.toDataURL("image/png").split(",")[1];
      const svg = (size: string, title: string) => ({
        kind: "image/svg+xml",
        data: `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="0 0 800 100"><title>${title}</title><text x="9" y="50">Words</text></svg>`,
      });
      view.items = [
        svg('width="800" height="100"', "drawn"),
        svg("", "without a size"),
        svg('width="200" height="25"', "small"),
        svg('height="25"', "low"),
        { kind: "image/png", data: { base64, alt: "pixels" }, text: "pixels\nin a row" },
      ];
      document.querySelector("main")?.append(view);
    });
    const view = page.locator("#pictures");
    const sizes = view.getByRole("button", { name: "Full size", exact: true });
    await expect(sizes).toHaveCount(3);
    // The hidden words after the last picture add no pixel to scroll by, though the pane has no padding.
    await expect(view.getByRole("paragraph")).toHaveText(["in a row"]);
    const pane = view.locator(".pg-output");
    expect(await pane.evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0);
    for (const [i, name] of ["drawn", "without a size", "pixels"].entries()) {
      const picture = view.getByRole("img", { name, exact: true });
      const width = () => picture.evaluate((e) => e.getBoundingClientRect().width);
      const button = sizes.nth(i);
      await expect(button).toHaveAttribute("aria-pressed", "false");
      expect(await width()).toBeLessThanOrEqual(320);
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect.poll(width).toBe(800);
      const box = view.getByRole("group", { name, exact: true });
      await box.focus();
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => box.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
      expect(await overflow(page)).toBe(0);
    }
    // Where there is room it has its own size, no button and no tab stop; a narrow window has them again.
    await view.getByRole("group", { name: "pixels", exact: true }).blur();
    await page.setViewportSize({ width: 2000, height: 640 });
    await expect(sizes).toHaveCount(0);
    await expect(view.locator(".pg-picture[tabindex]")).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(view.locator(".pg-picture[tabindex]")).toHaveCount(3);
    // What has the focus as the window grows keeps it, and goes once the focus has moved on.
    for (const node of [sizes.first(), view.getByRole("group", { name: "drawn", exact: true })]) {
      await node.focus();
      await page.setViewportSize({ width: 2000, height: 640 });
      await expect(view.locator(".pg-picture-full")).toHaveCount(0);
      await expect(node).toBeFocused();
      await node.blur();
      await expect(node).toHaveCount(0);
      await page.setViewportSize({ width: 320, height: 640 });
      await expect(sizes).toHaveCount(3);
    }
    await sizes.first().press("Space");
    await expect(view.locator(".pg-picture[tabindex]")).toHaveCount(2);
    // On paper the whole picture, whatever the reader chose.
    await page.emulateMedia({ media: "print" });
    await expect(sizes.first()).toBeHidden();
    const paper = view.getByRole("img", { name: "pixels", exact: true });
    expect(await paper.evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(320);
    await page.emulateMedia({ media: null });
  });

  for (const control of await page.locator("button").all()) {
    if (!(await control.isVisible())) continue;
    const box = await control.boundingBox();
    const name = (await control.textContent()) ?? "";
    expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(24);
    expect(box?.width ?? 0, name).toBeGreaterThanOrEqual(24);
  }

  await test.step("every tab stop shows a ring (WCAG 2.4.7)", async () => {
    await page.evaluate(() => {
      const start = Object.assign(document.createElement("button"), { textContent: "start" });
      document.querySelector("main")?.prepend(start);
      start.focus();
    });
    const seen: string[] = [];
    for (let i = 0; i < 60; i++) {
      // Out of an editor too.
      await page.keyboard.press("Escape");
      await page.keyboard.press("Tab");
      const stop = await page.evaluate(async () => {
        // An editor says a moment later that it has the focus.
        await new Promise((done) => setTimeout(done, 50));
        let at = document.activeElement;
        if (!at?.shadowRoot) return;
        while (at.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
        const ringed = at.closest(".cm-editor") ?? at;
        const { outlineStyle, outlineWidth } = getComputedStyle(ringed);
        const ring = outlineStyle !== "none" && Number.parseFloat(outlineWidth) >= 2;
        return `${at.getAttribute("class")}: ${ring ? "a ring" : "none"}`;
      });
      if (stop === undefined) break;
      seen.push(stop);
    }
    expect(seen.length).toBeGreaterThan(8);
    expect(seen.filter((stop) => stop.endsWith(": none"))).toEqual([]);
  });

  await test.step("no word is cut with the text at 200 % or spaced out (WCAG 1.4.4, 1.4.12)", async () => {
    await page.setViewportSize({ width: 1000, height: 640 });
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    const size = () =>
      echo
        .locator("[part=run-label]")
        .evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize));
    expect(await size()).toBeGreaterThanOrEqual(26);
    expect(await cut(page)).toEqual([]);
    expect(await overflow(page)).toBe(0);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        "* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important } p { margin-block-end: 2em !important }",
      );
      for (const el of document.querySelectorAll("paidia-playground")) {
        const root = el.shadowRoot as ShadowRoot;
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      }
    });
    for (const width of [1000, 320]) {
      await page.setViewportSize({ width, height: 640 });
      expect(await cut(page), `${width}`).toEqual([]);
      expect(await overflow(page), `${width}`).toBe(0);
    }
  });
});

test("the toolbar keeps its one row down to 240 px", { tag: "@cross-browser" }, async ({
  page,
}) => {
  test.skip(!hasPackage("lambda-template"), NO_LAMBDA);
  const toolbar = (id: string) =>
    page
      .locator(`#${id}`)
      .evaluate(
        (e) => e.shadowRoot?.querySelector(".pg-toolbar")?.getBoundingClientRect().height ?? 0,
      );
  await page.setViewportSize({ width: 800, height: 640 });
  await openPage(page, `${FULL}/narrow.html`);
  await expect(page.locator("#lambda .pg-run")).toBeVisible();
  const row = await toolbar("echo");
  for (const width of [320, 280, 240]) {
    await page.setViewportSize({ width, height: 640 });
    for (const id of ["echo", "lambda", "checker"])
      expect(await toolbar(id), `${id} at ${width}`).toBe(row);
    expect(await overflow(page)).toBe(0);
    for (const label of await page.locator("[part=run-label]").all())
      expect(await lines(label)).toBe(1);
  }
  // Undo reset has Reset's box, in a row that has little room for it and in one that wraps (D171).
  const checker = page.locator("#checker");
  const button = checker.locator('[part~="reset"]');
  /** The button's box in its playground: the ones above change with the language too. */
  const box = async () => {
    const [b, host] = [await button.boundingBox(), await checker.boundingBox()];
    return b && host && { ...b, x: b.x - host.x, y: b.y - host.y, row: await toolbar("checker") };
  };
  for (const [lang, name, own] of [
    ["en", "Undo reset"],
    ["de", "Zurücksetzen rückgängig machen"],
    // A site's own label, and both controls named: one button.
    ["de", "Zurücksetzen rückgängig machen", "Neu"],
  ] as const) {
    await page.evaluate((tag) => document.documentElement.setAttribute("lang", tag), lang);
    if (own)
      await checker.evaluate((el, text) => {
        el.setAttribute("toolbar", "run stop reset undo-reset");
        const label = Object.assign(document.createElement("span"), { slot: "reset-label" });
        label.textContent = text;
        el.append(label);
      }, own);
    await checker.locator(".cm-content").click();
    await page.keyboard.type("x");
    await expect(button).not.toHaveAccessibleName(name);
    const before = await box();
    await button.click();
    await expect(button).toHaveAccessibleName(name);
    await expect(checker.locator('[part~="undo-reset"]')).toHaveCount(1);
    expect(await box(), lang).toEqual(before);
    expect(await overflow(page)).toBe(0);
  }
});

test("line numbers scroll away with long code, the cursor's line is tinted with the focus alone, and the search has targets of 24 px (D227)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${FULL}/narrow-code.html`,
    [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>narrow code</title>',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<link rel="stylesheet" href="/element/static.css">',
      '<script type="module" src="/element/define.js"></script></head><body><main>',
      `<paidia-playground id="p" language="echo" base="/"><pre><code>echo "${"wide ".repeat(30)}"</code></pre></paidia-playground>`,
      "</main></body></html>",
    ].join("\n"),
  );
  await openPage(page, `${FULL}/narrow-code.html`);
  const el = page.locator("#p");
  const code = el.locator(".cm-content");
  await expect(code).toBeVisible();
  const ground = () =>
    el.locator(".cm-activeLine").evaluate((line) => getComputedStyle(line).backgroundColor);
  const clear = "rgba(0, 0, 0, 0)";
  expect(await ground()).toBe(clear);

  const numbers = el.locator(".cm-lineNumbers");
  const left = async () => {
    const [n, box] = [await numbers.boundingBox(), await el.locator(".cm-editor").boundingBox()];
    return (n?.x ?? Number.NaN) + (n?.width ?? 0) - (box?.x ?? 0);
  };
  const seen = await left();
  expect(seen).toBeGreaterThan(0);
  await code.click();
  expect(await ground()).not.toBe(clear);
  await page.keyboard.press("End");
  // Out of the box: nothing stands over the code.
  await expect.poll(left).toBeLessThanOrEqual(0);
  // The start of the line comes with its number.
  await page.keyboard.press("Home");
  await expect.poll(left).toBe(seen);

  await page.keyboard.press("ControlOrMeta+f");
  const targets = el.locator(".cm-search :is(input:not([type=checkbox]), button, label):visible");
  await expect(targets.first()).toBeFocused();
  expect(await ground()).toBe(clear);
  const small = await targets.evaluateAll((all) =>
    all
      .map((e) => ({
        name: e.textContent || e.getAttribute("name"),
        box: e.getBoundingClientRect(),
      }))
      .filter(({ box }) => box.height < 24 || box.width < 24)
      .map(({ name, box }) => `${name}: ${box.width} x ${box.height}`),
  );
  expect(small).toEqual([]);
  expect(await overflow(page)).toBe(0);
});

/** Opens the completion list and measures its lines and a file's row beside the code. */
async function lists(page: Page) {
  await servePage(
    page,
    `${FULL}/lists.html`,
    [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>lists</title>',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<link rel="stylesheet" href="/element/static.css">',
      '<script type="module" src="/element/define.js"></script></head><body><main>',
      '<paidia-playground id="p" language="checker" base="/" start="focus" notes>',
      '<pre><code>TODO</code></pre><template data-file="lib.txt">one</template>',
      "</paidia-playground></main></body></html>",
    ].join("\n"),
  );
  await openPage(page, `${FULL}/lists.html`);
  const el = page.locator("#p");
  await el.locator(".cm-line", { hasText: "TODO" }).click();
  await expect(el.locator(".cm-lintRange").first()).toBeVisible({ timeout: 15000 });
  const file = await el.locator(".pg-note-file summary").boundingBox();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("pri");
  const list = el.locator(".cm-tooltip-autocomplete > ul");
  await expect(list).toBeVisible();
  return {
    file: file?.height ?? 0,
    lines: await list
      .locator("li")
      .evaluateAll((all) => Math.min(...all.map((li) => li.getBoundingClientRect().height))),
    most: await list.evaluate((ul) => Number.parseFloat(getComputedStyle(ul).maxHeight)),
  };
}

test("a line of the completion list and the row of a file are 24 px high, and the list is no higher than the window has room for (D227)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 400 });
  const { file, lines, most } = await lists(page);
  expect(file).toBeGreaterThanOrEqual(24);
  expect(lines).toBeGreaterThanOrEqual(24);
  expect(most).toBeLessThanOrEqual(160);
});

/** English, Dutch, whose row is the widest of all, and Russian, whose Stop is: a Stop never gives way. */
for (const lang of ["en", "nl", "ru"])
  test(`the code stays in its place at every width in ${lang}, with Stop, after a Reset and with an exercise (D106, D172)`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const words = JSON.parse(
      readFileSync(join(import.meta.dirname, "..", "locales", `${lang}.json`), "utf8"),
    ) as Record<string, string>;
    const WIDTHS = [240, 280, 320, 390, 480];
    const EXERCISE =
      "<template data-hint>a</template><template data-hint>b</template><template data-solution>c</template><template data-tests>hang</template>";
    const shown = [
      ...WIDTHS.map((w) => [`plain-${w}`, w, ""] as const),
      ...WIDTHS.map((w) => [`exercise-${w}`, w, EXERCISE] as const),
      // A control of the page's own is never squeezed: that toolbar may wrap.
      ["own", 240, '<button slot="toolbar">Show the answer</button>'] as const,
    ];
    await page.setViewportSize({ width: 2000, height: 1000 });
    const css = [
      "main { display: grid; grid-template-columns: repeat(5, max-content); gap: 20px }",
      ...WIDTHS.map((w) => `.w${w} { inline-size: ${w}px }`),
    ];
    await serveFile(page, `${FULL}/widths.css`, "text/css", css.join("\n"));
    const url = `${FULL}/widths-${lang}.html`;
    await servePage(
      page,
      url,
      `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>widths</title>
<link rel="stylesheet" href="/element/static.css"><link rel="stylesheet" href="/widths.css">
<script type="module" src="/element/define.js"></script></head><body><main>${shown
        .map(
          ([id, w, inner]) =>
            `<paidia-playground id="${id}" class="w${w}" language="echo" base="/"><pre><code>hang</code></pre>${inner}</paidia-playground>`,
        )
        .join("")}</main></body></html>`,
    );
    // Where the code is in its playground, at each frame from the first one: each place once.
    await page.addInitScript(() => {
      const tops: Record<string, number[]> = {};
      Object.assign(window, { tops });
      const look = () => {
        for (const el of document.querySelectorAll("paidia-playground")) {
          const code = el.shadowRoot?.querySelector(".pg-editor") ?? el.querySelector("pre");
          if (!code) continue;
          const top = Math.round(code.getBoundingClientRect().top - el.getBoundingClientRect().top);
          const seen = tops[el.id] ?? [];
          tops[el.id] = seen;
          if (!seen.includes(top)) seen.push(top);
        }
        requestAnimationFrame(look);
      };
      look();
    });
    await openPage(page, url);
    /** Has every playground do it, and gives them a frame in which the page looked. */
    const all = (does: "run" | "stop" | "reset") =>
      page.evaluate(async (name) => {
        for (const el of document.querySelectorAll("paidia-playground")) {
          const pg = el as unknown as Record<typeof name, () => unknown> & { value: string };
          if (name === "reset") pg.value = "changed";
          void Promise.resolve(pg[name]()).catch(() => {});
        }
      }, does);
    const looked = () =>
      page.evaluate(async () => {
        for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
      });
    const buttons = (name: string) => page.getByRole("button", { name, exact: true });
    await expect(page.locator(".pg-hints-bar button")).toHaveCount(2 * WIDTHS.length);
    await expect(page.locator(".pg-run .pg-size")).toHaveCount(shown.length);
    // The size of the download is there at every width, whole and in the button (WCAG 1.4.10).
    const sizes = await page.evaluate(() =>
      [...document.querySelectorAll("paidia-playground")].flatMap((el) => {
        const [run, size] = [".pg-run", ".pg-size"].map((part) =>
          el.shadowRoot?.querySelector(part)?.getBoundingClientRect(),
        ) as [DOMRect, DOMRect];
        const whole =
          size.width > 0 &&
          size.left >= run.left &&
          size.right <= run.right &&
          size.top >= run.top &&
          size.bottom <= run.bottom + 1;
        return whole ? [] : [`${el.id}: ${JSON.stringify([run, size])}`];
      }),
    );
    expect(sizes).toEqual([]);
    await looked();
    await all("run");
    await expect(buttons(words["stop"] as string)).toHaveCount(shown.length);
    await looked();
    // Every word fits its row or is cut in it, and a button that is cut keeps its whole name.
    const outside = await page.evaluate(() =>
      [...document.querySelectorAll("paidia-playground")].flatMap((el) =>
        [...(el.shadowRoot?.querySelectorAll(".pg-one-row") ?? [])]
          .filter((bar) => bar.scrollWidth > bar.clientWidth || bar.clientHeight !== 44)
          .map((bar) => `${el.id}: ${bar.className}`),
      ),
    );
    expect(outside).toEqual([]);
    await all("stop");
    await expect(buttons(words["stop"] as string)).toHaveCount(0);
    await looked();
    await all("reset");
    await expect(buttons(words["undoReset"] as string)).toHaveCount(shown.length);
    await looked();
    const tops = await page.evaluate(
      () => (window as unknown as { tops: Record<string, number[]> }).tops,
    );
    const { own, ...held } = tops;
    expect(held).toEqual(
      Object.fromEntries(shown.filter(([id]) => id !== "own").map(([id]) => [id, [46]])),
    );
    expect(Math.max(...(own ?? []))).toBeGreaterThan(46);
  });

test.describe("with a coarse pointer", () => {
  test.use({ hasTouch: true });
  test("the second of two quick taps on Reset does nothing (D171)", {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    test.skip(browserName === "firefox", "Playwright's Firefox does not emulate touch");
    await openPage(page, `${FULL}/narrow.html`);
    const echo = page.locator("#echo");
    const reset = echo.locator(".pg-reset");
    await echo.locator(".cm-content").click();
    await page.keyboard.type("mine ");
    const at = (await reset.boundingBox()) as NonNullable<
      Awaited<ReturnType<typeof reset.boundingBox>>
    >;
    const tap = () => page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
    await tap();
    await tap();
    await expect(reset).toHaveAccessibleName("Undo reset");
    await expect(echo.locator(".cm-content")).not.toContainText("mine");
    await page.waitForTimeout(600);
    await tap();
    await expect(echo.locator(".cm-content")).toContainText("mine");
  });
  test("a line of the completion list and the row of a file are 44 px high under a finger", {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    test.skip(browserName === "firefox", "Playwright's Firefox does not emulate touch");
    const { file, lines } = await lists(page);
    expect(file).toBeGreaterThanOrEqual(44);
    expect(lines).toBeGreaterThanOrEqual(44);
  });
  test("controls are 44 px tall and code is 16 px", { tag: "@cross-browser" }, async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "firefox", "Playwright's Firefox does not emulate touch");
    test.skip(!hasPackage("lambda-template"), NO_LAMBDA);
    await openPage(page, `${FULL}/narrow.html`);
    await expect(page.locator("#echo .pg-run")).toBeVisible();
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
    for (const control of await page.locator("button").all())
      expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    const size = await page
      .locator("#echo .cm-content")
      .evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  });
});

/**
 * A page's reset sets `pre { white-space: pre; overflow: visible }` outside any layer,
 * which beats the default look's layer (D76). The static code (the copy a build writes
 * beside the element, and the Solid wrapper's before the editor loads) still scrolls inside its own box (`@paidia/core/static.css`).
 */
test.describe("on a page with a reset", () => {
  for (const scripts of [true, false]) {
    test.describe(scripts ? "with scripts" : "without scripts", () => {
      test.use({ javaScriptEnabled: scripts });

      test("the element's static code does not push the page sideways", {
        tag: "@cross-browser",
      }, async ({ page }) => {
        await openPage(page, `${FULL}/reset.html`);
        const code = page.locator("paidia-playground pre.pg-static");
        if (scripts) await expect(page.locator("#echo .pg-run")).toBeVisible();
        else {
          await expect(code).toBeVisible();
          // The reset is in force; the code scrolls in its own box.
          expect(
            await code.evaluate((e) => getComputedStyle(e.firstElementChild ?? e).whiteSpace),
          ).toBe("pre");
          expect(await code.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
        }
        expect(await overflow(page)).toBe(0);
      });

      test("the Solid wrapper's static code does not push the page sideways", {
        tag: "@cross-browser",
      }, async ({ page }) => {
        test.skip(!process.env["E2E_CONSUMER"], "no consuming site (E2E_CONSUMER)");
        await openPage(page, `${SITE}/reset/`);
        if (scripts) await expect(page.locator(".pg-run")).toBeVisible();
        else await expect(page.locator("paidia-playground pre")).toBeVisible();
        expect(await overflow(page)).toBe(0);
        if (scripts) {
          await page.locator(".cm-content").click();
          expect(await overflow(page)).toBe(0);
        }
      });
    });
  }
});
