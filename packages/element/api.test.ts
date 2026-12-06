import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { EDITOR_PART_NAMES } from "../core/editor.ts";
import { API, implemented, manifest, markdown } from "./api.ts";

const root = join(import.meta.dirname, "..", "..");
const sorted = (names: string[]) => [...names].sort();

describe("the elements' documented API", () => {
  for (const element of API) {
    test(`${element.tag} documents what it implements, and nothing else`, () => {
      const real = implemented(element.tag);
      expect(sorted(element.attributes.map((a) => a.name))).toEqual(sorted(real.attributes));
      expect(sorted(element.properties.map((p) => p.name))).toEqual(sorted(real.properties));
      expect(sorted(element.methods.map((p) => p.name))).toEqual(sorted(real.methods));
    });
  }

  /** The buttons the view draws from a control (D118): each has a part, `<name>-label` and two slots. */
  const BUTTONS = ["run", "stop", "reset", "activate", "refresh", "edit"];
  const viewFiles = () => [
    ...readdirSync(join(root, "packages/view"))
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .map((f) => `packages/view/${f}`),
    "packages/element/playground.ts",
    "packages/element/control.ts",
  ];

  test("the documented parts are the ones the markup names, and nothing else", () => {
    // The rich panes are still Solid's until their own views land (D118).
    const files = [
      ...viewFiles(),
      "packages/solid/PlaygroundOutput.tsx",
      "packages/solid/PlaygroundItems.tsx",
      "packages/solid/items.tsx",
      "packages/solid/toolbar/Control.tsx",
      "packages/solid/toolbar/Indicator.tsx",
      "packages/element/output.tsx",
    ];
    const used = new Set<string>(EDITOR_PART_NAMES);
    for (const file of files) {
      const text = readFileSync(join(root, file), "utf8");
      for (const [, names] of text.matchAll(/part(?:=|: )"([^"]+)"/g))
        for (const name of (names as string).split(/\s+/)) used.add(name);
      // A `<Control part="x">` is the part `x` and its `x-label`; with `size`, `x-size`.
      for (const [tag] of text.matchAll(/<(?:Bound)?Control\b[\s\S]*?\/>/g)) {
        const name = /\bpart="([^"]+)"/.exec(tag)?.[1];
        if (!name) continue;
        used.add(`${name}-label`);
        if (/\bsize=/.test(tag) || /<BoundControl\b[\s\S]*\bname="run"/.test(tag))
          used.add(`${name}-size`);
      }
    }
    // The view's buttons: only Run has a size (its download).
    for (const name of BUTTONS) {
      used.add(name);
      used.add(`${name}-label`);
    }
    used.add("run-size");
    const documented = new Set(API.flatMap((e) => e.parts.map((p) => p.name)));
    expect(sorted([...documented])).toEqual(sorted([...used]));
    for (const e of API) expect(e.parts.map((p) => p.name)).toContain("root");
  });

  test("the documented slots are the ones the markup has, and nothing else", () => {
    const used = new Set<string>();
    for (const file of [...viewFiles(), "packages/solid/PlaygroundOutput.tsx"]) {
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
