// SPDX-License-Identifier: MIT OR Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { jsonSchemas, serialise } from "./json-schemas.ts";

const dir = join(import.meta.dirname, "..", "..", "schemas");

describe("schemas/", () => {
  it("each file is current (node packages/protocol/write-schemas.ts)", () => {
    for (const [name, schema] of Object.entries(jsonSchemas()))
      expect(readFileSync(join(dir, name), "utf8"), name).toBe(serialise(schema));
  });
});
