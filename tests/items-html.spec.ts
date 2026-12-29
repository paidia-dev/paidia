/**
 * `itemsToHtml` and `renderStatic` (docs/plan.md D86) in three browsers: items whose text is
 * markup, and class names and attributes with quotes, stay inert when the HTML is parsed. And the
 * view of an image of pixels (D168): the browser decides what decodes and what box it has.
 */
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { escapeText, itemsToHtml } from "../packages/data/items-html.ts";
import { MAX_IMAGE_DATA_LENGTH } from "../packages/protocol/index.ts";
import { renderStatic } from "../packages/static/index.ts";
import { FULL, NONE, openPage, servePage } from "./sites.ts";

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
  // As markup, which refuses the formula, and as the text it is.
  ...[text, escapeText(text)].map((inner) => ({
    kind: "application/mathml+xml",
    data: { mathml: `<math><mtext>${inner}</mtext></math>`, alt: text },
  })),
  { kind: "application/vnd.playground.file+json", data: { name: text, base64: "" } },
  { kind: "text/html", data: text },
  { kind: "image/svg+xml", data: text },
  { kind: "audio/flac", data: text, text },
  { kind: "audio/wav", data: { base64: "", alt: text, cues: [{ startMs: 0, text }] } },
  {
    kind: "application/vnd.playground.trace+json",
    data: {
      steps: [
        { title: text, items: [{ kind: "text/plain", data: text }] },
        {
          title: text,
          items: [
            {
              kind: "application/vnd.playground.table+json",
              data: { columns: [text], rows: [[text]] },
            },
          ],
        },
      ],
      more: true,
    },
  },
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
    "ol",
    "li",
    "details",
    "summary",
    "p",
    "bdi",
    "math",
    "mtext",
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

/** One image of 40 by 20 pixels, in each format. */
const PIXELS = {
  "image/png":
    "iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAYAAAD/Rn+7AAAAQUlEQVR4AezSsQ0AAAREUVGa2Ii2YojfKL5EeYk8l9Wznzfj+XggfZCCClIBmreDClIBmreDClIBmreDClIBmj8AAAD///V9Jp0AAAAGSURBVAMAELZbkfnvmR4AAAAASUVORK5CYII=",
  "image/jpeg":
    "/9j/2wBDAFA3PEY8MlBGQUZaVVBfeMiCeG5uePWvuZHI////////////////////////////////////////////////////2wBDAVVaWnhpeOuCguv/////////////////////////////////////////////////////////////////////////wAARCAAUACgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAL/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAP/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCAFkQAAAAAAAAAH//Z",
  "image/webp":
    "UklGRkYAAABXRUJQVlA4IDoAAABwAwCdASooABQAP3G202I0rqomJWgCkC4JZwDDYoAANa6ztAAA/tDK91xjtVfmviBc8McV9hCi/AAA",
};

type Box = [width: number, height: number, naturalWidth: number];

test("an image of pixels has its box before it decodes, its name, and its text when it is broken or too large", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The blob URLs the page holds: made and not yet revoked.
  await page.addInitScript(() => {
    const held = new Set<string>();
    (window as unknown as { held: Set<string> }).held = held;
    const { createObjectURL, revokeObjectURL } = URL;
    URL.createObjectURL = (blob: Blob) => {
      const url = createObjectURL.call(URL, blob);
      held.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      held.delete(url);
      revokeObjectURL.call(URL, url);
    };
  });
  await servePage(
    page,
    `${FULL}/images.html`,
    '<!doctype html><html lang="en"><head><title>Images</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-output></paidia-output></main></body></html>',
  );
  await openPage(page, `${FULL}/images.html`);
  const jpeg = PIXELS["image/jpeg"];
  const box = { width: 20, height: 10 };
  const items = [
    ...Object.entries(PIXELS).map(([kind, base64]) => ({
      kind,
      data: { base64, alt: kind, ...box },
    })),
    { kind: "image/jpeg", data: { base64: jpeg, alt: "wide", width: 8000, height: 4000 } },
    // No box of its own: the file's.
    { kind: "image/webp", data: { base64: PIXELS["image/webp"], alt: "bare" } },
    // A box that is not in the file's proportions stays as it is.
    {
      kind: "image/png",
      data: { base64: PIXELS["image/png"], alt: "square", width: 30, height: 30 },
    },
    // As long as the protocol takes: what follows the end of the file is ignored.
    {
      kind: "image/jpeg",
      data: { base64: jpeg.padEnd(MAX_IMAGE_DATA_LENGTH, "A"), alt: "long", ...box },
    },
    {
      id: "broken",
      kind: "image/png",
      data: { base64: PIXELS["image/png"].slice(0, 40), alt: "what the plot says", ...box },
    },
  ];
  // Each image's box and natural width as it is put in, and once it is decoded, by its `alt`.
  const { first, last, pane } = await page.evaluate(async (list) => {
    const el = document.querySelector("paidia-output") as HTMLElement & { items: object[] };
    // With no playground it draws nothing until the page gives it items, be it none.
    el.items = [];
    while (!el.shadowRoot) await new Promise((done) => setTimeout(done, 10));
    const root = el.shadowRoot;
    const measure = (img: HTMLImageElement): Box => {
      const { width, height } = img.getBoundingClientRect();
      return [Math.round(width), Math.round(height), img.naturalWidth];
    };
    const first: Record<string, Box> = {};
    const images: HTMLImageElement[] = [];
    const watch = new MutationObserver(() => {
      for (const img of root.querySelectorAll("img"))
        if (!images.includes(img)) {
          images.push(img);
          first[img.alt] = measure(img);
        }
    });
    watch.observe(root, { childList: true, subtree: true });
    el.items = list;
    while (images.length < list.length) await new Promise((done) => setTimeout(done, 10));
    watch.disconnect();
    const last: Record<string, Box> = {};
    for (const img of images)
      await img.decode().then(
        () => {
          last[img.alt] = measure(img);
        },
        () => {},
      );
    const pane = root.querySelector(".pg-item-frame") as HTMLElement;
    return { first, last, pane: Math.round(pane.getBoundingClientRect().width) };
  }, items);
  const boxes = (naturalWidth: number) => ({
    ...Object.fromEntries(
      [...Object.keys(PIXELS), "long"].map((alt) => [alt, [20, 10, naturalWidth]]),
    ),
    wide: [pane, Math.round(pane / 2), naturalWidth],
    bare: [40, 20, naturalWidth],
    square: [30, 30, naturalWidth],
  });
  expect(first).toEqual({ ...boxes(0), "what the plot says": [20, 10, 0] });
  expect(last).toEqual(boxes(40));
  await expect(page.getByRole("img", { name: "wide" })).toBeVisible();
  // Broken bytes: the text, and no image.
  await expect(page.getByText("what the plot says")).toBeVisible();
  await expect(page.getByRole("img")).toHaveCount(7);

  // Other bytes in the broken image's place are drawn, and no URL outlives its image.
  const show = (list: object[]) =>
    page.evaluate((next) => {
      (document.querySelector("paidia-output") as HTMLElement & { items: object[] }).items = next;
    }, list);
  const held = () => page.evaluate(() => (window as unknown as { held: Set<string> }).held.size);
  expect(await held()).toBe(8);
  await show([{ ...items.at(-1), data: { base64: PIXELS["image/png"], alt: "mended" } }]);
  await expect(page.getByRole("img", { name: "mended" })).toBeVisible();
  await expect(page.getByRole("img")).toHaveCount(1);
  expect(await held()).toBe(1);
  // One pixel row too many in the header: the browser never sees the file, and the reader is told.
  const large = Buffer.from(PIXELS["image/png"], "base64");
  large.writeUInt32BE(8192, 16);
  large.writeUInt32BE(8193, 20);
  const tooLarge = { base64: large.toString("base64"), alt: "a map" };
  await show([{ id: "broken", kind: "image/png", data: tooLarge }]);
  await expect(page.locator("paidia-output")).toHaveText(
    /a map\s*Image not shown: too many pixels\./,
  );
  await expect(page.locator("paidia-output").locator("img")).toHaveCount(0);
  expect(await held()).toBe(0);
  await show([{ ...items.at(-1), data: { base64: PIXELS["image/png"], alt: "mended" } }]);
  await expect(page.getByRole("img", { name: "mended" })).toBeVisible();
  await expect(page.locator("paidia-output")).toHaveText("");
  // A file whose size cannot be read: its text alone, and the browser never sees it either.
  const odd = Buffer.from(PIXELS["image/png"], "base64").toString("latin1");
  const unread = Buffer.from(odd.replace("IHDR", "prVt"), "latin1").toString("base64");
  await show([
    { id: "a", kind: "image/png", data: { base64: unread, alt: "unread" } },
    { id: "b", kind: "image/png", data: { base64: unread, alt: "" } },
  ]);
  await expect(page.locator("paidia-output")).toHaveText("unread");
  await expect(page.locator("paidia-output").locator("p")).toHaveCount(1);
  expect(await held()).toBe(0);
  await show([]);
  await expect(page.getByRole("img")).toHaveCount(0);
  expect(await held()).toBe(0);
});

test("an item whose kind nothing here draws shows its text, in the pane and in a page without scripts (D211)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const wave = { kind: "audio/flac", data: "", text: `a beep\n${HOSTILE[1]}` };
  const own = { kind: "application/vnd.acme.sound+json", data: {}, text: "a hum" };
  await servePage(
    page,
    `${FULL}/kinds.html`,
    `<!doctype html><html lang="en"><head><title>Kinds</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-output></paidia-output><div id="static">${itemsToHtml([wave, own])}</div></main></body></html>`,
  );
  await openPage(page, `${FULL}/kinds.html`);
  await expect(page.locator("#static > .pg-item-text")).toHaveText([wave.text, own.text]);
  await page.evaluate(
    (items) => {
      (document.querySelector("paidia-output") as HTMLElement & { items: object[] }).items = items;
    },
    [wave, own],
  );
  const pane = page.locator("paidia-output");
  await expect(pane.locator(".pg-item-text")).toHaveText([wave.text, own.text]);
  await expect(pane.locator(".pg-item-unknown, img")).toHaveCount(0);
});

test("a long table is in pages and sorts by its heads, by pointer and by key; a short one has neither (D194)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${FULL}/long-table.html`,
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Tables</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-output></paidia-output></main></body></html>',
  );
  await openPage(page, `${FULL}/long-table.html`);
  const el = page.locator("paidia-output");
  const show = (columns: string[], rows: unknown[][], word?: string) =>
    el.evaluate(
      (e, data) => {
        const kind = "application/vnd.playground.table+json";
        (e as HTMLElement & { items: object[] }).items = [{ id: "t", kind, data }];
      },
      { columns, rows, ...(word ? { null: word } : {}) },
    );
  // 250 rows: numbers, one of them as text and one missing; words; numbers beside a word.
  const rows = Array.from({ length: 250 }, (_, i) => {
    const n = (i * 7) % 250;
    return [n === 9 ? "9" : n === 8 ? null : n, `w${n}`, n === 5 ? "five" : n];
  });
  const column = (n: number) => el.locator(`tbody td:nth-child(${n})`);
  const first = (n: number) =>
    column(n).evaluateAll((cells) => cells.slice(0, 4).map((c) => c.textContent));
  const head = (name: string) => el.getByRole("columnheader", { name, exact: true });

  await show(["n", "word", "mixed", ""], rows.slice(0, 100));
  await expect(el.locator("tbody tr")).toHaveCount(100);
  await expect(el.getByRole("button")).toHaveCount(0);

  await show(["n", "word", "mixed", ""], rows);
  const status = el.getByRole("status");
  await expect(status).toHaveText("Rows 1–100 of 250");
  await expect(el.locator("tbody tr")).toHaveCount(100);
  // A head without a name sorts nothing.
  await expect(el.locator("th button")).toHaveCount(3);

  // By key to the end, where the button keeps the focus and does no more.
  const next = el.getByRole("button", { name: "Next rows" });
  const previous = el.getByRole("button", { name: "Previous rows" });
  await expect(previous).toBeDisabled();
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("Rows 101–200 of 250");
  await page.keyboard.press("Space");
  await expect(status).toHaveText("Rows 201–250 of 250");
  await expect(el.locator("tbody tr")).toHaveCount(50);
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("Rows 201–250 of 250");

  // Numbers as numbers, the missing one last both ways; the third press gives the program's order.
  await head("n").getByRole("button").click();
  await expect(head("n")).toHaveAttribute("aria-sort", "ascending");
  await expect(status).toHaveText("Rows 1–100 of 250");
  expect(await first(1)).toEqual(["0", "1", "2", "3"]);
  await page.keyboard.press("Enter");
  await expect(head("n")).toHaveAttribute("aria-sort", "descending");
  expect(await first(1)).toEqual(["249", "248", "247", "246"]);
  for (let i = 0; i < 2; i++) await next.click();
  await expect(column(1).last()).toHaveText("");
  // What the reader chose stays when the program sends the table anew.
  await show(["n", "word", "mixed", ""], rows.concat([[1000, "new", 0]]));
  await expect(status).toHaveText("Rows 201–251 of 251");
  for (let i = 0; i < 2; i++) await previous.click();
  expect(await first(1)).toEqual(["1000", "249", "248", "247"]);
  await head("n").getByRole("button").click();
  await expect(el.locator("[aria-sort]")).toHaveCount(0);
  expect(await first(1)).toEqual(["0", "7", "14", "21"]);
  // A column with one word in it is sorted as words.
  await head("mixed").getByRole("button").click();
  expect(await first(3)).toEqual(["0", "0", "1", "10"]);

  await test.step("a cell without a value says its table's word, and is told from the same text (D236)", async () => {
    await show(["a"], [[null], [""], ["NULL"]], "NULL");
    expect(await first(1)).toEqual(["NULL", "", '"NULL"']);
    await expect(column(1).locator(".pg-null")).toHaveCount(1);
    await expect(column(1).first().locator(".pg-null")).toHaveCSS("font-style", "italic");
    await show(["a"], [[null], ["NULL"]]);
    expect(await first(1)).toEqual(["", "NULL"]);
    await show(["n", "word", "mixed", ""], rows, "NULL");
  });

  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
  // On paper: the rows that are shown, how many there are, the heads as words, and no button.
  await page.emulateMedia({ media: "print" });
  await expect(status).toBeVisible();
  await expect(next).toBeHidden();
  await expect(head("word").getByText("word")).toBeVisible();
});

test("an item's words name their language, and the page's words beside them do not, in the pane as in the copy (D266)", async ({
  page,
}) => {
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
  const kind = (name: string) => `application/vnd.playground.${name}+json`;
  const spoken = [
    { kind: "text/plain", data: "text" },
    { kind: "text/x-ansi", data: { stream: "stderr", text: "stderr" } },
    { kind: kind("code"), data: { language: "text", text: "code" } },
    { kind: kind("table"), data: { columns: ["head"], rows: [["cell"]] } },
    { kind: kind("tree"), data: { label: "root", children: [{ label: "leaf" }] } },
    { kind: kind("state"), data: { groups: [{ title: "group", cells: [{ value: "value" }] }] } },
    { kind: kind("diagnostics"), data: [{ range, message: "message" }] },
    { kind: kind("verdicts"), data: [{ name: "test", ok: false, message: "why", got: "got it" }] },
    { kind: kind("trace"), data: { steps: [{ title: "step", items: [] }] } },
    { kind: "application/mathml+xml", data: { mathml: "<math><mi>x</mi></math>", alt: "x" } },
    { kind: "audio/wav", data: { base64: "UklGRgAAAABXQVZF", alt: "sound" } },
  ].map((item) => ({ ...item, lang: "fr" }));
  await servePage(
    page,
    `${FULL}/spoken.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Spoken</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-output></paidia-output><section>${itemsToHtml(spoken)}</section></main></body></html>`,
  );
  await openPage(page, `${FULL}/spoken.html`);
  await page.locator("paidia-output").evaluate((e, items) => {
    (e as HTMLElement & { items: object[] }).items = items;
  }, spoken);
  /** The texts under `lang="fr"`, each once, in their order. */
  const french = (root: string) =>
    page.locator(root).evaluate((e) => {
      const all = document.createTreeWalker(e.shadowRoot ?? e, NodeFilter.SHOW_TEXT);
      const said = new Set<string>();
      while (all.nextNode()) {
        const text = all.currentNode.textContent?.trim();
        if (text && all.currentNode.parentElement?.closest("[lang]")?.getAttribute("lang") === "fr")
          said.add(text);
      }
      return [...said];
    });
  const words = [
    ...["text", "stderr", "code", "head", "cell", "root", "leaf", "group", "value", "message"],
    ...["test", "why", "got it", "step", "x", "sound"],
  ];
  expect(await french("section")).toEqual(words);
  await expect.poll(() => french("paidia-output")).toEqual(words);
  // Where the page gives the name, the item's language is not on it, nor an empty one.
  const named = [
    { kind: "image/svg+xml", data: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"/>' },
    { kind: "text/plain", data: "tagged", id: "t", tags: [{ id: "a", from: 0, to: 6 }] },
    { kind: kind("table"), data: { columns: [""], rows: [["cell"]] } },
  ].map((item) => ({ ...item, lang: "fr" }));
  await page.locator("paidia-output").evaluate((e, items) => {
    (e as HTMLElement & { items: object[] }).items = items;
  }, named);
  const output = page.locator("paidia-output");
  await expect(output.locator("img").first()).toBeAttached();
  await expect.poll(() => french("paidia-output")).toEqual(["tagged", "cell"]);
  await expect(output.locator(":is(img, pre, table)[lang]")).toHaveCount(0);
});

test("the numbers of a table stand under one another, a date is whole, and prose is more than a word wide (D194)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await servePage(
    page,
    `${FULL}/ledger.html`,
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Ledger</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-output></paidia-output></main></body></html>',
  );
  await openPage(page, `${FULL}/ledger.html`);
  const output = page.locator("paidia-output");
  const about = "What there was in the account at the very start of the month";
  await output.evaluate((e, about) => {
    const rows = [
      ["2026-09-01", about, "640.00 EUR", "Assets:Bank", 1640],
      ["2026-09-02", about, "-1,420.00 EUR", "Expenses:Rent", 7],
    ];
    const columns = ["Date", "Narration", "Position", "Account", "Balance of all the accounts"];
    (e as HTMLElement & { items: object[] }).items = [
      { kind: "application/vnd.playground.table+json", data: { columns, rows } },
    ];
  }, about);
  const cells = output.locator("td");
  await expect(cells).toHaveCount(10);
  for (const dir of ["ltr", "rtl"]) {
    await page.evaluate((dir) => {
      document.documentElement.dir = dir;
    }, dir);
    /** Of the text of each head and cell: where its last line ends at the right, the space from there, and its lines. */
    const texts = await output.locator("th, td").evaluateAll((all) =>
      all.map((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        const boxes = [...range.getClientRects()];
        const right = boxes.at(-1)?.right ?? 0;
        const space = cell.getBoundingClientRect().right - right;
        return { right, space, lines: new Set(boxes.map((box) => box.top)).size };
      }),
    );
    const [, , position, , balance, date, words, first, , small, , , second, , large] = texts;
    for (const [a, b] of [
      [first, second],
      [small, large],
      [position, first],
      [balance, small],
    ])
      expect(Math.abs((a?.right ?? 0) - (b?.right ?? 9)), dir).toBeLessThan(1);
    expect(Math.abs((first?.space ?? 0) - (date?.space ?? 9)), dir).toBeLessThan(1);
    // The first column begins where the table does.
    if (dir === "rtl") expect(date?.space).toBeLessThan(1);
    expect([date?.lines, first?.lines, second?.lines]).toEqual([1, 1, 1]);
    expect(words?.lines, "of 60 letters").toBeLessThan(7);
  }
});

test("a value reads in its own direction on a page from right to left, in the pane and in a build's copy (D81)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const values = ["[1, 2, 3]", "-5", "f(x) = y;"];
  const kind = (name: string, data: object) => ({
    kind: `application/vnd.playground.${name}+json`,
    data,
  });
  const at = { line: 0, character: 0 };
  const shown = [
    kind("table", { columns: values, rows: [values] }),
    kind("tree", { label: values[0], children: values.map((label) => ({ label })) }),
    kind("verdicts", [
      ...values.map((name) => ({ name, ok: false, message: name, expected: name })),
    ]),
    kind("diagnostics", [
      ...values.map((message) => ({ range: { start: at, end: at }, message, code: message })),
    ]),
    kind("state", {
      groups: values.map((v) => ({ title: v, cells: [{ name: v, value: v, was: v, note: v }] })),
    }),
    kind("trace", { steps: [{ title: values[0], items: [] }] }),
  ];
  await servePage(
    page,
    `${FULL}/from-the-right.html`,
    `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>right</title><link rel="stylesheet" href="/element/static.css"><script type="module" src="/element/define.js"></script></head><body><main><paidia-output></paidia-output><div class="pg-static-output">${itemsToHtml(shown)}</div></main></body></html>`,
  );
  await openPage(page, `${FULL}/from-the-right.html`);
  await page.locator("paidia-output").evaluate((e, items) => {
    (e as HTMLElement & { items: object[] }).items = items;
  }, shown);
  for (const place of ["paidia-output .pg-output", ".pg-static-output"]) {
    /** Each value that is seen, with "turned" where its last character stands before its first. */
    const read = () =>
      page.locator(place).evaluate((root, values) => {
        const all = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const found: string[] = [];
        for (let text = all.nextNode() as Text | null; text; text = all.nextNode() as Text | null) {
          const value = text.data.trim();
          if (!values.includes(value) || text.parentElement?.closest("details:not([open])"))
            continue;
          const from = text.data.indexOf(value);
          const [first, last] = [from, from + value.length - 1].map((i) => {
            const range = document.createRange();
            range.setStart(text as Text, i);
            range.setEnd(text as Text, i + 1);
            return range.getBoundingClientRect();
          }) as [DOMRect, DOMRect];
          const { className, tagName } = text.parentElement as Element;
          found.push(
            first.left < last.left ? "whole" : `turned: ${value} in ${tagName} ${className}`,
          );
        }
        return found;
      }, values);
    await expect.poll(read, place).toEqual(Array(41).fill("whole"));
  }
});

test("a formula is laid out by the browser and named by its words, which stand in for one that holds more (D194)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${FULL}/formulas.html`,
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Formulas</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-output></paidia-output></main></body></html>',
  );
  await openPage(page, `${FULL}/formulas.html`);
  const el = page.locator("paidia-output");
  const show = (formulas: [mathml: string, alt: string][]) =>
    el.evaluate((e, list) => {
      (e as HTMLElement & { items: object[] }).items = list.map(([mathml, alt]) => ({
        kind: "application/mathml+xml",
        data: { mathml, alt },
      }));
    }, formulas);

  const long = `<math><mrow>${"<mi>x</mi><mo>+</mo>".repeat(300)}<mi>y</mi></mrow></math>`;
  await show([
    [
      '<math xmlns="http://www.w3.org/1998/Math/MathML" onclick="window.pwned = 1"><mfrac href="javascript:window.pwned = 2"><mi>a</mi><mi>b</mi></mfrac></math>',
      "a over b",
    ],
    [long, "a long sum"],
    [
      `<math><mtable columnalign="right left">${["long", "s"]
        .map(
          (id) =>
            `<mtr><mtd><mi>${id}</mi><mo>+</mo></mtd><mtd><mtext>${id} too</mtext></mtd></mtr>`,
        )
        .join("")}</mtable></math>`,
      "two lines",
    ],
  ]);
  // MathML's elements, not HTML's unknown ones: the numerator is above the denominator.
  await expect(page.getByRole("math", { name: "a over b" })).toBeVisible();
  const [a, b] = await Promise.all(
    ["a", "b"].map((name) => el.getByText(name, { exact: true }).boundingBox()),
  );
  expect((a?.y ?? 0) + (a?.height ?? 0)).toBeLessThanOrEqual((b?.y ?? 0) + 1);
  expect(
    await el
      .locator("math")
      .first()
      .evaluate((e) => [e, ...e.querySelectorAll("*")].map((x) => x.getAttributeNames())),
  ).toEqual([["aria-label"], [], [], []]);
  // The columns of a table stand where `columnalign` puts them.
  const [left, right] = await Promise.all(
    ["left", "right"].map((side) =>
      el
        .locator(side === "right" ? "mi" : "mtext")
        .filter({ hasText: /^(long|s)( too)?$/ })
        .evaluateAll(
          (cells, side) =>
            cells.map((cell) => cell.getBoundingClientRect()[side as "left" | "right"]),
          side,
        ),
    ),
  );
  for (const edges of [left, right]) {
    expect(edges).toHaveLength(2);
    expect(Math.abs((edges?.[0] ?? 0) - (edges?.[1] ?? 9))).toBeLessThan(1.5);
  }
  // Not so what is in a cell: WebKit draws an operator that is aligned onto the letter beside it.
  const inCells = el.locator("mtd > *");
  expect(await inCells.evaluateAll((all) => all.map((e) => getComputedStyle(e).textAlign))).toEqual(
    Array(6).fill("center"),
  );
  // In a font for mathematics, the site's where it names one.
  const font = () =>
    el
      .locator("math")
      .first()
      .evaluate((e) => getComputedStyle(e).fontFamily);
  expect(await font()).toMatch(/Math.*, math$/);
  await el.evaluate((e) => e.style.setProperty("--pg-font-math", "Mine"));
  expect(await font()).toBe("Mine");
  // A wide one scrolls in its box, by key too, and the page does not.
  const boxes = el.locator(".pg-item-formula");
  await expect(boxes.nth(1)).toHaveAttribute("tabindex", "0");
  await expect(boxes.first()).not.toHaveAttribute("tabindex");
  await boxes.nth(1).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => boxes.nth(1).evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);

  // What would be markup, a link or an action in another reader's hands is the words.
  const refused = [
    '<math><mtext><img src="x" onerror="window.pwned = 3"/></mtext></math>',
    '<math><mtext></mtext><mglyph><style><!--</style><img title="--&gt;&lt;img src=x onerror=window.pwned=4&gt;"/></mglyph></math>',
    '<math><a href="javascript:window.pwned = 5"><mi>x</mi></a></math>',
    '<math><maction actiontype="statusline#https://example.com"><mi>x</mi></maction></math>',
    "<math><mi>x</math><script>window.pwned = 6</script>",
  ];
  await show(refused.map((mathml, i) => [mathml, `words ${i}`]));
  await expect(boxes).toHaveText(refused.map((_, i) => `words ${i}`));
  expect(await boxes.evaluateAll((all) => all.map((e) => e.childElementCount))).toEqual(
    refused.map(() => 0),
  );
  expect(
    await page.evaluate(() => (window as unknown as { pwned?: number }).pwned),
  ).toBeUndefined();
});

test("what replaces an image keeps its place: no late event of the old file, no move to the old box", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${FULL}/replaced.html`,
    '<!doctype html><html lang="en"><head><title>Replaced</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-output></paidia-output></main></body></html>',
  );
  await openPage(page, `${FULL}/replaced.html`);
  const png = (base64: string, alt: string) => ({
    id: "one",
    kind: "image/png",
    data: { base64, alt },
  });
  const good = PIXELS["image/png"];
  const seen = await page.evaluate(
    async ({ first, broken }) => {
      const el = document.querySelector("paidia-output") as HTMLElement & { items: object[] };
      el.items = [];
      while (!el.shadowRoot) await new Promise((done) => setTimeout(done, 10));
      const root = el.shadowRoot;
      const frame = () => new Promise(requestAnimationFrame);
      const image = () => root.querySelector("img") as HTMLImageElement | null;
      const text = () => root.querySelector(".pg-item-frame")?.textContent;
      const drawn = async () => {
        while (!image()?.naturalWidth) await frame();
      };
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 80;
      const square = canvas.toDataURL("image/png").split(",")[1];
      const other = { ...first, data: { base64: square, alt: "square" } };
      // Another file in the image's place, broken or good, and text in that one's in the same task.
      const texts: (string | null | undefined)[] = [];
      for (const item of [broken, other]) {
        el.items = [first];
        await drawn();
        el.items = [item];
        el.items = [{ id: "one", kind: "text/plain", data: "the text" }];
        while (!text()) await frame();
        for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done, 20));
        texts.push(text());
      }
      // Another shape in the image's place, and an update of the pane before it has loaded.
      el.items = [first];
      await drawn();
      const boxes = new Set<string>();
      const measure = () => {
        const at = image()?.getBoundingClientRect();
        boxes.add(`${at?.width}x${at?.height}`);
      };
      const loaded = new Promise((done) => image()?.addEventListener("load", done));
      el.items = [other];
      measure();
      el.items = [{ ...other }];
      measure();
      await loaded;
      for (let i = 0; i < 3; i++) {
        measure();
        await frame();
      }
      // The old file's error after the new one was set: the image shows once it has loaded.
      el.items = [first];
      await drawn();
      el.items = [other];
      image()?.dispatchEvent(new Event("error"));
      const late = [text()];
      for (let i = 0; i < 250 && !image(); i++) await new Promise((done) => setTimeout(done, 20));
      late.push(image()?.alt);
      return { texts, boxes: [...boxes], late };
    },
    { first: png(good, "good"), broken: png(good.slice(0, 40), "broken") },
  );
  expect(seen).toEqual({
    texts: ["the text", "the text"],
    boxes: ["80x80"],
    late: ["square", "square"],
  });
});

test("an SVG item opens as no page: its address is taken back once the image has it, which stays drawn (D244)", {
  tag: "@cross-browser",
}, async ({ page, context }) => {
  // A page without a policy: nothing but the address keeps the file's script from running as the site's.
  await page.route(`${NONE}/svg.html`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="en"><head><title>SVG</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-output id="a"></paidia-output><div hidden><paidia-output id="b"></paidia-output></div></main></body></html>',
    }),
  );
  await openPage(page, `${NONE}/svg.html`);
  await page.evaluate(() => {
    const data =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20" width="40" height="20"><rect width="40" height="20" fill="var(--pg-fg)"/><script>localStorage.setItem("ran", document.URL)</script></svg>';
    for (const id of ["a", "b"])
      Object.assign(document.getElementById(id) as HTMLElement, {
        items: [{ kind: "image/svg+xml", data }],
      });
  });
  const look = (color: string) =>
    page.evaluate((fg) => document.documentElement.style.setProperty("--pg-fg", fg), color);
  /** The middle pixel of an image, drawn at five times its size. */
  const pixel = (id: string) =>
    page.locator(`#${id} img.pg-item-svg`).evaluate((image: HTMLImageElement) => {
      const canvas = document.createElement("canvas");
      canvas.width = 200;
      canvas.height = 100;
      const context = canvas.getContext("2d");
      context?.drawImage(image, 0, 0, 200, 100);
      return [...(context?.getImageData(100, 50, 1, 1).data ?? [])].slice(0, 3).join();
    });
  const other = await context.newPage();
  for (const [color, seen] of [
    ["rgb(200, 0, 0)", "200,0,0"],
    ["rgb(0, 0, 200)", "0,0,200"],
  ] as const) {
    await look(color);
    await expect.poll(() => pixel("a")).toBe(seen);
    const addresses = await page.evaluate(() =>
      ["a", "b"].flatMap((id) =>
        [...(document.getElementById(id)?.shadowRoot?.querySelectorAll("img") ?? [])].map(
          (image) => image.src,
        ),
      ),
    );
    expect(addresses).toHaveLength(4);
    // Each browser reads an address that stands, and none that was taken back.
    const read = (address: string) =>
      page.evaluate(
        (url) =>
          fetch(url).then(
            () => "read",
            () => "gone",
          ),
        address,
      );
    expect(await read(await page.evaluate(() => URL.createObjectURL(new Blob(["x"]))))).toBe(
      "read",
    );
    for (const address of addresses) {
      expect(address).toMatch(/^blob:/);
      await expect.poll(() => read(address)).toBe("gone");
      await openPage(other, address).catch(() => {});
    }
  }
  expect(await page.evaluate(() => localStorage.getItem("ran"))).toBeNull();
  // The one that was hidden as it loaded is there once it is shown.
  await page.evaluate(() => document.querySelector("div[hidden]")?.removeAttribute("hidden"));
  await expect.poll(() => pixel("b")).toBe("0,0,200");
});

test("a tree deeper than a page can draw is its first levels and a line that says so, in a trace's step too (D244)", async ({
  page,
}) => {
  await servePage(
    page,
    `${FULL}/deep.html`,
    '<!doctype html><html lang="en"><head><title>Deep</title><script type="module" src="/element/define.js"></script></head><body><main><button>Press</button><paidia-output></paidia-output></main></body></html>',
  );
  for (const levels of [450, 3000])
    for (const inStep of [false, true]) {
      await openPage(page, `${FULL}/deep.html`);
      await page.evaluate(
        ([levels, inStep]) => {
          let data: object = { label: "last" };
          for (let i = 1; i < (levels as number); i++)
            data = { label: `node ${i}`, children: [data] };
          const tree = { kind: "application/vnd.playground.tree+json", data };
          const trace = {
            kind: "application/vnd.playground.trace+json",
            data: { steps: [{ items: [tree] }] },
          };
          Object.assign(document.querySelector("paidia-output") as HTMLElement, {
            items: [inStep ? trace : tree],
          });
        },
        [levels, inStep],
      );
      const output = page.locator("paidia-output");
      await expect(output.getByText("Showing the first 128 levels of the tree.")).toBeVisible();
      await expect(output.locator(".pg-item-tree li")).toHaveCount(128);
      const button = page.getByRole("button", { name: "Press" });
      await button.evaluate((b) => b.addEventListener("click", () => b.append("ed")));
      await button.click();
      await expect(page.getByRole("button", { name: "Pressed" })).toBeVisible();
    }
});

test("a stored output's file is saved by a press on a page with no playground, and by no script (D115)", async ({
  page,
}) => {
  await servePage(
    page,
    `${FULL}/stored.html`,
    '<!doctype html><html lang="en"><head><title>Stored</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-output></paidia-output></main></body></html>',
  );
  await openPage(page, `${FULL}/stored.html`);
  await page.evaluate(() => {
    const data = { name: "a.txt", base64: "aGkK" };
    Object.assign(document.querySelector("paidia-output") as HTMLElement, {
      items: [{ kind: "application/vnd.playground.file+json", data }],
    });
  });
  const saved: string[] = [];
  page.on("download", (download) => saved.push(download.suggestedFilename()));
  const button = page.getByRole("button", { name: "Download a.txt" });
  await button.evaluate((b: HTMLElement) => b.click());
  await button.click();
  await expect.poll(() => saved).toEqual(["a.txt"]);
});
