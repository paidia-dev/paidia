/**
 * Styling from the page (docs/plan.md D76): a stylesheet added with
 * `addStyleSheet()` reaches the shadow roots of playgrounds that exist and
 * that come later, the editor's nested root included, and wins over the
 * default look without specificity tricks (the default is in a cascade
 * layer); a `::part()` rule of the page reaches the editor's insides through
 * `exportparts`; `unstyled` and `setDefaultStyles(false)` drop the default
 * look and keep what function needs.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { hex, ratio } from "../packages/core/contrast.ts";
import { FULL, openPage } from "./sites.ts";

const make = (page: Page, id: string, attributes: Record<string, string> = {}) =>
  page.evaluate(
    ([id, attributes]) => {
      const el = document.createElement("paidia-playground");
      el.id = id;
      el.setAttribute("language", "echo");
      el.setAttribute("base", "/");
      for (const [k, v] of Object.entries(attributes ?? {})) el.setAttribute(k, v);
      el.textContent = "\n    echo one\n    Shout\n";
      document.querySelector("main")?.append(el);
    },
    [id, attributes] as const,
  );

test.beforeEach(async ({ page }) => {
  await openPage(page, `${FULL}/host.html`);
});

test("an added sheet reaches existing and later playgrounds, the editor's root too", async ({
  page,
}) => {
  await make(page, "a");
  const a = page.locator("#a");
  await expect(a.locator(".cm-content")).toContainText("echo");
  const toolbar = a.locator(".pg-toolbar");
  await expect(toolbar).toHaveCSS("display", "flex");

  await page.evaluate(async () => {
    const { addStyleSheet } = await import(String("/element/index.js"));
    (window as unknown as { remove: () => void }).remove = addStyleSheet(
      ".pg-toolbar { display: grid } .cm-editor { background-color: rgb(9, 8, 7) }",
    );
  });
  // Equal specificity, and the default is in a layer: the page's rule wins.
  await expect(toolbar).toHaveCSS("display", "grid");
  await expect(a.locator(".cm-editor")).toHaveCSS("background-color", "rgb(9, 8, 7)");

  await make(page, "b");
  const b = page.locator("#b");
  await expect(b.locator(".cm-editor")).toHaveCSS("background-color", "rgb(9, 8, 7)");
  await expect(b.locator(".pg-toolbar")).toHaveCSS("display", "grid");

  await page.evaluate(() => (window as unknown as { remove: () => void }).remove());
  await expect(toolbar).toHaveCSS("display", "flex");
});

test("a sheet added through a second copy of the library reaches the elements", async ({
  page,
}) => {
  await make(page, "a");
  const a = page.locator("#a");
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "flex");
  // The harness bundle holds its own copy of `core/styles.ts`: two copies on one page.
  const distinct = await page.evaluate(async () => {
    const first = await import(String("/element/index.js"));
    await import(String("/harness.js"));
    window.harness.addStyleSheet(".pg-toolbar { display: grid }");
    return first.addStyleSheet !== window.harness.addStyleSheet;
  });
  expect(distinct).toBe(true);
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "grid");
  // The default look is dropped from the other copy too: the toolbar is no longer a flex row.
  await page.evaluate(() => {
    window.harness.setDefaultStyles(false);
    window.harness.addStyleSheet(".pg-toolbar { display: block }");
  });
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "block");
});

test("define.js exports addStyleSheet, for a page without a bundler", async ({ page }) => {
  await make(page, "a");
  const a = page.locator("#a");
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "flex");
  await page.evaluate(async () => {
    const { addStyleSheet, setDefaultStyles, configure } = await import(
      String("/element/define.js")
    );
    if (typeof setDefaultStyles !== "function" || typeof configure !== "function")
      throw new Error("define.js does not export them");
    addStyleSheet(".pg-toolbar { display: grid }");
  });
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "grid");
});

test("a ::part rule of the page reaches the editor's insides", async ({ page }) => {
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      "paidia-playground::part(editor-content) { padding-top: 33px } paidia-playground::part(run) { background-color: rgb(1, 2, 3) } paidia-playground::part(root) { display: grid }",
    );
    document.adoptedStyleSheets = [sheet];
  });
  await make(page, "a");
  const a = page.locator("#a");
  await expect(a.locator(".cm-content")).toHaveCSS("padding-top", "33px");
  await expect(a.locator(".pg-run")).toHaveCSS("background-color", "rgb(1, 2, 3)");
  await expect(a.locator(".pg")).toHaveCSS("display", "grid");
  // The editor's other parts are named too.
  for (const part of ["editor-view", "editor-scroller", "editor-gutters", "editor-line-numbers"])
    await expect(a.locator(`[part~="${part}"]`)).toHaveCount(1);
});

test("`unstyled` and setDefaultStyles(false) drop the default look, not what function needs", async ({
  page,
}) => {
  await make(page, "a", { unstyled: "", toolbar: "run copy" });
  await make(page, "b");
  const a = page.locator("#a");
  const b = page.locator("#b");
  await expect(a.locator(".cm-content")).toContainText("echo");
  await expect(b.locator(".cm-content")).toContainText("echo");
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "block");
  // What a button may say later is not drawn beside its label (D143).
  await expect(a.locator(".pg-toolbar .pg-ghost").first()).toHaveCSS("visibility", "hidden");
  await expect(b.locator(".pg-toolbar")).toHaveCSS("display", "flex");
  // Hidden text for screen readers stays hidden, in both roots.
  await expect(a.locator(".pg-sr").first()).toHaveCSS("position", "absolute");

  await page.evaluate(async () => {
    const { setDefaultStyles } = await import(String("/element/index.js"));
    setDefaultStyles(false);
  });
  await expect(b.locator(".pg-toolbar")).toHaveCSS("display", "block");
  await expect(b.locator(".pg-sr").first()).toHaveCSS("position", "absolute");
  // The editor's default look is gone too: no frame colour for the gutters, and CodeMirror still lays out.
  await expect(b.locator(".cm-gutters")).toBeVisible();

  await page.evaluate(async () => {
    const { setDefaultStyles } = await import(String("/element/index.js"));
    setDefaultStyles(true);
  });
  await expect(b.locator(".pg-toolbar")).toHaveCSS("display", "flex");
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "block");
  await a.evaluate((e) => e.removeAttribute("unstyled"));
  await expect(a.locator(".pg-toolbar")).toHaveCSS("display", "flex");

  // The status ring is a small drawing by itself, while a download goes on.
  await a.evaluate((e) => e.setAttribute("unstyled", ""));
  await page.route("**/blobs/**", () => {});
  await a.locator(".pg-run").click();
  const ring = a.locator(".pg-indicator svg");
  await expect(ring).toBeVisible();
  expect(await ring.boundingBox()).toMatchObject({ width: 16, height: 16 });
  await expect(ring.locator("circle").last()).not.toHaveCSS("stroke", "none");
});

test("a page's container query reaches a part: the playground can be re-laid out by width", async ({
  page,
}) => {
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      "paidia-playground { container-type: inline-size } @container (min-width: 600px) { paidia-playground::part(root) { display: grid } }",
    );
    document.adoptedStyleSheets = [sheet];
  });
  await make(page, "a");
  const a = page.locator("#a");
  await expect(a.locator(".pg-run")).toBeVisible();
  await page.setViewportSize({ width: 900, height: 700 });
  await expect(a.locator(".pg")).toHaveCSS("display", "grid");
  await page.setViewportSize({ width: 400, height: 700 });
  await expect(a.locator(".pg")).toHaveCSS("display", "block");
});

test("the first example of docs/styling.md colours the three Run buttons alike, and a text reads on any accent", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The page's own text (packages/build/styling-recipes.test.ts).
  const example = readFileSync(join(import.meta.dirname, "pages", "tokens.css"), "utf8");
  await make(page, "a");
  await page.evaluate(() => {
    const control = document.createElement("paidia-control");
    const output = document.createElement("paidia-output");
    for (const element of [control, output]) element.setAttribute("for", "a");
    control.setAttribute("name", "run");
    output.setAttribute("output", "run");
    output.toggleAttribute("controls", true);
    document.querySelector("main")?.append(control, output);
    document.adoptedStyleSheets.push(new CSSStyleSheet());
  });
  const runs = page.locator(".pg-run");
  await expect(runs).toHaveCount(3);
  /** The text and the ground of each Run button under the page's `css`, as `#rrggbb`. */
  const under = async (css: string, scheme: "light" | "dark", theme = "") => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.evaluate(
      (css) => document.adoptedStyleSheets.at(-1)?.replaceSync(css),
      theme + (css.includes("color-scheme") ? css : `:root { color-scheme: light dark; ${css} }`),
    );
    const pairs = await runs.evaluateAll((buttons) => {
      const pen = new OffscreenCanvas(1, 1).getContext("2d") as OffscreenCanvasRenderingContext2D;
      const read = (colour: string) => {
        pen.fillStyle = colour;
        pen.fillRect(0, 0, 1, 1);
        const [r = 0, g = 0, b = 0] = pen.getImageData(0, 0, 1, 1).data;
        return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
      };
      return buttons.map((button) => {
        const { color, backgroundColor } = getComputedStyle(button);
        return `${read(color)} on ${read(backgroundColor)}`;
      });
    });
    expect(new Set(pairs).size, pairs.join(", ")).toBe(1);
    return pairs[0] as string;
  };
  const contrast = (pair: string) => {
    const [text = "", ground = ""] = pair.split(" on ");
    return ratio(hex(text), hex(ground));
  };
  // Nothing set: the default's own pair.
  expect(await under("", "light")).toBe("#ffffff on #2e61a0");
  expect(await under("", "dark")).toBe("#10151c on #8ebaf4");
  for (const scheme of ["light", "dark"] as const) {
    const pair = await under(example, scheme);
    expect(pair).toContain(scheme === "light" ? "on #663399" : "on #c9a6f0");
    expect(contrast(pair)).toBeGreaterThanOrEqual(4.5);
    // One accent for both schemes, or the blue it is by default: the text follows it.
    for (const css of ["--pg-accent: rebeccapurple", "--pg-blue: #ffe08a", "--pg-accent: #777"])
      expect(contrast(await under(css, scheme)), `${css}, ${scheme}`).toBeGreaterThanOrEqual(4.5);
    // A theme's accent brings its text, and the page's accent wins over it, as the page's text does over both.
    const own = "--pgt-accent: #ffe08a; --pgt-accent-fg: #202020;";
    expect(await under(`${own} --pg-blue: #102030`, scheme)).toBe("#202020 on #ffe08a");
    expect(await under(`${own} --pg-accent: #102030`, scheme)).toBe("#ffffff on #102030");
    // A preset as it ships has a blue and no accent: its own pair, until the page has a blue.
    for (const [name, light, dark] of [
      ["native", "#ffffff on #2e61a0", "#10151c on #8ebaf4"],
      ["dracula", "#ffffff on #3b5bdb", "#000000 on #8eabfe"],
      ["contrast", "#ffffff on #003f99", "#000000 on #a5c8ff"],
    ] as const) {
      const preset = await (await page.request.get(`${FULL}/element/themes/${name}.css`)).text();
      expect(await under("", scheme, preset), name).toBe(scheme === "light" ? light : dark);
      expect(await under("--pg-blue: #102030", scheme, preset), name).toBe("#ffffff on #102030");
      expect(await under("--pg-blue: #ffe08a", scheme, preset), name).toBe("#000000 on #ffe08a");
    }
    expect(await under("--pg-accent: #102030; --pg-accent-fg: #ffff00", scheme)).toBe(
      "#ffff00 on #102030",
    );
  }
});
