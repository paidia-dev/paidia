import { describe, expect, test } from "vitest";
import { ELSEWHERE, unknownPaths } from "./doc-paths.ts";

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
    expect(unknown("`kernel/<id>.ts` `*.ts` `paidia/nope.css` `/x.js` `.d.ts`")).toEqual([]);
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
