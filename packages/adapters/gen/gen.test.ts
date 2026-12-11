import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readHeading } from "./decisions.ts";
import { elements } from "./model.ts";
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

  test("a documented type the generators do not know is `unknown`, never a bad import", () => {
    const text = generatedFiles()
      .map(([, t]) => t)
      .join("\n");
    expect(text).not.toMatch(/import type \{[^}]*\bundefined\b/);
  });

  test("editor data names every element and attribute", () => {
    const files = Object.fromEntries(generatedFiles());
    const html = JSON.parse(files["packages/element/html-custom-data.json"] ?? "") as {
      tags: { name: string; attributes: { name: string }[] }[];
    };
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
