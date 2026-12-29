import { afterEach, expect, expectTypeOf, it, vi } from "vitest";
import {
  ATTRIBUTES,
  type AttributeRow,
  CONTROL_ATTRIBUTES,
  OUTPUT_ATTRIBUTES,
  propertyOf,
} from "../data/attributes.ts";
import { english } from "../data/messages-base.ts";
import type { Held, HeldTable } from "./held.ts";
import type { AttributeHandlers, ShellSpec, TypedSpec } from "./shell.ts";
import {
  type ControlMembers,
  paidiaControl,
  paidiaOutput,
  paidiaPlayground,
  type ViewHeld,
} from "./specs.ts";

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
    "htmlFor" | "name" | "output" | "markers" | "unstyled" | "load"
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
    markers: rebind,
    unstyled: rebind,
  };
  type Control = TypedSpec<ControlMembers, typeof CONTROL_ATTRIBUTES, ViewHeld>;
  // @ts-expect-error: a spec names only members the implementation has
  const unknown: Control["writable"] = ["value"];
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
    "editorFactory",
    ...["stdin", "args", "hints", "solution", "afterCode", "files", "noteList"],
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

afterEach(() => {
  vi.unstubAllGlobals();
});

/** An element with attributes and a text: the shell's constructor and accessors need no more. */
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
  querySelector(): null {
    return null;
  }
  querySelectorAll(): never[] {
    return [];
  }
  get childNodes(): object[] {
    return [{ textContent: "the page's text" }];
  }
}

/** Changes an attribute as the browser does, with the element's callback. */
interface Changed {
  attribute(name: string, value: string): void;
}

/**
 * A shell of `spec` whose chunk is `impl`, made without a DOM; `own` is what the page had set on the
 * element before it was defined, and `made` hears what the chunk is given. With `lost` the chunk does not come.
 */
async function shellOf(
  spec: ShellSpec,
  impl: object = {},
  own: object = {},
  made: (held: Held<HeldTable>) => void = () => {},
  lost?: () => Promise<never>,
) {
  vi.stubGlobal(
    "HTMLElement",
    class extends FakeElement {
      constructor() {
        super();
        // The element's own, as before the definition: it hides the accessor.
        Object.defineProperties(this, Object.getOwnPropertyDescriptors(own));
      }
      attribute(name: string, value: string): void {
        const was = this.getAttribute(name);
        this.setAttribute(name, value);
        (
          this as unknown as { attributeChangedCallback: (...args: unknown[]) => void }
        ).attributeChangedCallback(name, was, value);
      }
    },
  );
  vi.stubGlobal("Element", class {});
  vi.stubGlobal("Comment", class {});
  vi.stubGlobal("HTMLPreElement", class {});
  vi.stubGlobal("HTMLTemplateElement", class {});
  const { makeShell } = await import("./shell.ts");
  const loaded = {
    ...spec,
    needs: undefined,
    load:
      lost ??
      (async () => (_host: unknown, _states: unknown, _internals: unknown, held: never) => {
        made(held);
        // The accessors of `impl` stay accessors.
        return Object.defineProperties(
          { attributes: {}, properties: {} },
          Object.getOwnPropertyDescriptors(impl),
        ) as never;
      }),
  };
  const Shell = makeShell(loaded as unknown as ShellSpec);
  return new Shell() as unknown as FakeElement & Record<string, unknown>;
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
  // `wrap = false` stands against the package, which speaks again once the property is gone (D259).
  const told: unknown[] = [];
  const wrapped = await shellOf(paidiaPlayground, {
    attributes: { wrap: (on: unknown) => void told.push(on) },
    run: async () => undefined,
  });
  await (wrapped["run"] as () => Promise<unknown>)();
  told.length = 0;
  for (const value of [false, true, "false", undefined]) wrapped["wrap"] = value;
  expect([told, wrapped.getAttribute("wrap")]).toEqual([[false, true, false, undefined], null]);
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
  // `null` unsets a property and is no argument, as for the model: a call kept until the model is made
  // throws now, not while the model is made (D229).
  expect(() => (pg["stop"] as (o: unknown) => unknown)(null)).toThrow(
    /^<paidia-playground>\.stop\(\)/,
  );
});

/** A value for each property a page may set, and what it reads back as where that is another form. */
const SETS: Record<string, [given: unknown, read?: unknown]> = {
  value: ["a\r\nb", "a\nb"],
  setup: ["def a"],
  prelude: ["def b"],
  tests: ["check c"],
  stdin: ["typed"],
  args: [{ run: { seed: 7 } }],
  hints: [["one", "two"]],
  solution: ["answer"],
  afterCode: ["after"],
  files: [[{ name: "a.echo", text: "a" }]],
  noteList: [[{ kind: "note", range: {}, text: "Given." }]],
  examples: [
    [{ code: "x" }, { name: "Two", code: "y" }],
    [
      { id: "0", code: "x" },
      { id: "1", label: "Two", code: "y" },
    ],
  ],
  live: ["run lines", ["run", "lines"]],
  storage: ["local"],
  messages: [{ run: "Go", stop: 5 }, { run: "Go" }],
  markers: ["ins={1}"],
  editorExtensions: [() => []],
  editorFactory: [() => ({})],
};

it("keeps each property a page set, in one form, before the element is defined, before its chunk and after (D225)", async () => {
  const { settable } = await import("./shell.ts");
  expect(Object.keys(SETS).sort()).toEqual(settable(paidiaPlayground).sort());
  for (const [name, [given, read = given]] of Object.entries(SETS)) {
    // The value the chunk holds for itself: `value` is the only one.
    let own: unknown;
    let held: Held<HeldTable> | undefined;
    const told = vi.fn();
    const element = await shellOf(
      paidiaPlayground,
      {
        get value() {
          return own;
        },
        set value(v: unknown) {
          own = v ?? "the page's text";
        },
        properties: { [name]: told },
      },
      { [name]: given },
      (given) => {
        held = given;
      },
    );
    const before = element[name];
    expect(before, name).toEqual(read);
    await vi.waitFor(() => expect(name === "value" ? own : held).toBeDefined());
    expect(element[name], name).toEqual(before);
    if (name === "value") continue;
    // The chunk reads the same value, for each model it makes, and hears of a new one.
    expect(held?.get(name), name).toBe(element[name]);
    element[name] = given;
    expect(told, name).toHaveBeenCalledTimes(1);
    // Nothing gives the page's own back; so does a change of the property's attribute (D90).
    const { attribute } = paidiaPlayground.held[name] ?? {};
    for (const unset of [null, undefined, attribute]) {
      element[name] = given;
      if (typeof unset === "string") (element as unknown as Changed).attribute(unset, "none");
      else element[name] = unset;
      expect(held?.has(name), name).toBe(false);
    }
  }
});

it("takes the page's text for no `value`, and refuses one that is no text", async () => {
  const element = await shellOf(paidiaPlayground, {});
  for (const unset of [null, undefined]) {
    element["value"] = "typed";
    element["value"] = unset;
    expect(element["value"]).toBe("the page's text");
  }
  expect(() => {
    element["value"] = 5;
  }).toThrow(/^<paidia-playground>\.value/);
});

it("reports a value set before the definition that it does not take, and works without it", async () => {
  const reported = vi.fn();
  vi.stubGlobal("reportError", reported);
  const element = await shellOf(paidiaPlayground, {}, { value: 5, setup: "def a" });
  expect(reported.mock.calls.map(([error]) => (error as Error).message)).toEqual([
    expect.stringMatching(/^<paidia-playground>\.value/),
  ]);
  expect(element["setup"]).toBe("def a");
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

it("says without the words' file what the catalogue says (D247)", async () => {
  vi.stubGlobal("HTMLElement", class {});
  const { NOT_LOADED } = await import("./shell.ts");
  expect(NOT_LOADED).toBe(english.pageUpdated);
});

it("says once that its code did not come, and a method that answers nothing adds no error of its own (D247)", async () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  const unhandled: unknown[] = [];
  const hear = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", hear);
  const element = await shellOf(
    paidiaPlayground,
    {},
    {},
    () => {},
    () => Promise.reject(new TypeError("Importing a module script failed.")),
  );
  for (const name of ["stop", "focus"]) (element[name] as () => void)();
  // Node.js reports what nobody handled once its microtasks have run.
  await new Promise((resolve) => setTimeout(resolve, 10));
  process.off("unhandledRejection", hear);
  expect(unhandled).toEqual([]);
  expect(said).toHaveBeenCalledTimes(1);
  said.mockRestore();
  vi.unstubAllGlobals();
});
