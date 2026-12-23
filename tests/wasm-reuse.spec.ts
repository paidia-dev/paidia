/**
 * A worker started again in the same frame compiles none of its WebAssembly again (docs/plan.md
 * D161). The `wasm-restart` test package compiles two files before it is ready, one streamed
 * from a Response of its own (asked for by path) and one from its bytes, and dies on Run of `die`;
 * the host starts it again in the same frame. The frame compiles both files for the first start
 * and none for the second, and hands the worker its Modules each time; the worker gives the same
 * answers. The counts are taken in the frame's own realm (Playwright runs the script below in
 * every frame before its own scripts), around the platform's functions the frame calls.
 *
 * The same package's `steal` holds that the package never reaches its control port, where the
 * module requests go, through a method of the port or its events that it replaced, nor a function
 * of the bootstrap's or the world's through a `Promise` it replaced.
 */
import { expect, type Frame, type Page, test } from "@playwright/test";
import { FULL, openPage } from "./sites.ts";

const main = "playground:///wasm-restart/main.wasmrestart";
const dying = "playground:///wasm-restart/die.wasmrestart";
const stealing = "playground:///wasm-restart/steal.wasmrestart";

interface Counts {
  compiled: number;
  posted: number;
  /** Answers that gave bytes back: requests by bytes, not by path. */
  bytes: number;
}

/** The sandbox frame that runs the package's worker. */
async function frameOf(page: Page): Promise<Frame> {
  await expect.poll(() => page.frames().some((f) => f.url().includes("/frame/wasm/"))).toBe(true);
  return page.frames().find((f) => f.url().includes("/frame/wasm/")) as Frame;
}

const counts = (frame: Frame) =>
  frame.evaluate(() => (self as unknown as { counts: Counts }).counts);

const run = (page: Page, uri: string) =>
  page.evaluate(
    async ([u]) => JSON.stringify((await window.harness.run("wasm-restart", u as string)).result),
    [uri],
  );

test("a worker started again in its frame compiles none of its WebAssembly again @cross-browser", async ({
  page,
}) => {
  await page.addInitScript(() => {
    // In the sandbox frame only: what it compiles, and the Modules it posts to its workers.
    if (self.origin !== "null") return;
    const counts: Counts = { compiled: 0, posted: 0, bytes: 0 };
    (self as unknown as { counts: Counts }).counts = counts;
    const wasm = WebAssembly as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const name of ["compile", "compileStreaming", "instantiate", "instantiateStreaming"]) {
      const platform = wasm[name] as (...args: unknown[]) => unknown;
      wasm[name] = (...args: unknown[]) => {
        counts.compiled++;
        return platform(...args);
      };
    }
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (this: MessagePort, message: unknown, ...rest) {
      const said = message as { type?: unknown; module?: unknown; bytes?: unknown } | null;
      if (said?.type === "module" && said.module instanceof WebAssembly.Module) counts.posted++;
      if (said?.type === "module" && said.bytes instanceof ArrayBuffer) counts.bytes++;
      return (post as (...args: unknown[]) => void).call(this, message, ...rest);
    } as typeof post;
  });
  await openPage(page, `${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("wasm-restart"));
  expect((await page.evaluate(() => window.harness.activate("wasm-restart"))).kind).toBe("ready");
  await page.evaluate(
    ([a, b]) => {
      window.harness.open("wasm-restart", a as string, "add");
      window.harness.open("wasm-restart", b as string, "die");
    },
    [main, dying],
  );
  expect(await run(page, main)).toContain("sum 49");
  const frame = await frameOf(page);
  // The first start: the frame compiled both files and posted both Modules.
  expect(await counts(frame)).toEqual({ compiled: 2, posted: 2, bytes: 1 });

  expect(await run(page, dying)).toContain("dying");
  // The worker dies and starts again in the same frame: both Modules posted again, none compiled.
  await expect.poll(async () => (await counts(frame)).posted).toBe(4);
  await expect
    .poll(() => page.evaluate(() => window.harness.state("wasm-restart").kind))
    .toBe("ready");
  expect(await run(page, main)).toContain("sum 49");
  expect(await counts(frame)).toEqual({ compiled: 2, posted: 4, bytes: 2 });
  expect(page.frames().filter((f) => f.url().includes("/frame/"))).toHaveLength(1);
});

test("the package reaches no control port through what it replaces @cross-browser", async ({
  page,
}) => {
  // The worker replaces `MessagePort.prototype.postMessage` and `MessageEvent.prototype.data`,
  // then makes its bootstrap send and receive on the control port: it sees no port. Then it
  // replaces `Promise`, which the bootstrap makes one of, and looks for who called it.
  await openPage(page, `${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("wasm-restart"));
  expect((await page.evaluate(() => window.harness.activate("wasm-restart"))).kind).toBe("ready");
  await page.evaluate(
    ([u]) => window.harness.open("wasm-restart", u as string, "steal"),
    [stealing],
  );
  expect(await run(page, stealing)).toContain("ports 0, functions none");
});
