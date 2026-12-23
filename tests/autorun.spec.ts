/**
 * `autorun` (docs/plan.md D109 row 4, D123): a playground the page marks runs once by itself, when
 * it is near the viewport, and only on the page's own text; anything else shows the ordinary Run.
 * `packages/sandbox/autorun/expected.json` says what each case comes to; this runs every row, in
 * three browsers (visibility, observers and timing are the browser's), but those "on a remote",
 * which `tests/remote.spec.ts` runs beside its remote, and the one "behind a stopped run"
 * (`tests/interrupt.spec.ts`).
 *
 * The default page carries marked blocks and the ways a marked block must not run: a script's
 * later `value`, a share link, a stored entry, a stranger's file beside the code and a package from
 * a directory the site did not list. Save-Data is set through the page's
 * `navigator.connection`, which only Chromium has: the others get one defined, as the rule
 * reads it. A directory built with `--autorun off` refuses every mark, and an engine started
 * ahead of the reader (`preload`, D175), whose two rows are here too.
 */
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { refusalTable, sharePayload } from "./escape-table.ts";
import { AUTORUN_FULL, FULL, NONE, servePage, openPage } from "./sites.ts";

const table = refusalTable();

/** What a row came to: the table's word for it. */
function row(name: string, outcome: string): void {
  expect(outcome, name).toBe(table.attempts[name]);
}

/** Records, for each playground, when it started and stopped running. */
async function watch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log: string[] = [];
    const last = new Map<string, boolean>();
    (window as unknown as { __runs: string[] }).__runs = log;
    // The engine is shared, so every playground reports its changes: keep a run's start and end.
    document.addEventListener(
      "playground-state",
      (event) => {
        const { running } = (event as CustomEvent<{ running: unknown[] }>).detail;
        const id = (event.target as Element).id;
        const on = running.length > 0;
        if (on === (last.get(id) ?? false)) return;
        last.set(id, on);
        log.push(`${id}:${on ? "on" : "off"}`);
      },
      true,
    );
  });
}

const runs = (page: Page) =>
  page.evaluate(() => (window as unknown as { __runs: string[] }).__runs);
const started = async (page: Page, id: string) => (await runs(page)).includes(`${id}:on`);

/** `runs` if it ran once, `refused` if it never ran and shows Run, else `waits`. */
async function outcome(page: Page, id: string, near: boolean): Promise<string> {
  const log = await runs(page);
  const times = log.filter((entry) => entry === `${id}:on`).length;
  if (times === 1) return "runs";
  expect(times, `${id} ran more than once`).toBe(0);
  if (!near) return "waits";
  await expect(page.locator(`#${id} .pg-run`)).toBeVisible();
  await expect(page.locator(`#${id} .pg-output`)).not.toContainText("echo");
  return "refused";
}

test("every row of the table is run here, but those of remote.spec.ts and interrupt.spec.ts", () => {
  const source = readFileSync(import.meta.filename, "utf8");
  const run = [...source.matchAll(/\brow\(\s*"([^"]+)"/g)].map((m) => m[1]);
  const here = Object.keys(table.attempts).filter(
    (name) => !/on a remote|behind a stopped run/.test(name),
  );
  expect([...new Set(run)].sort()).toEqual(here.sort());
});

test("a marked block runs once when near, the next after it, and the others show Run", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await watch(page);
  const fetched: string[] = [];
  page.on("request", (request) => fetched.push(new URL(request.url()).pathname));
  // The reader's own earlier program, kept in the page's storage, under the key `kept` names.
  await page.addInitScript(() => {
    if (location.pathname !== "/autorun.html") return;
    localStorage.setItem(
      "paidia:autorun-kept",
      JSON.stringify({
        language: "echo",
        files: [{ name: "main", text: 'echo "from the store"' }],
      }),
    );
    // A script's later write of the code, before the element has started.
    document.addEventListener("DOMContentLoaded", () => {
      (document.getElementById("late") as HTMLElement & { value: string }).value =
        'echo "from the script"';
      // A framework re-rendering the children after `define.js` ran, before the chunk loads.
      (document.getElementById("edited") as HTMLElement).textContent = 'echo "mirrored"';
    });
  });
  await openPage(page, `${FULL}/autorun.html`);
  const link = await sharePayload(page, "echo", 'echo "from the link"');
  await page.goto("about:blank");
  await openPage(page, `${FULL}/autorun.html#pg.shared=${link}`);

  // The last marked block of the first screen runs: every decision before it has been made, as they
  // are made one at a time in document order.
  await expect(page.locator("#last .pg-output")).toContainText('echo "last"');
  await expect(page.locator("#first .pg-output")).toContainText('echo "first"');
  await expect(page.locator("#second .pg-output")).toContainText('echo "second"');
  const log = await runs(page);
  expect(log.indexOf("second:on")).toBeGreaterThan(log.indexOf("first:off"));
  expect(log.indexOf("last:on")).toBeGreaterThan(log.indexOf("second:off"));

  row("a marked block near the viewport", await outcome(page, "first", true));
  row("a second marked block", await outcome(page, "second", true));
  row("an unmarked block", await outcome(page, "plain", true));
  row("a later write of value", await outcome(page, "late", true));
  row("a share link", await outcome(page, "shared", true));
  row("a stored entry", await outcome(page, "kept", true));
  // A foreign package's page code: no gate, no run, and none of its workers fetched (D109 row 4).
  row("a foreign package's marked block", await outcome(page, "alien", true));
  expect(fetched.filter((path) => path.startsWith("/chat/paidia/blobs/"))).toEqual([]);
  // The text the reader sees is the one that came, never run.
  await expect(page.locator("#shared .pg-run")).toBeVisible();
  expect(await started(page, "shared")).toBe(false);

  // Far from the viewport it waits; scrolled near, it runs, and each ran only once.
  await page.locator("#beside").evaluate(async (el) => {
    const model = await (el as unknown as { ready: Promise<{ use(f: object): unknown }> }).ready;
    const files = [{ name: "lib/x", text: "", provenance: "foreign" }];
    type Host = { document: { contribute(get: () => object): unknown } };
    const install = (host: Host) => host.document.contribute(() => ({ files }));
    model.use({ name: "acme.file", install });
  });
  row("a marked block far from the viewport", await outcome(page, "far", false));
  expect(await started(page, "far")).toBe(false);
  await page.locator("#far").scrollIntoViewIfNeeded();
  await expect(page.locator("#far .pg-output")).toContainText('echo "far"');
  await page.locator("#edited").scrollIntoViewIfNeeded();
  await expect(page.locator("#edited .pg-run")).toBeVisible();
  await page.waitForTimeout(1000);
  row("the page's text changed before the element loaded", await outcome(page, "edited", true));
  row("a stranger's file beside a marked block", await outcome(page, "beside", true));
  expect((await runs(page)).filter((entry) => entry.endsWith(":on")).sort()).toEqual(
    ["far:on", "first:on", "last:on", "second:on"].sort(),
  );
});

test("Save-Data shows Run and runs nothing", { tag: "@cross-browser" }, async ({ page }) => {
  await watch(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "connection", { value: { saveData: true } });
  });
  await openPage(page, `${FULL}/autorun.html`);
  await expect(page.locator("#first .pg-run")).toBeVisible();
  // Nothing happens to wait for: give the observers and the package's load their time.
  await page.waitForTimeout(1500);
  row("Save-Data", await outcome(page, "first", true));
  expect(await runs(page)).toEqual([]);
});

test("a directory built with autorun off shows Run for every mark", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await watch(page);
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  await openPage(page, `${AUTORUN_FULL}/autorun.html`);
  await expect(page.locator("#first .pg-run")).toBeVisible();
  await page.waitForTimeout(1500);
  row("sandbox.autorun off", await outcome(page, "first", true));
  expect(await runs(page)).toEqual([]);
  expect(failures).toEqual([]);
  // The reader's own press still runs it.
  await page.locator("#first .pg-run").click();
  await expect(page.locator("#first .pg-output")).toContainText('echo "first"');
});

/**
 * Opens a page of the spec's own at `origin` whose site wants an engine started ahead of the reader
 * (D175), and says what came of it: the table's word, once the page has long been idle. `told` lists
 * what the page has a frame do: `start` for a worker started, a message's method for one sent to it.
 */
async function ahead(page: Page, origin: string, script: string) {
  const files: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/blobs/")) files.push(request.url());
  });
  await page.addInitScript(() => {
    const told: string[] = [];
    Object.assign(window, { __told: told });
    const { postMessage } = MessagePort.prototype;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...args: [never]) {
      const [said] = args as [{ type?: string; message?: string } | null];
      if (said?.type === "start") told.push("start");
      if (said?.type === "send") told.push(JSON.parse(said.message ?? "{}").method ?? "an answer");
      return postMessage.apply(this, args);
    } as typeof postMessage;
  });
  await servePage(
    page,
    `${origin}/ahead.html`,
    [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ahead</title>',
      `<script type="module" src="${script}"></script></head><body><main>`,
      '<paidia-playground id="ahead" language="echo" base="/" preload="engine">echo "ahead"</paidia-playground>',
      "</main></body></html>",
    ].join("\n"),
  );
  await openPage(page, `${origin}/ahead.html`);
  await expect.poll(() => files.length).toBeGreaterThan(0);
  const told = () => page.evaluate(() => (window as unknown as { __told: string[] }).__told);
  if (origin === FULL) await expect.poll(told).toContain("start");
  // Nothing more happens to wait for: what a started worker would be told comes at once.
  await page.waitForTimeout(1500);
  const said = await told();
  const quiet =
    said.every((what) => what === "start") &&
    (await page.locator("#ahead .pg-item, #ahead .cm-diagnostic").count()) === 0 &&
    (await page.evaluate(
      () =>
        (
          document.getElementById("ahead") as HTMLElement & {
            playground: { state: { engine: string } };
          }
        ).playground.state.engine,
    )) === "idle";
  const frames = page.frames().length - 1;
  const word = !quiet
    ? "told"
    : frames === 0 && said.length === 0
      ? "refused"
      : "starts, told nothing";
  return { word, told, files };
}

test("an engine the site wants started ahead waits, told nothing, and the reader's press uses it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { word, told, files } = await ahead(page, FULL, "/element/define.js");
  row("an engine started ahead of the reader", word);
  const [started, came] = [(await told()).length, files.length];
  await page.locator("#ahead .pg-run").click();
  await expect(page.locator("#ahead .pg-output")).toContainText('echo "ahead"');
  const said = await told();
  expect(said[started]).toBe("initialize");
  expect(said.filter((what) => what === "start")).toHaveLength(started);
  expect(files).toHaveLength(came);
});

test("a directory built with autorun off starts no engine ahead: it has the files, and the console says why once", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "warning" && m.text().includes("preload")) warnings.push(m.text());
  });
  const { word } = await ahead(page, AUTORUN_FULL, "/element/sandbox.js");
  row("an engine started ahead of the reader, sandbox.autorun off", word);
  expect(warnings).toEqual([expect.stringContaining("sandbox.autorun is off")]);
  await page.locator("#ahead .pg-run").click();
  await expect(page.locator("#ahead .pg-output")).toContainText('echo "ahead"');
});

for (const [waits, hidden] of [
  ["behind another language's start", false],
  ["in a hidden page", true],
] as const)
  test(`no engine starts ahead once the site says autorun off, though its start waited ${waits}`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    // Inline frames, as with the elements on a CDN: no directory's record of its switches refuses it.
    const script = `import { configure } from "/element/index.js";
      const { frames } = await (await fetch("/index.json")).json();
      const frameDocument = async (kind) => (await fetch("/" + frames[kind])).text();
      globalThis.configure = configure;
      configure({ frames: "inline", frameDocument });
      await import("/element/define.js");`;
    await page.route(`${NONE}/ahead.js`, (route) =>
      route.fulfill({ contentType: "text/javascript", body: script }),
    );
    await page.route(`${NONE}/ahead.html`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>ahead</title><script type="module" src="/ahead.js"></script>
          <paidia-playground id="ahead" language="echo" base="/" editor="none" preload="engine">echo "ahead"</paidia-playground>
          <paidia-playground id="other" language="steps" base="/" editor="none">1</paidia-playground>`,
      }),
    );
    // Each file waits to be let through; those of a download ahead are asked for one by one.
    const files: (() => void)[] = [];
    let free = false;
    await page.route("**/blobs/**", async (route) => {
      if (!free) await new Promise<void>((resolve) => files.push(resolve));
      await route.continue();
    });
    await openPage(page, `${NONE}/ahead.html`);
    await expect(page.locator("#other .pg-run")).toBeVisible();
    await expect.poll(() => files.length).toBe(1);
    files[0]?.();
    // The second is the last: what follows waits.
    await expect.poll(() => files.length).toBe(2);
    if (hidden)
      await page.evaluate(() =>
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          get: () => "hidden",
        }),
      );
    else {
      await page.locator("#other .pg-run").click();
      await expect.poll(() => files.length).toBeGreaterThan(2);
    }
    files[1]?.();
    await expect(page.locator("#ahead .pg-size")).toBeHidden();
    await page.evaluate(() => {
      const { configure } = globalThis as unknown as { configure(options: object): void };
      configure({ sandbox: { autorun: "off" } });
      Reflect.deleteProperty(document, "visibilityState");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    free = true;
    for (const go of files) go();
    // Nothing happens to wait for: the start would come at once.
    await page.waitForTimeout(1500);
    const frames = page.frames().length - 1;
    row(
      "an engine started ahead of the reader, sandbox.autorun off",
      frames === (hidden ? 0 : 1) ? "refused" : `${frames} frames`,
    );
  });
