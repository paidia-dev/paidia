import { expect, it, vi } from "vitest";
import {
  ATTRIBUTES,
  CONTROL_ATTRIBUTES,
  ITEMS_ATTRIBUTES,
  OUTPUT_ATTRIBUTES,
} from "../data/attributes.ts";
import { paidiaControl, paidiaItems, paidiaOutput, paidiaPlayground } from "./specs.ts";

it("observes the attributes of its element's table, no more and no fewer (D139)", () => {
  for (const [spec, table] of [
    [paidiaPlayground, ATTRIBUTES],
    [paidiaOutput, OUTPUT_ATTRIBUTES],
    [paidiaItems, ITEMS_ATTRIBUTES],
    [paidiaControl, CONTROL_ATTRIBUTES],
  ] as const)
    expect([...spec.attributes].sort(), spec.tag).toEqual(Object.keys(table).sort());
});

it("leaves a tag that another copy defined, and says so once for the page (D135)", async () => {
  const registry = new Map<string, unknown>();
  vi.stubGlobal("customElements", {
    get: (tag: string) => registry.get(tag),
    define: (tag: string, element: unknown) => registry.set(tag, element),
  });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const elements = () => ["paidia-playground", "paidia-output"].map((tag) => [tag, class {}]);

  const first = await import("./shell.ts");
  const defined = elements();
  for (const [tag, element] of defined) first.defineOnce(tag as string, element as never);
  expect(warn).not.toHaveBeenCalled();

  vi.resetModules();
  const second = await import("./shell.ts");
  for (const [tag, element] of elements()) second.defineOnce(tag as string, element as never);
  expect([...registry]).toEqual(defined);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("<paidia-playground>"));
});
