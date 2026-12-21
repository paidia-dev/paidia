/**
 * The interrupt word (docs/plan.md D165), in each browser. The `interrupt` package's program loops
 * without yielding, for ever or for the time it says, so it reads no message. Its first variant needs an isolated frame and reads the
 * word there: Stop and the run's time limit end the loop, and the worker goes on with the next run.
 * Chromium isolates that frame by its header. Firefox and WebKit run the second variant, which has
 * no word: the worker is started again, as it was before. On a page its site isolates whole every
 * browser has the word.
 */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { assemble } from "../packages/build/assemble.ts";
import { assembleSite } from "../packages/build/site.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";
import { serveIsolated } from "./isolated-server.ts";
import { openPage } from "./sites.ts";

const root = join(import.meta.dirname, "..");
let dir: string;
let site: TestServer;
/** The same directory on a site that isolates its pages whole: COOP and COEP on every path. */
let whole: TestServer;

test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "e2e-interrupt-"));
  const target = join(dir, "package");
  await cp(join(root, "tests", "packages", "interrupt"), target, { recursive: true });
  await assemble(target, JSON.parse(await readFile(join(target, "source.json"), "utf8")));
  const frames = join(dir, "frames");
  await buildFrames(frames);
  const element = join(process.env["E2E_DIR"] ?? join(root, ".cache", "e2e"), "element");
  const out = join(dir, "site");
  await assembleSite({ out, frames, element, packages: [target] });
  await writeFile(
    join(out, "page.html"),
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>Interrupt</title>',
      '<script type="module" src="/element/define.js"></script></head><body><main>',
      '<paidia-playground id="a" language="interrupt" base="/">fine</paidia-playground>',
      '<paidia-playground id="b" language="interrupt" base="/">loop 400</paidia-playground>',
      "</main></body></html>",
    ].join("\n"),
  );
  site = await startTestServer({ dir: out });
  whole = await serveIsolated(out);
});

test.afterAll(async () => {
  await site?.close();
  await whole?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
});

interface El extends HTMLElement {
  value: string;
  run(output: string): Promise<{ outputs: Record<string, { status: string }> }>;
}

/** Runs `code`; what its output says once it is over. */
const run = (page: Page, code: string) =>
  page.evaluate(async (text) => {
    const el = document.getElementById("a") as El;
    el.value = text;
    return (await el.run("run")).outputs["run"]?.status;
  }, code);

for (const where of ["on an ordinary page", "on a page isolated whole"] as const)
  test(`Stop and the time limit end a loop that yields to nothing, ${where}`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    const isolated = where === "on a page isolated whole";
    await openPage(page, `${isolated ? whole.url : site.url}/page.html`);
    const a = page.locator("#a");
    await expect(a.locator(".cm-content")).toBeVisible();
    /** Whether the worker has the word; without it, a loop ends with its worker. */
    const word = isolated || browserName === "chromium";
    const said = (runs: number) => a.getByText(`run ${word ? runs : 1}`, { exact: true });

    expect(await run(page, "fine")).toBe("ok");
    await expect(said(1)).toBeVisible();

    await test.step("Stop", async () => {
      const stopped = run(page, "loop");
      await expect(a.getByText("looping", { exact: true })).toBeVisible();
      await a.locator(".pg-stop").click();
      expect(await stopped).toBe("cancelled");
      expect(await run(page, "fine")).toBe("ok");
      await expect(said(3)).toBeVisible();
    });

    await test.step("the time limit", async () => {
      expect(await run(page, "loop")).toBe("timeout");
      expect(await run(page, "fine")).toBe("ok");
      await expect(said(5)).toBeVisible();
    });

    await test.step("Run pressed twice while another playground's run computes", async () => {
      // Three runs of 400 ms wait in one worker, the second cancelled by the third. The page is
      // held until the third computes: what it then says of the second must not end the third.
      const ended = await page.evaluate(async () => {
        const [a, b] = ["a", "b"].map((id) => document.getElementById(id) as El) as [El, El];
        const over = async (el: El) => (await el.run("run")).outputs["run"]?.status;
        const looping = new Promise<number>((resolve) =>
          a.addEventListener("playground-items", (event) => {
            if ((event as CustomEvent).detail.items.length > 0) resolve(performance.now());
          }),
        );
        a.value = "loop 400";
        const first = over(a);
        const since = await looping;
        const sent = () => new Promise((done) => setTimeout(done, 50));
        const second = over(b);
        await sent();
        const third = over(b);
        await sent();
        while (performance.now() - since < 1000);
        return Promise.all([first, second, third]);
      });
      expect(ended).toEqual(["ok", "cancelled", "ok"]);
    });
  });
