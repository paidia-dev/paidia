/**
 * `autorun` (docs/plan.md D109 row 4, D123): a playground the page marks runs once by itself, when
 * it is near the viewport, and only on the page's own text; anything else shows the ordinary Run.
 * `packages/sandbox/autorun/expected.json` says what each case comes to; this runs every row, in
 * three browsers (visibility, observers and timing are the browser's), but those "on a remote",
 * which `tests/remote.spec.ts` runs beside its remote.
 *
 * The default page carries marked blocks and the ways a marked block must not run: a script's
 * later `value`, a share link, a stored entry and a package from a directory the site did not
 * list. Save-Data is set through the page's
 * `navigator.connection`, which only Chromium has: the others get one defined, as the rule
 * reads it. A directory built with `--autorun off` refuses every mark.
 */
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { refusalTable, sharePayload } from "./escape-table.ts";
import { AUTORUN_FULL, FULL } from "./sites.ts";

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

test("every row of the table is run here, but those on a remote (remote.spec.ts)", () => {
  const source = readFileSync(import.meta.filename, "utf8");
  const run = [...source.matchAll(/\brow\(\s*"([^"]+)"/g)].map((m) => m[1]);
  const here = Object.keys(table.attempts).filter((name) => !name.includes("on a remote"));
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
  await page.goto(`${FULL}/autorun.html`);
  const link = await sharePayload(page, "echo", 'echo "from the link"');
  await page.goto("about:blank");
  await page.goto(`${FULL}/autorun.html#pg.shared=${link}`);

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
  row("a marked block far from the viewport", await outcome(page, "far", false));
  expect(await started(page, "far")).toBe(false);
  await page.locator("#far").scrollIntoViewIfNeeded();
  await expect(page.locator("#far .pg-output")).toContainText('echo "far"');
  await page.locator("#edited").scrollIntoViewIfNeeded();
  await expect(page.locator("#edited .pg-run")).toBeVisible();
  await page.waitForTimeout(1000);
  row("the page's text changed before the element loaded", await outcome(page, "edited", true));
  expect((await runs(page)).filter((entry) => entry.endsWith(":on")).sort()).toEqual(
    ["far:on", "first:on", "last:on", "second:on"].sort(),
  );
});

test("Save-Data shows Run and runs nothing", { tag: "@cross-browser" }, async ({ page }) => {
  await watch(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "connection", { value: { saveData: true } });
  });
  await page.goto(`${FULL}/autorun.html`);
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
  await page.goto(`${AUTORUN_FULL}/autorun.html`);
  await expect(page.locator("#first .pg-run")).toBeVisible();
  await page.waitForTimeout(1500);
  row("sandbox.autorun off", await outcome(page, "first", true));
  expect(await runs(page)).toEqual([]);
  expect(failures).toEqual([]);
  // The reader's own press still runs it.
  await page.locator("#first .pg-run").click();
  await expect(page.locator("#first .pg-output")).toContainText('echo "first"');
});
