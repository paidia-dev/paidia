/**
 * The interrupt word (docs/plan.md D165), in each browser. The `interrupt` package's program loops
 * without yielding, for ever or for the time it says, so it reads no message. Its first variant needs an isolated frame and reads the
 * word there: Stop and the run's time limit end the loop, and the worker goes on with the next run.
 * Chromium isolates that frame by its header. Firefox and WebKit run the second variant, which has
 * no word: the worker is started again, a second after Stop (D180) or at the limit. On a page its
 * site isolates whole every browser has the word. The package `deaf` is the same with the second
 * variant alone.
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
  const source = JSON.parse(await readFile(join(target, "source.json"), "utf8"));
  const deaf = join(dir, "deaf");
  await cp(target, deaf, { recursive: true });
  await assemble(target, source);
  const [worker] = source.workers;
  await assemble(deaf, {
    ...source,
    id: "deaf",
    extensions: [".deaf"],
    workers: [{ ...worker, variants: worker.variants.slice(1) }],
  });
  const frames = join(dir, "frames");
  await buildFrames(frames);
  const element = join(process.env["E2E_DIR"] ?? join(root, ".cache", "e2e"), "element");
  const out = join(dir, "site");
  await assembleSite({ out, frames, element, packages: [target, deaf] });
  for (const [page, language] of [
    ["page", "interrupt"],
    ["deaf", "deaf"],
  ])
    await writeFile(
      join(out, `${page}.html`),
      [
        "<!doctype html>",
        '<html lang="en"><head><meta charset="utf-8"><title>Interrupt</title>',
        '<script type="module" src="/element/define.js"></script></head><body><main>',
        `<paidia-playground id="a" language="${language}" base="/">fine</paidia-playground>`,
        `<paidia-playground id="b" language="${language}" base="/">loop 400</paidia-playground>`,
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
  run(output: string): Promise<{
    outputs: Record<string, { status: string; items: { data: unknown }[] }>;
  }>;
  playground: {
    cancel(): void;
    subscribe(listener: () => void): void;
    state: { engine: string };
  };
}

/** Runs `code` in a playground; what its output says once it is over. `stop`: as soon as it is sent. */
const run = (page: Page, code: string, { id = "a", stop = false } = {}) =>
  page.evaluate(
    async ([text, its, stops]) => {
      const el = document.getElementById(its) as El;
      el.value = text;
      if (stops) (window as unknown as { sent?: () => void }).sent = () => el.playground.cancel();
      return (await el.run("run")).outputs["run"]?.status;
    },
    [code, id, stop] as const,
  );

/** Gives the page's tests its port to the frame, and calls `sent` once in the turn that sends a run. */
const watchPort = () => {
  const its = window as unknown as { port?: MessagePort; sent?: (() => void) | undefined };
  const post = MessagePort.prototype.postMessage as (this: MessagePort, ...said: unknown[]) => void;
  MessagePort.prototype.postMessage = function (this: MessagePort, ...said: unknown[]) {
    post.apply(this, said);
    const { type, message } = (said[0] ?? {}) as { type?: string; message?: string };
    if (type !== "send") return;
    its.port = this;
    if (!message?.includes('"playground/produce"')) return;
    if (its.sent) queueMicrotask(its.sent);
    its.sent = undefined;
  };
};

for (const where of ["on an ordinary page", "on a page isolated whole"] as const)
  test(`Stop and the time limit end a loop that yields to nothing, ${where}`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    const isolated = where === "on a page isolated whole";
    await page.addInitScript(watchPort);
    await openPage(page, `${isolated ? whole.url : site.url}/page.html`);
    const [a, b] = [page.locator("#a"), page.locator("#b")];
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

    await test.step("Stop in the turn that sent the run, which the worker has not read yet", async () => {
      const stopped = run(page, "loop", { stop: true });
      expect(await stopped).toBe("cancelled");
      expect(await run(page, "fine")).toBe("ok");
      await expect(said(7)).toBeVisible();
    });

    await test.step("Stop on a run that waits for a line, while another playground's run computes", async () => {
      const waits = run(page, "ask");
      await expect(a.locator(".pg-ask")).toBeVisible();
      const other = run(page, "loop 1500", { id: "b" });
      await expect(b.getByText("looping", { exact: true })).toBeVisible();
      await a.locator(".pg-stop").click();
      expect(await other).toBe("ok");
      expect(await waits).toBe("cancelled");
    });

    await test.step("Run pressed twice behind another playground's run, on a page that draws", async () => {
      // Three runs in one worker. The second, cancelled by the third, prints and ends at once when its
      // turn comes, while the page draws for 250 ms after it read the first one's answer. What the
      // frame hears of the second may overtake its answer, and must not end the third: a matter of
      // chance (Firefox, every other time), so several rounds.
      const round = () =>
        page.evaluate(async () => {
          const [a, b] = ["a", "b"].map((id) => document.getElementById(id) as El) as [El, El];
          const over = async (el: El, code: string) => {
            el.value = code;
            return (await el.run("run")).outputs["run"];
          };
          const sent = () => new Promise((done) => setTimeout(done, 50));
          const { port } = window as unknown as { port: MessagePort };
          const read = port.onmessage as (event: MessageEvent) => void;
          let drawn = 0;
          port.onmessage = (event) => {
            read.call(port, event);
            const { type, message } = event.data;
            if (drawn > 0 || type !== "message" || JSON.parse(message).id === undefined) return;
            const since = Date.now();
            while (drawn < since + 250) drawn = Date.now();
          };
          const first = over(a, "loop 300");
          await sent();
          const second = over(b, "print 50");
          await sent();
          const third = over(b, "loop 600");
          const [one, two, three] = await Promise.all([first, second, third]);
          port.onmessage = read;
          // On a machine that stalled, the second was over before the third came, or the third did not
          // compute when the page was done: a round that shows nothing.
          const [from = 0, to = 0] = String(three?.items.at(-1)?.data).split(" ").map(Number);
          const met = two?.status === "cancelled" && from < drawn && drawn < to;
          return { met, others: [one?.status, three?.status] };
        });
      const rounds = word ? 5 : 1;
      let met = 0;
      for (let tries = 0; met < rounds && tries < 3 * rounds; tries++) {
        const { others, ...its } = await round();
        expect(others).toEqual(["ok", "ok"]);
        if (its.met) met++;
      }
      expect(met).toBe(rounds);
    });
  });

test("Stop on a loop that hears nothing gives the engine back to the other playground's run (D180)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${site.url}/deaf.html`);
  const [a, b] = [page.locator("#a"), page.locator("#b")];
  await expect(a.locator(".cm-content")).toBeVisible();
  const stopped = run(page, "loop");
  await expect(a.getByText("looping", { exact: true })).toBeVisible();
  const other = run(page, "fine", { id: "b" });
  await expect(b.locator(".pg-stop")).toBeVisible();
  // What the worker does is over later than what the reader sees.
  await page.evaluate(() => {
    const its = window as unknown as { engine: string[] };
    const { playground } = document.getElementById("a") as El;
    its.engine = [];
    playground.subscribe(() => its.engine.push(playground.state.engine));
  });
  await a.locator(".pg-stop").click();
  expect(await stopped).toBe("cancelled");
  const engine = await page.evaluate(() => (window as unknown as { engine: string[] }).engine);
  expect(new Set(engine)).toEqual(new Set(["ready"]));
  await expect(a.locator(".pg-run")).toBeEnabled();
  await expect(a.getByText("looping", { exact: true })).toBeVisible();
  // The first run of a worker that is new, which the reader pressed for once.
  expect(await other).toBe("ok");
  await expect(b.getByText("run 1", { exact: true })).toBeVisible();
  expect(await run(page, "fine")).toBe("ok");
  await expect(a.getByText("run 2", { exact: true })).toBeVisible();
});
