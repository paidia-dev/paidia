import { describe, expect, it, vi } from "vitest";
import { configure, siteSettings } from "../../kernel/index.ts";
import { array, number, object } from "../../protocol/schema.ts";
import { defineItemView } from "../define-item-view.ts";
import { gate } from "./site.ts";

const points = object({ points: array(number()) });
const item = (kind: string, data: unknown) => ({ kind, data });
const view = () => ({ update() {}, destroy() {} });

describe("the site's item views (D124)", () => {
  it("only keep what they are given until an item is drawn", () => {
    const before = siteSettings.views.length;
    defineItemView({ kind: "text/html", schema: points, view });
    expect(siteSettings.views).toHaveLength(before + 1);
  });

  it("refuse what the framework draws, a name with no package and a missing schema or view", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const kind of [
      "text/plain",
      "image/svg+xml",
      "application/vnd.playground.table+json",
      "application/vnd.playground.mine+json",
      "chart",
      "application/vnd.acme+json",
    ])
      defineItemView({ kind, schema: points, view });
    defineItemView({ kind: "application/vnd.acme.a+json", schema: undefined as never, view });
    defineItemView({
      kind: "application/vnd.acme.b+json",
      schema: points,
      view: undefined as never,
    });
    const kind = "application/vnd.acme.chart+json";
    defineItemView({ kind, schema: points, view });
    defineItemView({ kind, schema: points, view });
    gate(item(kind, { points: [] }), true);
    const said = error.mock.calls.map((c) => String(c[0]));
    error.mockRestore();
    expect(said.filter((m) => /not a kind of your own/.test(m))).toHaveLength(7);
    expect(said.some((m) => /schema is required/.test(m))).toBe(true);
    expect(said.some((m) => /view is a function/.test(m))).toBe(true);
    expect(said.some((m) => /has a view already/.test(m))).toBe(true);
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

describe("configure({ features, editorExtensions }) (D124)", () => {
  it("only keep what they are given", () => {
    const before = [siteSettings.features.length, siteSettings.editorExtensions.length];
    configure({ features: { "acme.kept": { when: () => true, load: async () => ({}) } } });
    configure({ editorExtensions: [] });
    expect([siteSettings.features.length, siteSettings.editorExtensions.length]).toEqual([
      (before[0] ?? 0) + 1,
      (before[1] ?? 0) + 1,
    ]);
  });
});
