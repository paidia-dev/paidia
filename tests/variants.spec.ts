/**
 * A package's variants chosen by requirement (docs/plan.md D160), in each browser: the `variants`
 * package's first variant needs threads, which this site turned off, so the second runs; the
 * snapshot says which and why, and the pane says what it lacks in the package's words. Alone, the
 * first variant runs nowhere here: the reader is told, and no worker is fetched or started.
 */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Locator, test } from "@playwright/test";
import { assemble } from "../packages/build/assemble.ts";
import { assembleSite } from "../packages/build/site.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";

const root = join(import.meta.dirname, "..");
let dir: string;
let server: TestServer;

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
  const element = join(process.env["E2E_DIR"] ?? join(root, ".cache", "e2e"), "element");
  const out = join(dir, "site");
  await assembleSite({ out, frames, element, packages: [both, alone], threads: "off" });
  const page = (language: string) =>
    [
      "<!doctype html>",
      `<html lang="en"><head><meta charset="utf-8"><title>${language}</title>`,
      '<script type="module" src="/element/sandbox.js"></script></head><body><main>',
      `<paidia-playground id="v" language="${language}" base="/">hello</paidia-playground>`,
      "</main></body></html>",
    ].join("\n");
  await writeFile(join(out, "both.html"), page("variants"));
  await writeFile(join(out, "alone.html"), page("variants-alone"));
  server = await startTestServer({ dir: out });
});

test.afterAll(async () => {
  await server?.close();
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
  await page.goto(`${server.url}/both.html`);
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
  await page.goto(`${server.url}/alone.html`);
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
