// SPDX-License-Identifier: MIT OR Apache-2.0
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "svelte/compiler";
import { describe, expect, test } from "vitest";

const dir = join(import.meta.dirname, "generated");

// The consumer page compiles them too, but a warning does not fail a build there.
describe("the Svelte components (docs/plan.md D89, D127)", () => {
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".svelte")))
    for (const generate of ["client", "server"] as const)
      test(`${file} compiles for the ${generate} with no warning`, () => {
        const result = compile(readFileSync(join(dir, file), "utf8"), {
          filename: file,
          generate,
          dev: false,
        });
        expect(result.warnings.map((w) => `${w.code}: ${w.message}`)).toEqual([]);
      });
});
