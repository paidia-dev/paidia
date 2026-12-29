import { expect, it } from "vitest";
import { placesOf } from "./marks.places.ts";

const PAGE = "total = 0\nfor x in xs:\n    total += x\n\nprint(total)\n";

/** The texts of the places in `code`, each after its line (from 1). */
const found = (markers: string, code = PAGE, page = PAGE) =>
  placesOf(markers, page, code).map(({ from, to, line }) => `${line + 1} ${code.slice(from, to)}`);

it("finds lines without the spaces around them, words and regular expressions, in the code's order (D261)", () => {
  expect(found("{2-4}")).toEqual(["2 for x in xs:", "3 total += x"]);
  expect(found('"total" {2}')).toEqual(["1 total", "2 for x in xs:", "3 total", "5 total"]);
  expect(found('/x\\w/ del={5} {"A":1}')).toEqual(["1 total = 0", "2 xs", "5 print(total)"]);
  for (const nothing of ["", "{9}", '"none"', "words only"]) expect(found(nothing)).toEqual([]);
});

it("counts the lines of the page's text, wherever the reader's edits have put them (D261)", () => {
  const loop = "{2-3}";
  // Lines above, one between, one changed, one gone.
  expect(found(loop, `# sum\n\n${PAGE}`)).toEqual(["4 for x in xs:", "5 total += x"]);
  expect(found(loop, PAGE.replace("xs:\n", "xs:\n    print(x)\n"))).toEqual([
    "2 for x in xs:",
    "3 print(x)",
    "4 total += x",
  ]);
  expect(found(loop, PAGE.replace("+= x", "+= 2 * x"))).toEqual([
    "2 for x in xs:",
    "3 total += 2 * x",
  ]);
  expect(found(loop, PAGE.replace("for x in xs:\n", ""))).toEqual(["2 total += x"]);
  // Put into a function, which moves it to the right too, and the first line replaced.
  expect(found(loop, "def sum(xs):\n    s = 0\n    for x in xs:\n        total += x\n")).toEqual([
    "3 for x in xs:",
    "4 total += x",
  ]);
  expect(found(loop, PAGE.replace("for x in xs:\n    total += x\n", ""))).toEqual([]);
  // Another program: its second line is no loop, though both end with a bracket or share a line.
  expect(found(loop, "a\nb\n\nc\n")).toEqual([]);
  const main = "fn main() {\n    for x in 0..3 {\n        echo x\n    }\n}";
  expect(found("{2-4}", "struct P {\n    x: i32,\n    y: i32,\n}", main)).toEqual([]);
  expect(found(loop, "import a\nimport b\nprint(total)\n")).toEqual([]);
});
