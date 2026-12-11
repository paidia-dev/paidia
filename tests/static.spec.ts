/**
 * The static view (docs/plan.md D80): a page's own `<pre><code>` is readable
 * with scripts off, drawn in the playground's final box by static.css, and
 * moves nothing when the toolbar and the editor mount. `upgrade()` and
 * `data-upgrade` wrap plain blocks and take only what the allowlist (D80) allows from them.
 */
import { type Browser, expect, type Page, test } from "@playwright/test";
import { FULL } from "./sites.ts";

const AFTER = ["after-wrap", "after-attached", "after-classed", "after-bare", "after-trail"];

test.describe("with scripts off", () => {
  test.use({ javaScriptEnabled: false });

  test("the code of each form is on the page, in a frame with the toolbar's place", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await page.goto(`${FULL}/static.html`);
    for (const [selector, text] of [
      ["#wrap pre", 'echo "static one"'],
      ["#attached-pre", 'echo "static two"'],
      ["#classed pre", 'echo "static three"'],
      ["#bare pre", 'echo "static four"'],
    ] as const) {
      await expect(page.locator(selector)).toBeVisible();
      await expect(page.locator(selector)).toContainText(text);
    }
    // The text is in the page's own markup, for a crawler that runs nothing.
    const html = await page.content();
    expect(html).toContain('echo "static one"');
    // The frame reserves the toolbar above the code; a bare one has none.
    const box = async (selector: string) =>
      (await page.locator(selector).boundingBox())?.height ?? 0;
    expect((await box("#wrap")) - (await box("#wrap pre"))).toBeGreaterThanOrEqual(40);
    expect((await box("#bare")) - (await box("#bare pre"))).toBeLessThan(2);
    // The element that attached to a block draws nothing of its own, and the block is shown.
    expect(await box("#attached")).toBe(0);
    expect(await box("#attached-pre")).toBeGreaterThan(70);
  });
});

/** Where each paragraph after a playground sits, in every frame from the first until the editors are there. */
async function watchPositions(page: Page, ids: string[] = AFTER): Promise<void> {
  await page.addInitScript((ids) => {
    const w = window as unknown as {
      tops: Record<string, number[]>;
      shift: number;
    };
    w.tops = {};
    w.shift = 0;
    const tick = () => {
      for (const id of ids) {
        const element = document.getElementById(id);
        if (!element) continue;
        const top = Math.round((element.getBoundingClientRect().top + scrollY) * 10) / 10;
        w.tops[id] ??= [];
        const seen = w.tops[id] as number[];
        if (seen[seen.length - 1] !== top) seen.push(top);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as {
          value: number;
          hadRecentInput: boolean;
        }[])
          if (!entry.hadRecentInput) w.shift += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    } catch {
      // Only Chromium reports layout shifts.
    }
  }, ids);
}

test("nothing moves from the static view to the live editor", { tag: "@cross-browser" }, async ({
  page,
  browserName,
}) => {
  await watchPositions(page);
  await page.goto(`${FULL}/static.html`);
  for (const id of ["wrap", "attached", "classed", "bare", "trail"])
    await expect(page.locator(`#${id} .cm-editor`)).toBeVisible();
  await page.waitForTimeout(500);
  const seen = await page.evaluate(
    () => (window as unknown as { tops: Record<string, number[]> }).tops,
  );
  // One position each: every frame, before and after the mount, had the paragraph in the same place.
  for (const id of AFTER) expect(seen[id], `${id}: ${JSON.stringify(seen[id])}`).toHaveLength(1);
  if (browserName === "chromium") {
    const shift = await page.evaluate(() => (window as unknown as { shift: number }).shift);
    // Vertical: none (above). The score allows the code text itself to start a few pixels right of its static place, where the line-number gutter is.
    expect(shift).toBeLessThan(0.001);
  }
  // The page's blocks are untouched: the light DOM of the wrap form still holds its text.
  await expect(page.locator("#wrap > pre > code")).toHaveText(/static one/);
  expect(await page.locator("#attached-pre").count()).toBe(1);
});

test("the live editor shows each form's code, and a class names the language", async ({ page }) => {
  await page.goto(`${FULL}/static.html`);
  await expect(page.locator("#wrap .cm-content")).toContainText('echo "static one"');
  // The newline a generator ends a block with is not a line of the program.
  expect(
    await page.evaluate(
      () => (document.getElementById("wrap") as never as { value: string }).value,
    ),
  ).toBe('echo "static one"\nShout');
  // Code that ends with a line feed keeps its last, empty line: the element reads it exactly.
  await expect(page.locator("#trail .cm-line")).toHaveCount(2);
  expect(
    await page.evaluate(
      () => (document.getElementById("trail") as never as { value: string }).value,
    ),
  ).toBe('echo "trail"\n');
  await expect(page.locator("#attached .cm-content")).toContainText('echo "static two"');
  await expect(page.locator("#classed .cm-content")).toContainText('echo "static three"');
  await expect(page.locator("#classed .pg-language")).toHaveText("Echo");
  // The attached block is replaced by the element, never edited.
  await expect(page.locator("#attached-pre")).toBeHidden();
  expect(await page.locator("#attached-pre").textContent()).toContain('echo "static two"');
});

test("an element never changes the page's nodes", async ({ page }) => {
  await page.goto(`${FULL}/static.html`);
  await expect(page.locator("#wrap .cm-editor")).toBeVisible();
  const before = await page.evaluate(() => document.getElementById("wrap")?.innerHTML);
  await page.locator("#wrap .cm-content").click();
  await page.keyboard.type(" typed");
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.getElementById("wrap")?.innerHTML)).toBe(before);
  expect(await page.evaluate(() => document.getElementById("attached")?.childNodes.length)).toBe(0);
});

test("data-upgrade wraps a block and takes only what the allowlist names", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (request) => requested.push(request.url()));
  await page.goto(`${FULL}/upgrade.html`);
  const first = page.locator("paidia-playground", { has: page.locator("#plain") });
  await expect(first.locator(".cm-editor")).toBeVisible();
  await expect(first.locator(".cm-content")).toContainText('echo "upgraded"');

  const attributes = await page.evaluate(() =>
    Object.fromEntries(
      [...(document.querySelector("paidia-playground") as HTMLElement).attributes].map((a) => [
        a.name,
        a.value,
      ]),
    ),
  );
  expect(attributes).toEqual({
    language: "echo",
    id: "up-one",
    "depends-on": "up-zero other",
    // The line marks and the plain text stay; a regular expression goes (D80).
    markers: '{1} "echo" ins={2}',
    argv: "--fast",
    title: "A title",
    label: "Plain pre",
    tabs: "none",
  });

  // The page's nodes moved into the element and are the same nodes.
  expect(
    await page.evaluate(() => document.getElementById("plain-pre")?.parentElement?.localName),
  ).toBe("paidia-playground");
  expect(await page.locator("#plain").getAttribute("data-pg-src")).toBe("/evil.js");

  // Nothing was fetched from a `data-pg-src`, and no remote was named.
  expect(requested.filter((url) => /evil/.test(url))).toEqual([]);

  // A language the index lacks, and a block with no language class, stay plain.
  for (const id of ["unknown", "no-class"])
    expect(
      await page.evaluate((id) => document.getElementById(id)?.parentElement?.localName, id),
    ).toBe("main");

  // An id that is taken or built in (`location`) is dropped: the page's `window` stays whole.
  const taken = page.locator("paidia-playground", { has: page.locator("#taken") });
  expect(await taken.getAttribute("id")).toBeNull();
  expect(await page.evaluate(() => typeof window.location.href)).toBe("string");
});

test("data-upgrade is read only from the one script in <head>", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`${FULL}/upgrade-body.html`);
  await expect.poll(() => errors.join("\n")).toMatch(/data-upgrade is read from exactly one/);
  await page.waitForTimeout(300);
  expect(await page.locator("paidia-playground").count()).toBe(0);
  expect(await page.evaluate(() => customElements.get("paidia-playground") !== undefined)).toBe(
    true,
  );
});

test("upgrade() reads a selector and options, skips what it did before, and is a promise", async ({
  page,
}) => {
  await page.goto(`${FULL}/host.html`);
  const result = await page.evaluate(async () => {
    document
      .querySelector("main")
      ?.insertAdjacentHTML(
        "beforeend",
        [
          '<pre id="a" data-pg-tabs="none"><code>echo "by option"</code></pre>',
          '<pre id="b"><code class="language-echo">echo "by class"</code></pre>',
          '<pre id="c"><code class="language-echo" data-pg-share="s" data-pg-load="eager">echo "unlisted"</code></pre>',
          '<div class="highlight-echo notranslate"><div class="highlight"><pre id="d"><span class="n">echo</span> "by wrapper"\n</pre></div></div>',
        ].join(""),
      );
    const { upgrade } = (await import(String("/element/index.js"))) as {
      upgrade: (selector?: string, options?: object) => Promise<HTMLElement[]>;
    };
    const first = await upgrade("pre > code", { language: "echo", base: "/" });
    const again = await upgrade("pre > code", { language: "echo", base: "/" });
    // A generator's block: no `<code>`, the language on a wrapper two levels up (Sphinx).
    const wrapped = await upgrade("div[class*='highlight-'] > .highlight > pre", { base: "/" });
    return {
      made: first.length,
      again: again.length,
      wrapped: wrapped.map((e) => [e.getAttribute("language"), e.querySelector("pre")?.id]),
      attributes: first.map((e) => e.getAttributeNames().sort()),
    };
  });
  expect(result.made).toBe(3);
  expect(result.again).toBe(0);
  expect(result.wrapped).toEqual([["echo", "d"]]);
  expect(result.attributes[0]).toEqual(["language", "tabs"]);
  expect(result.attributes[2]).toEqual(["language"]);
  await expect(page.locator("paidia-playground").first().locator(".cm-editor")).toBeVisible();
});

test("an output a build wrote stays visible when the element mounts, and nothing moves (D86)", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  await watchPositions(page, ["after-built", "after-filled"]);
  await page.goto(`${FULL}/static-outputs.html`);
  const element = page.locator("#built");
  // With scripts still to load, the copy is on the page after the code, marks included.
  await expect(element.locator("mark.pg-line-mark")).toContainText('echo "two"');
  await expect(element.locator(".cm-editor")).toBeVisible();
  await page.waitForTimeout(500);
  // Mounted: the pane shows the output, through the slot or as the model's own items.
  await expect(element.locator(".pg-output")).toContainText("static ahead");
  await expect(element.locator(".pg-output").getByText("static ahead")).toBeVisible();
  // The page's copy is still in the light DOM, untouched.
  expect(await element.locator(":scope > .pg-static-output").count()).toBe(1);
  const seen = await page.evaluate(
    () => (window as unknown as { tops: Record<string, number[]> }).tops,
  );
  expect(seen["after-built"], JSON.stringify(seen["after-built"])).toHaveLength(1);
  // The output `paidia precompute` fills has the same copy, so its box is the mounted one.
  await expect(page.locator("#filled .pg-output")).toContainText("filled ahead");
  expect(seen["after-filled"], JSON.stringify(seen["after-filled"])).toHaveLength(1);
  if (browserName === "chromium") {
    const shift = await page.evaluate(() => (window as unknown as { shift: number }).shift);
    expect(shift).toBeLessThan(0.001);
  }
  // A run replaces it.
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText('echo "ahead"');
});

test("a page under idiomorph keeps the reader's edits, takes the site's new text, and is observed (D128)", async ({
  page,
}) => {
  await page.goto(`${FULL}/morph.html`);
  const first = page.locator("#m1");
  await expect(first.locator(".cm-editor")).toBeVisible();
  const morph = (html: string) =>
    page.evaluate((html) => (window as unknown as { morph(html: string): void }).morph(html), html);
  const block = (id: string, code: string) =>
    `<paidia-playground id="${id}" language="echo" base="/" tabs="none"><pre><code>${code}</code></pre></paidia-playground>`;
  const value = (selector: string) =>
    page.evaluate(
      (selector) => (document.querySelector(selector) as unknown as { value: string }).value,
      selector,
    );
  await page.evaluate(() => {
    (document.getElementById("m1") as unknown as { same: boolean }).same = true;
  });

  // The reader edits; the server sends the same HTML again: the element, its text and its focus stay.
  await first.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" typed");
  await morph(block("m1", 'echo "one"'));
  await expect(first.locator(".cm-content")).toBeFocused();
  expect(await value("#m1")).toBe('echo "one" typed');
  expect(
    await page.evaluate(() => (document.getElementById("m1") as never as { same: boolean }).same),
  ).toBe(true);

  // Another program replaces the text: the page's new text is the element's.
  await morph(block("m1", 'echo "two"'));
  await expect.poll(() => value("#m1")).toBe('echo "two"');
  await expect(first.locator(".cm-content")).toContainText('echo "two"');

  // A new element, and a clone of the edited one, start from the page's text.
  await first.locator(".cm-content").click();
  await page.keyboard.type(" again");
  await morph(`${block("m1", 'echo "two"')}${block("m2", 'echo "new"')}`);
  await page.evaluate(() => {
    const clone = (document.getElementById("m1") as HTMLElement).cloneNode(true) as HTMLElement;
    clone.id = "m3";
    document.getElementById("app")?.append(clone);
  });
  await expect(page.locator("#m2 .cm-content")).toContainText('echo "new"');
  await expect(page.locator("#m3 .cm-content")).toContainText('echo "two"');
  await expect(page.locator("#m3 .cm-content")).not.toContainText("again");
  expect(await value("#m1")).toContain("again");

  // A plain block the morph brings is upgraded by the observer; the clone, not in the HTML, is gone.
  await morph(
    `${block("m1", 'echo "two"')}${block("m2", 'echo "new"')}<pre id="late"><code class="language-echo">echo "late"</code></pre>`,
  );
  const late = page.locator("paidia-playground", { has: page.locator("#late") });
  await expect(late.locator(".cm-content")).toContainText('echo "late"');
  expect(await page.locator("paidia-playground").count()).toBe(3);
});

/** The height of each playground of `static-height.html` at a viewport width, with scripts off and once mounted. */
async function heights(browser: Browser, width: number, path = "static-height.html") {
  const read = (page: Page) =>
    page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll("paidia-playground")].map((e) => [
          e.id,
          e.getBoundingClientRect().height,
        ]),
      ),
    );
  const viewport = { width, height: 800 };
  const off = await browser.newContext({ javaScriptEnabled: false, viewport });
  const before = await (async () => {
    const page = await off.newPage();
    await page.goto(`${FULL}/${path}`);
    return read(page);
  })();
  await off.close();
  const on = await browser.newContext({ viewport });
  const page = await on.newPage();
  await page.goto(`${FULL}/${path}`);
  await expect(page.locator("paidia-playground .pg-run").first()).toBeVisible();
  for (const output of await page.locator("paidia-playground:has(> .pg-static-output)").all())
    await expect(output.locator(".pg-output")).toBeVisible();
  await page.waitForTimeout(500);
  const after = await read(page);
  await on.close();
  return { before, after };
}

test.describe("a playground is as tall with scripts off as once mounted (D80)", () => {
  const same = (before: Record<string, number>, after: Record<string, number>, ids: string[]) => {
    for (const id of ids)
      expect(
        Math.abs((before[id] as number) - (after[id] as number)),
        `${id}: ${before[id]} then ${after[id]}`,
      ).toBeLessThanOrEqual(1);
  };

  test("code wider than the box, an item that is a line feed, two outputs", {
    tag: "@cross-browser",
  }, async ({ browser }) => {
    const { before, after } = await heights(browser, 800);
    same(before, after, ["long", "long-plain", "feed", "two", "bar"]);
  });

  test("a precomputed output under the site's own interface tokens", {
    tag: "@cross-browser",
  }, async ({ browser }) => {
    const { before, after } = await heights(browser, 800, "static-tokens.html");
    same(before, after, ["tok", "tok13", "tok12", "tok20"]);
  });

  test("the toolbar in a narrow column", { tag: "@cross-browser" }, async ({ browser }) => {
    for (const width of [300, 240]) {
      const { before, after } = await heights(browser, width);
      same(before, after, ["long", "long-plain", "bar"]);
    }
  });
});
