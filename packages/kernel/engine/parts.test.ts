import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const kernel = join(import.meta.dirname, "..");

/**
 * The modules of the directory that other files of the kernel may import: they hold no record. The
 * handle holds an engine, whose public members a connection reaches through admission (D141); the
 * requirements are a table of judgments, and what an option leaves of a package (D160).
 */
const OPEN = ["handle.ts", "load.ts", "requirements.ts", "rows.ts"];

// The record holds the launchers, the router and the peer: who has it starts workers and speaks to
// them past a connection's admission (D111, D133). Outside the kernel, the wall refuses the path.
it("the engine's modules are imported by its class alone", () => {
  const importers = readdirSync(kernel)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .filter((file) =>
      [...readFileSync(join(kernel, file), "utf8").matchAll(/["']\.\/engine\/([\w-]+\.ts)["']/g)]
        .map((m) => m[1] as string)
        .some((module) => !OPEN.includes(module)),
    );
  expect(importers).toEqual(["engine.ts"]);
});
