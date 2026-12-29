/**
 * What every control has in common, on one page that draws each kind (docs/plan.md D118): the
 * toolbar's, an exercise's, the fields, the line a program waits on, the question about a remote, the
 * files, the items' and a `<paidia-control>`'s. A button has the class and the part of all of them and
 * its own; a control is as high as the token says and as a finger needs, and has a border that forced
 * colours paint. What a page puts into a `<paidia-control>` stays as the page has it.
 */
import { createHash } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL, openPage, serveFile, servePage } from "./sites.ts";

const EVERY = `run check stop reset undo redo copy download share format edit expand pin wrap keymap examples hint solution code-actions rename`;
const EXERCISE = `<template data-hint>One.</template><template data-solution>two</template><template data-tests>hello</template>`;

const BODY = `<paidia-playground id="all" language="echo" base="/" toolbar="${EVERY}" share session="s" inputs><pre><code>file a.txt</code></pre>${EXERCISE}</paidia-playground>
<paidia-playground id="exercise" language="echo" base="/" tabs="run graph"><pre><code>a
b</code></pre>${EXERCISE}</paidia-playground>
<paidia-playground id="files" language="echo" base="/" editor="plain" notes><pre><code>a</code></pre><template data-file="b.echo">b</template></paidia-playground>
<paidia-playground id="asks" language="degrade" base="/"><pre><code>Name?</code></pre></paidia-playground>
<paidia-playground id="far" language="echo" base="/" remote="far"><pre><code>a</code></pre></paidia-playground>
<paidia-output id="pane" for="all" output="run" controls></paidia-output>
<paidia-output id="items"></paidia-output>
<p id="line">Take it: <paidia-control id="one" for="all" name="copy"></paidia-control></p>`;

const SITE = `import { configure } from "/element/define.js";
configure({ remotes: { far: { url: "wss://far.example/", ticket: async () => "t", prefer: "remote" } }, sandbox: { consent: "ask" } });`;

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>controls</title>
<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/element/static.css"><link rel="stylesheet" href="/controls-site.css">
<script type="module" src="/controls-site.js"></script></head><body><main>${BODY}</main></body></html>`;

/** The program of `asks` waits for a line in every browser: what it asks of one is there. */
const pauses = (page: Page) =>
  page.addInitScript(() => {
    if (typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending !== "function")
      Object.defineProperty(WebAssembly, "Suspending", { value: () => {}, configurable: true });
  });

/** Opens the page, and every kind of control on it. */
async function open(page: Page, css = ""): Promise<void> {
  await pauses(page);
  await serveFile(page, `${FULL}/controls-site.js`, "text/javascript", SITE);
  await serveFile(page, `${FULL}/controls-site.css`, "text/css", css);
  await servePage(page, `${FULL}/controls.html`, PAGE);
  await openPage(page, `${FULL}/controls.html`);
  await page.locator("#all .pg-run").click();
  await expect(page.locator("#all .pg-item-file .pg-action")).toBeVisible();
  await page.locator("#exercise .pg-solution").click();
  await page.locator("#exercise .pg-tab").nth(1).click();
  await page.locator("#asks .pg-run").click();
  await page.locator("#far .pg-run").click();
  await page.evaluate(() => {
    const row = (i: number) => [`${i}`, "x"];
    const kind = "application/vnd.playground";
    const table = {
      kind: `${kind}.table+json`,
      data: { columns: ["n", "x"], rows: Array.from({ length: 101 }, (_, i) => row(i)) },
      actions: [{ id: "a", title: "Do it" }],
    };
    const text = (data: string) => ({ items: [{ kind: "text/plain", data }] });
    const trace = { kind: `${kind}.trace+json`, data: { steps: [text("a"), text("b")] } };
    Object.assign(document.getElementById("items") as HTMLElement, { items: [table, trace] });
  });
  for (const drawn of [
    "#exercise .pg-use-solution",
    "#exercise .pg-graph-save",
    "#files .pg-file",
    "#asks .pg-ask-end",
    "#far .pg-remote-send",
    "#items .pg-table-sort",
    "#items .pg-trace-slider",
    "#one .pg-copy",
  ])
    await expect(page.locator(drawn).first()).toBeVisible();
}

/** Each control drawn outside the editor, by its place: a checkbox and a radio with their words. */
const controls = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main *")].flatMap((el) =>
      [...(el.shadowRoot?.querySelectorAll("button, input, select, textarea") ?? [])]
        .filter((c) => c.checkVisibility() && !c.closest(".cm-editor"))
        .map((c) => {
          const box = c.matches("[type=checkbox], [type=radio]") ? (c.closest("label") ?? c) : c;
          const style = getComputedStyle(box);
          return {
            name: `${el.id} ${c.localName}.${c.className || c.getAttribute("type")}`,
            button: c.localName === "button",
            class: c.className,
            part: c.getAttribute("part") ?? "",
            height: box.getBoundingClientRect().height,
            border: Math.max(
              ...[style.borderBottomWidth, style.borderTopWidth].map(Number.parseFloat),
            ),
          };
        }),
    ),
  );

test("a button has the class and the part of every button, and its own", async ({ page }) => {
  await open(page);
  const buttons = (await controls(page)).filter((c) => c.button);
  expect(buttons.length).toBeGreaterThan(25);
  expect(
    buttons.filter(
      (b) => !/^pg-button pg-[\w.-]+$/.test(b.class) || !/^button [\w.-]+( [\w-]+)?$/.test(b.part),
    ),
  ).toEqual([]);
  // One name, one control.
  const toolbar = await page
    .locator("#all .pg-toolbar > .pg-button")
    .evaluateAll((all) => all.map((b) => b.className));
  expect(toolbar.length).toBeGreaterThan(12);
  expect(new Set(toolbar).size).toBe(toolbar.length);
});

test.describe("in forced colours", () => {
  test.use({ contextOptions: { forcedColors: "active" } });
  test("every control has a border", async ({ page }) => {
    await open(page);
    const drawn = (await controls(page)).filter((c) => !/checkbox|radio|slider|range/.test(c.name));
    expect(drawn.filter((c) => c.border === 0).map((c) => c.name)).toEqual([]);
  });
});

/** The height of a playground's Run and Reset, at every frame: each pair once. */
const watchHeights = (page: Page) =>
  page.addInitScript(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    const look = () => {
      const height = (name: string) =>
        document.querySelector("#p")?.shadowRoot?.querySelector(name)?.getBoundingClientRect()
          .height;
      const pair = [height(".pg-run"), height(".pg-reset")];
      if (pair[0]) seen.add(pair.map((h) => Math.round(h ?? 0)).join(" "));
      requestAnimationFrame(look);
    };
    look();
  });

test("with the text at 200 % Run is as high as Reset before, during and after a run, on any width", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await pauses(page);
  await watchHeights(page);
  await serveFile(page, `${FULL}/large.css`, "text/css", "html { font-size: 200% }");
  await servePage(
    page,
    `${FULL}/large.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>large</title><link rel="stylesheet" href="/large.css"><link rel="stylesheet" href="/element/static.css"><script type="module" src="/element/define.js"></script></head><body><main><paidia-playground id="p" language="degrade" base="/"><pre><code>Name?</code></pre></paidia-playground></main></body></html>`,
  );
  for (const width of [320, 900]) {
    await page.setViewportSize({ width, height: 640 });
    await openPage(page, `${FULL}/large.html`);
    const run = page.locator("#p .pg-run");
    await expect(run.locator(".pg-size")).toBeVisible();
    await run.click();
    await expect(page.locator("#p .pg-ask")).toBeVisible();
    await page.locator("#p .pg-stop").click();
    await expect(page.locator("#p .pg-stop")).toHaveCount(0);
    const seen = await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);
    expect(seen, `${width}`).toHaveLength(1);
    const [high, reset] = (seen[0] as string).split(" ").map(Number) as [number, number];
    expect(high).toBe(reset);
    // A line of the label, 42 px, is in it.
    expect(high).toBeGreaterThanOrEqual(44);
  }
});

test("a page's own button in a <paidia-control>, and what a control's own view draws there, is as large as beside it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The text's size, the box and the place on the line of each, at every frame from the first paint on.
  await page.addInitScript(() => {
    const sizes = new Set<string>();
    Object.assign(window, { sizes });
    const look = () => {
      const line = document.querySelector("#beside")?.getBoundingClientRect().top ?? 0;
      for (const button of document.querySelectorAll("#line button")) {
        const { width, height, top } = button.getBoundingClientRect();
        const box = [width, height, top - line].map((n) => n.toFixed(1)).join(" ");
        sizes.add(`${getComputedStyle(button).fontSize} ${box}`);
      }
      requestAnimationFrame(look);
    };
    look();
  });
  // As most resets have it: a button has the text of what it is in.
  await serveFile(page, `${FULL}/own.css`, "text/css", "button { font: inherit }");
  await serveFile(
    page,
    `${FULL}/own-site.js`,
    "text/javascript",
    `import { defineControl } from "/element/controls.js";
defineControl({
  name: "acme.mine",
  state: () => ({ label: "Mine" }),
  view(host) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Mine";
    host.append(button);
    return { update() {}, destroy: () => button.remove() };
  },
});`,
  );
  await servePage(
    page,
    `${FULL}/own.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>own</title><link rel="stylesheet" href="/own.css"><link rel="stylesheet" href="/element/static.css"><script type="module" src="/own-site.js"></script><script type="module" src="/element/define.js"></script></head><body><main><paidia-playground id="p" language="echo" base="/" toolbar="run"><pre><code>a</code></pre></paidia-playground><p id="line"><paidia-control id="wraps" for="p" name="run"><button type="button">Mine</button></paidia-control> <paidia-control id="views" for="p" name="acme.mine"></paidia-control> <button type="button" id="beside">Mine</button></p></main></body></html>`,
  );
  await openPage(page, `${FULL}/own.html`);
  await expect(page.locator("#views button")).toBeVisible();
  // Both controls are bound, and drawn once more.
  await page.waitForFunction(() => document.querySelector("#wraps")?.shadowRoot?.firstElementChild);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const beside = await page.locator("#beside").evaluate((button) => {
    const { width, height } = button.getBoundingClientRect();
    return `${getComputedStyle(button).fontSize} ${width.toFixed(1)} ${height.toFixed(1)} 0.0`;
  });
  expect(
    await page.evaluate(() => [...(window as unknown as { sizes: Set<string> }).sizes]),
  ).toEqual([beside]);
});

test("a <paidia-control> is as high as its place before it and as its button in a toolbar, with a mouse too", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The height of the element and of its line, at every frame from the first paint on.
  await page.addInitScript(() => {
    const places = new Set<string>();
    Object.assign(window, { places });
    const look = () => {
      const height = (id: string) => document.getElementById(id)?.getBoundingClientRect().height;
      if (height("one")) places.add(`${height("one")?.toFixed(1)} ${height("line")?.toFixed(1)}`);
      requestAnimationFrame(look);
    };
    look();
  });
  await servePage(
    page,
    `${FULL}/place.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>place</title><link rel="stylesheet" href="/place.css"><link rel="stylesheet" href="/element/static.css"><script type="module" src="/element/define.js"></script></head><body><main><paidia-playground id="p" language="echo" base="/" toolbar="run copy"><pre><code>a</code></pre></paidia-playground><p id="line">Take it: <paidia-control id="one" for="p" name="copy"></paidia-control></p></main></body></html>`,
  );
  for (const [css, high] of [
    ["", 28],
    ["body { --pg-font-size-ui: 20px }", 36],
    ["html { font-size: 200% }", 49.6],
    // A line higher than the token, and a line of larger text around the control.
    ["body { line-height: 2.2 }", 32.8],
    ["body { --pg-font-size-ui: 20px } p { font-size: 2em }", 36],
  ] as const) {
    await serveFile(page, `${FULL}/place.css`, "text/css", css);
    await openPage(page, `${FULL}/place.html`);
    await expect(page.locator("#one .pg-copy")).toBeVisible();
    const seen = await page.evaluate(() => [
      ...(window as unknown as { places: Set<string> }).places,
    ]);
    expect(seen, css).toHaveLength(1);
    const height = (button: string) =>
      page.locator(button).evaluate((b) => b.getBoundingClientRect().height.toFixed(1));
    expect(seen[0]?.split(" ")[0], css).toBe(high.toFixed(1));
    expect(await height("#one .pg-copy"), css).toBe(high.toFixed(1));
    expect(await height("#p .pg-copy"), css).toBe(high.toFixed(1));
  }
  // The button's focus ring is outside it: the control clips nothing.
  await expect(page.locator("#one .pg-control")).toHaveCSS("overflow", "visible");
});

test("in a row with Check its size takes no room from a label, in any language and at any width", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const narrow = [320, 360, 420, 620, 630];
  for (const [lang, css, widths] of [
    ...["en", "ru", "nl", "th", "ar"].map((lang) => [lang, "", narrow] as const),
    // Larger text needs a wider row: the widths at which the sizes move count in it.
    ["nl", "body { --pg-font-size-ui: 20px }", [640, 700]],
  ] as const) {
    await serveFile(page, `${FULL}/row.css`, "text/css", css);
    await servePage(
      page,
      `${FULL}/row.html`,
      `<!doctype html><html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>row</title><link rel="stylesheet" href="/row.css"><link rel="stylesheet" href="/element/static.css"><script type="module" src="/element/define.js"></script></head><body><main><paidia-playground id="p" language="echo" base="/"><pre><code>a</code></pre>${EXERCISE}</paidia-playground></main></body></html>`,
    );
    await page.setViewportSize({ width: 900, height: 500 });
    await openPage(page, `${FULL}/row.html`);
    await expect(page.locator("#p .pg-check .pg-size")).toBeVisible();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 500 });
      const row = await page.locator("#p").evaluate(async (el) => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const all = <T extends Element>(of: string) => [
          ...(el.shadowRoot as ShadowRoot).querySelectorAll<T>(`.pg-toolbar ${of}`),
        ];
        // As long as a size gets.
        for (const size of all(".pg-size")) size.textContent = "(5,5 MB)";
        const cut = () =>
          all<HTMLElement>(".pg-label")
            .filter((label) => label.scrollWidth > label.clientWidth)
            .map((label) => label.textContent);
        const [size] = all<HTMLElement>(".pg-check .pg-size") as [HTMLElement];
        const ink = document.createRange();
        ink.selectNodeContents(size);
        const { left, right } = ink.getBoundingClientRect();
        const labels = all(".pg-label:not(.pg-check *)").map((label) =>
          label.getBoundingClientRect(),
        );
        const now = cut();
        size.style.display = "none";
        const without = cut();
        size.style.display = "";
        return {
          shown: right - left > 30,
          over: labels.some((label) => left < label.right && label.left < right),
          cut: now.filter((label) => !without.includes(label)),
        };
      });
      expect(row, `${lang} ${css} ${width}`).toEqual({ shown: true, over: false, cut: [] });
    }
  }
  // Beside Stop there is no room below the labels either: both sizes go.
  await page.setViewportSize({ width: 320, height: 500 });
  await page.route("**/blobs/**", () => {});
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-stop")).toBeVisible();
  const beside = await page.locator("#p").evaluate((el) =>
    [...(el.shadowRoot?.querySelectorAll(".pg-run .pg-words, .pg-check .pg-words") ?? [])].map(
      (words) => {
        const size = document.createElement("span");
        size.className = "pg-size";
        words.append(size);
        const { display } = getComputedStyle(size);
        size.remove();
        return display;
      },
    ),
  );
  expect(beside).toEqual(["none", "none"]);
});

test.describe("with a coarse pointer", () => {
  test.use({ hasTouch: true });
  for (const token of [28, 60])
    test(`with --pg-control-height at ${token}px every control is ${Math.max(44, token)}px high, and its place before it`, {
      tag: "@cross-browser",
    }, async ({ page, browserName }) => {
      test.skip(browserName === "firefox", "Playwright's Firefox does not emulate touch");
      const least = Math.max(44, token);
      // The height of the empty element and of its line, from the first paint on.
      await page.addInitScript(() => {
        const places = new Set<string>();
        Object.assign(window, { places });
        const look = () => {
          for (const id of ["one", "line"]) {
            const height = document.getElementById(id)?.getBoundingClientRect().height;
            if (height) places.add(`${id} ${Math.round(height)}`);
          }
          requestAnimationFrame(look);
        };
        look();
      });
      await open(page, `body { --pg-control-height: ${token}px }`);
      const drawn = await controls(page);
      expect(drawn.length).toBeGreaterThan(30);
      expect(drawn.filter((c) => c.height < 44).map((c) => `${c.name}: ${c.height}`)).toEqual([]);
      const run = await page.locator("#all .pg-run").boundingBox();
      expect(run?.height).toBe(least);
      expect(
        await page.evaluate(() => [...(window as unknown as { places: Set<string> }).places]),
      ).toEqual([`one ${least}`, `line ${least}`]);
    });
});

test("in the examples' menu moving changes nothing, choosing puts the example in the code", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${FULL}/examples.html`,
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>examples</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-playground id="p" language="echo" base="/" toolbar="run examples"><pre><code>mine</code></pre></paidia-playground></main></body></html>',
  );
  await openPage(page, `${FULL}/examples.html`);
  await page.locator("#p").evaluate((el) => {
    const code = (id: string) => ({ id, label: id, code: `echo ${id}` });
    Object.assign(el, { examples: ["one", "two", "three", "four"].map(code) });
  });
  const code = page.locator("#p .cm-content");
  const button = page.locator("#p .pg-examples");
  const menu = page.locator("#p").getByRole("menu", { name: "Examples" });
  const item = (name: string) => menu.getByRole("menuitem", { name, exact: true });
  await expect(code).toHaveText("mine");

  await button.focus();
  await page.keyboard.press("ArrowDown");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(item("one")).toBeFocused();
  for (const _ of "...") await page.keyboard.press("ArrowDown");
  await expect(item("four")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item("one")).toBeFocused();
  await page.keyboard.type("t");
  await expect(item("two")).toBeFocused();
  await page.keyboard.press("End");
  await expect(item("four")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(code).toHaveText("mine");

  // Enter opens it at the first one; a second press chooses.
  await page.keyboard.press("Enter");
  await expect(item("one")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect(code).toHaveText("echo two");
  await expect(button).toBeFocused();

  // The pointer: a press on the button opens and closes it, one on an example chooses it.
  await button.click();
  await expect(menu).toBeVisible();
  await button.click();
  await expect(menu).toBeHidden();
  await button.click();
  await item("three").click();
  await expect(code).toHaveText("echo three");
});

/** The echo package on `page`, with other examples: `texts` are their files, by their names in `examples/`. */
async function withExamples(page: Page, examples: object[], texts: Record<string, string>) {
  const index = await (await page.request.get(`${FULL}/index.json`)).json();
  const entry = index.packages.find((p: { id: string }) => p.id === "echo");
  const manifest = await (await page.request.get(`${FULL}/${entry.path}manifest.json`)).json();
  manifest.examples = examples;
  delete manifest.l10n;
  const text = JSON.stringify(manifest);
  entry.hash = createHash("sha256").update(text).digest("hex");
  await page.route(`${FULL}/index.json`, (route) => route.fulfill({ json: index }));
  await serveFile(page, `${FULL}/${entry.path}manifest.json`, "application/json", text);
  for (const [name, body] of Object.entries(texts))
    await serveFile(page, `${FULL}/${entry.path}examples/${name}`, "text/plain", body);
}

test("a package's example comes with its input, into the field and the store, and Undo gives back both (D236)", async ({
  page,
}) => {
  await withExamples(
    page,
    [
      // Built before a package had the hashes that a page needs for the tests (D263).
      { name: "Tested", path: "examples/plain", tests: "examples/plain" },
      { name: "Reads", path: "examples/reads", stdin: "examples/reads.in" },
      { name: "Plain", path: "examples/plain" },
    ],
    { reads: "got ", "reads.in": "a line", plain: "alone" },
  );
  const playground = (id: string, more: string) =>
    `<paidia-playground id="${id}" language="echo" base="/" toolbar="run examples" ${more}><pre><code>mine</code></pre></paidia-playground>`;
  await servePage(
    page,
    `${FULL}/inputs.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>inputs</title><script type="module" src="/element/define.js"></script></head><body><main>${playground("p", "inputs")}${playground("bare", "")}${playground("kept", 'inputs="stdin" storage="local"')}</main></body></html>`,
  );
  await openPage(page, `${FULL}/inputs.html`);
  const offered = (id: string) => page.locator(`#${id} .pg-example`).allTextContents();
  await expect.poll(() => offered("p")).toEqual(["Reads", "Plain"]);
  await expect.poll(() => offered("bare")).toEqual(["Reads", "Plain"]);
  const choose = async (id: string, name: string) => {
    await page.locator(`#${id} .pg-examples`).click();
    await page.locator(`#${id}`).getByRole("menuitem", { name }).click();
  };
  for (const id of ["p", "kept"]) {
    const field = page.locator(`#${id} [part=stdin]`);
    await choose(id, "Reads");
    await expect(field).toHaveValue("a line");
    await page.locator(`#${id} .pg-run`).click();
    await expect(page.locator(`#${id} .pg-output`)).toContainText("got a line");
    // The next one reads nothing.
    await choose(id, "Plain");
    await expect(page.locator(`#${id} .cm-content`)).toHaveText("alone");
    await expect(field).toHaveValue("");
  }
  // What the reader typed stays with a program that says nothing of its input.
  const typed = page.locator("#p [part=stdin]");
  await typed.fill("typed");
  await choose("p", "Plain");
  await expect(page.locator("#p .pg-examples")).toBeFocused();
  await expect(typed).toHaveValue("typed");
  // The input that an example brings goes with its code: Undo gives both back, and Redo both again.
  await choose("p", "Reads");
  await expect(typed).toHaveValue("a line");
  const code = page.locator("#p .cm-content");
  await code.press("ControlOrMeta+z");
  await expect(code).toHaveText("alone");
  await expect(typed).toHaveValue("typed");
  await code.press("ControlOrMeta+Shift+Z");
  await expect(code).toHaveText("got");
  await expect(typed).toHaveValue("a line");
  // Nothing but Undo and Redo moves it, also where an example is chosen again for its input.
  await typed.fill("mine");
  await choose("p", "Reads");
  await expect(typed).toHaveValue("a line");
  await code.press("ControlOrMeta+End");
  for (const _ of "...") {
    await page.keyboard.type("x");
    await expect(code).toHaveText("got x");
    await page.keyboard.press("Backspace");
    await expect(code).toHaveText("got");
    await expect(typed).toHaveValue("a line");
  }
  // Back over the typing, which leaves the input, to the choice; and forth.
  for (const [key, input] of [
    ["ControlOrMeta+z", "mine"],
    ["ControlOrMeta+Shift+Z", "a line"],
  ] as const) {
    await expect(async () => {
      if ((await typed.inputValue()) !== input) await code.press(key);
      await expect(typed).toHaveValue(input, { timeout: 200 });
    }).toPass();
    await expect(code).toHaveText("got");
  }
  // Where edits are kept, each example has its own, and its input with it.
  const kept = page.locator("#kept [part=stdin]");
  await choose("kept", "Reads");
  await kept.fill("another");
  await choose("kept", "Plain");
  await expect(kept).toHaveValue("");
  await choose("kept", "Reads");
  await expect(kept).toHaveValue("another");
});

/** Opens a page of playgrounds beside an example that has more than its code, `Whole`, the last one in the menu. */
async function wholePage(page: Page, playgrounds: Record<string, string>, headers = {}) {
  const texts = {
    whole: "include lib/b.echo\nbound for ",
    b: "def b",
    setup: "above",
    tests: "bound",
    plain: "alone",
  };
  const hashes = Object.fromEntries(
    (["b", "setup", "tests"] as const).map((name) => [
      `examples/${name}`,
      createHash("sha256").update(texts[name]).digest("hex"),
    ]),
  );
  const whole = {
    ...{ name: "Whole", path: "examples/whole", argv: ["the", "far moon"], hashes },
    ...{ setup: "examples/setup", tests: "examples/tests" },
    files: [{ path: "lib/b.echo", source: "examples/b" }],
  };
  await withExamples(page, [{ name: "Plain", path: "examples/plain" }, whole], texts);
  const body = Object.entries(playgrounds).map(
    ([id, more]) =>
      `<paidia-playground id="${id}" language="echo" base="/" toolbar="run reset examples" ${more}><pre><code>mine</code></pre></paidia-playground>`,
  );
  await servePage(
    page,
    `${FULL}/whole.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>whole</title><script type="module" src="/element/define.js"></script></head><body><main>${body.join("")}</main></body></html>`,
    headers,
  );
  await openPage(page, `${FULL}/whole.html`);
  /** What the reader sees of the example, or that the page's own program is there with nothing of it. */
  const shows = async (p: Locator, its: boolean) => {
    await expect(p.locator(".cm-line").first()).toHaveText(its ? "include lib/b.echo" : "mine");
    await expect(p.locator(".pg-check")).toHaveCount(its ? 1 : 0);
    await expect(p.locator(".pg-note-file summary")).toHaveText(its ? ["lib/b.echo"] : []);
    await expect(p.locator(".pg-prelude-toggle")).toHaveCount(its ? 1 : 0);
    const args = p.locator("[part=argv]");
    if (its) await expect(args).toHaveValue('the "far moon"');
    else await expect(args).toHaveCount(0);
  };
  const open = async (p: Locator) => {
    await p.locator(".pg-examples").press("ArrowDown");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await shows(p, true);
    await expect(p.locator(".pg-examples")).toBeFocused();
  };
  return { shows, open };
}

test("an example with files, hidden code, tests and arguments opens whole, and Undo, Reset and the next visit know it (D263)", async ({
  page,
}) => {
  const { shows, open } = await wholePage(page, { p: "", kept: 'storage="local"' });
  const p = page.locator("#p");
  const code = p.locator(".cm-content");
  await shows(p, false);
  await open(p);
  await p.locator(".pg-check").click();
  await expect(p.getByRole("listitem")).toContainText(["prints bound"]);
  await p.locator(".pg-run").click();
  await expect(p.locator(".pg-output")).toContainText("[file lib/b.echo: 5]the far moon");
  await code.press("ControlOrMeta+z");
  await shows(p, false);
  await code.press("ControlOrMeta+Shift+Z");
  await shows(p, true);
  await p.locator(".pg-reset").click();
  await shows(p, false);
  // Until then a press of the button that was Reset is a double click (D171).
  await page.waitForTimeout(600);
  await p.getByRole("button", { name: "Undo" }).click();
  await shows(p, true);
  /** The page changes what a model cannot take in place. Gives the example that the next one has open. */
  const remake = async (name: string, value: string) => {
    await p.evaluate(
      (el, given) => {
        Object.assign(el, { before: (el as unknown as { playground: object }).playground });
        el.setAttribute(...given);
      },
      [name, value] as [string, string],
    );
    const isNew = (el: Element) => {
      const { before, playground } = el as unknown as Record<string, object | undefined>;
      return playground !== undefined && playground !== before;
    };
    await expect.poll(() => p.evaluate(isNew)).toBe(true);
    return p.evaluate(async (el) => {
      type Pg = { feature(name: string): Promise<{ carried(): string | undefined }> };
      const { playground } = el as unknown as { playground: Pg };
      return (await playground.feature("examples")).carried();
    });
  };
  expect(await remake("scope", "another")).toBe("Whole");
  await shows(p, true);
  // Another language's package has not that one: the text is there alone.
  expect(await remake("language", "links")).toBeUndefined();
  expect(await remake("language", "echo")).toBeUndefined();
  await expect(code).toContainText("bound for");
  await expect(p.locator(".pg-check")).toHaveCount(0);
  // The page gives a file of its own: the menu has what still opens beside it.
  await p.evaluate((el) => Object.assign(el, { files: [{ name: "own.echo", text: "def own" }] }));
  await expect(p.locator(".pg-example")).toHaveText(["Plain"]);
  await p.locator(".pg-examples").press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(p.locator(".cm-line")).toHaveText("alone");

  // Where edits are kept, one is the example's: the next visit begins with the page's own program.
  const kept = page.locator("#kept");
  await open(kept);
  await kept.locator(".cm-content").press("ControlOrMeta+End");
  await page.keyboard.type("you");
  await openPage(page, `${FULL}/whole.html`);
  await shows(kept, false);
  await open(kept);
  await expect(kept.locator(".cm-content")).toContainText("bound for you");
});

for (const rung of ["full", "plain"])
  test(`Undo writes nothing of the program before into the one that was opened in its place, on ${rung} (D263)`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await wholePage(page, { p: `storage="local" editor="${rung}"` });
    const p = page.locator("#p");
    const editor = p.locator(rung === "plain" ? "textarea" : ".cm-content");
    type Pg = { code: string; feature(name: string): Promise<Store> };
    type Store = { key: string; openKey(key: string, code: string): Promise<void> };
    type Host = { ready: Promise<Pg> };
    const code = () => p.evaluate(async (el) => (await (el as unknown as Host).ready).code);
    // `Plain`: with other hidden code the whole `plain` editor is made anew, and has no history then.
    const open = async () => {
      await p.locator(".pg-examples").press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect.poll(code).toBe("alone");
    };
    /** A step of the editor's own is there at once. */
    const undone = async (then: string) => {
      await editor.press("ControlOrMeta+z");
      expect(await code()).toBe(then);
    };
    await editor.press("ControlOrMeta+End");
    await page.keyboard.type(" work");
    await editor.press("ControlOrMeta+a");
    await page.keyboard.press("Delete");
    await expect.poll(code).toBe("");
    await open();
    await undone("alone");

    // The reader's own again, by the page's menu, after a Reset of the example.
    await editor.press("ControlOrMeta+End");
    await page.keyboard.type("you");
    await p.locator(".pg-reset").click();
    await expect.poll(code).toBe("mine");
    await p.evaluate(async (el) => {
      const store = await (await (el as unknown as Host).ready).feature("storage");
      await store.openKey(store.key, "mine");
    });
    await expect.poll(code).toBe("");
    await undone("");
    // What is typed since is a step as ever.
    await page.keyboard.type("1");
    expect(await code()).toBe("1");
    await undone("");
  });

test("Back brings the reader's own program, not the text of an example that was open in its place (D263)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The page is loaded again, and the browser gives back what its form had.
  const { shows, open } = await wholePage(
    page,
    { kept: 'storage="local"', fresh: 'storage="local"' },
    { "cache-control": "no-store" },
  );
  const [kept, fresh] = [page.locator("#kept"), page.locator("#fresh")];
  const type = async (p: Locator, text: string) => {
    await p.locator(".cm-content").press("ControlOrMeta+End");
    await page.keyboard.type(text);
  };
  await type(kept, " work");
  await open(kept);
  await type(kept, "you");
  await open(fresh);
  await type(fresh, "her");
  await openPage(page, `${FULL}/element.html`);
  await page.goBack();
  await expect(kept.locator(".cm-content")).toHaveText("mine work");
  await shows(fresh, false);
  // What a form had comes late.
  await page.waitForTimeout(500);
  await expect(kept.locator(".cm-content")).toHaveText("mine work");
  await shows(fresh, false);
  await open(kept);
  await expect(kept.locator(".cm-content")).toContainText("bound for you");
});

test("the language's name shows whole or twelve letters of it, or not at all, and keeps its words and its direction", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const names: Record<string, string> = {
    en: "Lambda",
    ja: "Lambda (typed)",
    ar: "Lambda (typed)",
  };
  await serveFile(
    page,
    `${FULL}/name-site.js`,
    "text/javascript",
    `import { configure } from "/element/define.js";
configure({ titles: { echo: ${JSON.stringify(Object.fromEntries(Object.entries(names).map(([lang, name]) => [lang, { name }])))} } });`,
  );
  for (const [lang, words] of Object.entries(names)) {
    await servePage(
      page,
      `${FULL}/name.html`,
      `<!doctype html><html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>name</title><link rel="stylesheet" href="/element/static.css"><script type="module" src="/name-site.js"></script></head><body><main><paidia-playground id="p" language="echo" base="/"><pre><code>a</code></pre>${EXERCISE}</paidia-playground></main></body></html>`,
    );
    for (const width of [280, 320, 360, 420, 640]) {
      await page.setViewportSize({ width, height: 640 });
      await openPage(page, `${FULL}/name.html`);
      await expect(page.locator("#p .pg-language")).toHaveText(words);
      const name = await page.locator("#p .pg-language").evaluate((outer) => {
        const inner = outer.firstElementChild as HTMLElement;
        const [box, its] = [outer.getBoundingClientRect(), inner.getBoundingClientRect()];
        const twelve = Number.parseFloat(getComputedStyle(outer).fontSize) * 6;
        return {
          shown: its.top < box.bottom - 1,
          room: its.width >= twelve - 1 || inner.scrollWidth <= inner.clientWidth,
          high: box.height,
          direction: getComputedStyle(inner).direction,
        };
      });
      expect(name.direction).toBe("ltr");
      expect(name.high, `${lang} ${width}`).toBeLessThan(30);
      if (name.shown) expect(name.room, `${lang} ${width}`).toBe(true);
      if (width === 640) expect(name.shown).toBe(true);
      // The words of the buttons take all of it.
      if (width === 280 && lang === "ar") expect(name.shown).toBe(false);
    }
  }
});

test("an output that needs a place in the code has a button at its pane, and is no answer to Run", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${FULL}/places.html`,
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>places</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-playground id="p" language="places" base="/"><pre><code>a\nb</code></pre></paidia-playground></main></body></html>',
  );
  // The button's chunk does not come at first: a later draw asks for it again.
  let asked = 0;
  await page.route("**/chunks/pane-toolbar-*", (route) =>
    ++asked === 1 ? route.abort() : route.continue(),
  );
  await openPage(page, `${FULL}/places.html`);
  const p = page.locator("#p");
  const refresh = p.locator(".pg-output").getByRole("button", { name: "Refresh" });
  const activate = p.locator(".pg-toolbar").getByRole("button", { name: /^Activate/ });
  await expect(refresh).toBeVisible();
  expect(asked).toBeGreaterThan(1);
  // It has nothing to run: the button starts the language's tools, and goes once they run.
  await activate.click();
  await expect(p.locator(".pg-toolbar .pg-run")).toHaveCount(0);
  const node = (name: string) => p.locator(".pg-graph-node", { hasText: name });
  await expect(node("b")).toBeVisible();

  await p.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("c");
  await expect(p.locator('[part="outdated"]')).not.toHaveText("");
  await refresh.click();
  await expect(node("bc")).toBeVisible();

  // A stranger's text: Activate admits it for a check alone, so the output waits for its own press.
  await openPage(page, `${FULL}/places.html`);
  type Loads = { ready: Promise<{ loadText(text: string, options: object): void }> };
  await p.evaluate(async (el) =>
    (await (el as unknown as Loads).ready).loadText("x\ny", { provenance: "foreign" }),
  );
  await activate.click();
  await expect(p.locator(".pg-toolbar .pg-run")).toHaveCount(0);
  await expect(p).toHaveJSProperty("playground.state.server", "ready");
  await expect(p.locator(".pg-output")).toHaveText("Refresh");
  await refresh.click();
  await expect(node("y")).toBeVisible();
});
