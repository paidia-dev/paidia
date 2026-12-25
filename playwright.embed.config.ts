// The browser tests of files from a CDN (tests/embed*.spec.ts, docs/plan.md D88): each
// starts its own two servers, so no webServer here. `E2E_EMBED` names the directory
// tests/embed-prepare.ts built.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  testMatch: "embed*.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: process.env["CI"] ? "line" : "list",
  timeout: 60_000,
  projects: [
    // The browser that readers have, as in playwright.config.ts.
    { name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chromium" } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
