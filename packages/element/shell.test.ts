import { expect, expectTypeOf, it, vi } from "vitest";
import {
  ATTRIBUTES,
  type AttributeRow,
  CONTROL_ATTRIBUTES,
  OUTPUT_ATTRIBUTES,
  propertyOf,
} from "../data/attributes.ts";
import type { AttributeHandlers, ShellSpec, TypedSpec } from "./shell.ts";
import { type ControlMembers, paidiaControl, paidiaOutput, paidiaPlayground } from "./specs.ts";

it("observes the attributes of its element's table, no more and no fewer (D139)", () => {
  for (const [spec, table] of [
    [paidiaPlayground, ATTRIBUTES],
    [paidiaOutput, OUTPUT_ATTRIBUTES],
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
  expectTypeOf<Parameters<Playground["runTimeoutMs"]>[0]>().toEqualTypeOf<number | undefined>();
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
  const perRow = Object.entries(ATTRIBUTES).map(([name, row]) => propertyOf(name, row));
  const surface = [
    ...["value", "defaultValue", "form", "labels"],
    ...["setup", "prelude", "tests", "examples", "messages", "markers", "editorExtensions"],
    ...["stdin", "hints", "solution", "afterCode", "files", "noteList"],
    ...["storage", "live", "playground", "ready"],
    ...["run", "activate", "stop", "release", "reset", "focus"],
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

/** An element with attributes and nothing else: the shell's constructor and accessors need no more. */
class FakeElement {
  readonly #attributes = new Map<string, string>();
  getAttribute(name: string): string | null {
    return this.#attributes.get(name) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.#attributes.has(name);
  }
  setAttribute(name: string, value: string): void {
    this.#attributes.set(name, String(value));
  }
  removeAttribute(name: string): void {
    this.#attributes.delete(name);
  }
  toggleAttribute(name: string, on: boolean): boolean {
    if (on) this.setAttribute(name, "");
    else this.removeAttribute(name);
    return on;
  }
  addEventListener(): void {}
}

/** A shell of `spec` whose chunk is `impl`, made without a DOM. */
async function shellOf(spec: ShellSpec, impl: Record<string, unknown> = {}) {
  vi.stubGlobal("HTMLElement", FakeElement);
  const { makeShell } = await import("./shell.ts");
  const loaded = {
    ...spec,
    needs: undefined,
    load: async () => () => ({ attributes: {}, ...impl }) as never,
  };
  const Element = makeShell(loaded as unknown as ShellSpec);
  vi.unstubAllGlobals();
  return new Element() as unknown as FakeElement & Record<string, unknown>;
}

it("reads a property of an attribute as its row's type, set and absent", async () => {
  const values: Record<AttributeRow["type"], [set: string, read: unknown]> = {
    string: ["x", "x"],
    words: ["a b", "a b"],
    boolean: ["", true],
    number: ["7", 7],
    "duration-ms": ["5000", 5000],
  };
  const absent: Record<AttributeRow["type"], unknown> = {
    string: "",
    words: "",
    boolean: false,
    number: undefined,
    "duration-ms": undefined,
  };
  for (const spec of [paidiaPlayground, paidiaOutput, paidiaControl]) {
    const element = await shellOf(spec);
    for (const { name, attribute, type, flag } of spec.reflected) {
      expect(element[name], `${spec.tag}.${name}`).toBe(flag ? false : absent[type]);
      element.setAttribute(attribute, values[type][0]);
      expect(element[name], `${spec.tag}.${name}`).toBe(values[type][1]);
    }
  }
  const pg = await shellOf(paidiaPlayground);
  pg.setAttribute("run-timeout", "soon");
  expect(pg["runTimeoutMs"]).toBeUndefined();
  // A flag with words reads what can be written back: none, the attribute alone, its words.
  for (const [attribute, read] of [
    [null, false],
    ["", true],
    ["stdin argv", "stdin argv"],
  ] as const) {
    if (attribute === null) pg.removeAttribute("inputs");
    else pg.setAttribute("inputs", attribute);
    const was = pg["inputs"];
    expect(was).toBe(read);
    pg["inputs"] = was;
    expect(pg.getAttribute("inputs")).toBe(attribute);
  }
  // As HTML's `hidden`: `true` is the attribute alone, whatever it said; an empty text or list is
  // none, as `false` is. A framework writes `""` to the property of a prop that is gone.
  for (const none of ["", [], false, undefined]) {
    pg["inputs"] = "stdin";
    pg["inputs"] = true;
    expect(pg.getAttribute("inputs")).toBe("");
    pg["inputs"] = none;
    expect(pg.getAttribute("inputs"), JSON.stringify(none)).toBeNull();
  }
});

it("refuses a property's value or a method's argument outside its type, at the call, before and after the chunk", async () => {
  const wrong: [ShellSpec, string, unknown][] = [
    [paidiaPlayground, "markers", 42],
    [paidiaPlayground, "live", { nope: 1 }],
    [paidiaPlayground, "storage", { nope: 1 }],
    [paidiaPlayground, "storage", "cloud"],
    [paidiaPlayground, "examples", [null]],
    [paidiaPlayground, "examples", "nope"],
    [paidiaPlayground, "editorExtensions", 5],
    [paidiaPlayground, "setup", 1],
    [paidiaPlayground, "messages", "Go"],
    [paidiaPlayground, "session", "bad name!"],
    [paidiaPlayground, "variant", "threads single"],
    [paidiaPlayground, "variant", [1, 0]],
    // A number property takes a number; its attribute takes the text.
    [paidiaPlayground, "followDelayMs", "100"],
    [paidiaPlayground, "runTimeoutMs", Number.NaN],
    [paidiaOutput, "playground", "nope"],
    [paidiaOutput, "snapshot", { items: [] }],
    [paidiaOutput, "items", [{ kind: 3 }]],
    [paidiaControl, "playground", {}],
  ];
  for (const loaded of [false, true])
    for (const [spec, name, value] of wrong) {
      const set = vi.fn();
      const element = await shellOf(spec, {
        set [name](v: unknown) {
          set(v);
        },
        run: () => {},
      });
      if (loaded) {
        // Setting a property it takes loads the chunk.
        element["messages"] = {};
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      expect(
        () => {
          element[name] = value;
        },
        `${spec.tag}.${name} = ${JSON.stringify(value)}`,
      ).toThrow(new RegExp(`^<${spec.tag}>\\.${name}`));
      expect(set).not.toHaveBeenCalled();
      // Unset is always allowed.
      element[name] = null;
    }
  const run = vi.fn();
  const pg = await shellOf(paidiaPlayground, { run, activate: () => {}, focus: () => {} });
  // A method that returns a promise rejects, as a WebIDL operation does; one that returns nothing
  // throws.
  let promise: unknown;
  expect(() => {
    promise = (pg["run"] as (o: unknown) => unknown)(42);
  }).not.toThrow();
  await expect(promise).rejects.toThrow(/^<paidia-playground>\.run\(\) argument 1: /);
  await expect((pg["run"] as (o: unknown, p: unknown) => unknown)("run", [])).rejects.toThrow(
    /argument 2/,
  );
  await expect((pg["activate"] as (o: unknown) => unknown)(5)).rejects.toThrow(TypeError);
  expect(run).not.toHaveBeenCalled();
  expect(() => (pg["focus"] as (o: unknown) => unknown)("x")).toThrow(TypeError);
});

it("warns of a list given to `notes`, which turns the notes on and is not kept (D96)", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const element = await shellOf(paidiaPlayground);
  element["notes"] = [{ kind: "note", range: {}, text: "Given." }];
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("goes in `noteList`"));
  expect(element["notes"]).toBe(true);
  warn.mockRestore();
});

it("returns nothing from a method that returns nothing, also before the chunk is there", async () => {
  const stopped = vi.fn();
  const pg = await shellOf(paidiaPlayground, { stop: stopped });
  expect((pg["stop"] as () => unknown)()).toBeUndefined();
  await vi.waitFor(() => expect(stopped).toHaveBeenCalledTimes(1));
});
