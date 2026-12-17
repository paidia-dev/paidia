// SPDX-License-Identifier: MIT OR Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BASE, jsonSchemas, serialise } from "./json-schemas.ts";

const dir = join(import.meta.dirname, "..", "..", "schemas");

describe("schemas/", () => {
  it("name themselves, and each other, under the site's address (D104)", () => {
    expect(BASE).toBe("https://paidia-dev.github.io/schemas/");
    for (const [name, schema] of Object.entries(jsonSchemas())) {
      expect(schema["$id"], name).toBe(`${BASE}${name}`);
      const refs = [...JSON.stringify(schema).matchAll(/"\$ref":"([^"]*)"/g)].map((m) => m[1]);
      for (const ref of refs) expect(ref?.startsWith("#") || ref?.startsWith(BASE), ref).toBe(true);
    }
  });

  it("each file is current (node packages/protocol/write-schemas.ts)", () => {
    for (const [name, schema] of Object.entries(jsonSchemas()))
      expect(readFileSync(join(dir, name), "utf8"), name).toBe(serialise(schema));
  });
});
