// SPDX-License-Identifier: MIT OR Apache-2.0
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import * as data from "./index.ts";

const docs = join(import.meta.dirname, "..", "..", "docs");
/** The documents for users: not the decisions, the plan or the migration table. */
const text = readdirSync(docs)
  .filter((f) => f.endsWith(".md") && f !== "plan.md" && f !== "migrating.md")
  .map((f) => readFileSync(join(docs, f), "utf8"))
  .join("\n");

it("has every exported value name in a document of docs/", () => {
  for (const name of Object.keys(data)) expect(text, name).toMatch(new RegExp(`\\b${name}\\b`));
});

it("has every exported type name in a document of docs/", () => {
  const source = readFileSync(join(import.meta.dirname, "index.ts"), "utf8").replace(
    /^import[\s\S]*?;$/m,
    "",
  );
  const types = [...source.matchAll(/\btype (\w+)/g)].map((m) => m[1] as string);
  expect(types.length).toBeGreaterThan(30);
  for (const name of types) expect(text, name).toMatch(new RegExp(`\\b${name}\\b`));
});

it("exports none of the framework's own helpers", () => {
  for (const name of [
    "cleanFenceAttribute",
    "textLines",
    "escapeText",
    "codeHtml",
    "usedDocuments",
    "dependencyOrder",
    "isMetaKey",
    "FENCE_LIMITS",
    "RESOLVE_LIMITS",
    "OUTPUT_STATUSES",
  ])
    expect(Object.keys(data)).not.toContain(name);
});
