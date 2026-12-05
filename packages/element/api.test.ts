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

  test("the documented parts are the ones the markup names, and nothing else", () => {
    const files = [
      "packages/solid/Playground.tsx",
      "packages/solid/Uses.tsx",
      // One file per toolbar item (D81).
      ...readdirSync(join(root, "packages/solid/toolbar"))
        .filter((f) => f.endsWith(".tsx"))
        .map((f) => `packages/solid/toolbar/${f}`),
      "packages/solid/PlaygroundOutput.tsx",
      "packages/solid/PlaygroundItems.tsx",
      "packages/solid/items.tsx",
      "packages/element/output.tsx",
    ];
    const used = new Set<string>(EDITOR_PART_NAMES);
    // The editor's own host is the `editor` part of the Solid markup.
    for (const file of files) {
      const text = readFileSync(join(root, file), "utf8");
      for (const [, names] of text.matchAll(/part="([^"]+)"/g))
        for (const name of (names as string).split(/\s+/)) used.add(name);
      // A `<Control part="x">` (D106) is the part `x` and its `x-label`; with `size`, `x-size`.
      // A `<BoundControl>` (D116) is the same; only the `run` control has a size (its download).
      for (const [tag] of text.matchAll(/<(?:Bound)?Control\b[\s\S]*?\/>/g)) {
        const name = /\bpart="([^"]+)"/.exec(tag)?.[1];
        if (!name) continue;
        used.add(`${name}-label`);
        if (/\bsize=/.test(tag) || /<BoundControl\b[\s\S]*\bname="run"/.test(tag))
          used.add(`${name}-size`);
      }
    }
    const documented = new Set(API.flatMap((e) => e.parts.map((p) => p.name)));
    expect(sorted([...documented])).toEqual(sorted([...used]));
    for (const e of API) expect(e.parts.map((p) => p.name)).toContain("root");
  });

  test("the documented slots are the ones the markup has, and nothing else", () => {
    const used = new Set<string>();
    const dir = join(root, "packages/solid");
    for (const file of [
      "Playground.tsx",
      "PlaygroundOutput.tsx",
      ...readdirSync(join(dir, "toolbar"))
        .filter((f) => f.endsWith(".tsx"))
        .map((f) => `toolbar/${f}`),
    ]) {
      const text = readFileSync(join(dir, file), "utf8");
      for (const [, name] of text.matchAll(/<slot name="([^"$]+)"/g)) used.add(name as string);
    }
    // `Control` has a slot for an icon and one for the label, named after its part.
    for (const part of ["run", "refresh", "stop", "reset"]) {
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
