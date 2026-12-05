import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Grammar } from "../core/highlight.ts";
import { compare, sampleText } from "./token-equality.ts";

const root = join(import.meta.dirname, "..", "..");

/** Every grammar of this repository: the templates', the echo fixture's and the test packages'. */
const GRAMMARS = [
  "templates/typescript/lambda-template.tmLanguage.json",
  "templates/rust/lambda-template.tmLanguage.json",
  "packages/conformance/fixtures/echo/echo.tmLanguage.json",
  "tests/packages/checker/checker.tmLanguage.json",
  "tests/packages/escape/escape.tmLanguage.json",
  "tests/packages/escape-renderer/probe.tmLanguage.json",
  "tests/packages/links/links.tmLanguage.json",
];

describe("the primitives' tokens equal the full highlighter's (D112)", () => {
  for (const file of GRAMMARS)
    it(file, () => {
      const path = join(root, file);
      const grammar = JSON.parse(readFileSync(path, "utf8")) as Grammar;
      // The directory's sources and the grammar itself (JSON, with strings and escapes).
      const sample = `${sampleText(join(path, ".."))}\n${readFileSync(path, "utf8")}`;
      expect(sample.length).toBeGreaterThan(100);
      expect(compare(grammar, sample)).toBe(-1);
    });
});
