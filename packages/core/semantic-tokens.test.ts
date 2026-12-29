import { expect, test } from "vitest";
import { classOf, isName } from "./semantic-tokens.ts";

test("a token type that names a property of every object has no class", () => {
  const legend = ["constructor", "toString", "__proto__", "keyword"];
  expect(legend.map(classOf)).toEqual([undefined, undefined, undefined, "pg-t-keyword"]);
});

test("the server's colour wins for names, the grammar's for strings and the like (D3)", () => {
  const legend = ["type", "variable", "enumMember", "macro", "string", "number", "comment"];
  expect(legend.map(isName)).toEqual([true, true, true, true, false, false, false]);
});
