/**
 * What every control has in common, on one page that draws each kind (docs/plan.md D118): the
 * toolbar's, an exercise's, the fields, the line a program waits on, the question about a remote, the
 * files, the items' and a `<paidia-control>`'s. A button has the class and the part of all of them and
 * its own; a control is as high as the token says and as a finger needs, and has a border that forced
 * colours paint.
 */
import { expect, type Page, test } from "@playwright/test";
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
<paidia-control id="one" for="all" name="copy"></paidia-control>`;

const SITE = `import { configure } from "/element/define.js";
configure({ remotes: { far: { url: "wss://far.example/", ticket: async () => "t", prefer: "remote" } }, sandbox: { consent: "ask" } });`;

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>controls</title>
<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/element/static.css"><link rel="stylesheet" href="/controls-site.css">
<script type="module" src="/controls-site.js"></script></head><body><main>${BODY}</main></body></html>`;

/** Opens the page, and every kind of control on it. */
async function open(page: Page, css = ""): Promise<void> {
  await page.addInitScript(() => {
    if (typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending !== "function")
      Object.defineProperty(WebAssembly, "Suspending", { value: () => {}, configurable: true });
  });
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
    [...document.querySelectorAll("main > *")].flatMap((el) =>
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
