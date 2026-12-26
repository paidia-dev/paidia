/**
 * The status indicator beside Run, and nothing that shifts the code (docs/plan.md D106): the
 * code's box is the same before Run, during the download, while running, after the output,
 * after a failure, after Reset and once it is undone (D171); a fast download shows nothing; reduced motion slows the
 * turn; the live region says the status; the static and the mounted view lay out the toolbar
 * alike; an output's own toolbar has its place from the pane's first paint; a press of Run counts
 * whatever changes before the release; and the recipe of docs/styling.md works on a page.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL, openPage, servePage } from "./sites.ts";

/** Every blob arrives after `ms`: a slow download, with progress in steps. */
async function slowBlobs(page: Page, ms = 1500): Promise<void> {
  await page.route("**/blobs/**", async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.fulfill({ response });
  });
}

/** The code's box (top, left, height) and the toolbar's, on the page. */
const boxes = (page: Page, id: string) =>
  page.evaluate((id) => {
    const root = document.getElementById(id)?.shadowRoot;
    const rect = (selector: string) => {
      const r = root?.querySelector(selector)?.getBoundingClientRect();
      return r
        ? {
            top: Math.round((r.top + scrollY) * 100) / 100,
            left: Math.round(r.left * 100) / 100,
            height: Math.round(r.height * 100) / 100,
            width: Math.round(r.width * 100) / 100,
          }
        : undefined;
    };
    const code = rect(".pg-editor");
    const bar = rect(".pg-toolbar");
    return {
      code: code && { top: code.top, left: code.left, height: code.height },
      bar: bar && { top: bar.top, height: bar.height, width: bar.width },
    };
  }, id);

test("the code's box stays through download, run, output and Reset; the indicator tells", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await slowBlobs(page, 4000);
  await openPage(page, `${FULL}/indicator.html`);
  const a = page.locator("#a");
  await expect(a.locator(".cm-editor")).toBeVisible();
  const pane = a.locator(".pg-output");
  const place = await pane.boundingBox();
  const before = await boxes(page, "a");
  expect(before.code?.height).toBeGreaterThan(20);
  // The indicator's box is there before anything happens, empty and out of the accessibility tree.
  await expect(a.locator(".pg-indicator")).toHaveAttribute("data-state", "none");
  await expect(a.locator(".pg-indicator")).toHaveAttribute("aria-hidden", "true");

  await a.locator(".pg-run").focus();
  await page.keyboard.press("Enter");
  // Past its delay the indicator is a progress bar named by the status words.
  const indicator = a.locator(".pg-indicator");
  await expect(indicator).toHaveAttribute("data-state", "busy", { timeout: 5000 });
  await expect(indicator).toHaveAttribute("role", "progressbar");
  await expect(indicator).toHaveAttribute("title", /^Downloading Echo…/);
  await expect(indicator).toHaveAttribute("aria-label", /^Downloading Echo…/);
  // Run keeps its own words and is busy: the status words are the ring's alone.
  await expect(a.locator(".pg-run [part=run-label]")).toHaveText("Run");
  await expect(a.locator(".pg-run")).toHaveAttribute("aria-busy", "true");
  await expect(a.locator(".pg-run")).toBeDisabled();
  // It keeps the focus, and a press does nothing (WCAG 2.4.3).
  await expect(a.locator(".pg-run")).toBeFocused();
  await a.evaluate((el) => {
    const changes: string[] = [];
    Object.assign(window, { changes });
    el.addEventListener("playground-state", (e) => {
      const running = String((e as CustomEvent<{ running: string[] }>).detail.running);
      if (running !== changes.at(-1)) changes.push(running);
    });
  });
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  // Nothing was added above the code: no status line, the same boxes.
  await expect(a.locator(".pg-toolbar ~ .pg-status")).toHaveCount(0);
  expect(await boxes(page, "a")).toEqual(before);
  // The live region says it.
  await expect(a.locator('[role="status"]')).toHaveText(/Loading Echo/);
  // After 3 s the pane says it in words, for the eyes alone, and is no higher (D188).
  const words = pane.locator('[part~="running"]');
  await expect(words).toHaveText(/^(Downloading|Starting) Echo…/);
  await expect(words).toHaveAttribute("aria-live", "off");
  expect(await pane.boundingBox()).toEqual(place);

  await expect(a.locator(".pg-output")).toContainText('echo "indicator"', { timeout: 15000 });
  await expect(words).toHaveCount(0);
  expect(await boxes(page, "a")).toEqual(before);
  // Once everything is over the indicator leaves after its minimum.
  await expect(indicator).toHaveAttribute("data-state", "none", { timeout: 5000 });
  await expect(a.locator('[role="status"]')).toHaveText(/\S/);
  expect(await boxes(page, "a")).toEqual(before);
  await expect(a.locator(".pg-run")).toBeFocused();
  const changes = await page.evaluate(() => (window as unknown as { changes: string[] }).changes);
  expect(changes.filter((running, i) => i > 0 || running === "")).toEqual([""]);

  // A second run: the same.
  await a.locator(".pg-run").click();
  await expect(a.locator(".pg-output")).toContainText('echo "indicator"');
  expect(await boxes(page, "a")).toEqual(before);

  // Nothing to take back: Reset stays Reset.
  const reset = a.locator(".pg-reset");
  await reset.click();
  expect(await boxes(page, "a")).toEqual(before);
  await expect(reset).toHaveAccessibleName("Reset");

  // The button is Undo reset while the reader's text can come back, in the same box, with the focus.
  await a.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" mine");
  const box = await reset.boundingBox();
  await reset.focus();
  // Held down: one press, however long.
  await page.keyboard.down("Enter");
  await expect(reset).toHaveAccessibleName("Undo reset");
  await page.waitForTimeout(600);
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(reset).toHaveAccessibleName("Undo reset");
  await expect(reset.locator(".pg-says > :not(.pg-ghost)")).toHaveText("Undo");
  await expect(a.locator(".cm-content")).toHaveText('echo "indicator"');
  await expect(a.locator('[role="status"]')).toHaveText("The code was reset. This can be undone.");
  expect(await reset.boundingBox()).toEqual(box);
  expect(await boxes(page, "a")).toEqual(before);
  await expect(reset).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(a.locator(".cm-content")).toHaveText('echo "indicator" mine');
  await expect(reset).toHaveAccessibleName("Reset");
  await expect(a.locator('[role="status"]')).toHaveText("The earlier code is back.");
  expect(await reset.boundingBox()).toEqual(box);
  await expect(reset).toBeFocused();
  // The second click of a double click does nothing, either way, also of a slow one.
  const at = (await reset.boundingBox()) as NonNullable<typeof box>;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  for (const [name, text] of [
    ["Undo reset", 'echo "indicator"'],
    ["Reset", 'echo "indicator" mine'],
  ] as const) {
    await page.waitForTimeout(600);
    for (const clickCount of [1, 2, 3]) {
      await page.mouse.down({ clickCount });
      await page.mouse.up({ clickCount });
      await page.waitForTimeout(clickCount === 1 ? 100 : 600);
    }
    await expect(reset).toHaveAccessibleName(name);
    await expect(a.locator(".cm-content")).toHaveText(text);
  }
  // A press that began before the button changed hands resets once more, which changes nothing.
  await page.waitForTimeout(600);
  await page.mouse.down();
  await reset.focus();
  await page.keyboard.press("Enter");
  await expect(a.locator(".cm-content")).toHaveText('echo "indicator"');
  await expect(reset).toHaveAccessibleName("Reset");
  await page.mouse.up();
  await expect(reset).toHaveAccessibleName("Undo reset");
  await page.waitForTimeout(600);
  // Nor is a press of Undo reset, off the button while the reader types, one of the Reset it became.
  await page.mouse.down();
  await page.mouse.move(at.x, at.y + 4 * at.height, { steps: 3 });
  await a.locator(".cm-content").focus();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" more");
  await expect(reset).toHaveAccessibleName("Reset");
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 3 });
  await page.mouse.up();
  await expect(a.locator(".cm-content")).toHaveText('echo "indicator" more');
  // It goes on turning when the page moved the playground during a press, as one that sorts a list does.
  const space = {
    down: () => page.keyboard.down("Space"),
    up: () => page.keyboard.up("Space"),
  };
  for (const by of [page.mouse, space]) {
    await reset.focus();
    await reset.hover();
    await by.down();
    await a.evaluate((playground) => playground.parentNode?.append(playground));
    await by.up();
    await reset.press("Enter");
    await expect(reset).toHaveAccessibleName("Undo reset");
    await page.waitForTimeout(600);
    await reset.press("Enter");
    await expect(reset).toHaveAccessibleName("Reset");
    await expect(a.locator(".cm-content")).toHaveText('echo "indicator" more');
    await page.waitForTimeout(600);
  }
});

test("an output's own toolbar has its place before it loads: what is below never moves", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The pane is drawn before the package says which outputs it has, and before the toolbar's chunk.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/manifest.json", async (route) => {
    await held;
    await route.continue();
  });
  await openPage(page, `${FULL}/indicator.html`);
  const pane = page.locator("#pane");
  await expect(pane.locator(".pg-output")).toBeVisible();
  // Every height of the pane from here on, in each frame.
  await page.evaluate(() => {
    const w = window as unknown as { heights: number[] };
    w.heights = [];
    const tick = () => {
      const now = document.getElementById("pane")?.getBoundingClientRect().height ?? 0;
      if (w.heights.at(-1) !== now) w.heights.push(now);
      requestAnimationFrame(tick);
    };
    tick();
  });
  release();
  await expect(pane.locator(".pg-run")).toBeVisible();
  await expect(pane.locator(".pg-placeholder")).toBeVisible();
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const heights = await page.evaluate(() => (window as unknown as { heights: number[] }).heights);
  expect(heights, JSON.stringify(heights)).toHaveLength(1);
});

test("a press of Run counts, whatever changes before the release", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The engine is starting until the test lets its files come.
  const held = () => {
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { release, released };
  };
  let files = held();
  await page.route("**/blobs/**", async (route) => {
    await files.released;
    await route.continue();
  });
  // Nothing scrolls: the page alone moves Run.
  await page.setViewportSize({ width: 1000, height: 2000 });
  const one = (id: string) =>
    `<paidia-playground id="${id}" language="echo" base="/"><pre><code>echo "${id}"</code></pre></paidia-playground>`;
  await servePage(
    page,
    `${FULL}/press.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Press</title><script type="module" src="/element/define.js"></script></head><body><main><h1>Press</h1><textarea id="late" aria-label="Late" rows="20" hidden></textarea>${["a", "b", "c", "d"].map(one).join("")}<paidia-control for="c" name="run"><button id="own" type="button">Go</button></paidia-control></main></body></html>`,
  );
  await openPage(page, `${FULL}/press.html`);
  const run = (id: string) => page.locator(`#${id} .pg-run`);
  const output = (id: string) => page.locator(`#${id} .pg-output`);
  /** The page's own `run()` of `#a`: its status, once it has ended. */
  const siteRuns = () =>
    page.evaluate(async () => {
      type El = HTMLElement & {
        run(output: string): Promise<{ outputs: Record<string, { status: string }> }>;
      };
      return (await (document.getElementById("a") as El).run("run")).outputs["run"]?.status;
    });
  /** The pointer goes down in the middle of `on`, and stays. */
  const press = async (on: Locator) => {
    await expect(on).toBeVisible();
    const box = (await on.boundingBox()) as { x: number; y: number; width: number; height: number };
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    return box;
  };

  await test.step("another playground starts the engine they share: Run loses its size and is disabled", async () => {
    await expect(page.locator("#a .cm-editor")).toBeVisible();
    await press(run("b").locator(".pg-size"));
    // The site's own button, by the keyboard.
    await page.locator("#own").focus();
    await page.keyboard.down("Space");
    const ran = siteRuns();
    await expect(run("d")).toBeDisabled();
    await page.mouse.up();
    await page.keyboard.up("Space");
    files.release();
    await expect(output("b")).toContainText('echo "b"');
    await expect(output("c")).toContainText('echo "c"');
    expect(await ran).toBe("ok");
    // Released, Run says what it is now.
    await expect(run("b").locator(".pg-size")).toHaveCount(0);
  });

  await test.step("something above it arrives: Run is no longer under the pointer", async () => {
    const { x, y, height } = await press(run("d"));
    await page.locator("#late").evaluate((late) => late.removeAttribute("hidden"));
    await expect.poll(async () => (await run("d").boundingBox())?.y).toBeGreaterThan(y + height);
    // A hand moves a little.
    await page.mouse.move(x + height / 2, y + height / 2);
    await page.mouse.up();
    await expect(output("d")).toContainText('echo "d"');
  });

  await test.step("the reader slides off Run: nothing is pressed, unless they come back to it", async () => {
    await run("a").evaluate((button) =>
      button.addEventListener("click", () => button.setAttribute("data-clicked", "")),
    );
    for (const back of [false, true]) {
      const { x, y, height } = await press(run("a"));
      await page.mouse.move(x, y + 3 * height, { steps: 3 });
      if (back) await page.mouse.move(x + height / 2, y + height / 2, { steps: 3 });
      await page.mouse.up();
      await expect(page.locator("#a .pg-run[data-clicked]")).toHaveCount(back ? 1 : 0);
    }
  });

  await test.step("the page runs it during the press: that run goes on, and is the only one", async () => {
    files = held();
    await openPage(page, `${FULL}/press.html`);
    await press(run("a"));
    const ran = siteRuns();
    await expect(run("a")).toBeDisabled();
    await page.mouse.up();
    files.release();
    expect(await ran).toBe("ok");
  });
});

test("a failure is words below the code and a cross on the indicator, and nothing moves", async ({
  page,
}) => {
  await page.route("**/blobs/**", (route) => route.abort());
  await openPage(page, `${FULL}/indicator.html`);
  const a = page.locator("#a");
  await expect(a.locator(".cm-editor")).toBeVisible();
  const before = await boxes(page, "a");
  await a.locator(".pg-run").click();
  const indicator = a.locator(".pg-indicator");
  await expect(indicator).toHaveAttribute("data-state", "failed", { timeout: 15000 });
  await expect(indicator).toHaveAttribute("role", "img");
  await expect(indicator.locator("svg path")).toHaveCount(1);
  const words = (await indicator.getAttribute("title")) ?? "";
  expect(words.length).toBeGreaterThan(3);
  // The failure shows once: in the output when the run's output has it, else (here, no output
  // does) one line below the editor, never between the toolbar and the code.
  const output = a.locator(".pg-output .pg-status-failed");
  if (await output.count()) {
    await expect(a.locator(".pg-editor + .pg-status")).toHaveCount(0);
  } else {
    await expect(a.locator(".pg-editor + .pg-status")).toHaveText(words);
  }
  await expect(a.locator(".pg-status-failed")).toHaveCount(1);
  expect(await boxes(page, "a")).toEqual(before);
  await expect(a.locator('[role="status"]')).toHaveText(words);
  // It stays: no minimum or delay is going to take it away.
  await page.waitForTimeout(1200);
  await expect(indicator).toHaveAttribute("data-state", "failed");
  await a.locator(".pg-reset").click();
  expect(await boxes(page, "a")).toEqual(before);
});

test("a fast download shows nothing at all", async ({ page }) => {
  await openPage(page, `${FULL}/indicator.html`);
  const a = page.locator("#a");
  await expect(a.locator(".pg-run")).toBeVisible();
  await expect(a.locator(".cm-editor")).toBeVisible();
  // Records every state the indicator is ever in, and every status line.
  await page.evaluate(() => {
    const root = document.getElementById("a")?.shadowRoot as ShadowRoot;
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    const note = () => {
      for (const el of root.querySelectorAll(".pg-indicator"))
        seen.push(el.getAttribute("data-state") ?? "");
      if (root.querySelector(".pg-toolbar ~ .pg-status")) seen.push("status line");
    };
    new MutationObserver(note).observe(root, { subtree: true, childList: true, attributes: true });
    note();
  });
  await a.locator(".pg-run").click();
  await expect(a.locator(".pg-output")).toContainText('echo "indicator"');
  await page.waitForTimeout(1500);
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(new Set(seen)).toEqual(new Set(["none"]));
});

test("reduced motion slows the turn instead of stopping it", async ({ page }) => {
  await openPage(page, `${FULL}/indicator.html`);
  await expect(page.locator("#a .pg-run")).toBeVisible();
  /** The turn's duration of a busy indicator of unknown size, drawn in the element's root. */
  const turn = () =>
    page.evaluate(() => {
      const bar = document.getElementById("a")?.shadowRoot?.querySelector(".pg-toolbar");
      const probe = document.createElement("span");
      probe.className = "pg-indicator";
      probe.dataset["state"] = "busy";
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "pg-indicator-svg");
      probe.append(svg);
      bar?.append(probe);
      const style = getComputedStyle(svg);
      const found = { name: style.animationName, duration: style.animationDuration };
      probe.remove();
      return found;
    });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await turn()).toEqual({ name: "pg-turn", duration: "1.5s" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await turn()).toEqual({ name: "pg-turn", duration: "6s" });
});

test("a pane with controls has its own indicator, empty while idle", async ({ page }) => {
  await openPage(page, `${FULL}/indicator.html`);
  const pane = page.locator("#pane");
  await expect(pane.locator(".pg-pane-toolbar .pg-indicator")).toHaveAttribute(
    "data-state",
    "none",
  );
  await expect(pane.locator(".pg-pane-toolbar .pg-indicator")).toHaveAttribute("part", "indicator");
});

test("the static view and the mounted view lay the toolbar out the same", {
  tag: "@cross-browser",
}, async ({ browser }) => {
  const offset = async (scripts: boolean) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    // With scripts off no place is kept for the buttons (D230): here the script is on its way.
    if (!scripts) await page.route("**/element/define.js", (route) => route.abort());
    await openPage(page, `${FULL}/indicator.html`);
    const found = await (scripts
      ? page
          .locator("#wrapped .cm-editor")
          .waitFor()
          .then(() =>
            page.evaluate(() => {
              const host = document.getElementById("wrapped") as HTMLElement;
              const code = host.shadowRoot?.querySelector(".pg-editor") as HTMLElement;
              return code.getBoundingClientRect().top - host.getBoundingClientRect().top;
            }),
          )
      : page.evaluate(() => {
          const host = document.getElementById("wrapped") as HTMLElement;
          const code = host.querySelector("pre") as HTMLElement;
          return code.getBoundingClientRect().top - host.getBoundingClientRect().top;
        }));
    await context.close();
    return found;
  };
  const staticOffset = await offset(false);
  const mountedOffset = await offset(true);
  expect(staticOffset).toBeGreaterThan(30);
  expect(Math.abs(staticOffset - mountedOffset)).toBeLessThan(0.75);
});

test("the recipe: icon-only buttons, the site's colours, its own indicator", async ({ page }) => {
  await slowBlobs(page);
  await openPage(page, `${FULL}/recipe.html`);
  const site = page.locator("#site");
  await expect(site.locator(".cm-editor")).toBeVisible();
  // The slotted icon is not code.
  await expect(site.locator(".cm-content")).toHaveText('echo "recipe"');
  const run = site.locator(".pg-run");
  // Icon only: the words are hidden, the button is small, and it is still named.
  await expect(run.locator('[part="run-label"]')).toBeHidden();
  await expect(run.locator('[part="run-size"]')).toBeHidden();
  await expect(site.locator('svg[slot="run-icon"]')).toBeVisible();
  await expect(site.locator('svg[slot="reset-icon"]')).toBeVisible();
  expect((await run.boundingBox())?.width).toBeLessThan(60);
  await expect(site.getByRole("button", { name: /^Run: downloads Echo, / })).toHaveCount(1);
  await expect(run).toHaveAttribute("title", /^Run: downloads Echo, /);
  await expect(site.getByRole("button", { name: "Reset" })).toBeVisible();
  // The site's colours.
  await expect(run).toHaveCSS("background-color", "rgb(179, 38, 30)");
  await expect(site.locator(".pg-indicator")).toHaveCSS("width", "20px");
  const before = await boxes(page, "site");

  await run.click();
  // Its own look while busy, from the host's state.
  await expect(run).toHaveCSS("outline-style", "dashed", { timeout: 5000 });
  await expect(site.locator(".pg-indicator-track")).toHaveCSS("stroke", "rgb(232, 201, 198)");
  expect(await boxes(page, "site")).toEqual(before);
  await expect(site.locator(".pg-output")).toContainText('echo "recipe"', { timeout: 15000 });
  await expect(run).not.toHaveCSS("outline-style", "dashed", { timeout: 5000 });
  expect(await boxes(page, "site")).toEqual(before);

  // Undo reset has Reset's icon where the site gives it none of its own (D171).
  await site.locator(".cm-content").click();
  await page.keyboard.type("x");
  await site.getByRole("button", { name: "Reset" }).click();
  await expect(site.getByRole("button", { name: "Undo reset" })).toBeVisible();
  await expect(site.locator('svg[slot="reset-icon"]')).toBeVisible();
  expect(await boxes(page, "site")).toEqual(before);
});
