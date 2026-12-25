import { expect, test } from "vitest";
import { classOf } from "./semantic-tokens.ts";

test("a token type that names a property of every object has no class", () => {
  const legend = ["constructor", "toString", "__proto__", "keyword"];
  expect(legend.map(classOf)).toEqual([undefined, undefined, undefined, "pg-t-keyword"]);
});
