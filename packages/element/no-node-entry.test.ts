import { describe, expect, it } from "vitest";
import { nodeEntriesIn, noNodeEntry, pagesReachingNode } from "./no-node-entry.ts";

const chunk = (fileName: string, moduleIds: string[]) => ({ type: "chunk", fileName, moduleIds });

describe("no browser chunk holds the kernel's Node entry (D111)", () => {
  it("names the Node entries a chunk holds, and nothing else", () => {
    expect(nodeEntriesIn(chunk("a.js", ["/r/packages/kernel/index.ts"]))).toEqual([]);
    expect(
      nodeEntriesIn(chunk("b.js", ["/r/packages/kernel/node.ts", "/r/packages/testing/node.ts"])),
    ).toEqual(["/r/packages/kernel/node.ts", "/r/packages/testing/node.ts"]);
    expect(nodeEntriesIn({ type: "asset", fileName: "c.css" })).toEqual([]);
  });

  it("fails the build that would write one", () => {
    const hook = noNodeEntry.generateBundle as (
      this: { error(message: string): never },
      options: unknown,
      bundle: Record<string, unknown>,
    ) => void;
    const context = {
      error(message: string): never {
        throw new Error(message);
      },
    };
    expect(() =>
      hook.call(context, {}, { "ok.js": chunk("ok.js", ["/r/packages/kernel/index.ts"]) }),
    ).not.toThrow();
    expect(() =>
      hook.call(context, {}, { "bad.js": chunk("bad.js", ["/r/packages/kernel/node.ts"]) }),
    ).toThrow(/bad\.js holds .*kernel\/node\.ts/);
  });
});

describe("only a tool for Node reaches the kernel's Node entry in `dist/` (D135)", () => {
  const module = (name: string, imports: string[] = [], dynamicImports: string[] = []) => ({
    ...chunk(`${name}.js`, [`/r/packages/${name}.ts`]),
    facadeModuleId: `/r/packages/${name}.ts`,
    isEntry: imports.length + dynamicImports.length > 0,
    imports,
    dynamicImports,
  });
  const bundleOf = (...chunks: ReturnType<typeof module>[]) =>
    Object.fromEntries(chunks.map((c) => [c.fileName, c]));

  it("lets the tools import it", () => {
    const tools = ["testing/node", "conformance/index", "build/cli"];
    expect(
      pagesReachingNode(
        bundleOf(module("kernel/node"), ...tools.map((t) => module(t, ["kernel/node.js"]))),
      ),
    ).toEqual([]);
  });

  it("names an entry of a page that reaches it through another module", () => {
    expect(
      pagesReachingNode(
        bundleOf(
          module("kernel/node"),
          module("core/rig", [], ["kernel/node.js"]),
          module("core/index", ["core/rig.js"]),
          module("element/index", ["core/playground.js"]),
          module("core/playground"),
        ),
      ),
    ).toEqual(["core/rig.js", "core/index.js"]);
  });
});
