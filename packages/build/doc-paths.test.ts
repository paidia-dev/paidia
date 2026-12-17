import { describe, expect, test } from "vitest";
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
