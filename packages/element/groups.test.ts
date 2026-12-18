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

test("a small group joins a group every row of it loads, never one that loads earlier, fetches more or the default loads for a switch", () => {
  const row = (
    entry: string,
    needs: string[],
    loads: ModuleSpec["loads"] = "near",
  ): ModuleSpec => ({
    holds: "",
    by: ["a test"],
    loads,
    needs,
    entry,
    reach: "page",
  });
  const built = (modules: string[], imports: string[] = [], size = 100) => ({
    modules,
    entries: [],
    imports,
    sizes: Object.fromEntries(modules.map((m) => [m, size])),
  });
  // `tiny` is what `a` and `b` share, `base` what they and `c` share. `odd` (`b`, `c`) imports
  // `big`, which `d` loads too but not `a`: it joins `big`, never `base`. `early` is shared with
  // a row that loads at parse: it stays alone. `kinds` (`n`, `u`) is what a page's script `m`
  // loads through `n`, which it needs; `cfg`, which every row loads, `m` loads itself, at parse.
  const graph = {
    "a-A.js": built(["a.ts"], ["tiny-A.js", "base-A.js"], 5000),
    "b-A.js": built(["b.ts"], ["tiny-A.js", "base-A.js", "odd-A.js"], 5000),
    "c-A.js": built(["c.ts"], ["base-A.js", "odd-A.js"], 5000),
    "d-A.js": built(["d.ts"], ["big-A.js"], 5000),
    "tiny-A.js": built(["tiny.ts"]),
    "base-A.js": built(["base.ts"], [], 5000),
    "odd-A.js": built(["odd.ts"], ["big-A.js"]),
    "big-A.js": built(["big.ts"], [], 5000),
    "p-A.js": built(["p.ts"], ["early-A.js", "late-A.js"], 5000),
    "q-A.js": built(["q.ts"], ["early-A.js", "late-A.js"], 5000),
    "r-A.js": built(["r.ts"], ["late-A.js"], 5000),
    "early-A.js": built(["early.ts"]),
    "late-A.js": built(["late.ts"], [], 5000),
    "s1-A.js": built(["sandbox/one/page.ts"], ["gated-A.js", "both-A.js"], 5000),
    "s2-A.js": built(["sandbox/two/page.ts"], ["gated-A.js", "both-A.js"], 5000),
    "t-A.js": built(["t.ts"], ["both-A.js"], 5000),
    "gated-A.js": built(["gated.ts"]),
    "both-A.js": built(["both.ts"], [], 5000),
    "m.js": built(["m.ts"], ["cfg-A.js"], 5000),
    "n-A.js": built(["n.ts"], ["cfg-A.js", "kinds-A.js"], 5000),
    "o-A.js": built(["o.ts"], ["cfg-A.js"], 5000),
    "u-A.js": built(["u.ts"], ["cfg-A.js", "kinds-A.js"], 5000),
    "cfg-A.js": built(["cfg.ts"], [], 5000),
    "kinds-A.js": built(["kinds.ts"]),
  };
  const groups = groupsOf(graph, {
    a: row("a.ts", []),
    b: row("b.ts", []),
    c: row("c.ts", []),
    d: row("d.ts", []),
    p: row("p.ts", [], "item"),
    q: row("q.ts", [], "item"),
    r: row("r.ts", [], "parse"),
    s1: row("sandbox/one/page.ts", []),
    s2: row("sandbox/two/page.ts", []),
    t: row("t.ts", []),
    // A page's script that loads `cfg` at parse and `kinds` only through what it needs.
    m: { ...row("m.ts", ["n"], "parse"), file: "m.js" },
    n: row("n.ts", []),
    o: row("o.ts", []),
    u: row("u.ts", []),
  });
  expect(groups.get("tiny.ts")).toBe("a b c");
  expect(groups.get("base.ts")).toBe("a b c");
  expect(groups.get("odd.ts")).toBe("b c d");
  expect(groups.get("big.ts")).toBe("b c d");
  expect(groups.get("early.ts")).toBe("p q");
  expect(groups.get("late.ts")).toBe("p q r");
  expect(groups.get("gated.ts")).toBe("s1 s2");
  // Joined to `cfg`, `kinds` would load at parse with the page's script: it stays alone.
  expect(groups.get("cfg.ts")).toBe("m n o u");
  expect(groups.get("kinds.ts")).toBe("m n u");
});
