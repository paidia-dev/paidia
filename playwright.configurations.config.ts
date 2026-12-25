// The tested configurations (tests/configurations.spec.ts, docs/plan.md D108): the spec
// starts its own servers, so no webServer here. `E2E_CONFIGURATIONS` names the directory
// tests/configurations-prepare.ts built; `E2E_FRAMEWORKS` the wrappers' site.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  testMatch: "configurations.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: process.env["CI"] ? "line" : "list",
  timeout: 120_000,
  projects: [
    // The browser that readers have, as in playwright.config.ts.
    { name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chromium" } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
