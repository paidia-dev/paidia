import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { cliReference } from "./cli.ts";
import { anchors, brokenLinks, ELSEWHERE, unknownPaths } from "./doc-paths.ts";

const tracked = ["AGENTS.md", "packages/kernel/admit.ts", "packages/kernel/peer.ts"];
const unknown = (text: string) => unknownPaths(text, tracked).map(({ name }) => name);

describe("the paths a document names (docs/plan.md D144)", () => {
  test.each([
    ["a name alone", "`admit.ts`", "`nope.ts`"],
    ["the end of a path", "`kernel/admit.ts`", "`core/admit.ts`"],
    ["a directory", "`packages/kernel/`", "`packages/nope/`"],
    ["a path with no extension", "`packages/kernel`", "`packages/nope`"],
    ["braces", "`kernel/{admit,peer}.ts`", "`kernel/{admit,nope}.ts`"],
    ["a command's argument", "`node kernel/admit.ts --x`", "`node kernel/nope.ts --x`"],
  ])("%s", (_, good, bad) => {
    expect(unknown(good)).toEqual([]);
    expect(unknown(bad)).toHaveLength(1);
  });

  test("a pattern, an entry of a package, a path from the root and an extension pass", () => {
    expect(unknown("`kernel/<id>.ts` `*.ts` `@paidia/core/nope.css` `/x.js` `.d.ts`")).toEqual([]);
  });

  test.each(Object.keys(ELSEWHERE))("%s passes only because ELSEWHERE lists it", (name) => {
    expect(unknown(`\`${name}\``)).toEqual([]);
    const spelled = `x${name}`;
    expect(unknown(`\`${spelled}\``)).toEqual([spelled]);
  });

  test("a span over a line end is read whole, the text between two spans is not", () => {
    const text = "Run `node kernel/admit.ts\n  kernel/peer.ts`, not plain/nope.md but `lost.ts`.";
    expect(unknownPaths(text, tracked)).toEqual([{ line: 2, name: "lost.ts" }]);
  });
});

describe("the links a document makes (docs/plan.md D144)", () => {
  const files: Record<string, string> = {
    "docs/a.md": "# A page\n\n## The `x` option, again!\n\n## The `x` option, again!\n",
    "docs/b.md": "# B\n",
    "packages/kernel/admit.ts": "",
  };
  const broken = (text: string) =>
    brokenLinks(text, "docs/b.md", Object.keys(files), (file) => files[file] ?? "").map(
      ({ link }) => link,
    );

  test.each([
    ["a file", "[a](a.md)", "[a](nope.md)"],
    ["a file up and down", "[k](../packages/kernel/admit.ts)", "[k](../packages/nope.ts)"],
    ["a directory", "[k](../packages/kernel/)", "[k](../packages/nope/)"],
    ["an anchor of another file", "[a](a.md#the-x-option-again)", "[a](a.md#the-option)"],
    [
      "a second heading's anchor",
      "[a](a.md#the-x-option-again-1)",
      "[a](a.md#the-x-option-again-2)",
    ],
    ["an anchor of its own", "[b](#b)", "[b](#c)"],
    ["a definition", "[b][d]\n\n[d]: a.md", "[b][d]\n\n[d]: c.md"],
    ["out of the repository", "[b](b.md)", "[b](../../b.md)"],
  ])("%s", (_, good, bad) => {
    expect(broken(good)).toEqual([]);
    expect(broken(bad)).toHaveLength(1);
  });

  test("a URL, a path from the root and the anchor of a file that is not Markdown pass", () => {
    expect(
      broken("[u](https://x.org/nope) [r](/nope) [l](../packages/kernel/admit.ts#L9)"),
    ).toEqual([]);
  });

  test("an anchor is the heading's text, as GitHub spells it", () => {
    expect([...anchors("# Ünïcode & `code` — 2.0\n## A_b-c\n# A_b-c")]).toEqual([
      "ünïcode--code--20",
      "a_b-c",
      "a_b-c-1",
    ]);
  });
});

// What a site's author reads names only what they have (docs/plan.md D217). The rows of accessibility.md that name a
// test are its proofs; a full address opens anywhere.
const INSIDE = /\bD\d+\b|\b(?:packages|tests)\/|(?<![\w/.])docs\/[a-z-]+\.md/;
const inside = (text: string) =>
  text
    .replace(/<!--.*?-->|https:\/\/\S+|^\| T\d+ \|.*$/gm, "")
    .split("\n")
    .filter((line) => INSIDE.test(line));

describe("texts for people who have no checkout", () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, "../..", path), "utf8");
  const [table] = read("docs/sites.md").split("\n## ", 1);
  const pages = [...(table as string).matchAll(/^\| \[([a-z-]+\.md)\]/gm)].map(
    (m) => m[1] as string,
  );

  test.each(["sites.md", ...pages])("docs/%s", (page) => {
    expect(inside(read(`docs/${page}`))).toEqual([]);
  });

  // They name files of the repository, which they are about, but no decision (docs/plan.md D217).
  test.each(["README.md", "docs/guide.md", ".claude/skills/new-language/SKILL.md"])(
    "%s",
    (page) => {
      expect(read(page).match(/\bD\d+\b/g) ?? []).toEqual([]);
    },
  );

  test("the help of every command", () => {
    expect(inside(cliReference())).toEqual([]);
  });
});

// docs/accessibility.md claims only what a test holds (docs/plan.md D185).
describe("the accessibility page", () => {
  const read = (file: string) => readFileSync(join(import.meta.dirname, "..", "..", file), "utf8");
  const page = read("docs/accessibility.md");
  /** The rows of the page's tables, each a list of cells. */
  const rows = page
    .split("\n")
    .filter((line) => line.startsWith("| "))
    .map((line) =>
      line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim()),
    );
  const criteria = rows.filter(([name]) => /^\d\.\d+\.\d+ /.test(name as string));
  const numbered = rows.filter(([n]) => /^T\d+$/.test(n as string));
  const tests = new Map(numbered.map((r) => [r[0], r]));
  const named = (text: string) => text.match(/T\d+/g) ?? [];

  test("each test it names is there, by its title, and runs where it says", () => {
    expect(tests.size).toBeGreaterThan(30);
    expect(numbered.length, "a number names one test").toBe(tests.size);
    for (const [id, [, file, title, where]] of tests) {
      const source = read((file as string).replaceAll("`", ""));
      const words = (title as string)
        .replaceAll("\\|", "|")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")
        .replaceAll('"', '\\\\?"')
        // A title made in a loop.
        .replaceAll("…", ".+");
      const at = new RegExp(`\\(\\s*["'\`]${words}["'\`],([^]*?)=>`).exec(source);
      expect(at, `${id}: no test "${title}" in ${file}`).not.toBeNull();
      if (where === "unit") expect(file, id).toMatch(/\.test\.ts`$/);
      else expect(at?.[1]?.includes("@cross-browser"), `${id} runs in`).toBe(where !== "Chromium");
    }
  });

  test("a met criterion names its tests, every test is named, and the counts are the table's", () => {
    const used = new Set<string>();
    const count: Record<string, number> = { met: 0, partly: 0, "not tested": 0 };
    for (const [name, state, how, held] of criteria as string[][]) {
      count[state as string] = (count[state as string] ?? 0) + 1;
      for (const id of [...named(held as string), ...named(how as string)]) {
        expect(tests.has(id), `${name}: ${id}`).toBe(true);
        used.add(id);
      }
      if (state === "met") expect(named(held as string), name).not.toEqual([]);
      if (state === "not tested") expect(held, name).toBe("");
    }
    for (const id of named(
      page.slice(page.indexOf("## Known limits"), page.indexOf("## The tests")),
    ))
      used.add(id);
    expect([...tests.keys()].filter((id) => !used.has(id as string))).toEqual([]);
    const words = `${criteria.length} criteria that apply, a playground meets ${count["met"]}, meets ${count["partly"]} in part, and ${count["not tested"]} `;
    expect(page.replace(/\s+/g, " ")).toContain(words);
    expect(Object.keys(count)).toHaveLength(3);
  });
});
