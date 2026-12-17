import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { ATTRIBUTES, type AttributeRow } from "../../data/attributes.ts";
import { readHeading } from "./decisions.ts";
import { attributeType, liveSentence } from "../../element/api.ts";
import { elements, newImports, tsType } from "./model.ts";
import { generatedFiles } from "./index.ts";

const root = join(import.meta.dirname, "..", "..", "..");

describe("files printed from the elements' API (docs/plan.md D87)", () => {
  for (const [file, text] of generatedFiles())
    test(`${file} is what the generators print`, () => {
      expect(readFileSync(join(root, file), "utf8")).toBe(text);
    });

  test("every attribute is a prop of its wrapper, and every event a handler", () => {
    for (const e of elements()) {
      expect(e.attributes.length).toBeGreaterThan(0);
      for (const a of e.attributes) expect(a.attribute.length).toBeGreaterThan(0);
      for (const v of e.events) expect(v.prop).toMatch(/^on[A-Z]/);
    }
    const playground = elements().find((e) => e.tag === "paidia-playground");
    expect(playground?.events.map((v) => v.prop)).toContain("onChange");
    expect(playground?.attributes.map((a) => a.prop)).toContain("readOnly");
    expect(playground?.attributes.map((a) => a.prop)).toContain("storageKey");
    expect(playground?.attributes.map((a) => a.prop)).not.toContain("outputs");
    expect(playground?.properties.map((p) => p.prop)).toEqual(
      expect.arrayContaining(["setup", "prelude", "tests", "examples"]),
    );
    // A slot named like an attribute is told apart: one prop for two things would be a clash.
    expect(playground?.slots.map((s) => s.prop)).toEqual(
      expect.arrayContaining(["toolbarSlot", "runIcon"]),
    );
  });

  // Each JSX wrapper spells `readonly`, `for` and the class as its framework's own JSX does (D127).
  test.each([
    ["react", "node_modules/@types/react/index.d.ts"],
    ["preact", "node_modules/preact/src/dom.d.ts"],
    ["solid", "node_modules/@solidjs/web/types/jsx.d.ts"],
  ])("%s: the props for readonly, for and the class are its JSX's attributes", (name, types) => {
    const wrapper = readFileSync(
      join(root, "packages", "adapters", name, "generated", "components.ts"),
      "utf8",
    );
    const jsx = readFileSync(join(root, types), "utf8");
    const spelt = [
      /\n\s+(\w+): "readonly",/.exec(wrapper)?.[1],
      /\n\s+(\w+): "for",/.exec(wrapper)?.[1],
      /\n\s+(class|className)\?: string;/.exec(wrapper)?.[1],
    ];
    expect(spelt.every((n) => n !== undefined)).toBe(true);
    for (const n of spelt) expect(jsx).toMatch(new RegExp(`\\n\\s+${n}\\?:`));
    // One convention in a package: the names of Solid are the attributes' own.
    if (name === "solid") expect(spelt).toEqual(["readonly", "for", "class"]);
  });

  test("what the generators do not know throws, with its name", () => {
    const row = { type: "string", live: "view" } as const;
    expect(() => attributeType({ ...row, type: "date" } as never)).toThrow("date");
    expect(() => liveSentence({ ...row, live: "later" } as never)).toThrow("later");
    expect(() => tsType("Playground | Widget", newImports())).toThrow("Widget");
  });

  test("editor data names every element and attribute, and offers a row's words", () => {
    const files = Object.fromEntries(generatedFiles());
    const html = JSON.parse(files["packages/element/html-custom-data.json"] ?? "") as {
      tags: { name: string; attributes: { name: string; values?: { name: string }[] }[] }[];
    };
    const offered = (tag: string, name: string) =>
      html.tags
        .find((t) => t.name === tag)
        ?.attributes.find((a) => a.name === name)
        ?.values?.map((v) => v.name);
    for (const [name, row] of Object.entries(ATTRIBUTES) as [string, AttributeRow][])
      if (row.values) expect(offered("paidia-playground", name), name).toEqual(row.values);
    const web = JSON.parse(files["packages/element/web-types.json"] ?? "") as {
      contributions: { html: { elements: { name: string; attributes: { name: string }[] }[] } };
    };
    for (const e of elements()) {
      const tag = html.tags.find((t) => t.name === e.tag);
      const entry = web.contributions.html.elements.find((t) => t.name === e.tag);
      for (const a of e.attributes) {
        expect(tag?.attributes.map((x) => x.name)).toContain(a.attribute);
        expect(entry?.attributes.map((x) => x.name)).toContain(a.attribute);
      }
    }
  });
});

test("a decision's file opens with its own number (docs/plan.md D144)", () => {
  expect(readHeading("D7.md", "# D7. A title (2026-12-11)\n\nText.\n")).toEqual({
    number: 7,
    title: "A title (2026-12-11)",
  });
  expect(() => readHeading("D7.md", "# D8. A title (2026-12-11)\n")).toThrow(
    "docs/decisions/D7.md",
  );
  expect(() => readHeading("D07.md", "# D7. A title (2026-12-11)\n")).toThrow("D07.md");
});
