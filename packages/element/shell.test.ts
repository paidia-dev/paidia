import { expect, expectTypeOf, it, vi } from "vitest";
import {
  ATTRIBUTES,
  CONTROL_ATTRIBUTES,
  ITEMS_ATTRIBUTES,
  OUTPUT_ATTRIBUTES,
  propertyOf,
} from "../data/attributes.ts";
import type { AttributeHandlers, TypedSpec } from "./shell.ts";
import {
  type ControlMembers,
  paidiaControl,
  paidiaItems,
  paidiaOutput,
  paidiaPlayground,
} from "./specs.ts";

it("observes the attributes of its element's table, no more and no fewer (D139)", () => {
  for (const [spec, table] of [
    [paidiaPlayground, ATTRIBUTES],
    [paidiaOutput, OUTPUT_ATTRIBUTES],
    [paidiaItems, ITEMS_ATTRIBUTES],
    [paidiaControl, CONTROL_ATTRIBUTES],
  ] as const)
    expect([...spec.attributes].sort(), spec.tag).toEqual(Object.keys(table).sort());
});

it("is typed against its implementation: a function per row, the spec's names its members (D139)", () => {
  // One function per row, named by the row's option, given the value its type reads.
  expectTypeOf<keyof AttributeHandlers<typeof CONTROL_ATTRIBUTES>>().toEqualTypeOf<
    "htmlFor" | "name" | "output" | "unstyled" | "load"
  >();
  type Playground = AttributeHandlers<typeof ATTRIBUTES>;
  expectTypeOf<Parameters<Playground["runTimeout"]>[0]>().toEqualTypeOf<number | undefined>();
  expectTypeOf<Parameters<Playground["dependsOn"]>[0]>().toEqualTypeOf<
    readonly string[] | undefined
  >();
  expectTypeOf<Parameters<Playground["readOnly"]>[0]>().toEqualTypeOf<boolean>();
  const rebind = () => {};
  // @ts-expect-error: a row with no function does not compile
  const missing: AttributeHandlers<typeof CONTROL_ATTRIBUTES> = {
    htmlFor: rebind,
    name: rebind,
    output: rebind,
    unstyled: rebind,
  };
  // @ts-expect-error: a spec names only members the implementation has
  const unknown: TypedSpec<ControlMembers, typeof CONTROL_ATTRIBUTES>["writable"] = ["value"];
  expect([missing, unknown]).toHaveLength(2);
});

it("gives <paidia-playground> the small surface: a form control's, its content's, the model and five actions, and a property per attribute (D137)", async () => {
  vi.stubGlobal("HTMLElement", class {});
  const { makeShell } = await import("./shell.ts");
  const element = makeShell(paidiaPlayground);
  const callbacks = [
    "constructor",
    "connectedCallback",
    "disconnectedCallback",
    "connectedMoveCallback",
    "attributeChangedCallback",
    "formDisabledCallback",
    "formResetCallback",
    "formStateRestoreCallback",
  ];
  const members = Object.getOwnPropertyNames(element.prototype).filter(
    (name) => !callbacks.includes(name),
  );
  // `argv` and `inputs` are attributes with no property (D91).
  const perRow = Object.entries(ATTRIBUTES)
    .filter(([name]) => name !== "argv" && name !== "inputs")
    .map(([name, row]) => propertyOf(name, row));
  const surface = [
    ...["value", "defaultValue", "form", "labels"],
    ...["setup", "prelude", "tests", "examples", "messages", "markers", "editorExtensions"],
    ...["storage", "live", "playground", "ready"],
    ...["run", "activate", "stop", "reset", "focus"],
  ];
  expect(members.sort()).toEqual([...new Set([...surface, ...perRow])].sort());
  vi.unstubAllGlobals();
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
