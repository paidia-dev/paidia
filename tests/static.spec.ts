/**
 * The static view (docs/plan.md D80): a page's own `<pre><code>` is readable
 * with scripts off, drawn in the playground's final box by static.css, and
 * moves nothing when the toolbar and the editor mount. `upgrade()` and
 * `data-upgrade` wrap plain blocks and take only what the allowlist (D80) allows from them.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { hex } from "../packages/core/contrast.ts";
import { TOKENS } from "../packages/core/tokens.ts";
import { Fences } from "../packages/markdown/fences.ts";
import { customValues, resolveAll } from "../packages/themes/theme.ts";
import { FULL, openPage, serveFile, servePage } from "./sites.ts";

// Tall enough for every playground of static.html to be seen, so each asks for its editor.
test.use({ viewport: { width: 1280, height: 1400 } });

const rgb = (value: string) => `rgb(${hex(value).join(", ")})`;

/** The playgrounds of static.html. */
const FORMS = ["wrap", "classed", "bare", "trail", "long"];
const AFTER = FORMS.map((id) => `after-${id}`);

test.describe("with scripts off", () => {
  test.use({ javaScriptEnabled: false });

  test("the code of each form is on the page, under a bar with the language's name (D230)", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await openPage(page, `${FULL}/static.html`);
    for (const [selector, text] of [
      ["#wrap pre", 'echo "static one"'],
      ["#classed pre", 'echo "static three"'],
      ["#bare pre", 'echo "static four"'],
    ] as const) {
      await expect(page.locator(selector)).toBeVisible();
      await expect(page.locator(selector)).toContainText(text);
    }
    // The text is in the page's own markup, for a crawler that runs nothing.
    const html = await page.content();
    expect(html).toContain('echo "static one"');
    // Nothing keeps a place for what a script would draw; a bare one has no bar.
    expect(await parts(page, "#wrap")).toEqual({ bar: '"echo"', below: 0, folded: false });
    expect(await parts(page, "#bare")).toEqual({ bar: "none", below: 0, folded: false });
    // The code's tokens have their colours, with no preset too (one under a preset: below).
    const keyword = TOKENS.find((t) => t.name === "token-keyword")?.light as string;
    await expect(page.locator("#classed .pg-t-keyword")).toHaveCSS("color", rgb(keyword));
    // The page's other code keeps the colour the site gives it, in an earlier layer too.
    await expect(page.locator("#site-pre .pg-t-keyword")).toHaveCSS("color", "rgb(9, 9, 9)");
  });

  test("a build's playground says its language's name, holds its prelude folded, and shows its output whole (D230)", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await openPage(page, `${FULL}/static-off.html`);
    expect(await parts(page, "#off")).toEqual({ bar: '"Echo"', below: 0, folded: true });
    const prelude = page.locator("#off details");
    await expect(prelude.locator("summary")).toHaveText("Before it");
    await expect(prelude.locator("pre")).toBeHidden();
    await prelude.locator("summary").click();
    await expect(prelude.locator("pre")).toHaveText('echo "given"\n');
    const output = page.locator("#off > .pg-static-output");
    await expect(output).toBeVisible();
    expect(await output.evaluate((e) => getComputedStyle(e, "::before").content)).toBe("none");
    // The code starts at the pad: no line numbers come.
    const left = (selector: string) =>
      page.locator(selector).evaluate((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        return range.getClientRects()[0]?.left;
      });
    expect(await left("#off > pre .pg-t-keyword")).toBe(await left("#off > details .pg-t-keyword"));
    expect((await parts(page, "#off-titled")).bar).toBe('"Area of a circle · Echo"');
    // With `chrome="none"`, the editor alone, which has the prelude.
    expect(await parts(page, "#off-bare")).toEqual({ bar: "none", below: 0, folded: true });
    // No button that does nothing, whatever the site says of its own.
    await expect(page.locator("#off-run > .pg-static-run")).toBeHidden();
    await expect(page.locator("#off-bare > div")).toHaveCount(0);
    await expect(page.locator("#off-hand > div")).toBeHidden();
  });

  test("what a script would draw has no place: another output is read for one that was not computed, and a picture's words (D86)", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await openPage(page, `${FULL}/static-places.html`);
    const seen = (id: string) => page.locator(`#${id} > .pg-static-output:visible`);
    await expect(seen("second")).toHaveText("three\nlines\nhere");
    await expect(seen("uncomputed")).toHaveText("three\nlines\nhere");
    await expect(seen("nowhere")).toHaveText("shown nowhere");
    await expect(seen("pictures")).toHaveText("a drawinga drawing");
    await expect(page.locator("#pictures svg:visible")).toHaveCount(0);
  });
});

test('with `chrome="none"` a playground is the editor alone, whatever output the page holds (D230)', {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/static-off.html`);
  await expect(page.locator("#off .pg-output")).toBeVisible();
  for (const id of ["off-bare", "off-hand"]) {
    await expect(page.locator(`#${id} .cm-editor`)).toBeVisible();
    for (const part of [".pg-output", ".pg-tabs", ".pg-toolbar", ".pg-static-output"])
      await expect(page.locator(`#${id} ${part}`).first()).toBeHidden();
  }
});

test("a playground's `title` is a caption in the bar, before its script and after (D230)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.route("**/element/define.js", (route) => route.abort());
  await openPage(page, `${FULL}/static-off.html`);
  const host = page.locator("#off-titled");
  const bar = (id: string) =>
    page.locator(id).evaluate((e) => getComputedStyle(e, "::before").content);
  expect(await bar("#off-titled")).toBe('"Area of a circle"');
  expect(await bar("#off")).toBe('"Echo"');
  // The prelude is the editor's to fold: its copy is for a reader without scripts.
  await expect(page.locator("#off > details")).toBeHidden();
  await page.unroute("**/element/define.js");
  await openPage(page, `${FULL}/static-off.html`);
  const caption = host.locator("[part~=title]");
  await expect(caption).toHaveText("Area of a circle");
  await expect(host.locator("[part~=language]")).toHaveText("Area of a circle Echo");
  // Said once: no tooltip over the whole playground.
  await expect(host.locator("[part~=root]")).toHaveAttribute("title", "");
  // The name gives way to the caption, whose end is cut last.
  const shown = () =>
    host.locator("[part~=language]").evaluate((box) => {
      const { bottom } = box.getBoundingClientRect();
      return [...box.children].map((e) => e.getBoundingClientRect().top < bottom - 1);
    });
  expect(await shown()).toEqual([true, true]);
  await page.setViewportSize({ width: 320, height: 640 });
  await host.evaluate((e) => e.setAttribute("title", "The area of a circle of any radius"));
  await expect.poll(shown).toEqual([true, false]);
  await host.evaluate((e) => e.setAttribute("title", "B"));
  await expect(caption).toHaveText("B");
  await host.evaluate((e) => e.removeAttribute("title"));
  await expect(host.locator("[part~=language]")).toHaveText("Echo");
});

/**
 * What stands around the code of a playground with scripts off: the words of its bar, how much is empty
 * below what it shows, and whether a folded prelude is there.
 */
const parts = (page: Page, selector: string) =>
  page.locator(selector).evaluate((host) => {
    const { bottom } = host.getBoundingClientRect();
    const shown = [...host.children].filter((e) => e.getBoundingClientRect().height > 0);
    const last = Math.max(...shown.map((e) => e.getBoundingClientRect().bottom));
    return {
      // Some browsers join the pieces of a `content`, some do not.
      bar: getComputedStyle(host, "::before").content.replaceAll('" "', ""),
      below: Math.max(0, Math.round(bottom - last - 1)),
      folded: shown.some((e) => e.localName === "details"),
    };
  });

test("notes a build answered show as boxes, their text drawn, the code's text unchanged (D96)", {
  tag: "@cross-browser",
}, async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await openPage(page, `${FULL}/static-notes.html`);
  const box = page.locator("#noted .pg-note-hover");
  await expect(box).toBeVisible();
  // The answer is text in an attribute, drawn by the sheet: no element of its markup is made.
  expect(await box.getAttribute("data-text")).toBe('<b id="injected">bold</b>');
  expect(await page.locator("#injected").count()).toBe(0);
  expect(await box.evaluate((e) => getComputedStyle(e, "::after").content)).toContain("<b id=");
  // The code's text is the code: the boxes are empty, the directive lines gone.
  await expect(page.locator("#noted pre code")).toHaveText("echo one\necho hidden\necho two\n");
  // A hidden span's line is in the text and not shown.
  await expect(page.locator("#noted .pg-line-cut")).toHaveText("echo hidden\n");
  await expect(page.locator("#noted .pg-line-cut")).toBeHidden();
  // The file beside the code and the text after it are templates, not shown.
  await expect(page.locator('#noted template[data-file="lib.echo"]')).toHaveCount(1);
  await expect(page.locator("#noted template[data-after]")).toHaveCount(1);
  await context.close();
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
  // The playgrounds mount before their package says which outputs it has.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/manifest.json", async (route) => {
    await held;
    await route.continue();
  });
  await openPage(page, `${FULL}/static.html`);
  await expect(page.locator("paidia-playground:state(mounted)")).toHaveCount(FORMS.length);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  release();
  for (const id of FORMS) await expect(page.locator(`#${id} .cm-editor`)).toBeVisible();
  await page.waitForTimeout(500);
  const seen = await page.evaluate(
    () => (window as unknown as { tops: Record<string, number[]> }).tops,
  );
  // One position each: every frame, before and after the mount, had the paragraph in the same place.
  await expect(page.locator('#classed [role="tabpanel"]')).toBeVisible();
  for (const id of AFTER) expect(seen[id], `${id}: ${JSON.stringify(seen[id])}`).toHaveLength(1);
  if (browserName === "chromium") {
    const shift = await page.evaluate(() => (window as unknown as { shift: number }).shift);
    // None: the code keeps its place too, beside that of the line numbers (D230).
    expect(shift).toBeLessThan(0.001);
  }
  // The page's blocks are untouched: the light DOM of the wrap form still holds its text.
  await expect(page.locator("#wrap > pre > code")).toHaveText(/static one/);
});

test("the live editor shows each form's code, and a class names the language", async ({ page }) => {
  await openPage(page, `${FULL}/static.html`);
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
  await expect(page.locator("#classed .cm-content")).toContainText('echo "static three"');
  await expect(page.locator("#classed .pg-language")).toHaveText("Echo");
});

test("an element never changes the page's nodes", async ({ page }) => {
  await openPage(page, `${FULL}/static.html`);
  await expect(page.locator("#wrap .cm-editor")).toBeVisible();
  const before = await page.evaluate(() => document.getElementById("wrap")?.innerHTML);
  await page.locator("#wrap .cm-content").click();
  await page.keyboard.type(" typed");
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.getElementById("wrap")?.innerHTML)).toBe(before);
});

test("data-upgrade wraps a block and takes only what the allowlist names", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (request) => requested.push(request.url()));
  await openPage(page, `${FULL}/upgrade.html`);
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
  await openPage(page, `${FULL}/upgrade-body.html`);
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
  await openPage(page, `${FULL}/host.html`);
  // A stranger's block joins no session of the site's (D98): `data-pg-session` is never read.
  const result = await page.evaluate(async () => {
    document
      .querySelector("main")
      ?.insertAdjacentHTML(
        "beforeend",
        [
          '<pre id="a" data-pg-tabs="none" data-pg-session="nb"><code>echo "by option"</code></pre>',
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

/**
 * What a golden of `tests/golden/content-sets/` prints (`packages/static/content-sets.test.ts`):
 * each name a notation takes with a value it keeps, the bare words, and every name it probed.
 */
function printed(file: string) {
  const lines = readFileSync(
    join(import.meta.dirname, "golden", "content-sets", file),
    "utf8",
  ).split("\n");
  const taken = new Map<string, string>();
  const words: string[] = [];
  const refused: string[] = [];
  let name = "";
  for (const line of lines) {
    if (/^[a-z][\w-]*$/.test(line)) name = line;
    else if (/^(\(|not taken)/.test(line)) name = line;
    if (name.startsWith("not taken"))
      refused.push(
        ...line
          .replace(/^not taken as a value:/, "")
          .trim()
          .split(/\s+/),
      );
    else if (name === "(a bare word)" && line.startsWith("  "))
      words.push(line.trim().split(" ")[0] as string);
    else if (!taken.has(name) && /^[a-z]/.test(name) && line.startsWith("  ")) {
      const value = /(?:kept:|from:)\s*("(?:[^"\\]|\\.)*")(?!×)/.exec(line)?.[1];
      if (value !== undefined) taken.set(name, JSON.parse(value) as string);
    }
  }
  return { taken, words, all: [...taken.keys(), ...refused].filter(Boolean) };
}

test("a hostile fence and a hostile <pre> give the element only the names the printed sets name (D139)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const sorted = (names: Iterable<string>) => [...new Set(names)].sort();
  const quoted = (value: string) => `"${value.replace(/[\\"]/g, "\\$&")}"`;
  const names = async () =>
    page.evaluate(() =>
      [...document.querySelectorAll("paidia-playground")].map((e) => e.getAttributeNames().sort()),
    );

  await test.step("a fence that names every attribute, as a value and as a word", async () => {
    const fence = printed("fence.txt");
    const dir = await mkdtemp(join(tmpdir(), "pg-hostile-fence-"));
    await mkdir(join(dir, "p"));
    await writeFile(
      join(dir, "index.json"),
      JSON.stringify({ packages: [{ id: "echo", aliases: [], path: "p/" }] }),
    );
    await writeFile(
      join(dir, "p", "manifest.json"),
      JSON.stringify({ grammar: { path: "g.json" } }),
    );
    await writeFile(
      join(dir, "p", "g.json"),
      JSON.stringify({ name: "echo", scopeName: "source.echo", patterns: [] }),
    );
    const meta = [
      "playground",
      ...fence.all.map((n) => `${n}=${quoted(fence.taken.get(n) ?? "/evil.js")}`),
      ...fence.all,
      '{1} "echo" /e+/',
    ].join(" ");
    const html = new Fences({ dir, base: "/" })
      .document()
      .convert({ lang: "echo", meta, value: 'echo "fence"' });
    await rm(dir, { recursive: true });
    await servePage(
      page,
      `${FULL}/hostile-fence.html`,
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>fence</title><link rel="stylesheet" href="/element/static.css"></head><body><main>${html}</main></body></html>`,
    );
    await openPage(page, `${FULL}/hostile-fence.html`);
    // Loaded: the element made its model (its `editor` may be `none`).
    await expect
      .poll(() =>
        page.evaluate(() =>
          Boolean(
            (document.querySelector("paidia-playground") as { playground?: unknown } | null)
              ?.playground,
          ),
        ),
      )
      .toBe(true);
    expect(await names()).toEqual([
      sorted([
        "language",
        "base",
        "markers",
        "data-pg-name",
        ...fence.taken.keys(),
        ...fence.words,
      ]),
    ]);
  });

  await test.step("a <pre> whose data-pg-* name every attribute, and an id that is window's", async () => {
    const block = printed("upgrade.txt");
    const data = block.all
      .map(
        (n) =>
          ` data-pg-${n}="${(block.taken.get(n) ?? "/evil.js").replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`,
      )
      .join("");
    await openPage(page, `${FULL}/host.html`);
    const made = await page.evaluate(async (data) => {
      const main = document.querySelector("main") as HTMLElement;
      main.insertAdjacentHTML(
        "beforeend",
        `<pre><code class="language-echo"${data}>echo "pre"</code></pre>` +
          '<pre><code class="language-echo" data-pg-id="location">echo "window"</code></pre>' +
          '<pre><code class="language-echo" data-pg-id="getElementById">echo "document"</code></pre>',
      );
      const { upgrade } = (await import(String("/element/index.js"))) as {
        upgrade: (selector?: string, options?: object) => Promise<HTMLElement[]>;
      };
      const elements = await upgrade(undefined, { base: "/" });
      return elements.map((e) => e.getAttributeNames().sort());
    }, data);
    expect(made).toEqual([sorted(["language", ...block.taken.keys()]), ["language"], ["language"]]);
    expect(await page.evaluate(() => typeof window.location.href)).toBe("string");
  });
});

/**
 * A test's name and its message begin equally far from the start of what shows them, whichever way the page
 * reads, and the message's second line keeps its two spaces.
 */
async function expectMessagePlaced(page: Page, dir: "ltr" | "rtl"): Promise<void> {
  const row = page.locator(`#tests-${dir} .pg-item-verdicts:visible li`).nth(1);
  const { apart, indent } = await row.evaluate((li, dir) => {
    const box = (text: Node, from: number, to: number) => {
      const range = document.createRange();
      range.setStart(text, from);
      range.setEnd(text, to);
      return range.getBoundingClientRect();
    };
    const [name, message] = [...li.querySelectorAll("bdi")].map((e) => e.firstChild) as [
      Text,
      Text,
    ];
    const [word, line] = [box(name, 0, 5), box(message, 0, 13)];
    const two = message.data.indexOf("2");
    return {
      apart: dir === "ltr" ? word.left - line.left : word.right - line.right,
      // In characters: WebKit rounds the box of one, so the width is that of thirteen.
      indent: (box(message, two, two + 1).left - line.left) / (line.width / 13),
    };
  }, dir);
  expect(Math.abs(apart), dir).toBeLessThan(1);
  expect(Math.abs(indent - 2), `${dir} ${indent}`).toBeLessThan(0.2);
}

test.describe("with scripts off, an output a build wrote", () => {
  test.use({ javaScriptEnabled: false });

  test("scrolls a wide table and breaks a long word, and cuts neither (D188)", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await openPage(page, `${FULL}/static-outputs.html`);
    const copy = page.locator("#filled > .pg-static-output");
    const inside = (selector: string) =>
      copy
        .locator(selector)
        .first()
        .evaluate((e) => {
          const { right } = (e.parentElement as Element).getBoundingClientRect();
          return [e.getBoundingClientRect().right <= right, e.scrollWidth > e.clientWidth];
        });
    expect(await inside(".pg-item-text")).toEqual([true, false]);
    expect(await inside(".pg-item-table")).toEqual([true, true]);
    await expect(copy.locator(".pg-item-table")).toHaveCSS("overflow-x", "auto");
  });

  test("places a failed test's message below its name, each line where it was written", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await openPage(page, `${FULL}/static-outputs.html`);
    for (const dir of ["ltr", "rtl"] as const) await expectMessagePlaced(page, dir);
  });
});

test("an output a build wrote stays visible when the element mounts, and nothing moves (D86)", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  const watched = ["after-built", "after-filled", "after-long", "after-grouped"];
  watched.push("after-tests-ltr", "after-tests-rtl");
  await watchPositions(page, watched);
  await openPage(page, `${FULL}/static-outputs.html`);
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
  // The output `paidia pages` fills has the same copy, so its box is the mounted one.
  await expect(page.locator("#filled .pg-output")).toContainText("filled ahead");
  expect(seen["after-filled"], JSON.stringify(seen["after-filled"])).toHaveLength(1);
  expect(seen["after-long"], JSON.stringify(seen["after-long"])).toHaveLength(1);
  for (const dir of ["ltr", "rtl"] as const) {
    const after = seen[`after-tests-${dir}`];
    expect(after, JSON.stringify(after)).toHaveLength(1);
    await expectMessagePlaced(page, dir);
  }
  // Of a group (D174) the copy is its sections, and so is the pane.
  const grouped = page.locator("#grouped");
  expect(await grouped.locator(":scope > .pg-static-output").count()).toBe(1);
  await expect(grouped.locator('[role="tabpanel"] .pg-section:visible')).toHaveText([
    "Verdictchecked ahead",
    "Outputran ahead",
  ]);
  expect(seen["after-grouped"], JSON.stringify(seen["after-grouped"])).toHaveLength(1);
  if (browserName === "chromium") {
    const shift = await page.evaluate(() => (window as unknown as { shift: number }).shift);
    expect(shift).toBeLessThan(0.001);
  }
  // A run replaces it.
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText('echo "ahead"');
});

test("what comes late has its place from the first paint: the output that the tabs name, a picture, the files, a site's heights, the input fields, an output on its own (D80, D86, D106)", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  const high = ["high", "high-empty", "high-group"];
  const ids = ["second", "uncomputed", "nowhere", "pictures", "filed", ...high, "fields"];
  const apart = ["apart", "apart-controls"];
  await page.setViewportSize({ width: 1000, height: 5000 });
  await watchPositions(
    page,
    [...ids, ...apart].map((id) => `after-${id}`),
  );
  await openPage(page, `${FULL}/static-places.html`);
  for (const id of ids) await expect(page.locator(`#${id} .cm-editor`)).toBeVisible();
  await expect(page.locator("#fields .pg-input")).toHaveCSS("height", "160px");
  await expect(page.locator("#apart .pg-output")).toHaveText("Press Run.");
  await expect(page.locator("#apart-controls .pg-pane-toolbar .pg-run")).toBeVisible();
  await expect(page.locator("#second .pg-output")).toContainText("three");
  await expect(page.locator("#uncomputed .pg-output")).toHaveText("");
  await expect(page.locator("#nowhere .pg-output")).toHaveCount(0);
  await expect(page.locator("#filed .pg-note-file")).toHaveCount(2);
  const pictures = page.locator("#pictures img:visible");
  await expect(pictures).toHaveCount(2);
  await expect(pictures.first()).toHaveCSS("height", "80px");
  await page.waitForTimeout(500);
  const seen = await page.evaluate(
    () => (window as unknown as { tops: Record<string, number[]> }).tops,
  );
  for (const [id, tops] of Object.entries(seen)) expect(tops, `${id}: ${tops}`).toHaveLength(1);
  if (browserName === "chromium")
    expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(
      0.001,
    );
  // Several outputs in one place hold a site's height together, while a run fills them one by one (D106).
  const group = page.locator("#high-group");
  await group.locator(".pg-run").click();
  await expect(group.locator(".pg-section:visible")).toHaveCount(3);
  await expect(group.locator(".pg-section").nth(1)).toContainText("hi");
  const tops = await page.evaluate(
    () => (window as unknown as { tops: Record<string, number[]> }).tops["after-high-group"],
  );
  expect(tops, `${tops}`).toHaveLength(1);
});

test("an output on its own has a place only where its empty pane will have one, and for a playground that is there (D106)", {
  tag: "@cross-browser",
}, async ({ page, browser }) => {
  const url = `${FULL}/static-apart.html`;
  /** The outputs that take a place, by their ids. */
  const placed = (on = page) =>
    on
      .locator("div:has(> paidia-output)")
      .evaluateAll((boxes) =>
        boxes.flatMap((box) => (box.clientHeight > 0 ? [box.firstElementChild?.id] : [])),
      );
  await page.route("**/element/define.js", (route) => route.abort());
  await openPage(page, url);
  expect(await placed()).toEqual(["apart", "apart-lost"]);
  await page.emulateMedia({ media: "print" });
  expect(await placed()).toEqual([]);
  await page.emulateMedia({ media: "screen" });
  const off = await browser.newContext({ javaScriptEnabled: false });
  const still = await off.newPage();
  await openPage(still, url);
  expect(await placed(still)).toEqual([]);
  await off.close();
  // With the script the element says that no playground has the id: its place goes.
  await page.unroute("**/element/define.js");
  await openPage(page, url);
  await expect(page.locator("#apart .pg-output")).toBeVisible();
  await expect.poll(() => placed()).not.toContain("apart-lost");
});

test("the page's copy of a graph stays until the graph is laid out (D86)", async ({ page }) => {
  let come = () => {};
  const waits = new Promise<void>((resolve) => {
    come = resolve;
  });
  let asked = 0;
  await page.route("**/chunks/dagre-*", async (route) => {
    asked++;
    await waits;
    await route.continue();
  });
  await openPage(page, `${FULL}/static-parts.html`);
  const copy = page.locator("#graphed > .pg-static-output");
  await expect.poll(() => asked).toBe(1);
  await expect(copy).toBeVisible();
  come();
  await expect(page.locator('#graphed [part~="item-graph"]')).toBeVisible();
  await expect(copy).toBeHidden();
});

test("the place kept while a package loads has the parts of what comes there, for a site's rules (D80)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  let come = () => {};
  const waits = new Promise<void>((resolve) => {
    come = resolve;
  });
  await page.route("**/manifest.json", async (route) => {
    await waits;
    await route.continue();
  });
  await openPage(page, `${FULL}/static-parts.html`);
  const ids = ["parts", "parts-one", "parts-empty"];
  const below = () =>
    page.evaluate(
      (ids) =>
        ids.map((id) => {
          const root = document.getElementById(id)?.shadowRoot;
          const height = (part: string) =>
            root?.querySelector(`[part~="${part}"]`)?.getBoundingClientRect().height;
          return { id, tabs: height("tabs"), output: height("output") };
        }),
      ids,
    );
  for (const id of ids)
    await expect(page.locator(`#${id} [part~="tabs"][aria-hidden]`)).toHaveCount(1);
  const kept = await below();
  come();
  for (const id of ids) {
    await expect(page.locator(`#${id} [part~="tabs"]:not([aria-hidden])`)).toHaveCount(1);
    await expect(page.locator(`#${id} .cm-editor`)).toBeVisible();
  }
  expect(await below()).toEqual(kept);
});

test("a page under idiomorph keeps the reader's edits, takes the site's new text, and is observed (D128)", async ({
  page,
}) => {
  await openPage(page, `${FULL}/morph.html`);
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

/** When a page is read: its script still to come; mounted, the code drawn by the view; with the editors. */
type Phase = "before" | "mounted" | "after";

/** The height of each playground of the page. */
const readHeights = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll("paidia-playground")].map((e) => [
        e.id,
        e.getBoundingClientRect().height,
      ]),
    ),
  );

/** How each word of the outputs of `static-items.html` looks and where it stands, in the copy or in the pane. */
const readItems = (page: Page, phase: Phase) =>
  page.locator("#kinds").evaluate((host, copy) => {
    const pane = copy
      ? host.querySelector(".pg-static-output")
      : host.shadowRoot?.querySelector(".pg-output");
    if (!pane) throw new Error("no output");
    const words =
      "plainly boldly redly dimly slanted complained mistaken doubtful Tests holding breaking because wanted gotten enduring rooted branched leafed headed celled coded mapped onward shortly avalued2 avalued3 lengthy bvalued2 bvalued3 titled stepped these filed.csv hummed spoken sung lastly";
    const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
    const found: Record<string, { fontSize: string; [place: string]: unknown }> = {};
    const from = host.getBoundingClientRect();
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      for (const word of words.split(" ")) {
        const at = node.nodeValue?.indexOf(word) ?? -1;
        const parent = node.parentElement;
        if (at < 0 || !parent || word in found || parent.closest("details:not([open])")) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + word.length);
        const box = range.getBoundingClientRect();
        const { color, fontSize, fontWeight, fontStyle } = getComputedStyle(parent);
        const row = parent.closest("li, tr");
        found[word] = {
          left: Math.round(box.left - from.left),
          top: Math.round(box.top - from.top),
          high: Math.round(box.height),
          ...{ color, fontSize, fontWeight, fontStyle },
          list: row && getComputedStyle(row).listStyleType,
        };
      }
    return { count: Object.keys(found).length, of: words.split(" ").length, found };
  }, phase === "before");

test("an item looks the same in the copy a build wrote and in the pane, and stands at the same place (D230)", {
  tag: "@cross-browser",
}, async ({ browser }) => {
  const seen = await phases(browser, 700, "static-items.html", readItems);
  expect(seen.before.count).toBe(seen.before.of);
  expect(seen.after).toEqual(seen.before);
  // Words of code and of the interface are 0.875 of the page's, wherever an item has them.
  const sizes = Object.values(seen.after.found).map(({ fontSize }) => fontSize);
  expect(new Set(sizes)).toEqual(new Set(["14px"]));
});

/** The height of each playground of `static-height.html` at a viewport width, in each phase. */
const heights = (browser: Browser, width: number, path = "static-height.html") =>
  phases(browser, width, path, readHeights);

/**
 * `read` of a page at a viewport width: with the element's script still to come; mounted with the editors' chunks held,
 * the code drawn by the view (`.pg-static`); and with the editors. The viewport is tall enough for
 * every playground to be seen, so each asks for its editor. With `hasTouch` the pointer is coarse
 * (but in Firefox, whose touch Playwright does not emulate).
 */
async function phases<R>(
  browser: Browser,
  width: number,
  path: string,
  read: (page: Page, phase: Phase) => Promise<R>,
  hasTouch = false,
): Promise<Record<Phase, R>> {
  const viewport = { width, height: 9000 };
  const off = await browser.newContext({ viewport, hasTouch });
  const before = await (async () => {
    const page = await off.newPage();
    await page.route("**/element/define.js", (route) => route.abort());
    await openPage(page, `${FULL}/${path}`);
    return read(page, "before");
  })();
  await off.close();
  const on = await browser.newContext({ viewport, hasTouch });
  const page = await on.newPage();
  // CodeMirror's chunk and the plain field's are held until the view's own drawing is measured.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked = false;
  await page.route(/\/chunks\/(editor|plain)-[\w-]{8}\.js$/, async (route) => {
    asked = true;
    await held;
    await route.continue();
  });
  await openPage(page, `${FULL}/${path}`);
  await expect(page.locator("paidia-playground .pg-run").first()).toBeVisible();
  for (const output of await page.locator("paidia-playground:has(> .pg-static-output)").all())
    await expect(output.locator(".pg-output")).toBeVisible();
  await expect.poll(() => asked).toBe(true);
  const drawn = page.locator("paidia-playground .pg-editor > .pg-static");
  await expect(drawn).toHaveCount(await page.locator("paidia-playground").count());
  const mounted = await read(page, "mounted");
  release();
  await expect(
    page.locator('paidia-playground:not([editor="none"]) .pg-editor > .pg-static'),
  ).toHaveCount(0);
  await page.waitForTimeout(500);
  const after = await read(page, "after");
  await on.close();
  return { before, mounted, after };
}

/**
 * The code of each playground of the page as it is drawn: the text and the ends of each line on the
 * screen, how far its box scrolls sideways, and whether the box is a tab stop. With the editor, also
 * how far each line number stands from the top of its line.
 */
const readCode = (page: Page, phase: Phase) =>
  page.evaluate(
    (phase) =>
      Object.fromEntries(
        [...document.querySelectorAll("paidia-playground")].map((e) => {
          const drawn = e.shadowRoot?.querySelector(".pg-editor");
          const box = {
            before: e.querySelector("pre") ?? e.previousElementSibling,
            mounted: drawn?.querySelector(".pg-static"),
            after: drawn?.shadowRoot?.querySelector(".cm-scroller, textarea"),
          }[phase] as Element;
          const code = box.querySelector(".cm-content") ?? box;
          const lines: { text: string; left: number; right: number }[] = [];
          let top = Number.NEGATIVE_INFINITY;
          const range = document.createRange();
          const walk = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
          for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text) {
            if (node.parentElement?.closest("button, .pg-prelude-reserve, .pg-sr, .pg-note"))
              continue;
            for (let i = 0; i < node.length; i++) {
              range.setStart(node, i);
              range.setEnd(node, i + 1);
              const rect = range.getClientRects()[0];
              if (!rect || node.data[i] === "\n") continue;
              if (Math.abs(rect.top - top) > 4) lines.push({ text: "", left: rect.left, right: 0 });
              top = rect.top;
              const line = lines.at(-1) as (typeof lines)[number];
              line.text += node.data[i];
              line.right = rect.right;
            }
          }
          const tops = (selector: string) =>
            [...box.querySelectorAll(selector)]
              .filter((e) => getComputedStyle(e).visibility !== "hidden" && e.textContent !== "")
              .map((e) => e.getBoundingClientRect().top);
          const starts = tops(".cm-line:not(:has(button, .pg-prelude-reserve))");
          return [
            e.id,
            {
              lines,
              scrolls: box.scrollWidth - box.clientWidth,
              stop: box.getAttribute("tabindex") === "0",
              numbers: tops(".cm-lineNumbers .cm-gutterElement").map(
                (at, i) => at - (starts[i] ?? Number.NaN),
              ),
              mark: box.querySelector(".pg-line-mark")?.getBoundingClientRect().height,
            },
          ];
        }),
      ),
    phase,
  );

test("code stands and breaks at the same places before the script, before the editor and in it (D170, D230)", {
  tag: "@cross-browser",
}, async ({ browser }) => {
  const WRAPPED = [
    "wrap-full",
    "wrap-basic",
    "wrap-cell",
    "wrap-unnumbered",
    "wrap-gutterless",
    // A language without line numbers, as a build writes it (D259).
    "wrap-by-language",
    // A note wider than the box and a hidden line change neither (D182).
    "wrap-noted",
    // Its colours keep an arrow whole, in the editor too.
    "wrap-arrows",
  ];
  for (const width of [800, 320]) {
    const seen = await phases(
      browser,
      width,
      "static-wrap.html",
      async (page, phase) => ({
        code: await readCode(page, phase),
        heights: await readHeights(page),
      }),
      width === 320,
    );
    for (const phase of ["before", "mounted", "after"] as const) {
      for (const id of WRAPPED) {
        const label = `${id} ${phase} at ${width}`;
        const now = seen[phase].code[id];
        const first = seen.before.code[id];
        expect(now?.scrolls, label).toBe(0);
        expect(now?.stop, label).toBe(false);
        expect(now?.lines.length, label).toBeGreaterThan(8);
        expect(
          now?.lines.map((l) => l.text),
          label,
        ).toEqual(first?.lines.map((l) => l.text));
        for (const [i, line] of (now?.lines ?? []).entries())
          expect(
            Math.abs(line.left - (first?.lines[i]?.left as number)),
            `${label}: ${line.text}`,
          ).toBeLessThanOrEqual(1);
      }
      /** Whether a row ends between the two signs of an arrow. */
      const cut = (id: string) =>
        seen[phase].code[id]?.lines.some((line) => line.text.endsWith("-"));
      expect(cut("wrap-arrows"), `${phase} at ${width}`).toBe(false);
      // A field breaks it, so the code before one does too.
      if (phase !== "after") expect(cut("arrows-plain"), `${phase} at ${width}`).toBe(true);
      // `plain` wraps as it does without `wrap`.
      for (const id of [...WRAPPED, "wrap-plain", "arrows-plain", "scrolls"])
        expect(
          Math.abs((seen[phase].heights[id] as number) - (seen.before.heights[id] as number)),
          `${id} ${phase} at ${width}`,
        ).toBeLessThanOrEqual(1);
      // Beside them, code without `wrap` keeps one line on the screen for each of its own.
      const lines = seen[phase].code["scrolls"]?.lines ?? [];
      expect(lines).toHaveLength(5);
      // Its first letters stand where they stood, beside the place of the numbers or with none.
      for (const id of ["scrolls", "scrolls-unnumbered"])
        for (const [i, line] of (seen[phase].code[id]?.lines ?? []).entries())
          expect(
            Math.abs(line.left - (seen.before.code[id]?.lines[i]?.left as number)),
            `${id} ${phase} at ${width}: ${line.text}`,
          ).toBeLessThanOrEqual(1);
      // As wide in every phase: one size of the text, one width of a tab.
      for (const [i, line] of lines.entries()) {
        const first = seen.before.code["scrolls"]?.lines[i];
        const width = (l: typeof first) => (l ? l.right - l.left : Number.NaN);
        expect(Math.abs(width(line) - width(first)), `${phase}: ${line.text}`).toBeLessThanOrEqual(
          1,
        );
      }
      expect(seen[phase].code["scrolls"]?.scrolls).toBeGreaterThan(0);
    }
    expect(seen.mounted.code["scrolls"]?.stop).toBe(true);
    // A marked line's mark covers all of it, and the numbers stand as far apart as their lines.
    const { before, after } = { before: seen.before.code, after: seen.after.code };
    for (const id of ["wrap-full", "wrap-basic", "wrap-cell"]) {
      expect(after[id]?.mark).toBeCloseTo(before[id]?.mark as number, 0);
      const numbers = after[id]?.numbers ?? [];
      expect(numbers).toHaveLength(5);
      for (const off of numbers)
        expect(Math.abs(off - (numbers[0] as number)), id).toBeLessThanOrEqual(1);
    }
  }
});

/** A wrapped program of so many lines, every fifth a long one, drawn before it is seen. */
const longProgram = (id: string, lines: number) => {
  const code = Array.from({ length: lines }, (_, i) =>
    i % 5 === 2 ? `line ${i} ${"wide words ".repeat(20)}` : `line ${i}`,
  ).join("\n");
  return `<paidia-playground id="${id}" wrap load="eager" language="echo" base="/" tabs="none"><pre><code>${code}</code></pre></paidia-playground>`;
};
const longPage = (...rest: string[]) =>
  [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>place</title>',
    '<link rel="stylesheet" href="/element/static.css"><link rel="stylesheet" href="/place.css">',
    '<script type="module" src="/element/define.js"></script></head><body><main>',
    ...rest,
    "</main></body></html>",
  ].join("\n");

/** Opens `body` at `/place.html` with `css`, whose editors wait until the returned function is called. */
async function openHeld(page: Page, body: string, css = ""): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/chunks\/editor-[\w-]{8}\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await serveFile(page, `${FULL}/place.css`, "text/css", css);
  await servePage(page, `${FULL}/place.html`, body);
  await openPage(page, `${FULL}/place.html`);
  return release;
}

test("the lines in the window stay as the editor of longer code arrives, and what follows the code (D170)", {
  tag: "@cross-browser",
}, async ({ browser, browserName }) => {
  // Two more above it, whose editors arrive with it: each scrolls the page, and is no scroll to wait for.
  const body = longPage(
    longProgram("above", 60),
    longProgram("higher", 60),
    longProgram("long", 200),
    `<p id="after">after</p><pre>${"\n".repeat(200)}</pre>`,
  );
  /** The first line in the window, its place there, and the place of what follows the code. */
  const read = (page: Page) =>
    page.evaluate(() => {
      const host = document.getElementById("long")?.shadowRoot?.querySelector(".pg-editor");
      const drawn = host?.querySelectorAll(".pg-static > .pg-line") ?? [];
      const lines =
        drawn.length > 0 ? drawn : (host?.shadowRoot?.querySelectorAll(".cm-line") ?? []);
      const range = document.createRange();
      const after = document.getElementById("after")?.getBoundingClientRect().top as number;
      for (const line of lines) {
        range.selectNodeContents(line);
        const { top, bottom } = range.getBoundingClientRect();
        if (bottom > 0 && top < innerHeight)
          return { line: /line \d+/.exec(line.textContent ?? "")?.[0], top, after: 0 };
      }
      return { line: undefined, top: 0, after };
    });
  for (const at of [
    "in the code",
    "after it",
    "where the page puts the cursor",
    // WebKit opens this page at its top again.
    ...(browserName === "webkit" ? [] : ["where the browser puts the page back"]),
    "in a body that scrolls",
  ]) {
    const context = await browser.newContext({ viewport: { width: 700, height: 900 } });
    const page = await context.newPage();
    const scrolls = at === "in a body that scrolls";
    const release = await openHeld(
      page,
      body,
      scrolls ? "html { overflow: hidden } body { height: 100vh; margin: 0; overflow: auto }" : "",
    );
    const element = page.locator("#long");
    await expect(element.locator(".pg-editor > .pg-static")).toBeVisible();
    await element.evaluate(async (e, inside) => {
      // Each is seen once, which makes it load its editor.
      for (const each of document.querySelectorAll("paidia-playground")) {
        each.scrollIntoView();
        for (let i = 0; i < 2; i++) await new Promise((next) => requestAnimationFrame(next));
      }
      const { top, height } = e.getBoundingClientRect();
      const box = getComputedStyle(document.body).overflowY === "auto" ? document.body : window;
      box.scrollBy(0, top + (inside ? height / 2 : height + 50));
    }, at !== "after it");
    if (at === "where the browser puts the page back") {
      const place = await page.evaluate(() => scrollY);
      await page.reload();
      await expect(element.locator(".pg-editor > .pg-static")).toBeVisible();
      await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(place, -1);
    }
    const before = await read(page);
    const focused = at === "where the page puts the cursor";
    if (focused)
      await element.evaluate((e) =>
        (e as HTMLElement & { focus(options: { at: "start" }): void }).focus({ at: "start" }),
      );
    release();
    for (const id of ["above", "higher", "long"])
      if (at !== "where the browser puts the page back" || id === "long")
        await expect(page.locator(`#${id} .cm-content`), `${id}, ${at}`).toBeAttached();
    await page.waitForTimeout(500);
    const after = await read(page);
    expect(after.line, at).toBe(focused ? "line 0" : before.line);
    if (!focused) {
      expect(Math.abs(after.top - before.top), at).toBeLessThanOrEqual(1);
      expect(Math.abs(after.after - before.after), at).toBeLessThanOrEqual(1);
    }
    // An option that makes the editor again: the drawn code stands there for a moment, and the
    // reader stays in the code.
    if (at === "in the code") {
      await element.evaluate((e) => e.setAttribute("label", "Another name"));
      await expect(element.locator(".cm-content")).toHaveAttribute("aria-label", "Another name");
      await page.waitForTimeout(500);
      expect((await read(page)).line, "made again").toBeDefined();
    }
    await context.close();
  }
});

test("code keeps our colours in a marked line, and takes them whatever highlighter the page used (D230)", {
  tag: "@cross-browser",
}, async ({ browser }) => {
  const code = 'echo "one"\necho "two"';
  const ours = (word: string) =>
    `<span class="pg-t-keyword">echo</span> <span class="pg-t-string">"${word}"</span>\n`;
  const shapes = {
    marked: `<pre><code>${ours("one")}<mark class="pg-line-mark">${ours("two")}</mark></code></pre>`,
    plain: `<pre><code>${code}\n</code></pre>`,
    chroma: `<pre class="chroma"><code class="language-echo">${code.replace(/^echo (.*)$/gm, '<span class="line"><span class="cl"><span class="k">echo</span> <span class="s">$1</span></span></span>')}\n</code></pre>`,
    shiki: `<pre class="shiki"><code>${code.replace(/^echo (.*)$/gm, '<span class="line"><span class="t1">echo</span><span class="t2"> $1</span></span>')}\n</code></pre>`,
  };
  const ids = (["none", "full"] as const).flatMap((editor) =>
    Object.entries(shapes).map(([name, pre]) => ({ id: `${name}-${editor}`, editor, pre })),
  );
  const body = longPage(
    ...ids.map(
      ({ id, editor, pre }) =>
        `<paidia-playground id="${id}" editor="${editor}"${id.startsWith("marked") ? ' markers="{2}"' : ""} language="echo" base="/" tabs="none">${pre}</paidia-playground>`,
    ),
  );
  const colour = (name: string) =>
    rgb(TOKENS.find((t) => t.name === `token-${name}`)?.light as string);
  const want = [colour("keyword"), colour("string"), colour("keyword"), colour("string")];
  /** The colours of `echo` and of the string, line after line, where the code is drawn now. */
  const colours = (page: Page, id: string) =>
    page.locator(`#${id}`).evaluate((host) => {
      const drawn = host.shadowRoot?.querySelector(".pg-editor");
      const box =
        drawn?.shadowRoot?.querySelector(".cm-content") ??
        drawn?.querySelector(".pg-static") ??
        (host.querySelector("pre") as Element);
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      const found: string[] = [];
      while (walk.nextNode()) {
        const node = walk.currentNode as Text;
        if (/echo|"/.test(node.data))
          found.push(getComputedStyle(node.parentElement as Element).color);
      }
      return found;
    });

  const off = await browser.newContext({ javaScriptEnabled: false });
  const still = await off.newPage();
  await servePage(still, `${FULL}/place.html`, body);
  await openPage(still, `${FULL}/place.html`);
  for (const editor of ["none", "full"])
    expect(await colours(still, `marked-${editor}`), "scripts off").toEqual(want);
  await off.close();

  const context = await browser.newContext({ viewport: { width: 700, height: 2000 } });
  const page = await context.newPage();
  const release = await openHeld(page, body);
  for (const { id } of ids)
    await expect.poll(() => colours(page, id), { message: `${id}, no editor yet` }).toEqual(want);
  release();
  for (const { id, editor } of ids) {
    if (editor === "none") continue;
    await expect(page.locator(`#${id} .cm-content`)).toBeAttached();
    await expect.poll(() => colours(page, id), { message: `${id}, the editor` }).toEqual(want);
  }
  await context.close();
});

test("a smooth scroll goes where it was going when the editors it passed arrive on the way (D170)", {
  tag: "@cross-browser",
}, async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 700, height: 900 },
    reducedMotion: "no-preference",
  });
  const page = await context.newPage();
  const release = await openHeld(
    page,
    longPage('<a href="#end">to the end</a>', longProgram("long", 60), '<h2 id="end">End</h2>'),
    "html { scroll-behavior: smooth } #end { margin: 9000px 0 3000px }",
  );
  const element = page.locator("#long");
  await expect(element.locator(".pg-editor > .pg-static")).toBeVisible();
  await page.getByRole("link").click();
  await page.waitForFunction(
    () => (document.getElementById("long")?.getBoundingClientRect().bottom ?? 0) < 0,
  );
  release();
  await expect(element.locator(".cm-content")).toBeAttached();
  // At rest: the same place twice, half a second apart.
  let place = Number.NaN;
  await expect
    .poll(
      async () => {
        const before = place;
        place = await page.evaluate(() => scrollY);
        return place - before;
      },
      { intervals: [500] },
    )
    .toBe(0);
  // Not at the heading itself: the code above it took another height on the way.
  const off = await page.locator("#end").evaluate((e) => e.getBoundingClientRect().top);
  expect(Math.abs(off)).toBeLessThan(400);
  await context.close();
});

test("on paper the code and its output are whole, in the light colours, with nothing to operate (D170)", async ({
  browser,
}) => {
  // More lines than the screen shows, and a last one wider than the page, on a dark page.
  const code = [
    'echo "printed"',
    ...Array.from({ length: 120 }, (_, i) => `line ${i}`),
    `last ${"wide ".repeat(60)}end`,
  ].join("\n");
  const body = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>print</title>',
    '<meta name="color-scheme" content="dark"><link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head><body><main>',
    `<paidia-playground id="paper" language="echo" base="/" load="eager"><pre><code><span class="pg-t-keyword">echo</span>${code.slice(4)}</code></pre></paidia-playground>`,
    "</main></body></html>",
  ].join("\n");
  const keyword = TOKENS.find((t) => t.name === "token-keyword")?.light as string;
  for (const mounted of [false, true]) {
    const context = await browser.newContext({
      javaScriptEnabled: mounted,
      viewport: { width: 700, height: 600 },
    });
    const page = await context.newPage();
    await servePage(page, `${FULL}/print.html`, body);
    await openPage(page, `${FULL}/print.html`);
    const paper = page.locator("#paper");
    if (mounted) {
      await paper.locator(".pg-run").click();
      await expect(paper.locator(".pg-output")).toContainText("printed");
    } else await page.emulateMedia({ media: "print" });
    // Of a mounted one, as the page turns to print: CodeMirror draws every line then, for 500 ms.
    const drawn = page.evaluate(
      (mounted) =>
        new Promise<Record<string, unknown>>((resolve) => {
          const read = () => {
            const element = document.getElementById("paper") as HTMLElement;
            const editor = element.shadowRoot?.querySelector(".pg-editor")?.shadowRoot;
            const box = (editor?.querySelector(".cm-editor") ??
              element.querySelector("pre")) as Element;
            const content = (editor?.querySelector(".cm-content") ?? box) as Element;
            const walk = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
            let last: Node = content;
            while (walk.nextNode()) last = walk.currentNode;
            const range = document.createRange();
            range.selectNodeContents(last);
            const end = [...range.getClientRects()].at(-1) as DOMRect;
            const frame = box.getBoundingClientRect();
            const scroller = editor?.querySelector(".cm-scroller") ?? box;
            resolve({
              last: content.textContent?.trimEnd().endsWith("wide end"),
              inside: end.bottom <= frame.bottom && end.right <= frame.right,
              scrolls: scroller.scrollWidth > scroller.clientWidth,
              above: frame.top - element.getBoundingClientRect().top,
              ground: getComputedStyle(element.shadowRoot?.querySelector(".pg") ?? element)
                .backgroundColor,
              text: getComputedStyle(content).color,
              keyword: getComputedStyle(content.querySelector(".pg-t-keyword") as Element).color,
            });
          };
          // After CodeMirror's own listener, which was there before.
          if (mounted) matchMedia("print").addEventListener("change", read, { once: true });
          else read();
        }),
      mounted,
    );
    if (mounted) {
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
      await page.emulateMedia({ media: "print" });
    }
    expect(await drawn, mounted ? "mounted" : "scripts off").toEqual({
      last: true,
      inside: true,
      scrolls: false,
      above: 1,
      ground: "rgb(255, 255, 255)",
      text: "rgb(0, 0, 0)",
      keyword: rgb(keyword),
    });
    if (mounted) {
      await expect(paper.locator(".pg-output")).toBeVisible();
      for (const part of [".pg-toolbar", ".pg-tab", ".pg-indicator", ".cm-gutters"])
        await expect(paper.locator(part).first()).toBeHidden();
    }
    await context.close();
  }
});

test("on paper a plain field, files, marks, tables and images are what a reader needs of them (D170)", async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 760, height: 3000 } });
  const page = await context.newPage();
  const plain = Array.from({ length: 80 }, (_, i) => `plain ${i}`).join("\n");
  await servePage(
    page,
    `${FULL}/paper.html`,
    [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>paper</title>',
      '<meta name="color-scheme" content="dark"><link rel="stylesheet" href="/element/static.css">',
      '<script type="module" src="/element/define.js"></script></head><body><main>',
      `<paidia-playground id="plain" editor="plain" language="echo" base="/"><pre><code>${plain}</code></pre></paidia-playground>`,
      '<paidia-playground id="files" editor="plain" notes language="echo" base="/"><pre><code>main</code></pre>',
      '<template data-file="a.echo">in a</template><template data-file="b.echo">in b</template></paidia-playground>',
      '<paidia-playground id="marked" markers="{1}" language="echo" base="/"><pre><code>marked\nlast</code></pre></paidia-playground>',
      "<paidia-output></paidia-output></main></body></html>",
    ].join("\n"),
  );
  await openPage(page, `${FULL}/paper.html`);
  const files = page.locator("#files");
  const items = page.locator("paidia-output");
  await files.getByRole("button", { name: "a.echo" }).click();
  await page.locator("#marked .cm-line").first().click();
  await items.evaluate((e) => {
    const words = ["identifier", "expression", "type", "message"];
    Object.assign(e, {
      items: [
        {
          kind: "application/vnd.playground.table+json",
          data: { columns: words, rows: [[...words.slice(0, 3), "a longer message ".repeat(20)]] },
        },
        {
          kind: "image/svg+xml",
          data: "<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'><rect width='9' height='9' fill='currentColor'/></svg>",
        },
      ],
    });
  });
  /** The colour of the one image shown. */
  const picture = () =>
    items.locator("img:visible").evaluate(async (e) => {
      const image = e as HTMLImageElement;
      await image.decode();
      const context = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
      context.drawImage(image, 0, 0);
      return [...context.getImageData(4, 4, 1, 1).data];
    });
  await expect.poll(picture).toEqual([255, 255, 255, 255]);
  await page.emulateMedia({ media: "print" });

  // The field's text in its place, without the field, which cannot be parted over pages; the lines the
  // notes are drawn on, where it has them.
  for (const [id, shown, last] of [
    ["plain", "pg-paper", "plain 79"],
    ["files", "pg-lines", "main"],
  ]) {
    await expect(page.locator(`#${id} textarea`)).toBeHidden();
    const text = page.locator(`#${id}`).locator(".pg-paper:visible, .pg-lines:visible");
    await expect(text).toHaveClass(shown as string);
    await expect(text).toContainText(last as string);
    await expect(text).toHaveCSS("-webkit-text-fill-color", "rgb(0, 0, 0)");
  }
  // A file keeps its name, though it is a button; its text shows only where it was open.
  await expect(files.locator(".pg-file:visible")).toHaveText(["a.echo", "b.echo"]);
  await expect(files.locator(".pg-file-text:visible")).toHaveText(["in a"]);
  await expect(files.locator(".pg-run")).toBeHidden();
  // The mark of the line that has the cursor.
  await expect(page.locator("#marked .cm-activeLine.pg-line-mark")).not.toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  // Short words stay whole beside a cell of many words, and the image has the colours of paper.
  const rows = await items.locator("tbody td").evaluateAll((cells) =>
    cells.map((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return new Set(Array.from(range.getClientRects(), (box) => box.top)).size;
    }),
  );
  expect(rows.slice(0, 3)).toEqual([1, 1, 1]);
  expect(await picture()).toEqual([0, 0, 0, 255]);
  await context.close();
});

test.describe("a playground is as tall before its script as once mounted (D80)", () => {
  // Within 1 px in every phase: the static view, the view's own drawing, the editor (D106).
  const same = (phases: Awaited<ReturnType<typeof heights>>, ids: string[]) => {
    const { before, mounted, after } = phases;
    for (const id of ids)
      for (const now of [mounted, after])
        expect(
          Math.abs((before[id] as number) - (now[id] as number)),
          `${id}: ${before[id]}, then ${mounted[id]} drawn by the view, then ${after[id]}`,
        ).toBeLessThanOrEqual(1);
  };
  const LONG = ["long", "long-basic", "long-plain", "long-none"];

  test("code wider than the box on every rung, an item that is a line feed, two outputs, a labelled line, a long table with a file and a formula, the steps of a run", {
    tag: "@cross-browser",
  }, async ({ browser }) => {
    const ids = [...LONG, "feed", "two", "bar", "tabs", "marked", "items", "rows", "trace"];
    ids.push("prelude");
    same(await heights(browser, 800), ids);
  });

  test("a precomputed output under the site's own interface tokens", {
    tag: "@cross-browser",
  }, async ({ browser }) => {
    same(await heights(browser, 800, "static-tokens.html"), [
      "tok",
      "tok13",
      "tok12",
      "tok20",
      "tok-tabs",
    ]);
  });

  test("the build's code on a page that also links playground.css", {
    tag: "@cross-browser",
  }, async ({ browser }) => {
    same(await heights(browser, 800, "static-sheets.html"), [
      "sheets-full",
      "sheets-plain",
      "sheets-none",
      "sheets-first",
      "sheets-uses",
    ]);
  });

  test("the toolbar in a narrow column, the rows of a long table and of a file, and tabs that wrap", {
    tag: "@cross-browser",
  }, async ({ browser }) => {
    // The five tabs of the last two take a second row, for which a build that knows them leaves room (D80).
    for (const width of [300, 240])
      same(await heights(browser, width), [...LONG, "bar", "items", "rows"]);
  });

  test("under a preset: its ground, text, radius and code font in every phase (D83)", {
    tag: "@cross-browser",
  }, async ({ browser }) => {
    const ids = ["theme-full", "theme-plain"];
    const seen = await phases(browser, 800, "static-theme.html", async (page, phase) => {
      const looks: Record<string, Record<string, string>> = {};
      for (const id of ids) {
        const frame = page.locator(phase === "before" ? `#${id}` : `#${id} .pg`).first();
        const code = {
          before: page.locator(`#${id} > pre`),
          mounted: page.locator(`#${id} .pg-editor > .pg-static`),
          after: page.locator(`#${id}`).locator(".cm-content, textarea"),
        }[phase];
        const box = await frame.evaluate((e) => {
          const s = getComputedStyle(e);
          return { ground: s.backgroundColor, radius: s.borderTopLeftRadius };
        });
        const text = await code.evaluate((e) => {
          const s = getComputedStyle(e);
          return { font: s.fontFamily, text: s.color };
        });
        // The plain field's text has one colour: no tokens are read there.
        const keyword = id === "theme-plain" ? undefined : code.locator(".pg-t-keyword").first();
        const token = keyword && {
          token: await keyword.evaluate((e) => getComputedStyle(e).color),
        };
        looks[id] = { ...box, ...text, ...token };
      }
      return { looks, heights: await readHeights(page) };
    });
    const values = customValues("nord", { "font-mono": "Courier, monospace" });
    const all = resolveAll(values, "light");
    const want = {
      ground: rgb(all["bg"] as string),
      radius: all["radius"],
      font: "Courier, monospace",
      text: rgb(all["fg"] as string),
    };
    for (const phase of ["before", "mounted", "after"] as const)
      for (const id of ids)
        expect(seen[phase].looks[id], `${id} ${phase}`).toEqual(
          id === "theme-plain" ? want : { ...want, token: rgb(all["token-keyword"] as string) },
        );
    same(
      { before: seen.before.heights, mounted: seen.mounted.heights, after: seen.after.heights },
      ids,
    );
  });
});
