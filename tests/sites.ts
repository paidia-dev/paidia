/**
 * The test servers (playwright.config.ts): full headers, none, and the
 * consuming site (E2E_CONSUMER) and the framework wrappers' site
 * (E2E_FRAMEWORKS) when set. Their ports come from E2E_PORT (default 4310,
 * and the next nine); the dev shell's `e2e` picks ten free ones, so that
 * runs in several workspaces at once do not share servers.
 *
 * Each switch has a build of its own (D119), with only that switch lowered, served with full
 * headers and with none: `network` (D105) adds a CORS-open server (tests/cors-server.ts) on a
 * port of its own, and its list is that server's address at `127.0.0.1`; the same server at
 * `localhost` is an origin the page did not list. `renderers` lets the packages' own
 * renderers run. `autorun` refuses every mark (D123); its build is served with full headers only.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import type { Page, Route } from "@playwright/test";

const port = Number(process.env["E2E_PORT"] ?? 4310);

export const FULL = `http://127.0.0.1:${port}`;
export const NONE = `http://127.0.0.1:${port + 1}`;
export const SITE = `http://127.0.0.1:${port + 2}`;
export const FRAMEWORKS = `http://127.0.0.1:${port + 3}`;
export const NETWORK_FULL = `http://127.0.0.1:${port + 4}`;
export const NETWORK_NONE = `http://127.0.0.1:${port + 5}`;
export const RENDERERS_FULL = `http://127.0.0.1:${port + 7}`;
export const RENDERERS_NONE = `http://127.0.0.1:${port + 8}`;
export const AUTORUN_FULL = `http://127.0.0.1:${port + 9}`;
/** The origin the network sites list (`sandbox.network`). */
export const LISTED = `http://127.0.0.1:${port + 6}`;
/** The same server under another name: an origin nothing lists. */
export const UNLISTED = `http://localhost:${port + 6}`;
/** What a site built for the listed origin is given: the origin, and its WebSocket form. */
export const NETWORK = [LISTED, LISTED.replace("http", "ws")];
export const PORTS = {
  full: port,
  none: port + 1,
  site: port + 2,
  frameworks: port + 3,
  networkFull: port + 4,
  networkNone: port + 5,
  cors: port + 6,
  renderersFull: port + 7,
  renderersNone: port + 8,
  autorunFull: port + 9,
};

/** Whether the e2e directory has the package (its `index.json`): a spec of a built package skips without it. */
export function hasPackage(id: string): boolean {
  try {
    const index = JSON.parse(
      readFileSync(join(process.env["E2E_DIR"] ?? ".cache/e2e", "index.json"), "utf8"),
    ) as { packages: { id: string }[] };
    return index.packages.some((p) => p.id === id);
  } catch {
    return false;
  }
}

/**
 * A share link's part for the playground `id` that holds `code`: deflate-raw, then base64url
 * (core/storage.ts).
 */
export function shareLink(id: string, code: string): string {
  const program = JSON.stringify({ language: "echo", files: [{ name: "main", text: code }] });
  return `pg.${id}=${deflateRawSync(program).toString("base64url")}`;
}

/**
 * Opens `url` with the browser having reported its request first. A page with
 * `Cross-Origin-Opener-Policy` moves the tab to a new process, and in WebKit on a loaded machine the
 * answer can come before the old process has reported the request: it then drops the navigation, and
 * Playwright's `goto` waits for ever. The request is held only until the page commits: a page with a
 * route has no HTTP cache.
 */
export async function openPage(
  page: Page,
  url: string,
  until: "load" | "commit" = "load",
): Promise<void> {
  const document = new URL(url);
  document.hash = "";
  const reported = (route: Route): Promise<void> => route.fallback();
  await page.route(document.href, reported);
  await page.goto(url, { waitUntil: "commit" });
  await page.unroute(document.href, reported);
  if (until === "load") await page.waitForLoadState();
}

/**
 * Serves `body` at `url` as a page of that server: with the headers the server sends with its own
 * pages (its policy, Trusted Types where it enforces them), so a spec's own page runs under the
 * same rules as the built ones. Its styles and scripts are files of their own, never inline. The
 * headers that describe the server's body (its length, its tag) are not copied. A server that
 * sends no policy fails the navigation: a spec on the no-headers server serves its page bare, and
 * says so.
 */
export async function servePage(page: Page, url: string, body: string): Promise<void> {
  await page.route(url, async (route) => {
    const own = await route.fetch({ url: new URL("/element.html", url).href });
    const headers = Object.fromEntries(
      Object.entries(own.headers()).filter(([name]) => !BODY_HEADERS.has(name)),
    );
    // No policy to keep: the navigation fails (net::ERR_FAILED), so the spec cannot pass bare.
    if (!headers["content-security-policy"]) return route.abort("failed");
    await route.fulfill({
      status: 200,
      headers: { ...headers, "content-type": "text/html; charset=utf-8" },
      body,
    });
  });
}

/** Headers of a response that describe its body, not the server: not copied onto another body. */
const BODY_HEADERS = new Set(["content-length", "content-encoding", "etag", "last-modified"]);

/** Serves `body` at `url` as a file of the type `contentType` (a page's own sheet or script). */
export async function serveFile(
  page: Page,
  url: string,
  contentType: string,
  body: string,
): Promise<void> {
  await page.route(url, (route) => route.fulfill({ contentType, body }));
}

/** WebKit's notice of a chunk that a slow machine has preloaded and not run yet, its whole text. */
export const PRELOAD_NOTICE =
  /^The resource \S+ was preloaded using link preload but not used within a few seconds from the window's load event\. Please make sure it wasn't preloaded for nothing\.$/;
