import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const kernel = join(import.meta.dirname, "..");

// The record holds the launchers, the router and the peer: who has it starts workers and speaks to
// them past a connection's admission (D111, D133). Outside the kernel, the wall refuses the path.
it("the engine's modules are imported by its class alone", () => {
  const importers = readdirSync(kernel)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .filter((file) => /["']\.\/engine\//.test(readFileSync(join(kernel, file), "utf8")));
  expect(importers).toEqual(["engine.ts"]);
});
