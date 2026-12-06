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
