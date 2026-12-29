/**
 * A package's variants chosen by requirement (docs/plan.md D160), in each browser: the `variants`
 * package's first variant needs threads, which this site turned off, so the second runs; the
 * snapshot says which and why, and the pane says what it lacks in the package's words. Alone, the
 * first variant runs nowhere here: the reader is told, and no worker is fetched or started. What
 * a site leaves out (`configure({ variants })`, the attribute `variant`) is tried on the `threads`
 * package, whose first variant this browser could run.
 */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Locator, test } from "@playwright/test";
import { assemble } from "../packages/build/assemble.ts";
import { assembleSite } from "../packages/build/site.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";
import { sharePayload } from "./escape-table.ts";
import { openPage } from "./sites.ts";

const root = join(import.meta.dirname, "..");
let dir: string;
let server: TestServer;
/** The `threads` package, with threads on: a page per choice. */
let threaded: TestServer;

// The package, and a copy of it with its first variant alone, on a site of their own.
test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "e2e-variants-"));
  const both = join(dir, "variants");
  const alone = join(dir, "alone");
  for (const target of [both, alone])
    await cp(join(root, "tests", "packages", "variants"), target, { recursive: true });
  const source = JSON.parse(await readFile(join(both, "source.json"), "utf8"));
  await assemble(both, source);
  const first = structuredClone(source);
  first.id = "variants-alone";
  first.name = "Variants alone";
  first.extensions = [".alone"];
  first.workers[0].variants = first.workers[0].variants.slice(0, 1);
  await writeFile(join(alone, "source.json"), JSON.stringify(first));
  await assemble(alone, first);
  const frames = join(dir, "frames");
  await buildFrames(frames);
  const element = process.env["E2E_DIR"] ?? join(root, ".cache", "e2e");
  const out = join(dir, "site");
  await assembleSite({ out, frames, element, packages: [both, alone], threads: "off" });
  const page = (language: string, script = "/element/sandbox.js", attribute = "") =>
    [
      "<!doctype html>",
      `<html lang="en"><head><meta charset="utf-8"><title>${language}</title>`,
      `<script type="module" src="${script}"></script></head><body><main>`,
      `<paidia-playground id="v" language="${language}" base="/" share${attribute}>hello</paidia-playground>`,
      "</main></body></html>",
    ].join("\n");
  await writeFile(join(out, "both.html"), page("variants"));
  await writeFile(join(out, "alone.html"), page("variants-alone"));
  server = await startTestServer({ dir: out });
  const threads = join(dir, "threads");
  await cp(join(root, "tests", "packages", "threads"), threads, { recursive: true });
  await assemble(threads, JSON.parse(await readFile(join(threads, "source.json"), "utf8")));
  const isolating = join(dir, "isolating");
  await assembleSite({ out: isolating, frames, element, packages: [threads] });
  // The language's choice alone, also once the playground has opened; the playground's own over the
  // opposite one; one it does not take.
  const define = 'await import("/element/define.js");';
  const opened = `${define}\nawait (await document.querySelector("#v").ready).ready;`;
  for (const [name, configured, attribute, before, after] of [
    ["configured", "single", "", "", define],
    ["late", "single", "", opened, ""],
    ["single", "threads", ' variant="single"', "", define],
    ["list", "threads", ' variant="1"', "", define],
    ["misspelt", "single", ' variant="thread"', "", define],
    ["threads", "single", ' variant="threads"', "", define],
  ] as const) {
    await writeFile(join(isolating, `${name}.html`), page("threads", `/${name}.js`, attribute));
    await writeFile(
      join(isolating, `${name}.js`),
      `import { configure } from "/element/index.js";
${before}
configure({ variants: { threads: "${configured}" } });
document.documentElement.dataset.configured = "";
${after}
`,
    );
  }
  threaded = await startTestServer({ dir: isolating });
});

test.afterAll(async () => {
  await server?.close();
  await threaded?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
});

/** The playground's `variant`, as `select()` gives it. */
const variant = (el: Locator) =>
  el.evaluate(async (e) => {
    type Pg = { select<T>(pick: (s: { variant?: unknown }) => T): { get(): T } };
    const pg = await (e as unknown as { ready: Promise<Pg> }).ready;
    return pg.select((s) => s.variant).get() ?? null;
  });

test("runs the variant that needs no threads, says the one it passed over and what it lacks", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${server.url}/both.html`);
  const v = page.locator("#v");
  await v.locator(".pg-run").click();
  await expect(v.locator(".pg-output")).toContainText("hello");
  expect(await variant(v)).toMatchObject({
    index: 1,
    where: "browser",
    lacks: ["one core", "no shared memory"],
    skipped: [{ index: 0, kind: "unmet", requires: ["threads"] }],
  });
  const lacks = v.locator("[part=lacks]");
  await expect(lacks).toContainText("Here Variants runs a build that lacks:");
  await expect(lacks.locator("li")).toHaveText(["one core", "no shared memory"]);
});

test("tells the reader when no variant runs here, and starts no worker", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (request) => requested.push(new URL(request.url()).pathname));
  await openPage(page, `${server.url}/alone.html`);
  const v = page.locator("#v");
  await v.locator(".pg-run").click();
  await expect(v.locator(".pg-output")).toContainText("This language cannot run here.");
  const state = await v.evaluate(async (e) => {
    type Pg = {
      snapshot: { state: { engine: string; error?: { code: string; requires?: string[] } } };
    };
    const pg = await (e as unknown as { ready: Promise<Pg> }).ready;
    const { engine, error } = pg.snapshot.state;
    return { engine, code: error?.code, requires: error?.requires };
  });
  expect(state).toEqual({ engine: "failed", code: "no-variant", requires: ["threads"] });
  expect(
    requested.filter((path) => path.endsWith("worker.js") || path.includes("/blobs/")),
  ).toEqual([]);
  expect(await page.locator("iframe").count()).toBe(0);
});

/** What a page asked for of the isolated frames. */
const isolated = (log: string[]) => log.filter((r) => r.startsWith("GET /frame/threads/"));

test("a site that says single runs the variant without threads, in the default's frame", async ({
  page,
}) => {
  const v = page.locator("#v");
  const warnings: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "warning" && m.text().includes("variant=")) warnings.push(m.text());
  });
  for (const name of ["configured", "late", "single", "misspelt", "list"]) {
    threaded.requests();
    await openPage(page, `${threaded.url}/${name}.html`);
    await expect(page.locator("html[data-configured]")).toBeAttached();
    await v.locator(".pg-run").click();
    await expect(v.locator(".pg-output"), name).toContainText("one worker counted");
    expect(await variant(v), name).toMatchObject({
      index: 1,
      skipped: [{ index: 0, kind: "excluded" }],
    });
    // The page chose it, so the toolbar speaks of no fallback.
    await expect(v.locator("[part=note]"), name).toHaveCount(0);
    // Nor is a frame opened to find out whether it could have run.
    expect(isolated(threaded.requests()), name).toEqual([]);
  }
  expect(warnings).toEqual([expect.stringMatching(/variant="thread": .*it is ignored/)]);
  // The property takes the list itself, and makes a new playground of it.
  await v.evaluate((e) => {
    (e as unknown as { variant: readonly number[] }).variant = [0];
  });
  await expect(v).toHaveAttribute("variant", "0");
  await v.locator(".pg-run").click();
  await expect(v.locator(".pg-output")).toContainText("two workers counted");
});

test("a site that says threads gives foreign code none, and nothing in their place", async ({
  page,
}) => {
  await openPage(page, `${threaded.url}/threads.html`);
  const v = page.locator("#v");
  await v.locator(".pg-run").click();
  await expect(v.locator(".pg-output")).toContainText("two workers counted");
  const link = await sharePayload(page, "threads", "7");
  await page.goto("about:blank");
  threaded.requests();
  await openPage(page, `${threaded.url}/threads.html#pg.v=${link}`);
  await expect(v.locator(".cm-content")).toContainText("7");
  await v.locator(".pg-run").click();
  await expect(v.locator(".pg-output")).toContainText("This language cannot run here.");
  expect(isolated(threaded.requests())).toEqual([]);
  await expect(page.locator("iframe")).toHaveCount(0);
});
