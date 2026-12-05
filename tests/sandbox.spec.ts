/**
 * The sandbox in real browsers (docs/plan.md D5–D6, .claude/rules/sandbox.md):
 * a package runs in an opaque, network-less frame, with the full headers and
 * with none; a hostile package's every attempt to get out is refused, and
 * the server sees no request it did not expect.
 */
import { FULL, NONE } from "./sites.ts";
import { expect, type Page, test } from "@playwright/test";

const SITES = {
  "full headers": FULL,
  "no headers": NONE,
} as const;

/** Attempts that may succeed inside the frame's own opaque origin, never the site's. */
const OWN_STORAGE = new Set(["IndexedDB", "Cache Storage"]);

async function requests(site: string): Promise<string[]> {
  return (await (await fetch(`${site}/__requests`)).json()) as string[];
}

async function open(page: Page, site: string) {
  await requests(site); // clear the log
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${site}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  return errors;
}

for (const [mode, site] of Object.entries(SITES)) {
  test.describe(mode, () => {
    test("a package runs in the sandbox, and only its files are fetched", async ({ page }) => {
      const errors = await open(page, site);
      const download = await page.evaluate(() => window.harness.load("echo"));
      expect(download).toMatchObject({ runtime: "js" });
      expect(await page.evaluate(() => window.harness.frames())).toBe(0);

      const state = await page.evaluate(() => window.harness.activate("echo"));
      expect(state).toMatchObject({ kind: "ready" });
      expect(await page.evaluate(() => window.harness.frames())).toBe(1);
      const sandbox = await page.locator("iframe").getAttribute("sandbox");
      expect(sandbox).toBe("allow-scripts");

      await page.evaluate(() =>
        window.harness.open("echo", "playground:///a/main.echo", "world\n"),
      );
      const { streamed, result } = await page.evaluate(() =>
        window.harness.run("echo", "playground:///a/main.echo"),
      );
      expect(streamed).toEqual([{ kind: "text/plain", data: "hello, " }]);
      expect(result).toEqual({
        status: "ok",
        items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: "world\n" } }],
      });

      const seen = await requests(site);
      const allowed = [
        /^GET \/$/,
        /^GET \/harness\.js$/,
        /^GET \/index\.json$/,
        /^GET \/frame\/(wasm|eval|plain)\/[0-9a-f]{12}\.html$/,
        /^GET \/packages\/echo\.[0-9a-f]{12}\/manifest\.json$/,
        /^GET \/blobs\/[0-9a-f]{64}\.(js|txt)$/,
        /^GET \/favicon\.ico$/,
      ];
      for (const r of seen)
        expect(
          allowed.some((a) => a.test(r)),
          r,
        ).toBe(true);
      expect(errors).toEqual([]);
    });

    test("a hostile package cannot get out", async ({ page }) => {
      await open(page, site);
      await page.evaluate(() => window.harness.load("escape"));
      await page.evaluate(() => window.harness.activate("escape"));
      await page.evaluate(() => window.harness.open("escape", "playground:///e/main.escape", ""));
      const { result } = await page.evaluate(() =>
        window.harness.run("escape", "playground:///e/main.escape"),
      );
      const table = result.items?.[0]?.data as { rows: [string, string][] } | undefined;
      const rows = table?.rows ?? [];
      expect(rows.length).toBeGreaterThan(10);
      for (const [attempt, outcome] of rows) {
        // Storage may open in the frame's own opaque origin (WebKit's Cache
        // Storage does); it must then be the frame's alone, checked below.
        if (OWN_STORAGE.has(attempt)) continue;
        expect(outcome, attempt).toMatch(/^blocked/);
      }
      const visible = await page.evaluate(async () => ({
        caches: "caches" in window ? await caches.keys() : [],
        databases: (await indexedDB.databases()).map((d) => d.name),
      }));
      expect(visible.caches).not.toContain("escape");
      expect(visible.databases).not.toContain("escape");

      const seen = await requests(site);
      const fromSandbox = seen.filter(
        (r) =>
          !/^GET \/(|harness\.js|index\.json|favicon\.ico|frame\/.*|packages\/escape\..*|blobs\/[0-9a-f]{64}\.js)$/.test(
            r,
          ),
      );
      expect(fromSandbox).toEqual([]);
    });
  });
}

test("a working frame stays open after it has loaded", async ({ page }) => {
  // Chromium fires the frame's load event after its message: the check for a
  // refused frame must not close one that answered.
  await page.goto(`${SITES["full headers"]}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("echo"));
  await page.evaluate(() => window.harness.activate("echo"));
  await page.waitForTimeout(4_500);
  expect(await page.evaluate(() => window.harness.frames())).toBe(1);
  await page.evaluate(() => window.harness.open("echo", "playground:///s/main.echo", "later\n"));
  const { result } = await page.evaluate(() =>
    window.harness.run("echo", "playground:///s/main.echo"),
  );
  expect(result.status).toBe("ok");
});

test("a frame refused by its headers fails at once, saying why", async ({ page }) => {
  // A page of the site, whose own policy says frame-ancestors 'none', stands in
  // for a frame document that a host served with the site's headers.
  await page.goto(`${SITES["full headers"]}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  const { outcome, ms } = await page.evaluate(() => window.harness.frameAt("/element.html"));
  expect(outcome).toMatch(/X-Frame-Options: DENY.*frame-ancestors/);
  expect(ms).toBeLessThan(10_000);
});

test("a frame whose policy is not its kind's is refused, and left unconnected (D105)", async ({
  page,
}) => {
  await page.goto(`${SITES["no headers"]}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  const { frames } = (await (await fetch(`${SITES["no headers"]}/index.json`)).json()) as {
    frames: Record<string, string>;
  };
  // The right document for each kind opens; any other kind's document does not.
  for (const kind of ["wasm", "eval", "plain", "render"] as const) {
    const right = await page.evaluate(([url, k]) => window.harness.frameAt(`/${url}`, k), [
      frames[kind] as string,
      kind,
    ] as const);
    expect(right.outcome, kind).toBe("opened");
    const wrong = await page.evaluate(([url, k]) => window.harness.frameAt(`/${url}`, k), [
      frames[kind] as string,
      kind === "eval" ? "wasm" : "eval",
    ] as const);
    expect(wrong.outcome, kind).toMatch(/^sandbox-mismatch: .*reports the policy/);
    expect(wrong.ms).toBeLessThan(5_000);
  }
});

test("the frame document runs nothing when opened by itself", async ({ page }) => {
  const { frames } = (await (await fetch(`${SITES["no headers"]}/index.json`)).json()) as {
    frames: Record<string, string>;
  };
  const said: unknown[] = [];
  await page.exposeFunction("record", (m: unknown) => said.push(m));
  await page.goto(`${SITES["no headers"]}/${frames["eval"]}`);
  await page.evaluate(() => {
    const port = new MessageChannel();
    port.port1.onmessage = (e) =>
      (window as unknown as { record(m: unknown): void }).record(e.data);
    window.postMessage({ type: "connect", protocol: 1 }, "*", [port.port2]);
    port.port1.postMessage({ type: "send", worker: "x", message: "{}" });
  });
  await page.waitForTimeout(300);
  expect(said).toEqual([]);
});
