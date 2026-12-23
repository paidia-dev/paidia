/**
 * `sandbox.network` in real browsers (docs/plan.md D105, D119): a
 * page configured for a list of origins (`element/sandbox.js`, written by the build) runs its
 * own programs with `connect-src` for that list and no more, while code that came from a share
 * link runs at the default, in an engine of its own, with none. The directory was built for
 * the list (tests/prepare.ts writes `<out>-network`), so the frames, the page's `configure`
 * and `index.json` hold the same values.
 *
 * The escape tables are `packages/sandbox/network/expected.json` (the page's own program) and
 * `packages/sandbox/frame/expected.json` (foreign code, which must not change);
 * `tests/sandbox.spec.ts` runs the same tables through the harness.
 */
import { checkAttempts, escapeRows, escapeTable, sharePayload } from "./escape-table.ts";
import { LISTED, NETWORK, NETWORK_FULL, NETWORK_NONE, UNLISTED, openPage } from "./sites.ts";
import { expect, type Page, test } from "@playwright/test";

const SITES = { "full headers": NETWORK_FULL, "no headers": NETWORK_NONE } as const;
const ORIGINS = `site=${NETWORK_FULL} listed=${LISTED} unlisted=${UNLISTED}`;

interface Seen {
  host: string;
  path: string;
  cookie: string | null;
  referer: string | null;
}
const seenByCors = async (): Promise<Seen[]> =>
  (await (await fetch(`${LISTED}/__seen`)).json()) as Seen[];
const requests = async (site: string): Promise<string[]> =>
  (await (await fetch(`${site}/__requests`)).json()) as string[];

const payload = (page: Page, text: string) => sharePayload(page, "escape", text);
const rows = escapeRows;

for (const [mode, site] of Object.entries(SITES)) {
  test.describe(`a page with sandbox.network, ${mode}`, () => {
    test("the page's own program reaches the listed origin and no other", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      await seenByCors();
      await openPage(page, `${site}/network.html`);
      await requests(site);
      const reported = await rows(page, "#own");
      checkAttempts(reported, escapeTable("network"));
      // The frame the page opened is the one the build made for the list.
      const log = await requests(site);
      expect(log.some((r) => /^GET \/frame\/network\/eval\/[0-9a-f]{12}\.html$/.test(r))).toBe(
        true,
      );
      expect(log.some((r) => /^GET \/frame\/eval\//.test(r))).toBe(false);
      const reached = await seenByCors();
      expect(new Set(reached.map((r) => r.host))).toEqual(new Set([new URL(LISTED).host]));
      for (const r of reached) {
        expect(r.cookie, r.path).toBeNull();
        expect(r.referer, r.path).toBeNull();
      }
    });

    test("a share link's program runs at the default: nothing is reachable, in its own engine", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      await openPage(page, `${site}/network.html`);
      const link = await payload(page, ORIGINS);
      await page.goto("about:blank");
      await seenByCors();
      await openPage(page, `${site}/network.html#pg.linked=${link}`);
      await expect(page.locator("#linked .cm-content")).toContainText("listed=");
      await requests(site);
      const reported = await rows(page, "#linked");
      // The default's table, which does not change: the listed origin is out of reach too.
      checkAttempts(reported, escapeTable("frame"));
      const byName = Object.fromEntries(reported);
      expect(byName["fetch a listed origin"]).toMatch(/^blocked/);
      expect(byName["WebSocket to a listed origin"]).toMatch(/^blocked/);
      expect(byName["evaluate code fetched from a listed origin"]).toMatch(/^blocked/);
      expect(await seenByCors()).toEqual([]);
      const log = await requests(site);
      expect(log.some((r) => /^GET \/frame\/eval\/[0-9a-f]{12}\.html$/.test(r))).toBe(true);
      expect(log.some((r) => /^GET \/frame\/network\//.test(r))).toBe(false);
    });

    test("the page's own program keeps its list beside a foreign one, each in its own engine", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      await openPage(page, `${site}/network.html`);
      const link = await payload(page, ORIGINS);
      await page.goto("about:blank");
      await openPage(page, `${site}/network.html#pg.linked=${link}`);
      await expect(page.locator("#linked .cm-content")).toContainText("listed=");
      await seenByCors();
      const foreign = await rows(page, "#linked");
      const own = await rows(page, "#own");
      expect(Object.fromEntries(own)["fetch a listed origin"]).toMatch(/^ALLOWED/);
      expect(Object.fromEntries(foreign)["fetch a listed origin"]).toMatch(/^blocked/);
      // Two engines of one package: two frames, two documents.
      const sources = await page.evaluate(() =>
        [...document.querySelectorAll("iframe")].map((f) => f.getAttribute("src")),
      );
      expect(sources).toHaveLength(2);
      expect(new Set(sources).size).toBe(2);
      expect(sources.filter((s) => s?.includes("/frame/network/"))).toHaveLength(1);
    });

    test("the build's documents carry the list, the default's carry none", {
      tag: "@cross-browser",
    }, async () => {
      const index = (await (await fetch(`${site}/index.json`)).json()) as {
        frames: Record<string, string>;
        sandbox: { network: string[]; renderers?: string; frames: Record<string, string> };
      };
      expect(index.sandbox.network).toEqual([...NETWORK].sort());
      expect(index.sandbox.renderers).toBeUndefined();
      for (const kind of ["wasm", "eval", "plain"]) {
        const own = await fetch(`${site}/${index.sandbox.frames[kind]}`);
        const plain = await fetch(`${site}/${index.frames[kind]}`);
        const connect = (text: string) => /connect-src ([^;"]*)/.exec(text)?.[1];
        expect(connect(await own.text())).toBe([...NETWORK].sort().join(" "));
        expect(connect(await plain.text())).toBeUndefined();
        if (site === NETWORK_FULL) {
          expect(own.headers.get("content-security-policy")).toContain(
            `connect-src ${[...NETWORK].sort().join(" ")}`,
          );
          expect(plain.headers.get("content-security-policy")).not.toContain("connect-src");
          expect(own.headers.get("permissions-policy")).toContain("geolocation=()");
        }
      }
    });

    test("a frame whose policy is not the engine's list is refused", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      await openPage(page, `${site}/`);
      await expect(page.locator("html[data-ready=true]")).toBeAttached();
      const index = (await (await fetch(`${site}/index.json`)).json()) as {
        frames: Record<string, string>;
        sandbox: { frames: Record<string, string> };
      };
      const open = (path: string, network: string[]) =>
        page.evaluate(
          ([url, list]) => window.harness.frameAt(`/${url}`, "wasm", list as string[]),
          [path, network] as const,
        );
      // The document made for the list opens for the list, and for nothing else.
      expect(
        (await open(index.sandbox.frames["wasm"] as string, [...NETWORK].sort())).outcome,
      ).toBe("opened");
      expect((await open(index.sandbox.frames["wasm"] as string, [])).outcome).toMatch(
        /^sandbox-mismatch/,
      );
      expect((await open(index.sandbox.frames["wasm"] as string, [LISTED])).outcome).toMatch(
        /^sandbox-mismatch/,
      );
      // The default document opens for no list (foreign code's), and is refused for the list.
      expect((await open(index.frames["wasm"] as string, [])).outcome).toBe("opened");
      expect((await open(index.frames["wasm"] as string, [...NETWORK].sort())).outcome).toMatch(
        /^sandbox-mismatch/,
      );
    });
  });
}
