import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, expectTypeOf, test } from "vitest";
import { EDITOR_PART_NAMES } from "../core/editor.ts";
import type { PlaygroundEventMap } from "../core/model/events.ts";
import type { PlaygroundModel } from "../core/facade.ts";
import { CONTROLS } from "../core/controls/builtin.ts";
import { OUTPUT_STATUSES } from "../data/snapshot.ts";
import { API, attributesOf, implemented, manifest, markdown, reflectedType } from "./api.ts";
import type * as Define from "./define.ts";
import type * as Entry from "./index.ts";
import type {
  PaidiaControlElement,
  PaidiaControlEventMap,
  PaidiaOutputElement,
  PaidiaOutputEventMap,
  PaidiaPlaygroundElement,
  PaidiaPlaygroundEventMap,
} from "./generated/elements.ts";
import {
  type ControlMembers,
  type OutputMembers,
  type PlaygroundMembers,
  paidiaControl,
  paidiaOutput,
  paidiaPlayground,
} from "./specs.ts";

/** Whether `A` and `B` are assignable to each other. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/** For each member the implementation has, whether the printed interface reads it as the same type. */
type Printed<E, M> = { [K in keyof M]: K extends keyof E ? Same<E[K], M[K]> : false };
type AllTrue<M> = { [K in keyof M]: true };

const root = join(import.meta.dirname, "..", "..");
const sorted = (names: string[]) => [...names].sort();

describe("the elements' documented API", () => {
  test("an element's attributes are its table's rows: a missing or an extra name does not compile", () => {
    const table = {
      one: { type: "boolean", live: "remake" },
      two: { type: "words", live: "view" },
    } as const;
    const [one, two] = attributesOf(table, { one: "One.", two: "Two." });
    // The type and what a change does are the row's.
    expect(one).toMatchObject({ name: "one", type: "boolean", row: table.one });
    expect(one?.description).toMatch(/^One\. A change makes a new playground/);
    expect(two).toMatchObject({ name: "two", type: "string", description: "Two." });
    // @ts-expect-error: `two` has no prose
    expect(() => attributesOf(table, { one: "One." })).toThrow("two");
    // @ts-expect-error: the table has no `three`
    expect(() => attributesOf(table, { one: "One.", two: "Two.", three: "Three." })).toThrow(
      "three",
    );
  });

  test("a playground's listeners are typed by every event of its model, a site's too (D137)", () => {
    // The map is the model's: an event the table above does not list, and one a site declares
    // in `PlaygroundEvents`, are typed on the element as on the model.
    expectTypeOf<PaidiaPlaygroundEventMap["playground-input"]>().toEqualTypeOf<
      PlaygroundEventMap["playground-input"]
    >();
    // The change is the form control's: its detail names `value` (D118).
    expectTypeOf<PaidiaPlaygroundEventMap["playground-change"]["detail"]>().toHaveProperty("code");
  });

  test("both entries give the elements' interfaces as types, which name the tags", () => {
    expectTypeOf<Entry.PaidiaPlaygroundElement>().toEqualTypeOf<PaidiaPlaygroundElement>();
    expectTypeOf<Define.PaidiaPlaygroundElement>().toEqualTypeOf<PaidiaPlaygroundElement>();
    expectTypeOf<Entry.PaidiaOutputElement>().toEqualTypeOf<
      HTMLElementTagNameMap["paidia-output"]
    >();
    expectTypeOf<Define.PaidiaOutputEventMap>().toEqualTypeOf<Entry.PaidiaOutputEventMap>();
    expectTypeOf<Define.PaidiaControlElement>().toEqualTypeOf<
      HTMLElementTagNameMap["paidia-control"]
    >();
  });

  test("each printed member reads as the type its implementation has (specs.ts)", () => {
    expectTypeOf<Printed<PaidiaPlaygroundElement, PlaygroundMembers>>().toEqualTypeOf<
      AllTrue<PlaygroundMembers>
    >();
    expectTypeOf<Printed<PaidiaOutputElement, OutputMembers>>().toEqualTypeOf<
      AllTrue<OutputMembers>
    >();
    expectTypeOf<Printed<PaidiaControlElement, ControlMembers>>().toEqualTypeOf<
      AllTrue<ControlMembers>
    >();
  });

  test("each printed event's detail is the model's (PlaygroundEvents), and the element's own", () => {
    type Model = PlaygroundEventMap;
    type Details<M> = { [K in keyof M]: M[K] extends CustomEvent<infer D> ? D : never };
    type Mine = Details<Pick<PaidiaPlaygroundEventMap, keyof Model>>;
    expectTypeOf<{ [K in keyof Model]: Same<Mine[K], Details<Model>[K]> }>().toEqualTypeOf<
      AllTrue<Model>
    >();
    // A model, never an element, and one word for none in all three.
    type Bound<M extends { "playground-bind": CustomEvent }> = M["playground-bind"]["detail"];
    type Bind = { playground: PlaygroundModel | undefined };
    expectTypeOf<Bound<PaidiaPlaygroundEventMap>>().toEqualTypeOf<Bind>();
    expectTypeOf<Bound<PaidiaOutputEventMap>>().toEqualTypeOf<Bind>();
    expectTypeOf<Bound<PaidiaControlEventMap>>().toEqualTypeOf<Bind>();
  });

  test("each property of an attribute is documented as its row's type reads", () => {
    for (const spec of [paidiaPlayground, paidiaOutput, paidiaControl]) {
      const element = API.find((e) => e.tag === spec.tag);
      for (const { name, attribute } of spec.reflected) {
        const row = spec.table[attribute];
        if (!row) throw new Error(`${spec.tag}: no row ${attribute}`);
        const member = element?.properties.find((p) => p.name === name);
        expect(member?.type, `${spec.tag}.${name}`).toBe(reflectedType(row));
      }
    }
    // A flag with words takes and reads `true` for the attribute alone, `false` for none.
    expectTypeOf<PaidiaPlaygroundElement["inputs"]>().toEqualTypeOf<boolean | string>();
  });

  for (const element of API) {
    test(`${element.tag} documents what it implements, and nothing else`, () => {
      const real = implemented(element.tag);
      expect(sorted(element.attributes.map((a) => a.name))).toEqual(sorted(real.attributes));
      expect(sorted(element.properties.map((p) => p.name))).toEqual(sorted(real.properties));
      expect(sorted(element.methods.map((p) => p.name))).toEqual(sorted(real.methods));
    });
  }

  /** The buttons the view draws from a control (D118): each has a part, `<name>-label` and two slots. */
  const BUTTONS = [
    "run",
    "stop",
    "reset",
    "undo-reset",
    "undo",
    "redo",
    "edit",
    "pin",
    "format",
    "rename",
    "code-actions",
    "check",
    "hint",
    "solution",
    "copy",
    "share",
    "download",
    "expand",
    "step-back",
    "step",
    "step-to",
    "wrap",
  ];
  const viewFiles = () => [
    ...["packages/view", "packages/view/items"].flatMap((dir) =>
      readdirSync(join(root, dir))
        .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
        .map((f) => `${dir}/${f}`),
    ),
    "packages/element/playground.ts",
    "packages/element/control.ts",
    "packages/element/output.ts",
  ];

  test("the documented parts are the ones the markup names, and nothing else", () => {
    const files = [...viewFiles()];
    const used = new Set<string>(EDITOR_PART_NAMES);
    for (const file of files) {
      const text = readFileSync(join(root, file), "utf8");
      for (const [, names] of text.matchAll(/part(?:=|: )"([^"]+)"/g))
        for (const name of (names as string).split(/\s+/)) used.add(name);
      for (const [, name] of text.matchAll(/buttonNames\("([^"]+)"\)/g)) used.add(name as string);
      // A `<Control part="x">` is the part `x` and its `x-label`; with `size`, `x-size`.
      for (const [tag] of text.matchAll(/<(?:Bound)?Control\b[\s\S]*?\/>/g)) {
        const name = /\bpart="([^"]+)"/.exec(tag)?.[1];
        if (!name) continue;
        used.add(`${name}-label`);
        if (/\bsize=/.test(tag) || /<BoundControl\b[\s\S]*\bname="run"/.test(tag))
          used.add(`${name}-size`);
      }
    }
    used.add("button");
    // The view's buttons: Run and Check have a size (the download), and Hint (how many are left).
    for (const name of BUTTONS) {
      used.add(name);
      used.add(`${name}-label`);
    }
    used.add("run-size");
    used.add("check-size");
    used.add("hint-size");
    const documented = new Set(API.flatMap((e) => e.parts.map((p) => p.name)));
    expect(sorted([...documented])).toEqual(sorted([...used]));
    for (const e of API) expect(e.parts.map((p) => p.name)).toContain("root");
  });

  test("every button of the view has its two classes and its two parts from `buttonNames`", () => {
    const own = viewFiles().flatMap((file) =>
      readFileSync(join(root, file), "utf8")
        .split(/\bh\(\s*"button"/)
        .slice(1)
        .map((button) => ({ file, named: button.slice(0, 200).includes("buttonNames(") })),
    );
    expect(own.length).toBeGreaterThan(10);
    expect(own.filter((b) => !b.named)).toEqual([]);
  });

  test("the commands table is each built-in control's command but the menu's, then a site's", () => {
    const playground = API.find((e) => e.tag === "paidia-playground");
    expect(playground?.commands.map((c) => c.name)).toEqual([
      ...CONTROLS.map((row) => `--${row.name}`).filter((name) => name !== "--examples"),
      "--<name>",
    ]);
    for (const c of playground?.commands ?? []) expect(c.description).not.toBe("");
  });

  test("the reference names no attribute that does not exist", () => {
    for (const file of ["docs/elements.md", "docs/fences.md", "docs/sites.md"])
      expect(readFileSync(join(root, file), "utf8")).not.toMatch(/`(src|integrity)`,/);
  });

  test("each class is typed as a constructor of its element's interface", () => {
    expectTypeOf<
      InstanceType<typeof Entry.PaidiaPlayground>
    >().toEqualTypeOf<Entry.PaidiaPlaygroundElement>();
    expectTypeOf<
      InstanceType<typeof Entry.PaidiaOutput>
    >().toEqualTypeOf<Entry.PaidiaOutputElement>();
    expectTypeOf<
      InstanceType<typeof Entry.PaidiaControl>
    >().toEqualTypeOf<Entry.PaidiaControlElement>();
    expectTypeOf<typeof Entry.PaidiaPlayground.formAssociated>().toEqualTypeOf<boolean>();
    expectTypeOf<typeof Entry.PaidiaPlayground>().toExtend<CustomElementConstructor>();
  });

  test("the documented states of a view and a control are the ones each sets, and nothing else", () => {
    const sets = (file: string): Set<string> => {
      const text = readFileSync(join(root, file), "utf8");
      const found = new Set<string>();
      for (const [, name] of text.matchAll(/wanted\.push\("([^"]+)"\)/g)) found.add(name as string);
      for (const [, list] of text.matchAll(/const wanted(?:: string\[\])? = \[([^\]]*)\]/g))
        for (const [, name] of (list as string).matchAll(/"([^"]+)"/g)) found.add(name as string);
      return found;
    };
    const output = sets("packages/element/output.ts");
    // `<paidia-output>` also sets its output's status (`wanted = ["mounted", snapshot.status]`).
    for (const status of OUTPUT_STATUSES) output.add(status);
    const documented = (tag: string) =>
      sorted((API.find((e) => e.tag === tag)?.states ?? []).map((s) => s.name));
    expect(documented("paidia-output")).toEqual(sorted([...output]));
    expect(documented("paidia-control")).toEqual(sorted([...sets("packages/element/control.ts")]));
  });

  test("the documented slots are the ones the markup has, and nothing else", () => {
    const used = new Set<string>();
    for (const file of viewFiles()) {
      const text = readFileSync(join(root, file), "utf8");
      for (const [, name] of text.matchAll(/h\("slot", \{ name: "([^"$]+)"/g))
        used.add(name as string);
      for (const [, name] of text.matchAll(/<slot name="([^"$]+)"/g)) used.add(name as string);
    }
    // A drawn button has a slot for an icon and one for the label, named after its part.
    for (const part of BUTTONS) {
      used.add(`${part}-icon`);
      used.add(`${part}-label`);
    }
    const documented = new Set(API.flatMap((e) => e.slots.map((s) => s.name)));
    expect(sorted([...documented])).toEqual(sorted([...used]));
  });

  test("the manifest lists every part and every token", () => {
    const text = JSON.stringify(manifest());
    for (const e of API) for (const p of e.parts) expect(text).toContain(`"name":"${p.name}"`);
    expect(text).toContain('"cssProperties"');
    expect(text).toContain('"--pg-pad"');
  });

  test("docs/elements.md is what api.ts generates", () => {
    expect(readFileSync(join(root, "docs/elements.md"), "utf8")).toBe(markdown());
  });

  test("custom-elements.json is what api.ts generates", () => {
    const text = readFileSync(join(root, "packages/element/custom-elements.json"), "utf8");
    expect(text).toBe(`${JSON.stringify(manifest(), null, 2)}\n`);
  });
});
