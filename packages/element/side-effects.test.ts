// SPDX-License-Identifier: MIT OR Apache-2.0
import { join } from "node:path";
import { expect, test } from "vitest";
import { hasSideEffects } from "./side-effects.ts";

const root = join(import.meta.dirname, "..", "..");

test.each([
  ["packages/view/playground.css", true],
  // The sheet as a string.
  ["packages/view/playground.css?raw", false],
  ["packages/core/lsp-session.ts", false],
  ["packages/element/define.ts", true],
  ["node_modules/marked/lib/marked.esm.js", true],
  ["tests/configurations-headless.ts", true],
])("%s does something when it is imported: %s", (path, expected) => {
  expect(hasSideEffects(join(root, path))).toBe(expected);
});
