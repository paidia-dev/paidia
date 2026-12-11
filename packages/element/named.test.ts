import { expect, test } from "vitest";
import type { ModuleSpec } from "./modules.ts";
import { unnamed } from "./named.ts";

const row = (entry: string, needs: string[], file?: string): ModuleSpec => ({
  holds: "",
  by: ["a test"],
  loads: "near",
  needs,
  entry,
  ...(file ? { file } : {}),
  reach: "page",
});
const built = (entries: string[], imports: string[] = []) => ({
  modules: entries,
  entries,
  imports,
});
const graph = {
  "define.js": built(["define.ts"], ["settings.js"]),
  "settings.js": built([], ["schema.js"]),
  "schema.js": built([]),
  "controls.js": built(["controls.ts"], ["words.js"]),
  "words.js": built([], ["settings.js"]),
  "pane.js": built([], ["words.js"]),
  "playground.js": built(["playground.ts"], ["pane.js"]),
  "stored.js": built(["stored.ts"], ["playground.js", "codec.js"]),
  "codec.js": built([], ["zip.js"]),
  "zip.js": built([]),
};
const modules = {
  define: row("define.ts", [], "define.js"),
  controls: row("controls.ts", [], "controls.js"),
  playground: row("playground.ts", ["define", "controls"]),
  stored: row("stored.ts", ["playground"]),
};

test.each([
  ["what a page names, all of it", "define.js", ["schema.js"]],
  ["the same for an export", "controls.js", ["settings.js", "schema.js"]],
  [
    "a chunk after `define.js`: not what that loaded, and what an export holds",
    "playground.js",
    ["words.js"],
  ],
  ["a chunk after the playground: not what the playground loads", "stored.js", ["zip.js"]],
  ["a file that nothing enters", "settings.js", []],
  ["a file that names all it loads", "zip.js", []],
])("%s", (_, file, names) => {
  expect(unnamed(file, graph, modules)).toEqual(names);
});
