// SPDX-License-Identifier: MIT OR Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, expectTypeOf, test } from "vitest";
import {
  ATTRIBUTES,
  type AttributeTable,
  CONTROL_ATTRIBUTES,
  contentNames,
  contentRow,
  GLOBAL_CONTENT,
  type OptionOf,
  OUTPUT_ATTRIBUTES,
  optionOf,
  parseAttribute,
  type PropertyOf,
  propertyOf,
} from "./attributes.ts";

const packages = join(import.meta.dirname, "..");

describe("what content may set", () => {
  test("these rows are the site's alone: content sets none of them", () => {
    const none = (table: AttributeTable) =>
      Object.entries(table)
        .filter(([, row]) => row.content === undefined)
        .map(([name]) => name);
    // Pinned: a row taken off this list widens what page content may set, the author's call.
    expect(none(ATTRIBUTES).sort()).toEqual([
      "base",
      "chrome",
      "follow-delay",
      "language",
      "load",
      "name",
      "preload",
      "remote",
      "run-timeout",
      "scope",
      "share",
      "shown",
      "storage",
      "storage-key",
      "unstyled",
      "variant",
    ]);
    for (const table of [OUTPUT_ATTRIBUTES, CONTROL_ATTRIBUTES])
      expect(none(table)).toEqual(Object.keys(table));
    // Whose the items a page gives are is said by its script alone (D225).
    for (const table of [ATTRIBUTES, OUTPUT_ATTRIBUTES, CONTROL_ATTRIBUTES])
      expect(table).not.toHaveProperty("provenance");
  });

  test("what content may set is pinned, by notation and by word", () => {
    // Pinned: a change here moves what page content may set, the author's call (AGENTS.md rule 5).
    const set = Object.fromEntries(
      Object.entries(ATTRIBUTES as AttributeTable).flatMap(([name, row]) =>
        row.content
          ? [[name, { ...row.content, ...(row.values ? { values: row.values } : {}) }]]
          : [],
      ),
    );
    const everywhere = { fence: "default", upgrade: true, static: true };
    const flag = { fence: "default", static: true };
    expect(set).toEqual({
      "depends-on": everywhere,
      argv: everywhere,
      label: everywhere,
      tabs: everywhere,
      editor: { ...everywhere, values: ["none", "plain", "basic", "full"] },
      inputs: { ...everywhere, values: ["stdin", "argv", "options"] },
      readonly: everywhere,
      autorun: everywhere,
      wrap: everywhere,
      diff: flag,
      bands: flag,
      precompute: flag,
      markers: everywhere,
      toolbar: { fence: "allow" },
      keymap: { fence: "allow", values: ["default", "vim"] },
      live: { fence: "allow" },
      start: { fence: "allow", values: ["run", "edit", "focus"] },
      disable: {
        fence: "allow",
        values: [
          "semantic-tokens",
          "signature-help",
          "inlay-hints",
          "completion",
          "hover",
          "definition",
          "format",
          "rename",
          "references",
          "highlight",
          "folding",
          "code-actions",
        ],
      },
      session: { fence: "allow" },
      notes: { fence: "allow" },
    });
    expect(GLOBAL_CONTENT.id.content).toEqual(everywhere);
    expect(GLOBAL_CONTENT.title.content).toEqual(everywhere);
  });

  test("each row that content may set says what content may write in it (D228)", () => {
    // Without a rule it would take nothing: `contentValue` refuses what no row allows.
    for (const name of contentNames(() => true)) {
      const row = contentRow(name);
      expect(row?.type === "boolean" || row?.values || row?.takes, name).toBeTruthy();
    }
  });

  test("the table and the element's implementation set nothing of the site's settings", () => {
    // Content reaches the element through the table; `configure` and the registries are the site's.
    const imports = (file: string) =>
      [
        ...readFileSync(join(packages, file), "utf8").matchAll(
          /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"([^"]+)"/g,
        ),
      ].filter(([, , from]) => /kernel/.test(from as string));
    expect(imports("data/attributes.ts")).toEqual([]);
    const fromKernel = imports("element/playground.ts").flatMap(([, names]) =>
      (names as string).split(",").map((n) => n.trim().replace(/^type\s+/, "")),
    );
    // The first is a number: how long an event is the reader's press.
    expect(fromKernel.filter((n) => n !== "")).toEqual(["PRESS_MS", "settings"]);
  });

  test("names come in the order the static view writes them, HTML's own first", () => {
    expect(contentNames((c) => c.static === true && c.fence === "default")).toEqual([
      "id",
      "title",
      "depends-on",
      "argv",
      "label",
      "tabs",
      "editor",
      "inputs",
      "readonly",
      "autorun",
      "wrap",
      "diff",
      "bands",
      "precompute",
      "markers",
    ]);
  });
});

test("an attribute is read by its row's type, and named by its property and option", () => {
  expect(parseAttribute("boolean", "")).toBe(true);
  expect(parseAttribute("boolean", null)).toBe(false);
  expect(parseAttribute("words", "  a b\tc ")).toEqual(["a", "b", "c"]);
  expect(parseAttribute("words", null)).toBeUndefined();
  expect(parseAttribute("number", "-2.5")).toBe(-2.5);
  expect(parseAttribute("number", "x")).toBeUndefined();
  // `follow-delay=""` is absent, not 0 (at once).
  expect(parseAttribute("number", "")).toBeUndefined();
  expect(parseAttribute("number", " ")).toBeUndefined();
  expect(parseAttribute("number", "0")).toBe(0);
  expect(parseAttribute("duration-ms", "500")).toBe(500);
  expect(parseAttribute("duration-ms", "0")).toBeUndefined();
  expect(parseAttribute("string", "")).toBe("");
  expect(propertyOf("storage-key", ATTRIBUTES["storage-key"])).toBe("storageKey");
  expect(optionOf("readonly", ATTRIBUTES.readonly)).toBe("readOnly");
  expect(propertyOf("for", OUTPUT_ATTRIBUTES.for)).toBe("htmlFor");
  expectTypeOf<PropertyOf<typeof ATTRIBUTES, "run-timeout">>().toEqualTypeOf<"runTimeoutMs">();
  expectTypeOf<OptionOf<typeof ATTRIBUTES, "readonly">>().toEqualTypeOf<"readOnly">();
});
