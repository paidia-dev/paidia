import { describe, expect, it } from "vitest";
import { forbiddenModulesIn, noFramework } from "./no-framework.ts";

const chunk = (fileName: string, moduleIds: string[]) => ({ type: "chunk", fileName, moduleIds });

describe("no built chunk holds Solid or axe", () => {
  it("names the forbidden modules a chunk holds, and nothing else", () => {
    expect(forbiddenModulesIn(chunk("a.js", ["/r/packages/view/pane.ts"]))).toEqual([]);
    expect(
      forbiddenModulesIn(
        chunk("b.js", [
          "/r/node_modules/solid-js/dist/solid.js",
          "/r/node_modules/@solidjs/web/dist/web.js",
          "/r/node_modules/axe-core/axe.js",
          "/r/node_modules/@axe-core/playwright/dist/index.mjs",
        ]),
      ),
    ).toHaveLength(4);
    expect(forbiddenModulesIn({ type: "asset", fileName: "c.css" })).toEqual([]);
  });

  it("fails the build that would write one (a planted import)", () => {
    const hook = noFramework.generateBundle as (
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
      hook.call(context, {}, { "ok.js": chunk("ok.js", ["/r/packages/view/pane.ts"]) }),
    ).not.toThrow();
    expect(() =>
      hook.call(
        context,
        {},
        { "bad.js": chunk("bad.js", ["/r/node_modules/solid-js/dist/solid.js"]) },
      ),
    ).toThrow(/bad\.js holds .*solid-js/);
  });
});
