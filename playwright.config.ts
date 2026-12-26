// The browser tests: tests/*.spec.ts on the echo fixture, the test packages and
// the λ-calculus templates (the core, the sandbox frame, the elements), in
// Chromium, and the tagged ones also in Firefox and WebKit, from nixpkgs
// (modules/dev/playwright.nix). Two servers serve what tests/prepare.ts built: one with
// the full headers, one with none, since the frame must be contained on a
// host that sends no headers (docs/plan.md D6). A third serves the consuming
// site (modules/dev/consumer.nix) when E2E_CONSUMER names it (D35).
import { defineConfig, devices } from "@playwright/test";
import {
  FRAMEWORKS,
  FULL,
  LISTED,
  NETWORK_FULL,
  NETWORK_NONE,
  NONE,
  PORTS,
  AUTORUN_FULL,
  RENDERERS_FULL,
  RENDERERS_NONE,
  SITE,
} from "./tests/sites.ts";

const dir = process.env["E2E_DIR"] ?? ".cache/e2e";
// The directories built with one switch lowered each (tests/prepare.ts), beside the default's.
const networkDir = `${dir}-network`;
const renderersDir = `${dir}-renderers`;
const autorunDir = `${dir}-autorun`;
const consumer = process.env["E2E_CONSUMER"];
const frameworks = process.env["E2E_FRAMEWORKS"];

const CROSS_BROWSER = /@cross-browser\b/;

// A server already on the port is reused only on request (E2E_REUSE=1): it may be
// another workspace's, serving another build.
const reuse = process.env["E2E_REUSE"] === "1";

export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: process.env["CI"] ? "line" : "list",
  timeout: 60_000,
  projects: [
    // Chromium runs every test; Firefox and WebKit only the ones tagged `@cross-browser`
    // (tests whose outcome the browser decides, .claude/rules/tests.md). The tag is
    // matched against a string that also holds the title, so only this exact word counts.
    // The channel is the browser that readers have. Playwright's default, the headless shell, runs a page
    // and its frames in one process, and dies of a WebAssembly load past the end of the memory.
    { name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chromium" } },
    { name: "firefox", grep: CROSS_BROWSER, use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", grep: CROSS_BROWSER, use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    {
      command: `node tests/test-server.ts ${dir} ${PORTS.full} full`,
      url: `${FULL}/index.json`,
      reuseExistingServer: reuse,
    },
    {
      command: `node tests/test-server.ts ${dir} ${PORTS.none} none`,
      url: `${NONE}/index.json`,
      reuseExistingServer: reuse,
    },
    // The `network` tests (D105): the directory built for a list, with headers and without,
    // and a second origin that allows every origin to read it.
    {
      command: `node tests/test-server.ts ${networkDir} ${PORTS.networkFull} full`,
      url: `${NETWORK_FULL}/index.json`,
      reuseExistingServer: reuse,
    },
    {
      command: `node tests/test-server.ts ${networkDir} ${PORTS.networkNone} none`,
      url: `${NETWORK_NONE}/index.json`,
      reuseExistingServer: reuse,
    },
    // The `renderers` tests (D109 row 12): the directory built for package renderers.
    {
      command: `node tests/test-server.ts ${renderersDir} ${PORTS.renderersFull} full`,
      url: `${RENDERERS_FULL}/index.json`,
      reuseExistingServer: reuse,
    },
    {
      command: `node tests/test-server.ts ${renderersDir} ${PORTS.renderersNone} none`,
      url: `${RENDERERS_NONE}/index.json`,
      reuseExistingServer: reuse,
    },
    // The `autorun` tests (D123): the directory built to refuse every mark.
    {
      command: `node tests/test-server.ts ${autorunDir} ${PORTS.autorunFull} full`,
      url: `${AUTORUN_FULL}/index.json`,
      reuseExistingServer: reuse,
    },
    {
      command: `node tests/cors-server.ts ${PORTS.cors}`,
      url: `${LISTED}/__seen`,
      reuseExistingServer: reuse,
    },
    ...(consumer
      ? [
          {
            command: `node tests/test-server.ts ${consumer} ${PORTS.site} site`,
            url: `${SITE}/paidia/index.json`,
            reuseExistingServer: reuse,
          },
        ]
      : []),
    // The framework wrappers' site: React, Preact, Vue, Svelte and Angular (modules/dev/consumer.nix, D87, D89).
    ...(frameworks
      ? [
          {
            command: `node tests/test-server.ts ${frameworks} ${PORTS.frameworks} site /paidia/`,
            url: `${FRAMEWORKS}/paidia/index.json`,
            reuseExistingServer: !process.env["CI"],
          },
        ]
      : []),
  ],
});
