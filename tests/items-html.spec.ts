/**
 * `itemsToHtml` and `renderStatic` (docs/plan.md D86) in three browsers: items whose text is
 * markup, and class names and attributes with quotes, stay inert when the HTML is parsed.
 */
import { expect, test } from "@playwright/test";
import { itemsToHtml } from "../packages/data/items-html.ts";
import { renderStatic } from "../packages/static/index.ts";

const HOSTILE = [
  "<script>window.pwned = 1</script>",
  '"><img src=x onerror="window.pwned = 2">',
  '<svg onload="window.pwned = 3"></svg>',
];

const items = HOSTILE.flatMap((text) => [
  { kind: "text/plain", data: text },
  { kind: "text/x-ansi", data: { stream: "stdout", text: `\u001b[31m${text}\u001b[0m` } },
  {
    kind: "application/vnd.playground.code+json",
    data: { language: text, text },
  },
  {
    kind: "application/vnd.playground.table+json",
    data: { columns: [text], rows: [[text, null]] },
  },
  {
    kind: "application/vnd.playground.diagnostics+json",
    data: [
      {
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
        message: text,
      },
    ],
  },
  {
    kind: "application/vnd.playground.verdicts+json",
    data: [{ name: text, ok: false, message: text }],
  },
  {
    kind: "application/vnd.playground.tree+json",
    data: { label: text, kind: text, children: [{ label: text }] },
  },
  { kind: "text/html", data: text },
  { kind: "image/svg+xml", data: text },
]);

test("hostile item data stays inert in the page", { tag: "@cross-browser" }, async ({ page }) => {
  const html = renderStatic(
    {
      language: "echo",
      code: HOSTILE.join("\n"),
      markers: `{1} "<script>" ins="<img"`,
      outputs: [{ snapshot: 1, output: "run", language: "echo", items, status: "ok" }],
      attributes: { title: HOSTILE[1] as string, label: HOSTILE[0] as string },
    },
    { highlight: () => [{ from: 0, to: 3, classes: HOSTILE[1] as string }] },
  );
  await page.setContent(`<!doctype html><body>${html}</body>`);
  const found = await page.evaluate(() => ({
    pwned: (window as unknown as { pwned?: number }).pwned,
    scripts: document.querySelectorAll("script").length,
    imgs: document.querySelectorAll("img, svg, iframe, object").length,
    handlers: [...document.querySelectorAll("*")].filter((el) =>
      el.getAttributeNames().some((a) => a.startsWith("on") || a === "style"),
    ).length,
    text: document.body.textContent ?? "",
    elements: [...new Set([...document.querySelectorAll("*")].map((e) => e.localName))].sort(),
  }));
  expect(found.pwned).toBeUndefined();
  expect(found.scripts).toBe(0);
  expect(found.imgs).toBe(0);
  expect(found.handlers).toBe(0);
  // The text of an item is shown as text.
  expect(found.text).toContain("<script>window.pwned = 1</script>");
  // Only the fixed set of tags was made.
  const allowed = new Set([
    "html",
    "head",
    "body",
    "paidia-playground",
    "pre",
    "code",
    "mark",
    "ins",
    "span",
    "template",
    "div",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "ul",
    "li",
    "details",
    "summary",
  ]);
  expect(found.elements.filter((tag) => !allowed.has(tag))).toEqual([]);
});

test("itemsToHtml alone is inert in a div", { tag: "@cross-browser" }, async ({ page }) => {
  await page.setContent(`<!doctype html><div id="out">${itemsToHtml(items)}</div>`);
  expect(
    await page.evaluate(() => (window as unknown as { pwned?: number }).pwned),
  ).toBeUndefined();
  expect(await page.locator("#out img, #out script, #out svg").count()).toBe(0);
});
