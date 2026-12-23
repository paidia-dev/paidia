import { describe, expect, it, vi } from "vitest";
import { configure, siteSettings } from "../../kernel/index.ts";
import { array, number, object } from "../../protocol/schema.ts";
import { defineItemView } from "../define-item-view.ts";
import { siteViews } from "../site-views.ts";
import type { StepsApi } from "../../core/features/steps.ts";
import { frozenFeature } from "../item.ts";
import { gate, siteCtx } from "./site.ts";
import type { ItemCtx } from "./types.ts";

const points = object({ points: array(number()) });
const item = (kind: string, data: unknown) => ({ kind, data });
const view = () => ({ update() {}, destroy() {} });

describe("the site's item views (D124)", () => {
  it("refuse at the call what the framework draws, a name with no package, a second view and a wrong member", () => {
    defineItemView({ kind: "application/vnd.acme.chart+json", schema: points, view });
    const first = siteViews.get("application/vnd.acme.chart+json");
    const before = siteViews.size;
    const refused: [unknown, RegExp][] = [
      ...["application/vnd.playground.table+json", "application/vnd.playground.mine+json"].map(
        (kind): [unknown, RegExp] => [
          { kind, schema: points, view },
          /^defineItemView\(\): kind: .* is drawn by the framework/,
        ],
      ),
      ...[
        "text/plain",
        "text/html",
        "image/svg+xml",
        "chart",
        "application/vnd.acme+json",
        "application/vnd.Acme.chart+json",
      ].map((kind): [unknown, RegExp] => [
        { kind, schema: points, view },
        /^defineItemView\(\): kind: .* is not a kind of your own/,
      ]),
      [
        { kind: "application/vnd.acme.chart+json", schema: points, view },
        /kind: .* has a view already/,
      ],
      [{ kind: "application/vnd.acme.a+json", view }, /schema: missing/],
      [{ kind: "application/vnd.acme.a+json", schema: {}, view }, /schema: expected a schema/],
      [{ kind: "application/vnd.acme.b+json", schema: points }, /view: missing/],
      [
        { kind: "application/vnd.acme.b+json", schema: points, view: "x" },
        /view: expected a function/,
      ],
      [
        { kind: "application/vnd.acme.c+json", schema: points, view, extra: 1 },
        /extra: unexpected key/,
      ],
      [
        Object.create({ kind: "application/vnd.acme.d+json", schema: points, view }),
        /a plain object/,
      ],
      [null, /a plain object/],
    ];
    for (const [spec, message] of refused)
      expect(() => defineItemView(spec as never), JSON.stringify(spec)).toThrow(
        expect.objectContaining({ name: "TypeError", message: expect.stringMatching(message) }),
      );
    // What is refused is not kept, the first view of a kind stays, and what is kept is frozen.
    expect(siteViews.size).toBe(before);
    expect(siteViews.get("application/vnd.acme.chart+json")).toBe(first);
    expect(Object.isFrozen(first)).toBe(true);
  });

  it("give the view a frozen copy, and only of an item that fits and is owned", () => {
    const kind = "application/vnd.acme.gate+json";
    defineItemView({ kind, schema: points, view });
    const given = item(kind, { points: [1, 2] });
    const found = gate(given as never, true);
    expect(found?.view).toBe(view);
    expect(found?.item).toEqual(given);
    expect(found?.item).not.toBe(given);
    expect(Object.isFrozen(found?.item)).toBe(true);
    expect(Object.isFrozen((found?.item.data as { points: number[] } | undefined)?.points)).toBe(
      true,
    );
    // Foreign code or package: never. Not registered: never.
    expect(gate(given as never, false)).toBeUndefined();
    expect(gate(item("application/vnd.acme.other+json", {}) as never, true)).toBeUndefined();
    // Data that does not fit is refused once in the console.
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(gate(item(kind, { points: "x" }) as never, true)).toBeUndefined();
    expect(gate(item(kind, null) as never, true)).toBeUndefined();
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});

describe("a site's view's context (D124, D152)", () => {
  it("reads the item's output and a feature's frozen API as a built-in view does, and nothing of the package index", () => {
    const steps = Object.freeze({ inspect: async () => null }) as unknown as StepsApi;
    const apis: Record<string, unknown> = { steps, open: { inspect: async () => null } };
    const playground = { installed: (name: string) => apis[name] };
    let output = "run";
    const ctx = {
      packages: {},
      language: "echo",
      foreign: false,
      translator: () => "",
      linker: undefined,
      get output() {
        return output;
      },
      act: undefined,
      feature: (name: string) => frozenFeature(playground, name),
    } as unknown as ItemCtx;
    const site = siteCtx(ctx);
    expect(site.feature("steps")).toBe(steps);
    // An API that is not frozen, and a feature not installed: nothing.
    expect(site.feature("open" as never)).toBeUndefined();
    expect(site.feature("marks")).toBeUndefined();
    expect(site.output).toBe("run");
    output = "check";
    expect(site.output).toBe("check");
    expect(site.language).toBe("echo");
    expect(Object.keys(site).sort()).toEqual(
      ["act", "feature", "language", "linker", "output", "translator"].sort(),
    );
  });
});

describe("configure({ features, editorExtensions }) (D124)", () => {
  it("only keep what they are given", () => {
    const before = [siteSettings.features.length, siteSettings.editorExtensions.length];
    configure({
      features: { "acme.kept": { when: { option: () => true }, load: async () => ({}) } },
    });
    configure({ editorExtensions: [] });
    expect([siteSettings.features.length, siteSettings.editorExtensions.length]).toEqual([
      (before[0] ?? 0) + 1,
      (before[1] ?? 0) + 1,
    ]);
  });
});
