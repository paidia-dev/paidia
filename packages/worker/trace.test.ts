// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { checkItem, MAX_TRACE_LENGTH, MAX_TRACE_STEPS } from "../protocol/public.ts";
import { traceItem } from "./trace.ts";

const text = (data: string) => ({ kind: "text/plain", data });

describe("traceItem (D198)", () => {
  it("is the steps as an item that the host takes", () => {
    const item = traceItem([{ title: "a", items: [text("x")] }, { items: [] }]);
    expect(typeof checkItem(item)).toBe("object");
    expect(item.data).toEqual({ steps: [{ title: "a", items: [text("x")] }, { items: [] }] });
  });

  it("keeps the first steps up to the limit and says there are more, as it does when told", () => {
    const many = Array.from({ length: MAX_TRACE_STEPS + 5 }, () => ({ items: [] }));
    const item = traceItem(many);
    expect(typeof checkItem(item)).toBe("object");
    const data = item.data as { steps: unknown[]; more?: true };
    expect([data.steps.length, data.more]).toEqual([MAX_TRACE_STEPS, true]);
    expect((traceItem([{ items: [] }], true).data as { more?: true }).more).toBe(true);
  });

  it("opens at the step it is told, of those it keeps", () => {
    const steps = Array.from({ length: MAX_TRACE_STEPS + 5 }, () => ({ items: [] }));
    const start = (n: number, given = steps) =>
      (traceItem(given, { start: n }).data as { start?: number }).start;
    expect([start(0), start(2), start(MAX_TRACE_STEPS + 4)]).toEqual([
      undefined,
      2,
      MAX_TRACE_STEPS - 1,
    ]);
    expect(typeof checkItem(traceItem(steps, { more: true, start: 2 }))).toBe("object");
  });

  it("stops before the steps are longer than a host takes", () => {
    const big = { items: [text("x".repeat(MAX_TRACE_LENGTH / 4))] };
    const item = traceItem([big, big, big, big, big, big]);
    expect(typeof checkItem(item)).toBe("object");
    expect((item.data as { more?: true }).more).toBe(true);
  });

  it("refuses no steps: a trace has at least one", () => {
    expect(() => traceItem([])).toThrow(/at least one step/);
  });

  it("says why a first step is refused when it alone is longer than a host takes", () => {
    const huge = { items: [text("x".repeat(MAX_TRACE_LENGTH))] };
    expect(() => traceItem([huge])).toThrow(/first step is longer than/);
  });
});
