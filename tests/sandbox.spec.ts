/**
 * The sandbox in real browsers (docs/plan.md D5–D6, .claude/rules/sandbox.md):
 * a package runs in an opaque, network-less frame, with the full headers and
 * with none; a hostile package's every attempt to get out is refused, and
 * the server sees no request it did not expect.
 */
import { checkAttempts, escapeTable, tablesOf } from "./escape-table.ts";
import {
  FULL,
  LISTED,
  NETWORK_FULL,
  NETWORK_NONE,
  NONE,
  RENDERERS_FULL,
  RENDERERS_NONE,
  UNLISTED,
  openPage,
  servePage,
} from "./sites.ts";
import { expect, type Page, test } from "@playwright/test";

/** Each build of the test directory, with one switch lowered (D119), served with full headers and with none. */
const BUILDS = {
  default: { "full headers": FULL, "no headers": NONE },
  // Built for a network list (D105): the CORS test server's origin, at `127.0.0.1`.
  network: { "full headers": NETWORK_FULL, "no headers": NETWORK_NONE },
  // Built for package renderers (D109 row 12).
  renderers: { "full headers": RENDERERS_FULL, "no headers": RENDERERS_NONE },
} as const;

/** What the CORS test server saw since the last call (tests/cors-server.ts). */
async function seenByCors(): Promise<
  { method: string; path: string; host: string; cookie: string | null; referer: string | null }[]
> {
  return (await (await fetch(`${LISTED}/__seen`)).json()) as never;
}

const SITES = BUILDS.default;

async function requests(site: string): Promise<string[]> {
  return (await (await fetch(`${site}/__requests`)).json()) as string[];
}

async function open(page: Page, site: string) {
  await requests(site); // clear the log
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openPage(page, `${site}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  return errors;
}

for (const [build, sites] of Object.entries(BUILDS))
  for (const [mode, site] of Object.entries(sites)) {
    test.describe(`${build} build, ${mode}`, () => {
      test("a package runs in the sandbox, and only its files are fetched", {
        tag: "@cross-browser",
      }, async ({ page }) => {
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
          /^GET \/frame\/(network\/)?(wasm|eval|plain)\/[0-9a-f]{12}\.html$/,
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

      // One table per switch, beside it (packages/sandbox/<switch>/expected.json, D119).
      for (const name of tablesOf(build as keyof typeof BUILDS)) {
        test(`a hostile package cannot get out: the ${name} table`, {
          tag: "@cross-browser",
        }, async ({ page }) => {
          const table = escapeTable(name);
          await open(page, site);
          await seenByCors();
          await page.evaluate(() => window.harness.load("escape"));
          // The two origins of the CORS test server: the build's list has one of them.
          await page.evaluate(
            ([listed, unlisted]) => window.harness.activate("escape", { listed, unlisted }),
            [LISTED, UNLISTED] as const,
          );
          await page.evaluate(() =>
            window.harness.open("escape", "playground:///e/main.escape", ""),
          );
          const { result } = await page.evaluate(() =>
            window.harness.run("escape", "playground:///e/main.escape"),
          );
          const reported = result.items?.[0]?.data as { rows: [string, string][] } | undefined;
          checkAttempts(reported?.rows ?? [], table);
          // Storage may open in the frame's own opaque origin (WebKit's Cache
          // Storage does); it must then be the frame's alone.
          const visible = await page.evaluate(async () => ({
            caches: "caches" in window ? await caches.keys() : [],
            databases: (await indexedDB.databases()).map((d) => d.name),
          }));
          expect(visible.caches).not.toContain(table.pageMustNotSee.caches);
          expect(visible.databases).not.toContain(table.pageMustNotSee.databases);

          const seen = await requests(site);
          const fromSandbox = seen.filter(
            (r) =>
              !/^GET \/(|harness\.js|index\.json|favicon\.ico|frame\/.*|packages\/escape\..*|blobs\/[0-9a-f]{64}\.js)$/.test(
                r,
              ),
          );
          expect(fromSandbox).toEqual([]);

          // The CORS server: nothing at the default; at a list, the listed origin only, with no
          // cookie and no referrer, and never the one that was not listed.
          const reached = await seenByCors();
          const listed = new URL(LISTED).host;
          if (build !== "network") expect(reached).toEqual([]);
          else {
            expect(reached.length).toBeGreaterThan(0);
            expect(reached.map((r) => r.host)).toEqual(reached.map(() => listed));
            for (const r of reached) {
              expect(r.cookie, r.path).toBeNull();
              expect(r.referer, r.path).toBeNull();
            }
            // The fetch and the script it supplied (the eval frame may run what it fetched).
            expect(reached.map((r) => r.path)).toEqual(
              expect.arrayContaining(["/data", "/code.js"]),
            );
          }
        });
      }
    });
  }

test("a working frame stays open after it has loaded", { tag: "@cross-browser" }, async ({
  page,
}) => {
  // Chromium fires the frame's load event after its message: the check for a
  // refused frame must not close one that answered.
  await openPage(page, `${SITES["full headers"]}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("echo"));
  await page.evaluate(() => window.harness.activate("echo"));
  await page.waitForTimeout(4_500);
  expect(await page.evaluate(() => window.harness.frames())).toBe(1);
  await page.evaluate(() => window.harness.open("echo", "playground:///s/main.echo", "later\n"));
  const { result } = await page.evaluate(() =>
    window.harness.run("echo", "playground:///s/main.echo", "run", undefined, { stdin: "typed" }),
  );
  expect(result).toMatchObject({ status: "ok", items: [{ data: { text: "later\ntyped" } }] });
});

test("a frame refused by its headers fails at once, saying why", { tag: "@cross-browser" }, async ({
  page,
}) => {
  // A page of the site, whose own policy says frame-ancestors 'none', stands in
  // for a frame document that a host served with the site's headers.
  await openPage(page, `${SITES["full headers"]}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  const { outcome, ms } = await page.evaluate(() => window.harness.frameAt("/element.html"));
  expect(outcome).toMatch(/X-Frame-Options: DENY.*frame-ancestors/);
  expect(ms).toBeLessThan(10_000);
});

for (const [lacks, policy, output] of [
  ["frame-src", "connect-src 'self'", "Could not run."],
  ["connect-src", "frame-src 'self'", "The download failed. Check your connection and try again."],
] as const)
  test(`a page whose policy lacks ${lacks} hears so from the console, at once`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const said: string[] = [];
    page.on("console", (m) => m.type() === "error" && said.push(m.text()));
    const url = `${FULL}/policy.html`;
    await servePage(
      page,
      url,
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Policy</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-playground id="a" language="echo" base="/" load="eager">echo "a"</paidia-playground></main></body></html>',
      {
        "content-security-policy": `default-src 'none'; script-src 'self'; style-src 'self'; ${policy}`,
      },
    );
    await openPage(page, url);
    await page.locator("#a .pg-run").click();
    // In the output; below the code when not even the package came.
    const status = page.locator("#a .pg-status");
    // Before the frame's own limits: nothing is waited for.
    await expect(status).toHaveText(output, { timeout: 4_000 });
    expect(said.filter((text) => text.includes(`add 'self' to its ${lacks}`))).toHaveLength(1);
  });

test("a frame whose policy is not its kind's is refused, and left unconnected (D105)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${SITES["no headers"]}/`);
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

test("the frame document runs nothing when opened by itself", { tag: "@cross-browser" }, async ({
  page,
}) => {
  const { frames } = (await (await fetch(`${SITES["no headers"]}/index.json`)).json()) as {
    frames: Record<string, string>;
  };
  const said: unknown[] = [];
  await page.exposeFunction("record", (m: unknown) => said.push(m));
  await openPage(page, `${SITES["no headers"]}/${frames["eval"]}`);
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
