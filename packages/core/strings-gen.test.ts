import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { messageKeys } from "../protocol/messages.ts";
import { notes, withStrings } from "./strings-gen.ts";

const root = join(import.meta.dirname, "..", "..");

describe("the strings table", () => {
  test("docs/styling.md holds the generated table", () => {
    const md = readFileSync(join(root, "docs/styling.md"), "utf8");
    expect(withStrings(md)).toBe(md);
  });

  test("every key has a note for translators", () => {
    const found = notes();
    for (const key of messageKeys) expect(found[key], key).toBeTruthy();
  });
});
