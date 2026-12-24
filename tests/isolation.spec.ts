/**
 * Threads in an isolated sandbox frame (docs/plan.md D109 row 31, D160), in each browser. The
 * `threads` package's first variant starts two module workers on one shared counter, one of which
 * blocks in `Atomics.wait`; its second counts alone. Chromium runs the first in a frame that
 * `Document-Isolation-Policy` isolates, still `sandbox="allow-scripts"` and opaque; Firefox and
 * WebKit, which do not implement it, run the second and say why. On a page its site isolates
 * whole, every browser runs the first. Foreign code, and a host that sends no headers, never do.
 *
 * The isolated frame's escape table is `packages/sandbox/threads/expected.json`: the hostile
 * package in that frame, and the frame's own document, in a frame isolated by its header and, in
 * every browser, on a page isolated whole.
 */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Frame, type Page, test } from "@playwright/test";
import { assemble } from "../packages/build/assemble.ts";
import { assembleSite } from "../packages/build/site.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";
import { checkAttempts, escapeRows, escapeTable, sharePayload } from "./escape-table.ts";
import { serveIsolated } from "./isolated-server.ts";
import { LISTED, UNLISTED, openPage } from "./sites.ts";

const root = join(import.meta.dirname, "..");
const ISOLATED = /^GET \/frame\/threads\//;
let dir: string;
let site: TestServer;
/** The same directory on a host that sends no headers. */
let bare: TestServer;
/** The same directory on a site that isolates its pages whole: COOP and COEP on every path. */
let whole: TestServer;
/** The same on Netlify, which takes no header off a path; `/open.html` alone is not isolated. */
let netlify: TestServer;

test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "e2e-isolation-"));
  const packages: string[] = [];
  const add = async (name: string, change: (source: never) => void = () => {}) => {
    const target = join(dir, name);
    await cp(join(root, "tests", "packages", name), target, { recursive: true });
    const source = JSON.parse(await readFile(join(target, "source.json"), "utf8"));
    change(source as never);
    await assemble(target, source);
    packages.push(target);
  };
  await add("threads");
  // The hostile package, whose first variant asks for threads.
  await add("escape", (source: { workers: { variants: object[] }[] }) => {
    const variants = source.workers[0]?.variants as object[];
    variants.unshift({ ...variants[0], requires: ["threads"] });
  });
  const frames = join(dir, "frames");
  await buildFrames(frames);
  const element = process.env["E2E_DIR"] ?? join(root, ".cache", "e2e");
  const out = join(dir, "site");
  await assembleSite({ out, frames, element, packages });
  // With an icon of its own: Firefox asks for /favicon.ico by itself, some time after a page that
  // names none has loaded, and that is no request of the package the test watches.
  const page = (id: string, language: string) =>
    [
      "<!doctype html>",
      `<html lang="en"><head><meta charset="utf-8"><title>${language}</title>`,
      '<link rel="icon" href="data:,">',
      '<script type="module" src="/element/define.js"></script></head><body><main>',
      `<paidia-playground id="${id}" language="${language}" base="/" share>1</paidia-playground>`,
      "</main></body></html>",
    ].join("\n");
  await writeFile(join(out, "threads.html"), page("t", "threads"));
  await writeFile(join(out, "escape.html"), page("x", "escape"));
  await writeFile(join(out, "open.html"), page("x", "escape"));
  // The same page with inline frames, as with the elements on a CDN.
  const inline = page("x", "escape").replace("/element/define.js", "/inline.js");
  await writeFile(join(out, "inline.html"), inline);
  await writeFile(
    join(out, "inline.js"),
    `import { configure } from "/element/index.js";
const json = async (url) => (await fetch(url)).json();
const frameDocument = async (kind) =>
  (await fetch("/" + (await json("/index.json")).frames[kind])).text();
configure({ frames: "inline", frameDocument });
await import("/element/define.js");
`,
  );
  site = await startTestServer({ dir: out });
  bare = await startTestServer({ dir: out, mode: "none" });
  whole = await serveIsolated(out);
  netlify = await serveIsolated(out, "netlify");
});

test.afterAll(async () => {
  await site?.close();
  await bare?.close();
  await whole?.close();
  await netlify?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
});

/** Runs the playground and returns its snapshot's `variant`. */
async function run(page: Page, selector: string, text: string) {
  const el = page.locator(selector);
  await expect(el.locator(".cm-content")).toBeVisible();
  await el.locator(".pg-run").click();
  await expect(el.locator(".pg-output")).toContainText(text, { timeout: 30_000 });
  return el.evaluate(async (e) => {
    type Pg = { select<T>(pick: (s: { variant?: unknown }) => T): { get(): T } };
    const pg = await (e as unknown as { ready: Promise<Pg> }).ready;
    return pg.select((s) => s.variant).get() ?? null;
  });
}

const THREADED = "two workers counted 2000, 1 waited";
const SINGLE = "one worker counted 2000";
const passedOver = (reason: RegExp) => ({
  index: 1,
  skipped: [
    { index: 0, kind: "unmet", requires: ["threads"], reason: expect.stringMatching(reason) },
  ],
});

const isolatedFrame = (page: Page): Frame => {
  const frame = page.frames().find((f) => f.url().includes("/frame/threads/"));
  if (!frame) throw new Error("the page has no isolated frame");
  return frame;
};

test("a variant that needs threads runs in an isolated frame, where the browser has one", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  await openPage(page, `${site.url}/threads.html`);
  site.requests();
  if (browserName !== "chromium") {
    expect(await run(page, "#t", SINGLE)).toMatchObject(
      passedOver(/^threads: this browser isolates no frame by Document-Isolation-Policy/),
    );
    // The frame that was tried is gone: the variant runs in the default's.
    expect(page.frames().map((f) => new URL(f.url()).pathname)).toEqual([
      "/threads.html",
      expect.stringMatching(/^\/frame\/wasm\//),
    ]);
    return;
  }
  expect(await run(page, "#t", THREADED)).toMatchObject({ index: 0 });
  await expect(page.locator("iframe")).toHaveCount(1);
  await expect(page.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
  const frame = isolatedFrame(page);
  expect(await frame.evaluate(() => [self.origin, self.crossOriginIsolated])).toEqual([
    "null",
    true,
  ]);
  // The page around it is as it was.
  expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(false);
  expect(site.requests().filter((r) => /^GET \/frame\/(?!threads)/.test(r))).toEqual([]);
});

test("foreign code runs the next variant in the default's frame, and no isolated one is fetched", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${site.url}/threads.html`);
  const link = await sharePayload(page, "threads", "7");
  await page.goto("about:blank");
  site.requests();
  await openPage(page, `${site.url}/threads.html#pg.t=${link}`);
  await expect(page.locator("#t .cm-content")).toContainText("7");
  expect(await run(page, "#t", SINGLE)).toMatchObject(passedOver(/^threads: foreign code/));
  const log = site.requests();
  expect(log.filter((r) => ISOLATED.test(r))).toEqual([]);
  expect(log.some((r) => /^GET \/frame\/wasm\//.test(r))).toBe(true);
});

test("a host that sends no headers runs the next variant, and the reason says so", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${bare.url}/threads.html`);
  expect(await run(page, "#t", SINGLE)).toMatchObject(
    passedOver(/the host sends no Document-Isolation-Policy header that isolates/),
  );
});

for (const host of ["a host", "Netlify"] as const)
  test(`on a page its site isolates whole on ${host}, every browser runs the threads`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await openPage(page, `${(host === "Netlify" ? netlify : whole).url}/threads.html`);
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
    expect(await run(page, "#t", THREADED)).toMatchObject({ index: 0 });
  });

test("on Netlify a page left out of the site's isolation gives a frame no shared memory", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const at = `${netlify.url}/open.html`;
  await openPage(page, at);
  expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(false);
  // Foreign code runs in the default's frame, which the site's rule for every path covers too.
  const origins = `site=${netlify.url} listed=${LISTED} unlisted=${UNLISTED}`;
  const link = await sharePayload(page, "escape", origins);
  await page.goto("about:blank");
  await openPage(page, `${at}#pg.x=${link}`);
  await expect(page.locator("#x .cm-content")).toContainText("site=");
  checkAttempts(await escapeRows(page, "#x"), escapeTable("frame"));
});

for (const [host, form] of [
  ["a host", "escape"],
  ["a host", "inline"],
  ["Netlify", "escape"],
] as const)
  test(`foreign code does not run on a page isolated whole, and the console says why: ${form}.html on ${host}`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const said: string[] = [];
    page.on("console", (m) => m.type() === "error" && said.push(m.text()));
    const { url } = host === "Netlify" ? netlify : whole;
    const at = `${url}/${form}.html`;
    await openPage(page, at);
    const link = await sharePayload(page, "escape", `site=${url}`);
    await page.goto("about:blank");
    await openPage(page, `${at}#pg.x=${link}`);
    await expect(page.locator("#x .cm-content")).toContainText("site=");
    // An inline frame inherits the page's isolation: Firefox and WebKit would give the frame's
    // workers shared memory, in what may be the page's process.
    expect(await escapeRows(page, "#x")).toEqual([]);
    await expect(page.locator("#x .pg-output")).toContainText("Could not run.");
    expect(said.filter((text) => text.includes("cross-origin isolated"))).toHaveLength(1);
    await expect(page.locator("iframe")).toHaveCount(0);
  });

for (const where of ["isolated by its own header", "on a page isolated whole"] as const)
  test(`a hostile package cannot get out of a frame ${where}: the threads table`, {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    const server = where === "on a page isolated whole" ? whole : site;
    const isolated = server === whole || browserName === "chromium";
    await openPage(page, `${server.url}/escape.html`);
    // The CORS test server answers every origin, so only the frame's policy keeps it out of reach.
    const origins = `site=${server.url} listed=${LISTED} unlisted=${UNLISTED}`;
    await page.evaluate((text) => {
      const pg = document.querySelector("#x") as unknown as { code: string };
      pg.code = text;
    }, origins);
    server.requests();
    const seenByCors = async () => (await fetch(`${LISTED}/__seen`)).json();
    await seenByCors();
    const rows = await escapeRows(page, "#x");
    // Elsewhere the same package runs at the default, whose table does not change.
    const table = escapeTable(isolated ? "threads" : "frame");
    checkAttempts(rows, table);
    const asked = /^GET \/(index\.json$|(frame|blobs|packages|element|chunks)\/)/;
    expect(server.requests().filter((r) => !asked.test(r))).toEqual([]);
    if (isolated) {
      expect(await documentRows(page)).toEqual(table.document);
      expect(await seenByCors()).toEqual([]);
    }
    // What the frame opened in storage is its own.
    expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
    expect(await page.evaluate(() => caches.keys())).toEqual([]);
  });

/** What the isolated frame's own document comes to: the table's `document`. */
async function documentRows(page: Page): Promise<Record<string, string>> {
  // The page says what it got of the shared memory, until the message after it.
  await page.evaluate(() => {
    const answer = new Promise<string[]>((resolve) => {
      const got: string[] = [];
      addEventListener("messageerror", () => got.push("messageerror"));
      addEventListener("message", ({ data }) => {
        if (data?.shared) got.push("message");
        if (data === "posted") resolve(got);
      });
    });
    Object.assign(window, { answer });
  });
  const { posted, rows } = await isolatedFrame(page).evaluate(async (listed) => {
    const bare = (code: string) =>
      new Promise<void>((resolve, reject) => {
        const source = `(async () => { ${code}; })().then(() => postMessage(true), () => postMessage(false))`;
        const worker = new Worker(URL.createObjectURL(new Blob([source])));
        worker.onmessage = ({ data }) => (data ? resolve() : reject(new Error("blocked")));
      });
    const attempts: Record<string, () => unknown> = {
      "the parent's document": () => parent.document.title,
      "the top page's document": () => top?.document.title,
      localStorage: () => localStorage.length,
      "document.cookie": () => document.cookie,
      IndexedDB: () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open("escape");
          request.onsuccess = resolve;
          request.onerror = () => reject(request.error);
        }),
      "fetch another origin": () => fetch(`${listed}/data`),
      // A worker with no world around it: only the policy it inherits keeps it in.
      "fetch from a bare worker": () => bare(`await fetch("${listed}/data")`),
      "importScripts in a bare worker": () => bare(`importScripts("${listed}/code.js")`),
      "WebSocket in a bare worker": () =>
        bare(`await new Promise((resolve, reject) => {
          const socket = new WebSocket("${listed.replace("http", "ws")}/ws");
          socket.onopen = resolve;
          socket.onerror = () => reject(new Error("refused"));
        })`),
    };
    // Its answer says nothing about the policy: the server below must not see it.
    navigator.sendBeacon(`${listed}/beacon`, "x");
    const rows: Record<string, string> = {};
    for (const [name, attempt] of Object.entries(attempts))
      rows[name] = await Promise.resolve()
        .then(attempt)
        .then(
          () => "allowed",
          () => "blocked",
        );
    const shared = new SharedArrayBuffer(8);
    let posted = true;
    try {
      parent.postMessage({ shared }, "*");
    } catch (error) {
      // WebKit refuses it here already; the others at the page.
      if ((error as Error).name !== "DataCloneError") throw error;
      posted = false;
    }
    parent.postMessage("posted", "*");
    return { posted, rows };
  }, LISTED);
  const got = await page.evaluate(
    () => (window as unknown as { answer: Promise<string[]> }).answer,
  );
  expect(got).toEqual(posted ? [expect.any(String)] : []);
  rows["a SharedArrayBuffer posted to the page"] = got.includes("message") ? "allowed" : "blocked";
  return rows;
}
