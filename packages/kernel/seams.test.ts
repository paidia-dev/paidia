import { describe, expect, it, vi } from "vitest";
import { array, number, object } from "../protocol/schema.ts";
import { configure } from "./config.ts";
import { defineItemKind, siteItemView } from "./item-kinds.ts";
import { siteFeatures } from "./seams.ts";

const points = object({ points: array(number()) });
const item = (kind: string, data: unknown) => ({ kind, data });

describe("an item view's kind (D124)", () => {
  it("refuses what the framework draws, a name with no package and a missing schema or view", () => {
    const view = () => ({});
    for (const kind of [
      "text/html",
      "text/plain",
      "image/svg+xml",
      "application/vnd.playground.table+json",
      "application/vnd.playground.mine+json",
      "chart",
      "application/vnd.acme+json",
    ])
      expect(() => defineItemKind(kind, points, view), kind).toThrow(TypeError);
    expect(() => defineItemKind("application/vnd.acme.a+json", undefined as never, view)).toThrow(
      /schema is required/,
    );
    expect(() => defineItemKind("application/vnd.acme.a+json", points, undefined)).toThrow(
      /view is a function/,
    );
  });

  it("gives the view a frozen copy, and only of an item that fits and is owned", () => {
    const kind = "application/vnd.acme.chart+json";
    const view = () => ({});
    defineItemKind(kind, points, view);
    expect(() => defineItemKind(kind, points, view)).toThrow(/has a view already/);

    const given = item(kind, { points: [1, 2] });
    const found = siteItemView(given, true);
    expect(found?.view).toBe(view);
    expect(found?.item).toEqual(given);
    expect(found?.item).not.toBe(given);
    expect(Object.isFrozen(found?.item)).toBe(true);
    expect(Object.isFrozen((found?.item.data as { points: number[] } | undefined)?.points)).toBe(
      true,
    );

    // Foreign code or package: never. Not registered: never.
    expect(siteItemView(given, false)).toBeUndefined();
    expect(siteItemView(item("application/vnd.acme.other+json", {}), true)).toBeUndefined();
    // Data that does not fit is refused once in the console, and drawn the built-in way.
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(siteItemView(item(kind, { points: "x" }), true)).toBeUndefined();
    expect(siteItemView(item(kind, null), true)).toBeUndefined();
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});

describe("configure({ features, editorExtensions }) (D124)", () => {
  const spec = { when: () => true, load: async () => ({}) };

  it("takes ids with a dot, once each, and changes nothing when any value is refused", () => {
    expect(() => configure({ features: { grader: spec } })).toThrow(/needs a dot/);
    expect(() => configure({ features: { "acme.a": { when: () => true } as never } })).toThrow(
      /load is a lazy import/,
    );
    expect(() => configure({ features: { "acme.ok": spec, bad: spec } })).toThrow(TypeError);
    expect(siteFeatures().map((f) => f.id)).not.toContain("acme.ok");
    configure({ features: { "acme.ok": spec } });
    expect(siteFeatures().map((f) => f.id)).toContain("acme.ok");
    expect(() => configure({ features: { "acme.ok": spec } })).toThrow(/registered already/);
  });

  it("takes an array or a lazy import for the editor, nothing else", () => {
    expect(() => configure({ editorExtensions: "x" as never })).toThrow(TypeError);
    configure({ editorExtensions: [] });
    configure({ editorExtensions: async () => ({ extensions: [] }) });
  });
});
