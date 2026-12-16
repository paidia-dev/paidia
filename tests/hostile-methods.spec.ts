/**
 * What a worker cannot do by what it says (docs/plan.md D133): a package that breaks the protocol
 * in each way a worker can, on a site's page. Nothing of it is shown, the worker is not started
 * again for it, and the next Run works.
 */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { assemble } from "../packages/build/assemble.ts";
import { assembleSite } from "../packages/build/site.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";

const root = join(import.meta.dirname, "..");
let dir: string;
let server: TestServer;

// A built directory with this package alone, and the element the other specs are served.
test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "e2e-hostile-"));
  const hostile = join(dir, "package");
  await cp(join(root, "tests", "packages", "hostile-methods"), hostile, { recursive: true });
  await assemble(hostile, JSON.parse(await readFile(join(hostile, "source.json"), "utf8")));
  const frames = join(dir, "frames");
  await buildFrames(frames);
  const element = join(process.env["E2E_DIR"] ?? join(root, ".cache", "e2e"), "element");
  const out = join(dir, "site");
  await assembleSite({ out, frames, element, packages: [hostile] });
  await writeFile(
    join(out, "page.html"),
    '<!doctype html><html lang="en"><title>Hostile</title><script type="module" src="/element/define.js"></script><main></main></html>',
  );
  server = await startTestServer({ dir: out });
});

test.afterAll(async () => {
  await server?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
});

interface Model {
  ready: Promise<void>;
  output(id: string): { status: string; error?: { message: string }; items: { data: unknown }[] };
}

interface El extends HTMLElement {
  value: string;
  ready: Promise<Model>;
  playground: Model;
  run(output: string): Promise<unknown>;
}

/** Each way, with what the run that tried it prints: the code of a refusal, or `done`. */
const WAYS = {
  "unknown request": "-32601",
  "the page's methods": "-32601",
  "another request": "done",
  "a settled request": "done",
  "a wrong answer": undefined,
  "a deep answer": undefined,
  "before its session": "-32600",
  "a flood": "done",
  "a long message": "done",
};

test("a worker that breaks the protocol shows nothing on the page, and the next Run works", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${server.url}/page.html`);
  await page.evaluate(async () => {
    const el = document.createElement("paidia-playground") as HTMLElement as El;
    el.id = "a";
    el.setAttribute("language", "hostile-methods");
    el.setAttribute("base", "/");
    el.textContent = "fine";
    const said: string[] = [];
    Object.assign(window, { said });
    for (const type of ["playground-items", "playground-state", "playground-change"])
      el.addEventListener(type, (e) => said.push(JSON.stringify((e as CustomEvent).detail)));
    document.querySelector("main")?.append(el);
    await customElements.whenDefined("paidia-playground");
    // The model, then its package.
    await (await el.ready).ready;
  });
  const run = (code: string) =>
    page.evaluate(async (code) => {
      const el = document.getElementById("a") as El;
      el.value = code;
      await el.run("run");
      const { status, items, error } = el.playground.output("run");
      return { status, printed: items.map((i) => i.data).join(), error: error?.message };
    }, code);

  let runs = 1;
  expect(await run("fine")).toMatchObject({ status: "ok", printed: "run 1" });
  for (const [way, printed] of Object.entries(WAYS))
    await test.step(way, async () => {
      const tried = await run(way);
      if (printed !== undefined) expect(tried).toMatchObject({ status: "ok", printed });
      else {
        expect(tried.status).toBe("failed");
        expect(tried.error).toMatch(/status: expected one of/);
      }
      runs += 2;
      expect(await run("fine")).toMatchObject({ status: "ok", printed: `run ${runs}` });
      await expect(page.locator("#a").getByText(`run ${runs}`, { exact: true })).toBeVisible();
    });

  const said = await page.evaluate(() => (window as unknown as { said: string[] }).said.join());
  expect(said).toContain("run 1");
  expect(said).not.toContain("forged");
  expect(said).not.toContain("restarting");
  await expect(page.locator("body")).not.toContainText("forged");
});
