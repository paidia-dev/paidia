// Unit tests: plain TypeScript next to the code it tests (packages/), with
// fast-check for properties. The browser-level tests are Playwright's (tests/).
import { defineConfig } from "vitest/config";

export default defineConfig({
  // `@paidia/core/…` as tsconfig.json's paths name it: the framework packages' sources import the
  // core by its name (docs/plan.md D148).
  resolve: { tsconfigPaths: true },
  test: {
    include: ["packages/**/*.test.ts", "biome-plugins/*.test.ts"],
    // One temporary directory for the run, which goes with it.
    globalSetup: ["tests/unit-temporary.ts"],
    // `nix flake check` runs this beside VM tests and builds on a loaded machine: five
    // seconds is too tight for a test that starts a process or runs a property.
    testTimeout: 30_000,
    // Node.js 26 has a `localStorage` that only warns; a test that wants one brings its own.
    execArgv: ["--no-experimental-webstorage"],
  },
});
