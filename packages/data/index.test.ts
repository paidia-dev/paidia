// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, expectTypeOf, it } from "vitest";
import { ATTRIBUTES as TABLE } from "./attributes.ts";
import { ATTRIBUTES } from "./index.ts";

describe("the exported attribute table (D150)", () => {
  it("has the editor words the Astro component's prop spells out", () => {
    expectTypeOf<NonNullable<(typeof TABLE)["editor"]["values"]>[number]>().toEqualTypeOf<
      "none" | "plain" | "basic" | "full"
    >();
  });

  it("has each row's type, values and content, and none of the shells' columns", () => {
    expect(Object.keys(ATTRIBUTES)).toEqual(Object.keys(TABLE));
    for (const [name, row] of Object.entries(TABLE)) {
      const exported = ATTRIBUTES[name as keyof typeof ATTRIBUTES];
      expect(Object.keys(exported).every((k) => ["type", "values", "content"].includes(k))).toBe(
        true,
      );
      expect(exported.type, name).toBe(row.type);
      expect("values" in exported ? exported.values : undefined, name).toEqual(
        "values" in row ? row.values : undefined,
      );
      expect("content" in exported ? exported.content : undefined, name).toEqual(
        "content" in row ? row.content : undefined,
      );
    }
  });

  it("is frozen apart from the table the shells read: a site cannot widen what content sets", () => {
    expect(Object.isFrozen(ATTRIBUTES)).toBe(true);
    expect(Object.isFrozen(ATTRIBUTES.toolbar)).toBe(true);
    expect(Object.isFrozen(ATTRIBUTES.toolbar.content)).toBe(true);
    expect(Object.isFrozen(ATTRIBUTES.editor.values)).toBe(true);
    expect(ATTRIBUTES.toolbar.content).not.toBe(TABLE.toolbar.content);
    expect(() => {
      (ATTRIBUTES.toolbar.content as { fence: string }).fence = "default";
    }).toThrow(TypeError);
    expect(TABLE.toolbar.content.fence).toBe("allow");
  });
});
