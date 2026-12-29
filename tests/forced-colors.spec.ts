/**
 * The browser's own colours in place of the page's (Windows' contrast themes; docs/plan.md D241). Emulating the
 * media query, as `controls.spec.ts` does, forces no colour: here Chromium is started with the flag that does, so
 * what is compared is what a reader sees. In a file of its own, since a flag is a browser's of its own.
 */
import { expect, test } from "@playwright/test";
import type { KINDS, KindData } from "../packages/protocol/index.ts";
import { FULL, openPage, serveFile, servePage } from "./sites.ts";

test.use({
  launchOptions: { args: ["--force-high-contrast", "--force-dark-mode"] },
  // Playwright's own values would take the flags' place.
  contextOptions: { forcedColors: null, colorScheme: null },
  viewport: { width: 900, height: 2400 },
});

/** Four samples of silence, 8000 a second. */
const WAV = "UklGRiwAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQgAAAAAAAAAAAAAAA==";
const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };
const at = { range, message: "a problem" };
/** One of each kind: a new kind fails the type check until it is here. */
const ITEMS: { [K in keyof typeof KINDS]: KindData<K> } = {
  "text/plain": "plain text",
  "text/x-ansi": { stream: "stderr", text: "\u001b[31mred\u001b[0m \u001b[2mdim\u001b[0m" },
  "application/vnd.playground.code+json": { language: "text", text: "let x = 1" },
  "application/vnd.playground.tree+json": { label: "root", children: [{ label: "leaf" }] },
  "application/vnd.playground.graph+json": {
    nodes: ["first", "second"].map((id) => ({ id, label: id })),
    edges: [{ from: "first", to: "second", label: "goes" }],
  },
  "application/vnd.playground.table+json": { columns: ["head"], rows: [["cell"]] },
  "application/vnd.playground.diagnostics+json": ([1, 2, 3, 4] as const).map((severity) => ({
    ...at,
    severity,
  })),
  "application/vnd.playground.goals+json": {
    goals: [
      {
        name: "case",
        hypotheses: [{ names: ["n"], type: { text: "nat" } }],
        conclusion: { text: "n = n" },
      },
    ],
  },
  "application/vnd.playground.verdicts+json": [
    { name: "adds", ok: true },
    { name: "subtracts", ok: false, message: "it does not", expected: "3", got: "4" },
  ],
  "application/vnd.playground.state+json": {
    groups: [
      { title: "Registers", cells: [{ name: "rax", value: "6", was: "2", note: "0x6" }] },
      { layout: "stack", cells: [{ value: "0x401023", note: "fact+15" }, { value: "3" }] },
    ],
  },
  "application/vnd.playground.trace+json": {
    steps: [{ title: "step", items: [{ kind: "text/plain", data: "of a step" }] }],
  },
  "application/vnd.playground.file+json": { name: "report.txt", base64: "aGVsbG8K" },
  "application/vnd.playground.canvas+json": { width: 20, height: 20, alt: "a canvas" },
  "application/mathml+xml": { mathml: "<math><mi>x</mi></math>", alt: "x" },
  "audio/wav": { base64: WAV, alt: "a sound", cues: [{ startMs: 0, text: "la" }] },
  "image/svg+xml":
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="20"><title>A word</title><text y="15" fill="var(--pg-fg)">drawn</text></svg>',
  "image/png": { base64: "", alt: "a picture" },
  "image/jpeg": { base64: "", alt: "a picture" },
  "image/webp": { base64: "", alt: "a picture" },
  "text/html": "<!doctype html><title>Page</title><p>a page of its own</p>",
};

test("in forced colours the words of every kind of item stand out from their ground, with a preset", async ({
  page,
}) => {
  await serveFile(page, `${FULL}/forced.css`, "text/css", "#out { --pg-output-max-height: none }");
  await servePage(
    page,
    `${FULL}/forced.html`,
    `<!doctype html><html lang="en" data-pg-theme="nord"><head><meta charset="utf-8"><title>forced</title><link rel="stylesheet" href="/element/themes/all.css"><link rel="stylesheet" href="/forced.css"><script type="module" src="/element/define.js"></script></head><body><main><paidia-output id="out"></paidia-output></main></body></html>`,
  );
  await openPage(page, `${FULL}/forced.html`);
  await page.evaluate(
    (items) =>
      Object.assign(document.querySelector("#out") as HTMLElement, {
        items,
      }),
    Object.entries(ITEMS).map(([kind, data]) => ({ kind, data })),
  );
  // The flag forces: without it the test would compare nothing.
  expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);
  const out = page.locator("#out");
  await expect(out.locator(".pg-graph-node")).toHaveCount(2);
  await expect(out.locator("img.pg-item-svg")).toBeVisible();

  const read = async () =>
    out.evaluate(
      async (host, data) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
        context.drawImage(image, 0, 0);
        /** Between the lightest and the darkest point where a word stands. */
        const contrast = ({ left, top, width, height }: DOMRect) => {
          const { data } = context.getImageData(left, top, Math.ceil(width), Math.ceil(height));
          const light: number[] = [];
          for (let i = 0; i < data.length; i += 4) {
            const [r, g, b] = [...data.slice(i, i + 3)].map((v) => {
              const x = v / 255;
              return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
            }) as [number, number, number];
            light.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
          }
          return (Math.max(...light) + 0.05) / (Math.min(...light) + 0.05);
        };
        const found: { word: string; top: number; contrast: number }[] = [];
        const walk = document.createTreeWalker(host.shadowRoot as ShadowRoot, NodeFilter.SHOW_TEXT);
        for (let node = walk.nextNode(); node; node = walk.nextNode()) {
          const word = node.nodeValue?.trim();
          const seen = node.parentElement?.checkVisibility({ visibilityProperty: true });
          if (!word || !seen || node.parentElement?.closest(".pg-sr, title, style")) continue;
          const text = document.createRange();
          text.selectNodeContents(node);
          const box = text.getBoundingClientRect();
          if (box.width > 1) found.push({ word, top: box.top, contrast: contrast(box) });
        }
        // A drawing is an image, given the page's colours.
        for (const image of (host.shadowRoot as ShadowRoot).querySelectorAll("img.pg-item-svg")) {
          const box = image.getBoundingClientRect();
          found.push({ word: "an SVG", top: box.top, contrast: contrast(box) });
        }
        return found;
      },
      (await page.screenshot()).toString("base64"),
    );
  // The view of each kind is a file of its own and comes in its time: a picture counts where all are there and
  // nothing moved around it.
  let words = await read();
  await expect(async () => {
    const before = words.map((w) => w.top);
    words = await read();
    expect(words.map((w) => w.top)).toEqual(before);
    expect(words.map((w) => w.word)).toEqual(
      expect.arrayContaining([
        "plain text",
        "red",
        "let x = 1",
        "leaf",
        "first",
        "goes",
        "cell",
        "a problem",
        "n = n",
        "adds",
        "of a step",
        "report.txt",
        "a canvas",
        "x",
        "an SVG",
      ]),
    );
  }).toPass({ timeout: 10_000 });
  expect(words.filter((w) => w.contrast < 4.5)).toEqual([]);
});
