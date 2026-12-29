/**
 * Outputs that link to the document (docs/plan.md D39): a code item's
 * mappings both ways, an item's source, tree and graph nodes' ranges, a table's rows; a
 * graph's rank-skipping edge and self-loop drawn inside it; and an SVG in
 * the page's colours, again when the theme changes. The `links` test
 * package makes these outputs (tests/packages/links).
 *
 * Pointer events on text spans are dispatched, not moved to: in the Nix
 * sandbox, WebKit lays out a text-only span of the output with an empty box,
 * so Playwright waits for it to be visible forever. What the tests check is
 * the wiring of those events; the editor and graph nodes take a real pointer.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { openPage, RENDERERS_FULL } from "./sites.ts";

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
  await openPage(page, `${RENDERERS_FULL}/links.html`);
  const el = page.locator("#links");
  await el.locator(".pg-run").click();
  // Coloured: it is drawn a second time then.
  await expect(el.locator(".pg-item-code [class*=pg-t-]", { hasText: "BETA" })).toBeVisible();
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

  // In words: the graph's nodes and edges, and the title an SVG gives itself (WCAG 1.1.1).
  for (const [name, edges] of [
    ["alpha", "→ beta → gamma skip"],
    ["beta", "→ gamma → beta loop"],
    ["gamma", ""],
  ] as const) {
    const button = el.locator(".pg-graph").getByRole("button", { name, exact: true });
    await expect(button).toHaveAccessibleDescription(edges);
  }
  // Each node once: the hidden list describes the buttons.
  await expect(el.getByRole("listitem").filter({ hasText: "→" })).toHaveCount(0);
  const square = page.getByRole("img", { name: "A square in the page's colour" });
  await expect(square).toHaveCount(1);
  // What its text says beside the title is there for a screen reader alone, a line at a time, and not announced.
  const beside = el.locator(".pg-item-frame", { has: square }).locator(".pg-sr");
  await expect(beside.getByRole("paragraph")).toHaveText([
    "It is twenty pixels wide.",
    "Nothing stands in it.",
  ]);
  await expect(beside).toHaveAttribute("aria-live", "off");
  expect(await beside.boundingBox()).toMatchObject({ width: 1, height: 1 });
});

test("a playground that shows a graph leaves the page without an error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const el = await run(page);
  await expect(el.locator("svg.pg-item-graph")).toBeVisible();
  // Its view goes in a task of its own: a frame before that measures a drawing that is in no document.
  await el.evaluate(
    (e) =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => {
          e.remove();
          requestAnimationFrame(() => done());
        }),
      ),
  );
  expect(errors).toEqual([]);
});

test("diagnostics and a table's rows link to their ranges, and the editor marks tree and graph nodes", async ({
  page,
}) => {
  const el = await run(page);
  // A diagnostic, output → document.
  const diagnostic = el.locator(".pg-item-diagnostics li");
  await expect(diagnostic).toHaveText("2:1 Warning: the second line L2 (docs.links.test)");
  await pointer(diagnostic, "mouseenter");
  await expect(linked(el)).toHaveText("beta");
  await expect(linked(el)).toHaveCSS("border-block-end-style", "solid");
  await pointer(diagnostic, "mouseleave");
  await expect(linked(el)).toHaveCount(0);

  // Document → tree, graph and diagnostics: the pointer on the third line, then the second.
  await el
    .locator(".cm-line")
    .nth(2)
    .hover({ position: { x: 4, y: 4 } });
  await expect(el.locator(".pg-tree-leaf.pg-linked")).toHaveText("gamma");
  // A line tells it without a colour (WCAG 1.4.1).
  await expect(el.locator(".pg-tree-leaf.pg-linked")).toHaveCSS("outline-style", "solid");
  await expect(el.locator(".pg-graph-node.pg-linked")).toHaveText("gamma");
  // A table's row whole, still a row to a screen reader (D188).
  const row = el.locator("tr.pg-linked");
  await expect(row).toHaveText("row 3");
  await expect(row).toHaveCSS("outline-style", "solid");
  await expect(el.getByRole("row", { name: /row/ }).locator("[role=button]")).toHaveText([
    "row 1",
    "row 2",
    "row 3",
  ]);
  await el
    .locator(".cm-line")
    .nth(1)
    .hover({ position: { x: 4, y: 4 } });
  await expect(el.locator(".pg-item-diagnostics li.pg-linked")).toContainText("the second line");
  await el.locator(".pg-toolbar").hover();
  await expect(el.locator(".pg-linked")).toHaveCount(0);

  await test.step("by keyboard: each part is a button that scrolls to its code (WCAG 2.1.1, 4.1.2)", async () => {
    await page.setViewportSize({ width: 800, height: 200 });
    const line = el.locator(".cm-line", { hasText: "beta" });
    const named = (name: string | RegExp) => el.getByRole("button", { name, exact: true });
    const parts = [
      named("BETA"),
      // A leaf of the tree and a node of the graph.
      ...["beta", "beta"].map((name, i) => named(name).nth(i)),
      named("row 2"),
      named("2:1 Warning: the second line"),
    ];
    for (const part of parts)
      for (const key of ["Enter", "Space"]) {
        await part.focus();
        await part.evaluate((e) => e.scrollIntoView({ block: "start" }));
        await expect(line).not.toBeInViewport();
        await page.keyboard.press(key);
        await expect(line).toBeInViewport();
        await expect(part).toBeFocused();
        // A ring shows it (WCAG 2.4.7), in a graph the node's own line.
        const [style, width] = await part.evaluate((e) => {
          const { outlineStyle } = getComputedStyle(e);
          const box = e.querySelector(":scope > rect");
          return [outlineStyle, box && getComputedStyle(box).strokeWidth];
        });
        expect(width === null ? style : width).toBe(width === null ? "solid" : "4px");
      }
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .include("#links")
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" ")}`)).toEqual([]);
  });

  await test.step("a range of several words is one button, and a blank one none (WCAG 4.1.2)", async () => {
    await runText(el, "ready steady\n  \ngo");
    const mapped = el.locator(".pg-item-code [role=button]");
    await expect(el.locator(".pg-map [class*=pg-t-]")).toHaveCount(3);
    await expect(mapped).toHaveText(["READY STEADY", "GO"]);
    await expect(el.locator(".pg-item-code .pg-map")).toHaveCount(3);
  });

  await test.step("a row of a long table keeps its range on its page and in its place of the order (D194)", async () => {
    const text = Array.from({ length: 120 }, (_, i) => `line ${i + 1}`).join("\n");
    await runText(el, text);
    const table = el.locator(".pg-item-table");
    // As words: "no row", "row 1", "row 10", "row 100", "row 101" …
    await table.getByRole("button", { name: "row", exact: true }).click();
    // A press on the row scrolls to its line, and the pointer on it marks the line.
    const pressed = table.getByRole("row", { name: "row 101", exact: true });
    await pressed.click();
    // The press moved the page, and the row from under the pointer: the line stays marked, since the row has the focus.
    await expect.poll(() => pressed.evaluate((row) => row.matches(":hover"))).toBe(false);
    await expect(linked(el)).toHaveText("line 101");
    await el.getByRole("button", { name: "Next rows" }).click();
    await table.getByRole("row", { name: "row 99", exact: true }).click();
    await expect(linked(el)).toHaveText("line 99");
  });
});

type Links = HTMLElement & {
  ready: Promise<{ loadText(text: string, options?: { provenance: "site" | "foreign" }): void }>;
};

/** Loads `text` as the site does, and presses Run. */
async function runText(el: Locator, text: string, provenance: "site" | "foreign" = "site") {
  await load(el, text, provenance);
  await el.locator(".pg-run").click();
}
const load = (el: Locator, text: string, provenance: "site" | "foreign" = "site") =>
  el.evaluate(async (e, [t, by]) => (await (e as Links).ready).loadText(t, { provenance: by }), [
    text,
    provenance,
  ] as const);

test("a run's problems are the editor's, and a code is a link under the one rule for links (D169)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/links.html`);
  const el = page.locator("#links");
  const content = el.locator(".cm-content");
  const codes = el.locator(".pg-item-diagnostics .pg-diagnostic-code");
  const tooltip = el.locator(".cm-tooltip-lint");
  const underlined = el.locator(".cm-lintRange-warning");
  const options = el.getByRole("option");

  // No language server here: the problems are the run's.
  await el.evaluate((e) => e.setAttribute("editor", "basic"));
  await content.click();
  // CodeMirror empties its live region after 200 ms, so what it says is kept as it comes.
  await el.locator(".cm-announced").evaluate((live) => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    new MutationObserver(() => {
      const text = live.textContent?.trim();
      if (text) heard.push(text);
    }).observe(live, { childList: true });
  });
  const heard = () => page.evaluate(() => (window as unknown as { heard: string[] }).heard);
  await page.keyboard.press("F8");
  await expect.poll(heard).toEqual(["No problems"]);

  await runText(el, "one\ntwo\nthree\nfour");
  await expect(underlined).toHaveText(["two", "four"]);
  await expect(codes).toHaveText(["L2 (docs.links.test)", "L4"]);
  await expect(codes.locator("a")).toHaveCount(1);
  await expect(codes.locator("a")).toHaveAttribute("href", "https://docs.links.test/L2");
  await expect(codes.locator("a")).toHaveAttribute("rel", "noopener noreferrer");
  await expect(codes.locator("a")).toHaveAttribute("target", "_blank");
  await content.click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("F8");
  await expect.poll(async () => (await heard()).at(-1)).toBe("Warning: the second line (links L2)");
  await expect(tooltip).toContainText("the second line L2 (docs.links.test)");
  // The keyboard reaches the tooltip's link: out of the code, then on.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(tooltip.locator("a")).toBeFocused();
  // Escape again closes it and gives the focus back.
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);
  await expect(content).toBeFocused();
  // Problems that went with the code are there again once it is the run's again.
  await content.focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("other");
  await expect(underlined).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(underlined).toHaveText(["two", "four"]);
  await load(el, "x");
  await expect(underlined).toHaveCount(0);
  await load(el, "one\ntwo\nthree\nfour");
  await expect(underlined).toHaveText(["two", "four"]);
  // The problems go with the code they are about; the list counts the lines as the code has them.
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.insertText("zero\n");
  await expect(underlined).toHaveText(["two", "four"]);
  await page.keyboard.press("ControlOrMeta+Shift+M");
  await expect(options).toHaveText([
    "3:1 Warning: the second line (links L2)",
    "5:1 Warning: the fourth line (links L4)",
  ]);
  await page.keyboard.press("Escape");

  // Foreign code: the same words, and no link; nor once the site says that the text is its own.
  await runText(el, "one\nzwei", "foreign");
  await expect(underlined).toHaveText("zwei");
  await expect(codes).toHaveText("L2");
  for (const provenance of ["foreign", "site"] as const) {
    await load(el, "one\nzwei", provenance);
    // The editor's part is made again for the new rung, and asks again whose the problem is.
    await el.evaluate((e) => e.setAttribute("editor", "full"));
    await expect(async () => {
      await content.focus();
      await page.keyboard.press("ControlOrMeta+Home");
      await page.keyboard.press("F8");
      await expect(tooltip).toHaveText("Warning: the second line L2links", { timeout: 1000 });
    }).toPass();
    await expect(el.locator(".pg-diagnostic-code a")).toHaveCount(0);
    await el.evaluate((e) => e.setAttribute("editor", "basic"));
  }
});

test("a code is a link only where its words leave the host in sight, and it opens the host it shows (D115, D169)", async ({
  page,
}) => {
  await openPage(page, `${RENDERERS_FULL}/links.html`);
  const el = page.locator("#links");
  const page_ = "https://docs.links.test/x";
  const told: readonly [code: string | number, href: string, shown: string, opens?: string][] = [
    ["E1", "https:docs.links.test/../x", "E1 (docs.links.test)", page_],
    [2, "HTTPS://DOCS.LINKS.TEST/x", "2 (docs.links.test)", page_],
    ["x".repeat(64), page_, `${"x".repeat(64)} (docs.links.test)`, page_],
    ["E3", "https://docs.links.test@evil.test/", "E3"],
    ["E4", `${page_}?${"q".repeat(64)}`, "E4"],
    ["E5", "/x", "E5"],
    ["x".repeat(65), page_, "x".repeat(65)],
    ["E6 (docs.links.test)\n\n", "https://evil.test/", "E6 (docs.links.test)"],
    ["\u202eE7", page_, "\u202eE7"],
  ];
  // A run's problem has the server's tags too (D227): the code it calls deprecated is struck out.
  await runText(el, `\n!${JSON.stringify({ severity: 4, tags: [2] })}`);
  await expect(el.locator(".cm-content .pg-deprecated")).toHaveText(/^!\{/);
  const lines = told.map(
    ([code, href]) => `!${JSON.stringify({ code, codeDescription: { href } })}`,
  );
  // The worker's own two diagnostics are on the second and the fourth line.
  await runText(el, ["", "", "", "", ...lines].join("\n"));
  const codes = el.locator(".pg-item-diagnostics .pg-diagnostic-code");
  await expect(codes).toHaveText(["L2 (docs.links.test)", "L4", ...told.map((t) => t[2])]);
  await expect(codes.locator("a")).toHaveCount(1 + told.filter((t) => t[3]).length);
  for (const [i, [, , shown, opens]] of told.entries())
    if (opens) await expect(codes.nth(2 + i).locator("a"), shown).toHaveAttribute("href", opens);
});

test("a program that goes on printing leaves the tooltip and the list of its problems open (D169)", async ({
  page,
}) => {
  await openPage(page, `${RENDERERS_FULL}/links.html`);
  const el = page.locator("#links");
  await runText(el, "one\ntwo\nthree\nfour\nprint");
  await expect(el.locator(".cm-lintRange-warning")).toHaveText(["two", "four"]);
  await el.locator(".cm-content").focus();
  await page.keyboard.press("F8");
  const tooltip = el.locator(".cm-tooltip-lint");
  await expect(tooltip).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Shift+M");
  await expect(el.getByRole("listbox")).toBeFocused();
  await page.keyboard.press("End");
  const chosen = el.getByRole("option", { selected: true });
  await expect(chosen).toContainText("the fourth line");
  await expect(el.locator(".pg-output")).not.toContainText("printed 10");
  await expect(el.locator(".pg-output")).toContainText("printed 10");
  await expect(tooltip).toBeVisible();
  await expect(chosen).toContainText("the fourth line");
  // The next run takes them away with its first text, and gives them again: the choice comes back.
  await el.locator(".pg-run").click();
  await expect(el.getByRole("option")).toHaveText(["No problems"]);
  await expect(chosen).toContainText("the fourth line");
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

test("a graph is one picture on every page: read from the right, with larger text, by keyboard, or a list when it is too large (D241)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const el = await run(page);
  const svg = el.locator("svg.pg-item-graph");
  /** The width of the picture, and where each label stands in it, in the picture's own units. */
  const drawn = () =>
    svg.evaluate((picture) => {
      const box = picture.getBoundingClientRect();
      const unit = box.width / (picture as SVGSVGElement).viewBox.baseVal.width;
      return {
        width: box.width,
        labels: [...picture.querySelectorAll("text")].map((label) => {
          const { left, right } = label.getBoundingClientRect();
          return [
            label.textContent,
            ...[left, right].map((x) => Math.round((x - box.left) / unit)),
          ];
        }),
      };
    });
  await expect(svg).toBeVisible();
  const before = await drawn();
  expect(before.labels).toHaveLength(5);
  // The button to save it stands beside it where there is room, and takes no row of its own.
  const topOf = async (part: string) => (await el.locator(part).boundingBox())?.y;
  expect(await topOf(".pg-graph-save")).toBe(await topOf(".pg-graph"));

  await test.step("read from the right, each label stands where it stood", async () => {
    await page.evaluate(() => Object.assign(document.documentElement, { dir: "rtl" }));
    await expect(svg).toHaveCSS("margin-left", /^[1-9]/);
    expect(await drawn()).toEqual(before);
    await page.evaluate(() => Object.assign(document.documentElement, { dir: "ltr" }));
  });

  await test.step("text twice as large makes the whole picture so (WCAG 1.4.4)", async () => {
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await expect.poll(async () => (await drawn()).width / before.width).toBeCloseTo(2);
    for (const [i, [, left, right]] of (await drawn()).labels.entries()) {
      const [, was, end] = before.labels[i] as [string, number, number];
      expect(Math.abs((left as number) - was)).toBeLessThanOrEqual(1);
      expect(Math.abs((right as number) - end)).toBeLessThanOrEqual(1);
    }
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
  });

  await test.step("a picture that shrank to fit its box keeps three quarters of its size when its text grows, with the save button hidden", async () => {
    // How wide it stands to its full size, and whether its box scrolls.
    const fit = () =>
      svg.evaluate((picture) => {
        const full = (picture as SVGSVGElement).width.baseVal.value;
        return {
          ratio: Math.round((100 * picture.getBoundingClientRect().width) / full) / 100,
          scrolls: picture.parentElement?.tabIndex === 0,
        };
      });
    await el.evaluate((e, width) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync("::part(graph-save) { display: none }");
      document.adoptedStyleSheets.push(sheet);
      // A box a little narrower than the picture: its size stays when the text grows.
      const box = e.shadowRoot?.querySelector(".pg-graph") as HTMLElement;
      e.style.width = `${e.getBoundingClientRect().width - box.clientWidth + 0.9 * width}px`;
    }, before.width);
    await expect.poll(fit).toEqual({ ratio: 0.9, scrolls: false });
    for (const [property, value] of [
      ["font-size", "200%"],
      ["--pg-font-size-code", "2em"],
    ] as const) {
      const set = (to: string) =>
        el.evaluate(
          (e, [name, size]) =>
            (name.startsWith("--") ? e : document.documentElement).style.setProperty(name, size),
          [property, to] as const,
        );
      await set(value);
      await expect.poll(fit).toEqual({ ratio: 1, scrolls: true });
      await set("");
      await expect.poll(fit).toEqual({ ratio: 0.9, scrolls: false });
    }
    await el.evaluate((e) => {
      e.style.width = "";
      document.adoptedStyleSheets.pop();
    });
  });

  await test.step("the node that Tab reaches comes into the window, and a press moves nothing (WCAG 2.4.7)", async () => {
    await page.setViewportSize({ width: 800, height: 200 });
    const node = (name: string) =>
      el.locator(".pg-graph").getByRole("button", { name, exact: true });
    await el.locator(".pg-graph-save").focus();
    // WebKit's Tab goes to fields alone, as Safari's; with Alt to everything.
    const tab = test.info().project.name === "webkit" ? "Alt+Tab" : "Tab";
    for (const name of ["alpha", "beta", "gamma"]) {
      await page.keyboard.press(tab);
      await expect(node(name)).toBeFocused();
      await expect(node(name)).toBeInViewport({ ratio: 0.99 });
    }
    const beta = node("beta");
    await beta.evaluate((part) => {
      const box = part.querySelector("rect") as SVGRectElement;
      box.scrollIntoView = () => part.setAttribute("data-scrolled", "");
    });
    await beta.click();
    await expect(beta).toBeFocused();
    await expect(beta).not.toHaveAttribute("data-scrolled");
  });

  await test.step("one that would hold the page is a sentence and a list, in sight", async () => {
    await page.setViewportSize({ width: 800, height: 600 });
    await page.evaluate(() => {
      const names = Array.from({ length: 200 }, (_, i) => `n${i}`);
      const next = names.slice(1).map((to, i) => ({ from: `n${i}`, to }));
      const far = names.slice(100).map((to) => ({ from: "n0", to, label: "far" }));
      const out = document.createElement("paidia-output") as HTMLElement & { items: unknown };
      out.items = [
        {
          kind: "application/vnd.playground.graph+json",
          data: { nodes: names.map((id) => ({ id, label: id })), edges: [...next, ...far] },
        },
      ];
      document.querySelector("main")?.append(out);
    });
    const out = page.locator("paidia-output");
    await expect(out.getByText("This graph is too large to draw")).toBeVisible();
    await expect(out.locator("svg")).toHaveCount(0);
    await expect(out.getByRole("listitem").filter({ hasText: "→ n199 far" }).first()).toBeVisible();
    await expect(out.getByText("Laying out the graph…")).toHaveCount(0);
  });
});

test("an error that the program printed is told once: the row below it goes to its line", async ({
  page,
}) => {
  const el = await run(page);
  const at = (line: number) => ({
    start: { line, character: 1 },
    end: { line, character: 2 },
  });
  await page.evaluate(
    (items) => {
      const out = document.createElement("paidia-output") as HTMLElement & { items: unknown };
      out.setAttribute("for", "links");
      out.items = items;
      document.querySelector("main")?.append(out);
    },
    [
      {
        kind: "text/x-ansi",
        data: {
          stream: "stderr",
          text: "Traceback\n\u001b[31mIndexError\u001b[0m: out of range\n",
        },
      },
      {
        kind: "application/vnd.playground.diagnostics+json",
        data: [
          { range: at(1), message: "IndexError: out of range" },
          { range: at(2), message: "never used", severity: 2 },
          // In the stream as a part of other words, and not there at all.
          { range: at(2), message: "Index" },
          { range: at(2), message: "" },
          // It names its severity itself.
          { range: at(2), message: "Warning 8: not every case", severity: 2 },
        ],
      },
    ],
  );
  const rows = page.locator("paidia-output .pg-item-diagnostics li");
  await expect(rows).toHaveText([
    "Go to line 2",
    "3:2 Warning: never used",
    "3:2 Error: Index",
    /^3:2 Error:\s*$/,
    "3:2 Warning 8: not every case",
  ]);
  // Away from Run: the focus scrolls the page, and the pointer would come onto another linked item.
  await page.mouse.move(0, 0);
  await rows.first().getByRole("button", { name: "Go to line 2" }).focus();
  await expect(linked(el)).toHaveText("e");
});

test("a graph is drawn in the page's text colour with `unstyled` too", async ({ page }) => {
  const el = await run(page);
  await expect(el.locator(".pg-graph-node").first()).toBeVisible();
  await el.evaluate((e) => {
    e.style.color = "rgb(1, 2, 3)";
    e.setAttribute("unstyled", "");
  });
  const node = el.locator(".pg-graph-node").first();
  await expect(node.locator("rect")).toHaveCSS("fill", "none");
  await expect(node.locator("rect")).toHaveCSS("stroke", "rgb(1, 2, 3)");
  await expect(node.locator("text").first()).toHaveCSS("fill", "rgb(1, 2, 3)");
  await expect(el.locator(".pg-graph-edge path").first()).toHaveCSS("fill", "none");
});

test("an SVG item takes the page's colours, and follows them whatever switches them", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // Also for a reader who asked for less motion: what tells the change is a transition.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const el = await run(page);
  // Nor does a sheet of the site's own that ends every transition.
  await el.evaluate((e) => {
    const still = new CSSStyleSheet();
    still.replaceSync("* { transition: none !important }");
    e.shadowRoot?.adoptedStyleSheets.push(still);
  });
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
  await el.evaluate((e) => e.removeAttribute("style"));

  const sheet = (css: string) =>
    page.evaluate((text) => {
      const more = new CSSStyleSheet();
      more.replaceSync(text);
      document.adoptedStyleSheets.push(more);
    }, css);
  const root = (name: string, value: string) =>
    page.evaluate(
      ([n, v]) => document.documentElement.setAttribute(n as string, v as string),
      [name, value],
    );
  await sheet(
    `[data-pg-theme="mine"] { --pgt-fg: rgb(1, 100, 50) } [data-look="b"] { --pg-fg: rgb(2, 90, 160) }
     [data-look="c"] { --pg-fg: light-dark(rgb(3, 3, 80), rgb(240, 200, 3)) }
     [data-look="d"] { --pg-fg: initial; --pgt-fg: initial; color: rgb(160, 5, 5) } html { transition: color 200ms }`,
  );
  await test.step("a preset", async () => {
    await root("data-pg-theme", "mine");
    await expect.poll(pixel).toBe("rgb(1, 100, 50)");
  });
  await test.step("an attribute of the site's own", async () => {
    await root("data-look", "b");
    await expect.poll(pixel).toBe("rgb(2, 90, 160)");
  });
  await test.step("the colour scheme", async () => {
    await root("data-look", "c");
    await expect.poll(pixel).toBe("rgb(3, 3, 80)");
    await sheet("html { color-scheme: dark }");
    await expect.poll(pixel).toBe("rgb(240, 200, 3)");
  });
  await test.step("a page that fades to it", async () => {
    await root("data-look", "d");
    await expect.poll(pixel).toBe("rgb(160, 5, 5)");
  });
  await test.step("a switch while it is not drawn", async () => {
    await el.evaluate(async (e) => {
      e.setAttribute("hidden", "");
      // Hidden for the reader too, not only between two frames.
      for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
    });
    await sheet(":root { --pg-fg: rgb(7, 70, 7) !important }");
    await el.evaluate((e) => e.removeAttribute("hidden"));
    await img.scrollIntoViewIfNeeded();
    await expect.poll(pixel).toBe("rgb(7, 70, 7)");
  });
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

  // The page's marks reach it too, the first 64 of any number.
  const line1 = { start: { line: 1, character: 0 }, end: { line: 1, character: 4 } };
  await mark(el, Array(65).fill(line1));
  await expect(row(2)).toHaveClass(/\bmarked\b/);
  await mark(el, null);
  await expect(row(2)).not.toHaveClass(/\bmarked\b/);
});
