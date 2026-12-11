import { expect, test } from "vitest";
import { groupsOf } from "./groups.ts";
import type { ModuleSpec } from "./modules.ts";

test("modules that the same rows load share a file, and what a row needs is loaded before it", () => {
  const row = (entry: string, needs: string[], file?: string): ModuleSpec => ({
    holds: "",
    by: ["a test"],
    loads: "near",
    needs,
    entry,
    ...(file ? { file } : {}),
    reach: "page",
  });
  const built = (modules: string[], imports: string[] = []) => ({ modules, entries: [], imports });
  // What the bundler makes of it alone: `lazy` splits `words` off the playground, `output` splits
  // `pane`.
  const graph = {
    "define.js": built(["define.ts"], ["settings-A.js"]),
    "settings-A.js": built(["settings.ts", "error.ts"]),
    "playground-A.js": built(["model.ts", "playground.ts"], ["pane-A.js", "words-A.js"]),
    "output-A.js": built(["output.ts"], ["pane-A.js"]),
    "pane-A.js": built(["pane.ts"], ["settings-A.js"]),
    "words-A.js": built(["words.ts"]),
    "lazy-A.js": built(["lazy.ts"], ["words-A.js"]),
    "vim-A.js": built(["node_modules/@x/vim/index.js"]),
  };
  const groups = groupsOf(graph, {
    define: row("define.ts", [], "define.js"),
    playground: row("playground.ts", ["define"]),
    output: row("output.ts", ["define"]),
    lazy: row("lazy.ts", ["playground"]),
    vim: row("@x/vim", ["lazy"]),
  });
  const together = new Map<string, string[]>();
  for (const [module, rows] of groups) together.set(rows, [...(together.get(rows) ?? []), module]);
  expect(Object.fromEntries(together)).toEqual({
    "define playground output lazy vim": ["settings.ts", "error.ts"],
    "playground output lazy vim": ["pane.ts"],
    "playground lazy vim": ["model.ts", "playground.ts", "words.ts"],
    "lazy vim": ["lazy.ts"],
  });
});
