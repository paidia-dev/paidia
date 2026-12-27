/**
 * The interrupt word (docs/plan.md D165), in each browser. The `interrupt` package's program loops
 * without yielding, for ever or for the time it says, so it reads no message. Its first variant needs an isolated frame and reads the
 * word there: Stop and the run's time limit end the loop, and the worker goes on with the next run.
 * Chromium isolates that frame by its header. Firefox and WebKit run the second variant, which has
 * no word: the worker is started again, within a second of Stop (D180) or at the limit. On a page its
 * site isolates whole every browser has the word. The package `deaf` is the same with the second
 * variant alone and a longer time limit. In the package `checks` that worker is the language server too,
 * and does not come out of the check of one text (D208).
 *
 * The same loop shows that a frame answers whatever its workers compute, until its process ends (D231).
 *
 * The runs that waited for a worker which Stop ends are sent to the next one (D180). What the
 * sandbox lets them do there is a row of its tables (`packages/sandbox/<switch>/expected.json`), run here.
 */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { assemble } from "../packages/build/assemble.ts";
import { assembleSite } from "../packages/build/site.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";
import { escapeTable, refusalTable } from "./escape-table.ts";
import { serveIsolated } from "./isolated-server.ts";
import { openPage } from "./sites.ts";

const root = join(import.meta.dirname, "..");
let dir: string;
let site: TestServer;
/** The same directory on a site that isolates its pages whole: COOP and COEP on every path. */
let whole: TestServer;
/** A site whose programs may reach `listed`, which counts what is posted to it. */
let open: TestServer;
let listed: Server;
let posts = 0;

test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "e2e-interrupt-"));
  const target = join(dir, "package");
  await cp(join(root, "tests", "packages", "interrupt"), target, { recursive: true });
  const source = JSON.parse(await readFile(join(target, "source.json"), "utf8"));
  const deaf = join(dir, "deaf");
  await cp(target, deaf, { recursive: true });
  await assemble(target, source);
  const program = await readFile(join(deaf, "worker.js"), "utf8");
  const [worker] = source.workers;
  await assemble(deaf, {
    ...source,
    id: "deaf",
    extensions: [".deaf"],
    workers: [{ ...worker, variants: worker.variants.slice(1) }],
    outputs: source.outputs.map((output: object) => ({ ...output, timeoutMs: 20_000 })),
  });
  const checks = join(dir, "checks");
  await cp(join(root, "tests", "packages", "interrupt"), checks, { recursive: true });
  await writeFile(
    join(checks, "worker.js"),
    program.replace("var checks = false", "var checks = true"),
  );
  await assemble(checks, {
    ...source,
    id: "checks",
    extensions: [".checks"],
    workers: [{ ...worker, serves: ["outputs", "lsp"], variants: worker.variants.slice(1) }],
  });
  const frames = join(dir, "frames");
  await buildFrames(frames);
  const element = process.env["E2E_DIR"] ?? join(root, ".cache", "e2e");
  const out = join(dir, "site");
  await assembleSite({ out, frames, element, packages: [target, deaf, checks] });
  listed = createServer((_request, response) => {
    posts++;
    response.writeHead(200, { "Access-Control-Allow-Origin": "*" }).end();
  });
  await new Promise<void>((done) => listed.listen(0, "127.0.0.1", done));
  const network = [`http://127.0.0.1:${(listed.address() as AddressInfo).port}`];
  const reaching = join(dir, "open");
  await assembleSite({ out: reaching, frames, element, packages: [deaf], network });
  for (const [to, page, language, script, other = language] of [
    [out, "page", "interrupt", "define"],
    [out, "deaf", "deaf", "define"],
    [out, "checks", "checks", "define"],
    [out, "two", "deaf", "define", "checks"],
    [reaching, "deaf", "deaf", "sandbox"],
  ] as const) {
    await writeFile(join(to, "far.css"), ".far { height: 400vh; }\n");
    await writeFile(
      join(to, `${page}.html`),
      [
        "<!doctype html>",
        '<html lang="en"><head><meta charset="utf-8"><title>Interrupt</title>',
        '<link rel="stylesheet" href="/far.css">',
        `<script type="module" src="/element/${script}.js"></script></head><body><main>`,
        `<paidia-playground id="a" language="${language}" base="/">fine</paidia-playground>`,
        `<paidia-playground id="b" language="${other}" base="/">loop 400</paidia-playground>`,
        '<div class="far"></div>',
        `<paidia-playground id="marked" language="${language}" base="/" autorun>fine</paidia-playground>`,
        "</main></body></html>",
      ].join("\n"),
    );
  }
  site = await startTestServer({ dir: out });
  whole = await serveIsolated(out);
  open = await startTestServer({ dir: reaching });
});

test.afterAll(async () => {
  await site?.close();
  await whole?.close();
  await open?.close();
  listed?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
});

interface El extends HTMLElement {
  value: string;
  run(output: string): Promise<{
    outputs: Record<string, { status: string; items: { data: unknown }[] }>;
  }>;
  playground: {
    stop(): void;
    loadText(text: string, options: { provenance: "foreign" }): void;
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
      if (stops) (window as unknown as { sent?: () => void }).sent = () => el.playground.stop();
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
  /** What a screen reader hears of a playground from here on. */
  const heard = (of: typeof a) =>
    of.locator('.pg-sr[role="status"]').evaluateHandle((live) => {
      const said: string[] = [];
      new MutationObserver(() => said.push(live.textContent)).observe(live, {
        childList: true,
        characterData: true,
        subtree: true,
      });
      return said;
    });
  const [idle, waiting] = [await heard(a), await heard(b)];
  const engine = await page.evaluate(() => (window as unknown as { engine: string[] }).engine);
  expect(new Set(engine)).toEqual(new Set(["ready"]));
  await expect(a.locator(".pg-run")).toBeEnabled();
  await expect(a.getByText("looping", { exact: true })).toBeVisible();
  // The first run of a worker that is new, which the reader pressed for once.
  expect(await other).toBe("ok");
  await expect(b.getByText("run 1", { exact: true })).toBeVisible();
  // The restart is said where a run waits for it, and not where nothing runs.
  expect(await waiting.jsonValue()).toContain("Restarting Interrupt…");
  expect(await idle.jsonValue()).toEqual([]);
  expect(await run(page, "fine")).toBe("ok");
  await expect(a.getByText("run 2", { exact: true })).toBeVisible();
});

test("a text whose check has no end stops no other playground, and is checked again once it changes (D208)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.addInitScript(() => {
    const its = window as unknown as { told: string[] };
    its.told = [];
    const post = MessagePort.prototype.postMessage as (
      this: MessagePort,
      ...said: unknown[]
    ) => void;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...said: unknown[]) {
      post.apply(this, said);
      const { type, message } = (said[0] ?? {}) as { type?: string; message?: string };
      if (type === "send" && message?.includes("endless")) its.told.push(message);
    };
  });
  await page.clock.install();
  await openPage(page, `${site.url}/checks.html`);
  const [a, b] = [page.locator("#a"), page.locator("#b")];
  const code = a.locator(".cm-content");
  await expect(code).toBeVisible();
  expect(await run(page, "fine", { id: "b" })).toBe("ok");
  const says = a.locator(".pg-status-failed");
  await expect(says).toHaveCount(0);
  await code.click();
  await page.keyboard.press("ControlOrMeta+a");
  // At once: letter by letter, the worker may stop at a version that is not the last.
  await page.keyboard.insertText("endless TODO");
  const told = () =>
    page.evaluate(() => (window as unknown as { told: string[] }).told.at(-1) ?? "");
  await expect.poll(told).toContain("endless TODO");
  const other = run(page, "fine", { id: "b" });
  await expect(b.locator(".pg-stop")).toBeVisible();
  // Its own limit is 3 s; the worker is given 30 for the text before it.
  // The clock jumps, and does not run: the frame would have none of that time to answer in (D231).
  await page.clock.fastForward(4_000);
  await page.clock.fastForward(30_000);
  expect(await other).toBe("ok");
  await expect(b.getByText("run 1", { exact: true })).toBeVisible();
  await expect(says).toHaveText(/^Checking the code did not finish/);
  await expect(b.locator(".pg-status-failed")).toHaveCount(0);
  expect(await run(page, "fine", { id: "b" })).toBe("ok");
  await expect(b.getByText("run 2", { exact: true })).toBeVisible();

  await code.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("a TODO");
  await expect(a.locator(".cm-lintRange-error")).toHaveText("TODO");
  await expect(says).toHaveCount(0);
});

test("a loop that posts what holds no item ends with its worker, and the page goes on (D180)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${site.url}/deaf.html`);
  await expect(page.locator("#a .cm-content")).toBeVisible();
  for (const flood of ["steps", "values", "long", "empty"]) {
    expect(await run(page, `flood ${flood}`), flood).toBe("failed");
    expect(await run(page, "fine", { id: "b" }), flood).toBe("ok");
    await expect(page.locator("#b").getByText("run 1", { exact: true })).toBeVisible();
  }
});

/** What each row of the sandbox's tables about a run that waited behind a stopped one comes to. */
const WAITED: Record<string, (page: Page) => Promise<string>> = {
  "a marked block that waited behind a stopped run, after sandbox.autorun off": async (page) => {
    await openPage(page, `${site.url}/deaf.html`);
    const [a, marked] = [page.locator("#a"), page.locator("#marked")];
    await expect(a.locator(".cm-content")).toBeVisible();
    const stopped = run(page, "loop");
    await expect(a.getByText("looping", { exact: true })).toBeVisible();
    await marked.scrollIntoViewIfNeeded();
    await expect(marked.locator(".pg-stop")).toBeVisible();
    await page.evaluate(async () => {
      const { configure } = await import("/element/define.js" as string);
      configure({ sandbox: { autorun: "off" } });
      (document.getElementById("a") as El).playground.stop();
    });
    expect(await stopped).toBe("cancelled");
    await expect(marked.locator(".pg-run")).toBeVisible();
    return (await isFirst(page)) ? "refused" : "runs";
  },

  "a waiting run whose text became foreign, in the page's engine": async (page) => {
    await openPage(page, `${site.url}/deaf.html`);
    const a = page.locator("#a");
    await expect(a.locator(".cm-content")).toBeVisible();
    const stopped = run(page, "loop");
    await expect(a.getByText("looping", { exact: true })).toBeVisible();
    const waited = run(page, "print 1", { id: "b" });
    await expect(page.locator("#b .pg-stop")).toBeVisible();
    await page.evaluate(() => {
      const [a, b] = ["a", "b"].map((id) => document.getElementById(id) as El) as [El, El];
      b.playground.loadText("print 1", { provenance: "foreign" });
      a.playground.stop();
    });
    expect(await stopped).toBe("cancelled");
    expect(await waited).not.toBe("ok");
    return (await isFirst(page)) ? "blocked" : "ran";
  },

  "a silent run behind a stopped one": async (page) => {
    await openPage(page, `${open.url}/deaf.html`);
    const a = page.locator("#a");
    await expect(a.locator(".cm-content")).toBeVisible();
    const stopped = run(page, "wait");
    await expect(a.getByText("waiting", { exact: true })).toBeVisible();
    posts = 0;
    const { port } = listed.address() as AddressInfo;
    const silent = run(page, `post http://127.0.0.1:${port}/`, { id: "b" });
    await expect.poll(() => posts).toBe(1);
    await a.locator(".pg-stop").click();
    expect(await stopped).toBe("cancelled");
    expect(await silent).toBe("failed");
    const said = page.locator('#b .pg-sr[role="status"]');
    await expect(said).toHaveText("The engine was restarted. Run it again.");
    // The next worker took up nothing before this run.
    expect(await isFirst(page)).toBe(true);
    return posts === 1 ? "sent once" : `sent ${posts} times`;
  },
};

// Chromium's alone: there the frames of a page have a process of their own. Once it ends, Playwright takes the
// page for crashed, so the page is driven by a session of the test's own.
test("a page whose frames' process ends says so of the run in it, and runs again in new frames", async ({
  page,
}) => {
  await openPage(page, `${site.url}/two.html`);
  await expect(page.locator("#b .cm-content")).toBeVisible();
  expect(await run(page, "fine", { id: "b" })).toBe("ok");
  const its = await page.context().newCDPSession(page);
  const evaluate = async (expression: string): Promise<unknown> =>
    (await its.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))
      .result.value;
  /** Runs `code` in a playground: how it ended, and what it printed. */
  const ran = (id: string, code: string) =>
    evaluate(`(async () => {
      const el = document.getElementById("${id}");
      el.value = "${code}";
      const { status, items, error } = (await el.run("run")).outputs.run;
      return [error?.code ?? status, items.map((item) => item.data).join()];
    })()`);
  const lost = ran("a", "loop");
  await expect(page.locator("#a").getByText("looping", { exact: true })).toBeVisible();
  // The loop gives its worker no turn: the frame answers for itself, or it would be gone after two seconds.
  const still = `new Promise((done) => setTimeout(() => done(document.getElementById("a").playground.state.engine), 4000))`;
  expect(await evaluate(still)).toBe("ready");

  const inner = page.frames().find((frame) => frame !== page.mainFrame());
  if (!inner) throw new Error("the page has no sandbox frame");
  // It never answers: the process is gone.
  void (await page.context().newCDPSession(inner)).send("Page.crash").catch(() => {});
  expect(await lost).toEqual(["engine-restarted", "looping"]);
  for (const id of ["a", "b"]) expect(await ran(id, "fine")).toEqual(["ok", "run 1"]);
});

/** Whether a run in the page's engine now is the first of its worker. */
async function isFirst(page: Page): Promise<boolean> {
  expect(await run(page, "fine")).toBe("ok");
  return page.locator("#a").getByText("run 1", { exact: true }).isVisible();
}

const autorun = Object.entries(refusalTable().attempts).filter(([name]) =>
  name.includes("behind a stopped run"),
);
const waited = ["frame", "network"].flatMap((name) =>
  Object.entries(escapeTable(name).waited ?? {}),
);
for (const [name, outcome] of [...autorun, ...waited])
  test(`${name}: ${outcome}`, { tag: "@cross-browser" }, async ({ page }) => {
    expect(await WAITED[name]?.(page)).toBe(outcome);
  });
