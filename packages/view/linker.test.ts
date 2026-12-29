import { describe, expect, it, vi } from "vitest";
import type { PlaygroundModel } from "../core/facade.ts";
import { linkerFor, linkState } from "./linker.ts";

/**
 * An item's linker (docs/plan.md D90, D140): what is linked, marked and hovered is the `marks`
 * feature's, asked for by the first item that reads or links ranges, never before.
 */
describe("an item's linker", () => {
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
  function rig() {
    const link = vi.fn();
    let resolve: (api: { link: typeof link }) => void = () => {};
    const feature = vi.fn(
      () =>
        new Promise<{ link: typeof link }>((r) => {
          resolve = r;
        }),
    );
    const pg = {
      firstLine: 0,
      snapshot: { marked: [range], linked: [], hovered: undefined, bands: [] },
      toCodeRange: (r: unknown) => r,
      feature,
    } as unknown as PlaygroundModel;
    return { linker: linkerFor(pg, () => 0), feature, link, give: () => resolve({ link }) };
  }

  it("asks for the feature at the first read of what is marked, once", () => {
    const { linker, feature } = rig();
    expect(feature).not.toHaveBeenCalled();
    expect(linker.marked?.()).toEqual([range]);
    linker.linked?.();
    linker.hovered();
    expect(feature).toHaveBeenCalledTimes(1);
    expect(feature).toHaveBeenCalledWith("marks");
  });

  it("is read for the first range, and not for an item without one", () => {
    const { linker, feature } = rig();
    const { linked, marked } = linkState(linker);
    expect(feature).not.toHaveBeenCalled();
    expect([linked(range), marked(range)]).toEqual([false, true]);
    expect(feature).toHaveBeenCalledTimes(1);
  });

  it("links through the feature: once it is in, at once", async () => {
    const { linker, link, give } = rig();
    linker.show([range], true);
    expect(link).not.toHaveBeenCalled();
    give();
    await Promise.resolve();
    await Promise.resolve();
    expect(link).toHaveBeenCalledWith([range], { scroll: true });
    linker.show([]);
    expect(link).toHaveBeenLastCalledWith([], { scroll: false });
  });
});
