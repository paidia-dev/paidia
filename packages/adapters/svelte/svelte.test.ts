// SPDX-License-Identifier: MIT OR Apache-2.0
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "svelte/compiler";
import { describe, expect, test } from "vitest";
import { playgroundStore } from "./state.ts";

const dir = join(import.meta.dirname, "generated");
const components = readdirSync(dir).filter((f) => f.endsWith(".svelte"));

describe("the Svelte components (docs/plan.md D89)", () => {
  test("there is one per element", () => {
    expect(components).toEqual([
      "Playground.svelte",
      "PlaygroundControl.svelte",
      "PlaygroundItems.svelte",
      "PlaygroundOutput.svelte",
    ]);
  });

  for (const file of components)
    for (const generate of ["client", "server"] as const)
      test(`${file} compiles for the ${generate} with no warning`, () => {
        const result = compile(readFileSync(join(dir, file), "utf8"), {
          filename: file,
          generate,
          dev: false,
        });
        expect(result.warnings.map((w) => `${w.code}: ${w.message}`)).toEqual([]);
        // The rendered tag is the element's own, never a component's.
        expect(result.js.code).toMatch(/paidia-(playground|output|items|control)/);
      });

  test("the server's markup has the attributes, the static view and the templates", () => {
    const { js } = compile(readFileSync(join(dir, "Playground.svelte"), "utf8"), {
      filename: "Playground.svelte",
      generate: "server",
    });
    expect(js.code).toContain("language-");
    expect(js.code).toContain("templatePart");
  });

  test("playgroundStore calls the subscriber at once and after each change", () => {
    let snapshot = { phase: "static" };
    let notify = () => {};
    const model = {
      getSnapshot: () => snapshot,
      subscribe(listener: () => void) {
        notify = listener;
        return () => {
          notify = () => {};
        };
      },
    };
    const seen: unknown[] = [];
    const off = playgroundStore(model as never).subscribe((s) => seen.push(s.phase));
    snapshot = { phase: "active" };
    notify();
    off();
    notify();
    expect(seen).toEqual(["static", "active"]);
  });
});
