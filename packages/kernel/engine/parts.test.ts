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
// them past a connection's admission (D111, D133). Outside the kernel, the wall refuses the path. The
// remote's chunk holds two of the modules for the engine to call (`atRemote`), and no record.
it("the engine's modules are imported by its class and the remote's chunk alone", () => {
  const importers = readdirSync(kernel)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .filter((file) =>
      [...readFileSync(join(kernel, file), "utf8").matchAll(/["']\.\/engine\/([\w-]+\.ts)["']/g)]
        .map((m) => m[1] as string)
        .some((module) => !OPEN.includes(module)),
    );
  expect(importers).toEqual(["engine.ts", "launch-remote.ts"]);
});

// A module of the engine that took one of them itself would bring both back to every page (D135).
it("what only a remote's workers need is imported by nothing else of the engine", () => {
  const modules = readdirSync(import.meta.dirname).filter(
    (file) => file.endsWith(".ts") && !file.endsWith(".test.ts"),
  );
  const importers = ["engine.ts", ...modules.map((file) => `engine/${file}`)].filter((file) =>
    /^(?:im|ex)port (?!type )[^;]*["']\.\/(?:engine\/)?(?:again|asleep)\.ts["']/m.test(
      readFileSync(join(kernel, file), "utf8"),
    ),
  );
  expect(importers).toEqual(["engine/asleep.ts"]);
});
