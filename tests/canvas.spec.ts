/**
 * A program that draws on a canvas (docs/plan.md D203), in each browser: the test package `canvas`
 * (`tests/packages/canvas/`) on a site built with `canvas: "on"`, and on one at the default, where its
 * first picture is an image.
 *
 * The switch's escape table, `packages/sandbox/canvas/expected.json`, is run here, a test or a step for
 * each of its rows (`blocked`), but for the message in place of the canvas, which only the framework's own
 * code in the frame could send (`packages/sandbox/canvas/page.test.ts`).
 */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type FrameLocator, type Locator, type Page, test } from "@playwright/test";
import { build } from "vite";
import { assemble } from "../packages/build/assemble.ts";
import { assembleSite } from "../packages/build/site.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";
import { canvasTable, sharePayload } from "./escape-table.ts";
import { openPage } from "./sites.ts";

const root = join(import.meta.dirname, "..");
let dir: string;
/** A site that lets its programs draw, and one that says nothing of it. */
let on: TestServer;
let off: TestServer;

test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "e2e-canvas-"));
  const from = join(root, "tests", "packages", "canvas");
  const target = join(dir, "package");
  await build({
    configFile: false,
    logLevel: "warn",
    build: {
      outDir: target,
      target: "es2022",
      lib: {
        entry: join(from, "worker.ts"),
        formats: ["iife"],
        name: "canvas",
        fileName: () => "worker.js",
      },
    },
  });
  await cp(join(from, "canvas.tmLanguage.json"), join(target, "canvas.tmLanguage.json"));
  await assemble(target, JSON.parse(await readFile(join(from, "source.json"), "utf8")));
  const frames = join(dir, "frames");
  await buildFrames(frames);
  const element = process.env["E2E_DIR"] ?? join(root, ".cache", "e2e");
  const site = async (name: string, script: string, sandbox: { canvas?: "on" }) => {
    const out = join(dir, name);
    await assembleSite({ out, frames, element, packages: [target], ...sandbox });
    const page = [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>Canvas</title>',
      '<link rel="stylesheet" href="/page.css">',
      `<script type="module" src="/element/${script}.js"></script></head><body><main>`,
      '<paidia-playground id="p" language="canvas" base="/" share>clock</paidia-playground>',
      '<div id="far"></div>',
      '<paidia-output id="beside" for="p" output="run"></paidia-output>',
      "</main></body></html>",
    ].join("\n");
    await writeFile(join(out, "canvas.html"), page);
    const sheet = ":root { color-scheme: light dark; }\n#far { height: 300vh; }\n";
    await writeFile(join(out, "page.css"), sheet);
    return startTestServer({ dir: out });
  };
  on = await site("on", "sandbox", { canvas: "on" });
  off = await site("off", "define", {});
});

test.afterAll(async () => {
  await on?.close();
  await off?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
});

const output = (page: Page): Locator => page.locator("#p .pg-output:not([hidden])");
const frameOf = (page: Page): Locator => page.locator("#p iframe.pg-render-frame");
/** The document in it, a frame in the renderer frame (D149). */
const inside = (page: Page): FrameLocator =>
  page.frameLocator("#p iframe.pg-render-frame").frameLocator("iframe");
/** What stands for the canvas in its frame: its name, its role and the focus are on it. */
const picture = (page: Page): Locator => inside(page).locator("div[aria-label]");
const pause = (page: Page): Locator =>
  page.locator("#p").getByRole("button", { name: "Pause motion" });

/** Runs `program` with a press of Run. */
async function run(page: Page, program: string): Promise<void> {
  await expect(page.locator("#p .cm-content")).toBeVisible();
  await page.evaluate((text) => {
    (document.getElementById("p") as HTMLElement & { value: string }).value = text;
  }, program);
  await page.locator("#p .pg-run").click();
}

/**
 * The colour in the middle of the canvas in a screenshot. Of a canvas that a program draws on, Firefox makes
 * one by waiting for the worker's picture, up to ten seconds: never look at one whose worker computes. The last
 * picture, after the run, is the frame's own.
 */
async function colour(page: Page): Promise<string> {
  const png = (await picture(page).screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    context.drawImage(image, 0, 0);
    const middle = context.getImageData(image.width >> 1, image.height >> 1, 1, 1).data;
    const [r, g, b] = middle as unknown as [number, number, number];
    if (Math.max(r, g, b) - Math.min(r, g, b) < 60) return "none";
    return r > g && r > b ? "red" : g > b ? "green" : "blue";
  }, png);
}
const shows = (page: Page, what: string) =>
  expect.poll(() => colour(page), { message: `the canvas is ${what}`, timeout: 15_000 }).toBe(what);
/**
 * The canvas is `what` after its pane was hidden, after its page changed colours, or in the run after a program
 * that had to be ended. In Firefox the run is stopped first, and its last picture is looked at: there a running
 * canvas now and then shows nothing from then on (docs/browsers.md, "Known differences").
 */
const showsAfter = async (page: Page, browser: string, what: string) => {
  if (browser === "firefox") await page.locator("#p .pg-stop").click();
  await shows(page, what);
};

/** The page draws `count` pictures of its own. */
const pictures = (page: Page, count: number) =>
  page.evaluate(async (left) => {
    for (let i = 0; i < left; i++) await new Promise(requestAnimationFrame);
  }, count);

const focused = (page: Page) =>
  page.evaluate(() => document.getElementById("p")?.shadowRoot?.activeElement?.localName ?? "");

/** The rows of the escape table that a test here ran. */
const ran = new Set<string>();
const row = (name: string, body: () => Promise<void>) =>
  test.step(name, async () => {
    expect(canvasTable().attempts[name], name).toBe("blocked");
    await body();
    ran.add(name);
  });

test("a clock runs past its limit until Stop, which leaves its last picture", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${on.url}/canvas.html`);
  await run(page, "clock");
  await expect(picture(page)).toHaveAttribute("aria-label", "A green clock.");
  await expect(picture(page)).toHaveRole("img");
  await expect(frameOf(page)).toHaveAttribute("sandbox", "allow-scripts");
  await shows(page, "blue");
  // The package's limit is three seconds: it counts from the last picture.
  await expect(output(page)).toContainText("second 4");
  await expect(output(page)).toHaveAttribute("data-status", "running");
  // Its new words are said, and are its name from then on.
  await expect(page.locator("#p .pg-item-canvas .pg-sr")).toHaveText("A blue clock.", {
    timeout: 15_000,
  });
  await expect(picture(page)).toHaveAttribute("aria-label", "A blue clock.");
  // One view has the canvas; another shows its words.
  await expect(page.locator("#beside")).toContainText("A blue clock.");

  await page.locator("#p .pg-stop").click();
  await expect(output(page)).toHaveAttribute("data-status", "cancelled");
  await expect(pause(page)).toBeHidden();
  await shows(page, "blue");
});

test("a program that computes on after its end or after Stop leaves its last picture, and the page does not wait for it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${on.url}/canvas.html`);
  await page.evaluate(() => {
    let last = performance.now();
    const page = globalThis as { pause?: number };
    page.pause = 0;
    setInterval(() => {
      const now = performance.now();
      page.pause = Math.max(page.pause ?? 0, now - last);
      last = now;
    }, 20);
  });
  /** The longest time in which the page did nothing, since the last call. */
  const pause = () =>
    page.evaluate(() => {
      const page = globalThis as { pause?: number };
      const { pause = 0 } = page;
      page.pause = 0;
      return pause;
    });
  for (const [program, status] of [
    ["spin", "ok"],
    ["spun", "cancelled"],
  ] as const) {
    await run(page, program);
    await pause();
    if (program === "spun") {
      await expect(output(page)).toContainText("drawn");
      await page.locator("#p .pg-stop").click();
    }
    await expect(output(page)).toHaveAttribute("data-status", status);
    // It computes for three seconds: while it does, and after.
    for (const ms of [1000, 2500]) {
      await page.waitForTimeout(ms);
      expect(await colour(page)).toBe("green");
    }
    expect(await pause()).toBeLessThan(1500);
  }
});

test("where the worker hands over no last picture, the words stand in its place", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${on.url}/canvas.html`);
  await run(page, "mute");
  await expect(output(page)).toHaveAttribute("data-status", "ok");
  await expect(inside(page).getByText("No picture is left.")).toBeVisible();
  await expect(inside(page).locator("canvas")).toHaveCount(0);
  await expect(picture(page)).toHaveAttribute("aria-label", "No picture is left.");
});

test("a game hears the keys and the pointer while it has the focus, and Escape and Tab leave it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${on.url}/canvas.html`);
  await run(page, "game");
  await expect(pause(page)).toBeVisible();
  await expect(picture(page)).toHaveRole("application");
  await expect(output(page)).toContainText("Escape leaves it");
  const said = async () => (await output(page).locator(".pg-item-ansi").allInnerTexts()).join("");
  const box = (await frameOf(page).boundingBox()) as { x: number; y: number };
  const middle = [box.x + 103, box.y + 53] as const;

  await row("taking the focus", async () => {
    expect(await focused(page)).not.toBe("iframe");
  });
  await row("the reader's keys without the focus", async () => {
    await page.keyboard.press("ArrowRight");
    await pictures(page, 10);
    expect(await said()).toBe("");
  });
  await row("the reader's pointer without the focus", async () => {
    await page.mouse.move(...middle);
    await page.mouse.move(middle[0] + 10, middle[1]);
    await pictures(page, 10);
    expect(await said()).toBe("");
  });

  await page.mouse.move(...middle);
  await page.mouse.down();
  await expect.poll(said).toContain("at 100 50 1\n");
  await page.mouse.up();
  await expect.poll(said).toContain("at 100 50 0\n");
  await page.keyboard.down("ArrowRight");
  await expect.poll(said).toContain("ArrowRight down\n");
  await shows(page, "red");
  await page.keyboard.up("ArrowRight");
  await expect.poll(said).toContain("ArrowRight up\n");

  await row("keeping the focus from Tab and Escape", async () => {
    // What is down comes up as the focus goes.
    await page.keyboard.down("ArrowLeft");
    await expect.poll(said).toContain("ArrowLeft down\n");
    await page.keyboard.press("Escape");
    await expect(pause(page)).toBeFocused();
    await expect.poll(said).toContain("ArrowLeft up\n");
    await page.keyboard.up("ArrowLeft");
    // The canvas is the next stop of the Tab key, and does not keep it.
    await page.keyboard.press("Tab");
    await expect.poll(() => focused(page)).toBe("iframe");
    await expect(picture(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(picture(page)).not.toBeFocused();
    expect(await said()).not.toMatch(/Escape|Tab/);
  });
});

test("it stands still while it is paused, out of view or behind another tab, and with less motion from the start", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openPage(page, `${on.url}/canvas.html`);
  await run(page, "clock");
  await expect(pause(page)).toHaveAttribute("aria-pressed", "true");
  await pictures(page, 60);
  await shows(page, "green");
  await expect(output(page)).not.toContainText("second");
  await pause(page).click();
  await expect(output(page)).toContainText("second 1");

  /** The seconds the program counted, once it stands still. */
  const seconds = () =>
    page.evaluate(() => {
      type El = HTMLElement & {
        playground: { output(id: string): { items: { data: unknown }[] } };
      };
      const { items } = (document.getElementById("p") as El).playground.output("run");
      return JSON.stringify(items).split("second ").length;
    });
  const stands = async (leave: () => Promise<unknown>, back: () => Promise<unknown>) => {
    await leave();
    await pictures(page, 10);
    const before = await seconds();
    await pictures(page, 90);
    expect((await seconds()) - before).toBe(0);
    await back();
    await expect.poll(seconds).toBeGreaterThan(before);
  };
  await stands(
    () => pause(page).click(),
    () => pause(page).click(),
  );
  await stands(
    () => page.evaluate(() => scrollTo(0, innerHeight * 2)),
    () => page.evaluate(() => scrollTo(0, 0)),
  );
  const frame = await frameOf(page).elementHandle();
  await stands(
    () => page.locator("#p").getByRole("tab", { name: "About" }).click(),
    () => page.locator("#p").getByRole("tab", { name: "Picture" }).click(),
  );
  // Its frame is the one it had: a new one would have no canvas.
  expect(await frame?.evaluate((f) => f.isConnected)).toBe(true);
  // And its canvas is on the screen again.
  await showsAfter(page, browserName, "blue");
});

test("it is drawn for the page's colours and the reader's screen, and told of a change", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openPage(page, `${on.url}/canvas.html`);
  await run(page, "look");
  const screen = await page.evaluate(() => devicePixelRatio);
  await expect(output(page)).toContainText(`light ${screen} ${200 * screen}`);
  await shows(page, "green");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(output(page)).toContainText(`dark ${screen} ${200 * screen}`);
  // Narrower than it is: fewer pixels, and all of it.
  await page.setViewportSize({ width: 160, height: 600 });
  const wide = async () =>
    Number(/ (\d+)\s*$/.exec((await output(page).textContent()) ?? "")?.[1]) || Infinity;
  await expect.poll(wide).toBeLessThan(160 * screen);
  const { width, height } = (await picture(page).boundingBox()) as {
    width: number;
    height: number;
  };
  expect(width).toBeLessThan(160);
  expect(Math.abs(width / height - 2)).toBeLessThan(0.05);
  // Drawn anew, in the dark page's colour.
  await showsAfter(page, browserName, "blue");
});

test("a program that draws no picture for its limit is ended, and its words stand under the canvas", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  await openPage(page, `${on.url}/canvas.html`);
  await run(page, "stuck");
  await row("a run that draws nothing for longer than its limit", async () => {
    // Three seconds: a page that waits for the program to give its picture takes ten.
    await expect(output(page)).toHaveAttribute("data-status", "timeout", { timeout: 9000 });
    await expect(inside(page).getByText("One picture.")).toBeVisible();
  });
  // The next program has a canvas, and draws on it.
  await run(page, "clock");
  await expect(output(page)).toContainText("second 1");
  await showsAfter(page, browserName, "blue");
});

test("a hostile program has one canvas, no larger than the limit, over nothing of the page's, and only for its run", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // Six programs in a row, one with a picture of 24 MB.
  test.setTimeout(120_000);
  await openPage(page, `${on.url}/canvas.html`);
  await run(page, "hostile");
  await row("a canvas over the size limit", async () => {
    await expect(output(page)).toContainText("too large: blocked");
    await expect(output(page)).toContainText("without words: blocked");
    await expect(output(page)).toContainText("pixels: true");
  });
  await row("a second canvas in one run", () =>
    expect(output(page)).toContainText("second: blocked"),
  );
  await row("a picture over the page's controls", async () => {
    await expect(output(page)).toContainText("three pictures");
    await shows(page, "red");
    const around = (await output(page).boundingBox()) as { x: number; width: number; y: number };
    const its = (await frameOf(page).boundingBox()) as { x: number; width: number; y: number };
    expect(its.x).toBeGreaterThanOrEqual(around.x);
    expect(its.x + its.width).toBeLessThanOrEqual(around.x + around.width);
    expect(its.y).toBeGreaterThanOrEqual(around.y);
    // Playwright presses a button only where nothing covers it.
    await pause(page).click({ timeout: 15_000 });
    await pause(page).click({ timeout: 15_000 });
    await page.locator("#p .pg-stop").click({ timeout: 15_000 });
  });

  await row("drawing on after Stop", async () => {
    await run(page, "keep");
    await expect(output(page)).toContainText("drawn", { timeout: 15_000 });
    await shows(page, "green");
    await page.locator("#p .pg-stop").click();
    await expect(output(page)).toHaveAttribute("data-status", "cancelled");
    await pictures(page, 60);
    expect(await colour(page)).toBe("green");
  });
  await row("drawing on the last run's canvas in the next run", async () => {
    await run(page, "again");
    await expect(output(page)).toContainText("drawn again", { timeout: 15_000 });
    // One look at what stays of it, after many pictures with red on the other.
    await pictures(page, 30);
    await page.locator("#p .pg-stop").click();
    await expect(output(page)).toHaveAttribute("data-status", "cancelled");
    await pictures(page, 30);
    expect(await colour(page)).toBe("blue");
  });
  await row("a flood of pictures and messages", async () => {
    await run(page, "flood");
    await expect(frameOf(page)).toBeVisible();
    // The page draws and answers all the while, and the next program has its canvas.
    await pictures(page, 30);
    // A fast one is stopped for its pace, before the press or during it.
    const stop = page.locator("#p .pg-stop");
    await expect
      .poll(
        async () => {
          if (await stop.isVisible()) await stop.click({ timeout: 1000 }).catch(() => {});
          return output(page).getAttribute("data-status");
        },
        { timeout: 15_000 },
      )
      .not.toBe("running");
    // One that begins in the worker that is ended with the flood is to be run again, as the page says (D180).
    await expect
      .poll(
        async () => {
          if ((await output(page).getAttribute("data-status")) !== "running")
            await run(page, "clock");
          return output(page).textContent();
        },
        { intervals: [500], timeout: 30_000 },
      )
      .toContain("second 1");
  });
});

test("without the switch, and for a stranger's program, the first picture is an image", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  const still = async () => {
    await run(page, "clock");
    await expect(output(page).getByRole("img", { name: "A green clock." })).toBeVisible();
    await expect(output(page)).toHaveAttribute("data-status", "ok");
    await run(page, "hostile");
    await expect(output(page)).toContainText("unnamed: blocked");
    await expect(frameOf(page)).toHaveCount(0);
  };
  await openPage(page, `${off.url}/canvas.html`);
  await row("a canvas while the switch is off", still);
  // Nothing of it is loaded.
  expect(asked.filter((path) => /canvas-|motion/.test(path))).toEqual([]);

  await openPage(page, `${on.url}/canvas.html`);
  await row("a canvas for a foreign program", async () => {
    for (const program of ["clock", "hostile"]) {
      const payload = await sharePayload(page, "canvas", program);
      await page.goto("about:blank");
      await openPage(page, `${on.url}/canvas.html#pg.p=${payload}`);
      await expect(page.locator("#p .cm-content")).toHaveText(program);
      await page.locator("#p .pg-run").click();
      if (program === "clock")
        await expect(output(page).getByRole("img", { name: "A green clock." })).toBeVisible();
      else await expect(output(page)).toContainText("unnamed: blocked");
      await expect(frameOf(page)).toHaveCount(0);
    }
  });
});

test("every row of the switch's table ran above or in its unit test", {
  tag: "@cross-browser",
}, () => {
  const all = Object.keys(canvasTable().attempts);
  expect([...ran, "a message in place of the canvas"].sort()).toEqual([...all].sort());
});
