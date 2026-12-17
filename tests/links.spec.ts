/**
 * Outputs that link to the document (docs/plan.md D39): a code item's
 * mappings both ways, an item's source, tree and graph nodes' ranges; a
 * graph's rank-skipping edge and self-loop drawn inside it; and an SVG in
 * the page's colours, again when the theme changes. The `links` test
 * package makes these outputs (tests/packages/links).
 *
 * Pointer events on text spans are dispatched, not moved to: in the Nix
 * sandbox, WebKit lays out a text-only span of the output with an empty box,
 * so Playwright waits for it to be visible forever. What the tests check is
 * the wiring of those events; the editor and graph nodes take a real pointer.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { RENDERERS_FULL } from "./sites.ts";

// An action that cannot happen fails with its call log, not the test's timeout.
test.use({ actionTimeout: 15_000 });

type Marks = { mark(ranges: unknown): void };
type Ready = { ready: Promise<{ feature(name: "marks"): Promise<Marks> }> };

/** The page marks ranges of the code (`null` clears them), through the playground's `marks` feature. */
const mark = (el: Locator, ranges: unknown) =>
  el.evaluate(async (e, r) => {
    const pg = await (e as unknown as Ready).ready;
    (await pg.feature("marks")).mark(r);
  }, ranges);

/**
 * The pointer onto (`mouseover`, `mouseenter`) or off (`mouseleave`) an
 * element. As a browser's, `mouseenter` and `mouseleave` do not bubble.
 */
const pointer = (target: Locator, type: "mouseover" | "mouseenter" | "mouseleave") =>
  target.dispatchEvent(type, { bubbles: type === "mouseover", composed: true });

/** The document text the editor marks as linked. */
const linked = (el: Locator) => el.locator(".cm-content .pg-linked");

async function run(page: Page): Promise<Locator> {
  await page.goto(`${RENDERERS_FULL}/links.html`);
  const el = page.locator("#links");
  await el.locator(".pg-run").click();
  await expect(el.locator(".pg-item-code")).toContainText("BETA");
  return el;
}

test("a code item's mappings link both ways, and its source shows while on it", async ({
  page,
}) => {
  const el = await run(page);
  const frame = el.locator(".pg-item-frame").first();
  const code = el.locator(".pg-item-code code");
  // Output → document: onto the item, then onto a mapped piece.
  await pointer(frame, "mouseenter");
  await expect(linked(el)).toHaveText("alpha");
  await pointer(el.locator(".pg-map", { hasText: "BETA" }), "mouseover");
  await expect(linked(el)).toHaveText("beta");
  await expect(el.locator(".pg-map.pg-linked")).toHaveText("BETA");
  // Off the mapped text, still on the item: the item's source, the first line.
  await pointer(code, "mouseleave");
  await expect(linked(el)).toHaveText("alpha");
  // Off the item: nothing.
  await pointer(frame, "mouseleave");
  await expect(linked(el)).toHaveCount(0);

  // Document → output.
  await el
    .locator(".cm-line")
    .nth(2)
    .hover({ position: { x: 4, y: 4 } });
  await expect(el.locator(".pg-map.pg-linked")).toHaveText("GAMMA");
  await el.locator(".pg-toolbar").hover();
  await expect(el.locator(".pg-map.pg-linked")).toHaveCount(0);

  // The keyboard: a mapped piece takes focus and marks its range.
  await el.locator(".pg-map", { hasText: "ALPHA" }).focus();
  await expect(linked(el)).toHaveText("alpha");
});

test("tree and graph nodes link to their ranges; the graph's edges stay inside it", async ({
  page,
}) => {
  const el = await run(page);
  const leaf = el.locator(".pg-tree-leaf", { hasText: "beta" });
  await pointer(leaf, "mouseenter");
  await expect(linked(el)).toHaveText("beta");
  await pointer(leaf, "mouseleave");
  await expect(linked(el)).toHaveCount(0);

  const node = el.locator(".pg-graph-node", { hasText: "gamma" });
  await node.hover();
  await expect(linked(el)).toHaveText("gamma");

  // Every edge, the rank-skipping one and the self-loop included, lies in the drawing.
  const outside = await el.locator("svg.pg-item-graph").evaluate((svg) => {
    const box = (svg as SVGSVGElement).viewBox.baseVal;
    return [...svg.querySelectorAll<SVGGraphicsElement>(".pg-graph-edge path")].flatMap((p) => {
      const b = p.getBBox();
      return b.x >= box.x - 0.5 &&
        b.y >= box.y - 0.5 &&
        b.x + b.width <= box.x + box.width + 0.5 &&
        b.y + b.height <= box.y + box.height + 0.5
        ? []
        : [p.getAttribute("d")];
    });
  });
  expect(outside).toEqual([]);
  await expect(el.locator(".pg-graph-edge")).toHaveCount(4);
});

test("diagnostics link to their ranges, and the editor marks tree and graph nodes", async ({
  page,
}) => {
  const el = await run(page);
  // A diagnostic, output → document.
  const diagnostic = el.locator(".pg-item-diagnostics li");
  await expect(diagnostic).toContainText("the second line");
  await pointer(diagnostic, "mouseenter");
  await expect(linked(el)).toHaveText("beta");
  await pointer(diagnostic, "mouseleave");
  await expect(linked(el)).toHaveCount(0);

  // Document → tree, graph and diagnostics: the pointer on the third line, then the second.
  await el
    .locator(".cm-line")
    .nth(2)
    .hover({ position: { x: 4, y: 4 } });
  await expect(el.locator(".pg-tree-leaf.pg-linked")).toHaveText("gamma");
  await expect(el.locator(".pg-graph-node.pg-linked")).toHaveText("gamma");
  await el
    .locator(".cm-line")
    .nth(1)
    .hover({ position: { x: 4, y: 4 } });
  await expect(el.locator(".pg-item-diagnostics li.pg-linked")).toContainText("the second line");
  await el.locator(".pg-toolbar").hover();
  await expect(el.locator(".pg-linked")).toHaveCount(0);
});

test("a graph downloads as one SVG file", async ({ page }) => {
  const el = await run(page);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    el.locator(".pg-graph-save").click(),
  ]);
  expect(download.suggestedFilename()).toBe("graph.svg");
  const path = await download.path();
  const { readFile } = await import("node:fs/promises");
  const svg = await readFile(path, "utf8");
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  expect(svg).toContain(">gamma</text>");
});

test("an SVG item takes the page's colours, and follows a theme change", async ({ page }) => {
  const el = await run(page);
  const img = el.locator("img.pg-item-svg");
  /** The colour of the image's middle pixel. */
  const pixel = () =>
    img.evaluate(async (i: HTMLImageElement) => {
      await i.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 20;
      const context = canvas.getContext("2d");
      context?.drawImage(i, 0, 0);
      const [r, g, b] = context?.getImageData(10, 10, 1, 1).data ?? [];
      return `rgb(${r}, ${g}, ${b})`;
    });
  // The page's text colour (the default look takes it), not the SVG's fallback.
  await el.evaluate((e) => (e.style.color = "rgb(10, 20, 30)"));
  await expect.poll(pixel).toBe("rgb(10, 20, 30)");
  // A theme change is a change of that colour.
  await el.evaluate((e) => (e.style.color = "rgb(200, 210, 220)"));
  await expect.poll(pixel).toBe("rgb(200, 210, 220)");
});

test("outputs link to each other, the page's marks stay, and a run takes the page's args (D52)", async ({
  page,
}) => {
  const el = await run(page);
  await el.evaluate((e) => {
    (window as unknown as { links: unknown[] }).links = [];
    e.addEventListener("playground-link", (event) =>
      (window as unknown as { links: unknown[] }).links.push((event as CustomEvent).detail),
    );
  });
  const events = () => page.evaluate(() => (window as unknown as { links: unknown[] }).links);

  // A tree leaf hovered: the code piece and the graph node of the same line light up too.
  const leaf = el.locator(".pg-tree-leaf", { hasText: "beta" });
  await pointer(leaf, "mouseenter");
  await expect(el.locator(".pg-map.pg-linked")).toHaveText("BETA");
  await expect(el.locator(".pg-graph-node.pg-linked")).toHaveText("beta");
  await pointer(leaf, "mouseleave");
  await expect(el.locator(".pg-map.pg-linked")).toHaveCount(0);
  const line1 = { start: { line: 1, character: 0 }, end: { line: 1, character: 4 } };
  await expect.poll(events).toMatchObject([
    { ranges: [line1], origin: "hover" },
    { ranges: null, origin: "hover" },
  ]);

  // The page's marks stay: in the editor and every output, until it clears them.
  const line2 = { start: { line: 2, character: 0 }, end: { line: 2, character: 5 } };
  await mark(el, [line2]);
  await expect(el.locator(".cm-content .pg-marked")).toHaveText("gamma");
  await expect(el.locator(".pg-map.pg-marked")).toHaveText("GAMMA");
  await expect(el.locator(".pg-tree-leaf.pg-marked")).toHaveText("gamma");
  await pointer(leaf, "mouseenter");
  await pointer(leaf, "mouseleave");
  await expect(el.locator(".cm-content .pg-marked")).toHaveText("gamma");
  await mark(el, null);
  await expect(el.locator(".pg-marked")).toHaveCount(0);
  const marks = (await events()).filter((d) => (d as { origin: string }).origin === "mark");
  expect(marks).toMatchObject([
    { ranges: [line2], origin: "mark" },
    { ranges: null, origin: "mark" },
  ]);

  // A run with the page's parameters: the package sees them.
  await el.evaluate((e) =>
    (e as HTMLElement & { run(o: string, a: unknown): Promise<void> }).run("run", {
      args: { seed: 7 },
    }),
  );
  await expect(el.locator(".pg-output")).toContainText('args {"seed":7}');
});

test("a package's own renderer links ranges and hears what is linked and marked (D53)", async ({
  page,
}) => {
  const el = await run(page);
  const frame = page.frameLocator("#links iframe.pg-render-frame").frameLocator("iframe");
  const row = (n: number) => frame.locator(".row", { hasText: `step ${n}` });
  await expect(row(2)).toBeAttached();

  // A row hovered in the renderer frame: the editor and the code item link its line. The
  // malformed link the renderer sent first changed nothing.
  await row(2).dispatchEvent("mouseenter", { bubbles: false });
  await expect(linked(el)).toHaveText("beta");
  await expect(el.locator(".pg-map.pg-linked")).toHaveText("BETA");
  await row(2).dispatchEvent("mouseleave", { bubbles: false });
  await expect(linked(el)).toHaveCount(0);

  // A part hovered outside the frame: the renderer hears it and marks its row.
  const leaf = el.locator(".pg-tree-leaf", { hasText: "gamma" });
  await pointer(leaf, "mouseenter");
  await expect(row(3)).toHaveClass(/\blinked\b/);
  await pointer(leaf, "mouseleave");
  await expect(row(3)).not.toHaveClass(/\blinked\b/);

  // The page's marks reach it too.
  const line1 = { start: { line: 1, character: 0 }, end: { line: 1, character: 4 } };
  await mark(el, [line1]);
  await expect(row(2)).toHaveClass(/\bmarked\b/);
  await mark(el, null);
  await expect(row(2)).not.toHaveClass(/\bmarked\b/);
});
