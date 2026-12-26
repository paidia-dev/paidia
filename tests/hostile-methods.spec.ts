/**
 * What a worker cannot do by what it says (docs/plan.md D133): a package that breaks the protocol
 * in each way a worker can, on a site's page. Nothing of it is shown, the worker is not started
 * again for it, and the next Run works. Its requests for a line (D97) are held to the run that
 * asks, one at a time, a plain-text prompt of a bounded length, and the run's hold. Its items'
 * tags are refused unless they lie inside their text, and a tag's detail about foreign code is
 * words only (D95). A run that prints without end is stopped, and so is a worker that sends more than the
 * page can read (D240). A failure nothing catches restarts the
 * worker, unless the worker's own listener takes it (D147); its words are the reader's and its stack the
 * console's, also of a worker that does not start (D233).
 */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { assemble } from "../packages/build/assemble.ts";
import { assembleSite } from "../packages/build/site.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";
import { openPage } from "./sites.ts";

const root = join(import.meta.dirname, "..");
let dir: string;
let server: TestServer;

// A built directory with this package alone, and the element the other specs are served.
test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "e2e-hostile-"));
  const hostile = join(dir, "package");
  await cp(join(root, "tests", "packages", "hostile-methods"), hostile, { recursive: true });
  await assemble(hostile, JSON.parse(await readFile(join(hostile, "source.json"), "utf8")));
  // The same, but its worker fails as it starts.
  const broken = join(dir, "broken");
  await cp(hostile, broken, { recursive: true });
  const source = await readFile(join(broken, "source.json"), "utf8");
  await writeFile(join(broken, "worker.js"), 'throw new RangeError("no start");');
  await assemble(broken, { ...JSON.parse(source), id: "broken", aliases: [] });
  const frames = join(dir, "frames");
  await buildFrames(frames);
  const element = process.env["E2E_DIR"] ?? join(root, ".cache", "e2e");
  const out = join(dir, "site");
  await assembleSite({ out, frames, element, packages: [hostile, broken] });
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
  loadText(text: string, options?: { provenance?: "foreign" }): void;
  feature(name: "steps"): Promise<{
    inspect(output: string, item: string, tag: string): Promise<{ html: string } | null>;
  }>;
  output(id: string): {
    status: string;
    error?: { message: string };
    foreign?: boolean;
    items: { data: unknown }[];
  };
}

interface El extends HTMLElement {
  value: string;
  ready: Promise<Model>;
  playground: Model;
  run(output: string, options?: { timeoutMs?: number | undefined }): Promise<unknown>;
}

/** Each way, with what the run that tried it prints (the code of a refusal, or `done`), or why it failed. */
const WAYS: Record<string, string | RegExp> = {
  "unknown request": "-32601",
  "the page's methods": "-32601",
  "another request": "done",
  "a settled request": "done",
  "a wrong answer": /status: expected one of/,
  "a deep answer": /status: expected one of/,
  "before its session": "-32600",
  "a flood": "done",
  // Its lines would be missing, so it does not count as done (D240).
  "a long message": /of 180\d+ characters is longer than/,
  "a long answer": /of 180\d+ characters is longer than/,
  "bad tags": "done",
};

/** A page with the playground `#a` on the hostile package, its model and package loaded. */
async function hostilePage(page: Page): Promise<void> {
  await openPage(page, `${server.url}/page.html`);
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
}

/** Runs `code` on the output, and what it printed once it is over. */
const runOn = (page: Page, code: string, output = "run", timeoutMs?: number) =>
  page.evaluate(
    async ([code, output, timeoutMs]) => {
      const el = document.getElementById("a") as El;
      el.value = code;
      await el.run(output, timeoutMs === undefined ? {} : { timeoutMs });
      const { status, items, error } = el.playground.output(output);
      return { status, printed: items.map((i) => i.data).join(), error: error?.message };
    },
    [code, output, timeoutMs] as const,
  );

test("a worker that breaks the protocol shows nothing on the page, and the next Run works", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const written: string[] = [];
  page.on("console", (m) => written.push(m.text()));
  await hostilePage(page);
  const run = (code: string) => runOn(page, code);

  let runs = 1;
  expect(await run("fine")).toMatchObject({ status: "ok", printed: "run 1" });
  for (const [way, printed] of Object.entries(WAYS))
    await test.step(way, async () => {
      const tried = await run(way);
      if (typeof printed === "string") expect(tried).toMatchObject({ status: "ok", printed });
      else {
        expect(tried.status).toBe("failed");
        expect(tried.error).toMatch(printed);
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
  // Once for the two, with the worker's name.
  expect(written.filter((text) => /worker server .*is longer than/.test(text))).toHaveLength(1);
});

test("a worker whose run goes on after a message that is too long is stopped, also one that listens, and the next Run waits for that alone (D240)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await hostilePage(page);
  const restarts = () =>
    page.evaluate(
      () => (window as unknown as { said: string[] }).said.join().split("restarting").length - 1,
    );
  for (const [i, then] of ["a loop", "a wait"].entries())
    await test.step(then, async () => {
      expect(await runOn(page, "fine")).toMatchObject({ status: "ok" });
      expect(await runOn(page, `a long message, then ${then}`)).toMatchObject({
        status: "failed",
        error: expect.stringMatching(/is longer than/),
      });
      const before = i === 0 ? 0 : await restarts();
      const began = Date.now();
      expect(await runOn(page, "fine")).toMatchObject({ status: "ok" });
      await expect.poll(restarts).toBeGreaterThan(before);
      expect(await runOn(page, "fine")).toMatchObject({ status: "ok" });
      expect(Date.now() - began).toBeLessThan(5000);
    });
});

/**
 * A worker that sends the page more than it can read is stopped, or what it sends is cut (`stops` false), and
 * the page keeps its turns meanwhile.
 */
async function floodsOnce(
  page: Page,
  way: string,
  ends: Record<string, unknown>,
  stops = true,
): Promise<void> {
  await hostilePage(page);
  expect(await runOn(page, "fine")).toMatchObject({ status: "ok", printed: "run 1" });
  await page.evaluate(() => {
    const began = performance.now();
    const seen = { turns: 0, stopped: 0 };
    Object.assign(window, { seen });
    setInterval(() => seen.turns++, 20);
    document.getElementById("a")?.addEventListener("playground-state", (e) => {
      if (JSON.stringify((e as CustomEvent).detail).includes("restarting"))
        seen.stopped ||= performance.now() - began;
    });
  });
  expect(await runOn(page, way)).toMatchObject(ends);
  await page.waitForTimeout(10_000);
  const { turns, stopped } = await page.evaluate(
    () => (window as unknown as { seen: { turns: number; stopped: number } }).seen,
  );
  expect(turns).toBeGreaterThan(250);
  if (stops) expect(stopped).toBeGreaterThan(0);
  expect(stopped).toBeLessThan(3000);
  const printed = stops ? "run 1" : "run 3";
  expect(await runOn(page, "fine")).toMatchObject({ status: "ok", printed });
}

test("a port or a stream in the place of a canvas's picture is refused in the worker, which goes on (D240)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await hostilePage(page);
  const ends = { status: "ok", printed: "TypeError,TypeError" };
  expect(await runOn(page, "a port and a stream as a picture")).toMatchObject(ends);
  expect(await runOn(page, "fine")).toMatchObject({ status: "ok", printed: "run 2" });
});

for (const [way, stops] of [
  ["long addresses after its run", false],
  ["long lists of options after its run", false],
  ["a map in place of its options after its run", false],
  ["values that are no string after its run", true],
  ["ports beside a text after its run", false],
  ["streams beside a text after its run", false],
  ["ports beside an address and a picture after its run", false],
] as const)
  test(`a worker that sends ${way} does not hold the page (D240)`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await floodsOnce(page, way, { status: "ok", printed: "done" }, stops);
  });

for (const [way, ends] of [
  ["long messages after its run", { status: "ok", printed: "done" }],
  [
    "long messages beside its run",
    { status: "failed", error: expect.stringMatching(/belong to no run/) },
  ],
] as const)
  test(`a worker that sends ${way} is stopped, and the page goes on (D240)`, {
    tag: "@cross-browser",
  }, async ({ page, playwright, browserName, launchOptions }) => {
    test.setTimeout(90_000);
    await floodsOnce(page, way, ends);
    if (browserName !== "chromium") return;
    // Where the frame has a process of its own, the page alone sees that it gets no turn.
    const browser = await playwright.chromium.launch({
      ...launchOptions,
      args: ["--site-per-process", "--enable-features=IsolateSandboxedIframes"],
    });
    try {
      await floodsOnce(await browser.newPage(), way, ends);
    } finally {
      await browser.close();
    }
  });

// Gathered lines, and a message for each: those the sandbox frame gathers and counts too (D133). The
// time limit is far off, so that it is the bound that ends the run on a busy machine as well.
for (const program of ["an endless print", "an endless print, a message a line"])
  test(`a program that prints without end is stopped: what it printed stays, the page says why, and Run works again (${program})`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await hostilePage(page);
    const a = page.locator("#a");
    const { status, printed, error } = await runOn(page, program, "run", 40_000);
    expect(status).toBe("failed");
    expect(error).toMatch(/more than \d+ items/);
    expect(printed).toMatch(/^line 1\n,line 2\n/);
    await expect(a.locator("[part=status]")).toHaveText("Stopped: the output was too long.");
    await expect(a.getByText("line 1", { exact: true })).toBeVisible();
    // The reader goes on: they type another program and press Run, which a new worker runs.
    await a.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("fine");
    await a.locator(".pg-run").click();
    // The endless print stays until the new run answers, and a look for a text goes through all its
    // lines: in Firefox each holds the page for a second. So the page is first asked for the run's end.
    await expect
      .poll(() =>
        page.evaluate(() => (document.getElementById("a") as El).playground.output("run").status),
      )
      .toBe("ok");
    await expect(a.getByText("run 1", { exact: true })).toBeVisible();
    await expect(a.getByText("line 1", { exact: true })).toHaveCount(0);
  });

test("an error or a rejection nothing catches restarts the worker, unless its own listener takes it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const written: string[] = [];
  page.on("console", (m) => written.push(m.text()));
  page.on("pageerror", (e) => written.push(String(e)));
  await hostilePage(page);
  expect(await runOn(page, "fine")).toMatchObject({ status: "ok", printed: "run 1" });
  let runs = 1;
  for (const way of ["an error it takes", "a rejection it takes"])
    await test.step(`${way}: the run goes on, in the same worker`, async () => {
      expect(await runOn(page, way)).toMatchObject({ status: "ok", printed: "went on" });
      runs += 2;
      expect(await runOn(page, "fine")).toMatchObject({ status: "ok", printed: `run ${runs}` });
    });
  await test.step("an error event that the package sends itself is no failure, and reaches its listeners as it is", async () => {
    expect(await runOn(page, "error events of its own")).toMatchObject({
      status: "ok",
      printed: "true,true",
    });
    runs += 2;
    expect(await runOn(page, "fine")).toMatchObject({ status: "ok", printed: `run ${runs}` });
  });
  for (const [way, said] of [
    ["an error nobody hears", "thrown"],
    ["a rejection nobody hears", "rejected"],
    ["an error it leaves", "thrown"],
    ["a rejection it leaves", "rejected"],
    // Nothing tells it from the browser's in Firefox and WebKit.
    ["a rejection's event of its own", "its own"],
  ] as const)
    await test.step(`${way}: the run fails with what it said, and the worker is started again`, async () => {
      expect(await runOn(page, way)).toMatchObject({
        status: "failed",
        error: `a worker failed: Error: ${said}`,
      });
      // Once, with its stack; the third says too that the worker is not started again by itself.
      const lines = () =>
        written.filter(
          (text) => text.includes(`Error: ${said}`) && !text.includes("failed 3 times"),
        );
      await expect.poll(lines).toHaveLength(1);
      expect(lines()[0]).toMatch(/its worker server failed: Error: [\w ]+\n.*blob:/);
      written.length = 0;
      expect(await runOn(page, "fine")).toMatchObject({ status: "ok", printed: "run 1" });
    });
  await test.step("a worker that does not start says why, and its stack to the console", async () => {
    await page.evaluate(() => document.getElementById("a")?.setAttribute("language", "broken"));
    await page.evaluate(async () => {
      const el = document.getElementById("a") as El;
      await (await el.ready).ready;
    });
    const failed = await runOn(page, "fine");
    expect(failed).toMatchObject({ status: "failed", error: "RangeError: no start" });
    const lines = () => written.filter((text) => text.includes("no start"));
    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toMatch(/its worker server did not start: RangeError: no start\n.*blob:/);
    await page.evaluate(async () => {
      const el = document.getElementById("a") as El;
      el.setAttribute("language", "hostile-methods");
      await (await el.ready).ready;
    });
  });
  await test.step("a run that takes its failure and never answers meets its time limit", async () => {
    expect(await runOn(page, "a rejection it takes, and no answer", "run", 500)).toMatchObject({
      status: "timeout",
    });
  });
});

test("a text whose check ends the worker costs no other playground its run, and its own says so (D233)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await hostilePage(page);
  // A second playground of the language, which nobody touches: its text is checked with the first's.
  await page.evaluate(async () => {
    const other = document.getElementById("a")?.cloneNode() as El;
    other.id = "b";
    other.textContent = "dies when it is checked";
    document.querySelector("main")?.append(other);
    await (await other.ready).ready;
  });
  const said = page.locator("#b").locator("p", { hasText: "did not finish" });
  for (let i = 0; i < 4; i++) {
    expect(await runOn(page, "fine")).toMatchObject({ status: "ok", error: undefined });
    await expect(said).toHaveText(/^Checking the code did not finish/);
  }
  await expect(page.locator("#a").getByText("did not finish")).toHaveCount(0);
  const own = await page.evaluate(async () => {
    const other = document.getElementById("b") as El;
    await other.run("run");
    const { status, error } = other.playground.output("run");
    return { status, error: error?.message };
  });
  expect(own).toEqual({ status: "failed", error: "a worker failed: Error: checked" });
  expect(await runOn(page, "fine")).toMatchObject({ status: "ok" });
  await page.evaluate(() => {
    (document.getElementById("b") as El).value = "fine";
  });
  await expect(said).toHaveCount(0);
});

test("a worker that edits its text and ends at each is not started again for ever (D233)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const crashes: string[] = [];
  page.on("console", (m) => {
    if (m.text().includes("its worker server failed")) crashes.push(m.text());
  });
  await hostilePage(page);
  expect(await runOn(page, "fine")).toMatchObject({ status: "ok" });
  await page.evaluate(() => {
    (document.getElementById("a") as El).value = "edits and dies";
  });
  await expect.poll(() => crashes.length).toBeGreaterThan(0);
  // Each took a tenth of a second.
  await page.waitForTimeout(3000);
  const then = crashes.length;
  expect(then).toBeLessThanOrEqual(3);
  await page.waitForTimeout(2000);
  expect(crashes).toHaveLength(then);
  expect(await page.evaluate(() => (document.getElementById("a") as El).value)).toMatch(/dies!/);
  // The first run may still meet the last of those texts.
  await expect.poll(async () => (await runOn(page, "fine")).status).toBe("ok");
});

test("a worker asks for a line only for its own running output, one at a time, with a short plain-text prompt, and not after Stop", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await hostilePage(page);
  const a = page.locator("#a");
  const ask = a.locator(".pg-ask");
  await test.step("for a request that was answered, another output's run that is over, an id nobody gave (the host's own among them), or none: refused", async () => {
    expect(await runOn(page, "fine", "other")).toMatchObject({ status: "ok" });
    expect(await runOn(page, "input outside its run")).toMatchObject({
      status: "ok",
      printed: "-32600",
    });
  });
  await test.step("a second request while the first waits: refused; the first given up closes the line", async () => {
    expect(await runOn(page, "input twice at once")).toMatchObject({
      status: "ok",
      printed: "-32600,-32800",
    });
    await expect(ask).toHaveCount(0);
  });
  await test.step("a prompt over 1000 characters: refused", async () => {
    expect(await runOn(page, "a long prompt")).toMatchObject({ status: "ok", printed: "-32602" });
  });
  await test.step("a prompt of one 1000-character word stays inside the element", async () => {
    const asked = runOn(page, "a long word");
    await expect(ask).toBeVisible();
    // The text itself, not only its box: a box may keep its width while the word runs past it.
    const [right, edge] = await ask.locator("[part=ask-prompt]").evaluate((label) => {
      const text = document.createRange();
      text.selectNodeContents(label);
      const host = (label.getRootNode() as ShadowRoot).host;
      return [text.getBoundingClientRect().right, host.getBoundingClientRect().right];
    });
    expect(right).toBeLessThanOrEqual(edge + 0.5);
    await ask.getByRole("button", { name: "End of input" }).click();
    expect(await asked).toMatchObject({ status: "ok", printed: "answered" });
  });
  await test.step("a prompt that is HTML is shown as its text", async () => {
    const asked = runOn(page, "an HTML prompt");
    await expect(ask).toBeVisible();
    await expect(ask.locator("[part=ask-prompt]")).toHaveText('<img src="x" id="hostile-img">');
    await expect(page.locator("#hostile-img, img")).toHaveCount(0);
    expect(await a.evaluate((el) => el.shadowRoot?.querySelectorAll("img").length)).toBe(0);
    await ask.getByRole("button", { name: "End of input" }).click();
    expect(await asked).toMatchObject({ status: "ok", printed: "answered" });
  });
  await test.step("after Stop the waiting request is cancelled, and one asked after it refused", async () => {
    const stopped = runOn(page, "input, then Stop");
    await expect(ask).toBeVisible();
    await a.locator(".pg-stop").click();
    expect(await stopped).toMatchObject({ status: "cancelled" });
    await expect(ask).toHaveCount(0);
    await expect.poll(async () => (await runOn(page, "after Stop")).printed).toBe("-32600,-32800");
  });
});

test("a worker that gives up its request and asks again does not hold its run past the hold: the run times out", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.clock.install();
  await hostilePage(page);
  const a = page.locator("#a");
  await a.evaluate((el) => {
    const asks: unknown[] = [];
    Object.assign(window, { asks });
    el.addEventListener("playground-ask", (e) => asks.push((e as CustomEvent).detail));
  });
  const asks = () => page.evaluate(() => (window as unknown as { asks: unknown[] }).asks.length);
  // A limit the test's own time does not reach: only the page's clock, put forward below, does.
  const asked = runOn(page, "ask, give up, ask again", "run", 300_000);
  await expect(a.locator(".pg-ask")).toBeVisible();
  // Past the run's hold (ten minutes, METHOD.input.limits.holdMs), spent by the one request that
  // waits: the line says the time limit counts again.
  await page.clock.fastForward(600_000);
  await expect(a.locator("[part=ask-note]")).toBeVisible();
  expect(await asks()).toBe(1);
  // From the reader's edit on it gives up and asks again: a fresh request holds nothing more.
  await a.locator(".cm-content").click();
  await page.keyboard.type(" ");
  await expect.poll(asks).toBeGreaterThan(3);
  // Past the run's own limit, however often it asks again.
  await page.clock.fastForward(300_000);
  expect(await asked).toMatchObject({ status: "timeout" });
  await expect(a.locator(".pg-ask")).toHaveCount(0);
});

test("a tag's detail about foreign code is words only: no link, picture or HTML of the worker's", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await hostilePage(page);
  const detail = () =>
    page.evaluate(async () => {
      const steps = await (document.getElementById("a") as El).playground.feature("steps");
      return (await steps.inspect("run", "i", "t"))?.html ?? "";
    });
  // The page's own code: the worker's Markdown, made safe (its raw HTML dropped).
  expect(await runOn(page, "fine")).toMatchObject({ status: "ok" });
  const own = await detail();
  expect(own).toContain("<strong>forged</strong>");
  expect(own).toContain('href="https://example.com/forged"');
  expect(own).not.toContain("hostile-inspect");
  // Foreign code runs on the reader's press, on an engine of its own.
  await page.evaluate(() =>
    (document.getElementById("a") as El).playground.loadText("fine", { provenance: "foreign" }),
  );
  await page.locator("#a .pg-run").click();
  await expect
    .poll(() =>
      page.evaluate(() => (document.getElementById("a") as El).playground.output("run").foreign),
    )
    .toBe(true);
  const foreign = await detail();
  expect(foreign).toContain("forged");
  expect(foreign).not.toMatch(/<a|<img|href|src=/);
  // The site's own code again, not run yet: the output is still the foreign program's (D115).
  await page.evaluate(() => (document.getElementById("a") as El).playground.loadText("own"));
  expect(await detail()).toBe(foreign);
});
