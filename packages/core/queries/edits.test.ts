/** Server edits as changes of the reader's code (docs/plan.md D85, D213). */
import { describe, expect, it } from "vitest";
import { positionOf } from "../code-range.ts";
import { applyTextChanges } from "../changes.ts";
import { type Around, codeChanges } from "./edits.ts";

const SETUP = "import  a\nlet s={}\n";
const AFTER = "\n;;\ncheck( x )";
const CODE = "let x=1\n\nlet y = 2\nx+y";

/** The answer of a server that writes the whole of `document` anew. */
const whole = (document: string, newText: string) => [
  {
    range: { start: { line: 0, character: 0 }, end: positionOf(document, document.length) },
    newText,
  },
];

/** The lines `from` to `to`, whole. */
const range = (from: number, to: number) => ({
  start: { line: from, character: 0 },
  end: { line: to, character: 0 },
});

/** The code after an answer that makes `[setup, code, after]` of the document; null if it is refused. */
function made(
  [above, own, below]: readonly [string, string, string],
  answer: string,
  around: Around,
) {
  const document = above + own + below;
  const code = { from: above.length, to: above.length + own.length };
  const changes = codeChanges(document, code, whole(document, answer), around);
  return changes && applyTextChanges(own, changes);
}

describe("an answer that writes the whole document anew", () => {
  const formatted = "let x = 1\n\nlet y = 2\nx + y";
  const parts = [SETUP, CODE, AFTER] as const;

  it("formats the code, however the text around it is spaced and broken into lines", () => {
    for (const [above, below] of [
      [SETUP, AFTER],
      ["import a\nlet s = {}\n", "\n;;\ncheck(x)\n"],
      ["import a\n\nlet s =\n  {}\n\n", "\n\n;;\ncheck(\n  x\n)\n"],
      ["import a let s={}\n", "\n;; check( x )"],
    ] as const)
      expect(made(parts, above + formatted + below, "respaced"), above).toBe(formatted);
    // A blank line between the code and the text around it is the code's only if the code had it.
    expect(made(["let\n  a=1;\n", "in  a", ""], "let\n  a = 1;\n\nin\na\n", "respaced")).toBe(
      "in\na\n",
    );
    expect(made(["", "c  \n", "\n\n;;"], "c\n\n\n;;", "respaced")).toBe("c\n");
  });

  it("is refused where the text around the code comes back with more than other spaces", () => {
    const refused: [parts: readonly [string, string, string], answer: string][] = [
      // The border is inside a line.
      [["{\n", " a }", ""], "{ a }"],
      [["", "a", "\nb\na "], "ab\na\n"],
      // A word more around the code: where it ends is a guess.
      [["a=1\n", "b=2", ""], "a = 1;\nb = 2"],
      // Sorted imports: a line of the reader's went above the prelude's, two of the prelude changed places.
      [
        ["import vector\n", "import algorithm\nlet whole  \nTODO", ""],
        "import algorithm\nimport vector\nlet whole\nTODO",
      ],
      [
        ["import io\nimport int\n", "let whole  \nTODO", ""],
        "import int\nimport io\nlet whole\nTODO",
      ],
    ];
    for (const [given, answer] of refused)
      expect(made(given, answer, "respaced"), answer).toBeNull();
  });

  it("keeps every word of the code in it and every other out, whatever spaces a server puts where", () => {
    // A generator with a seed (mulberry32): the same texts in every run.
    let seed = 7;
    const random = (below: number) => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below);
    };
    const text = (length: number) =>
      Array.from({ length }, () => ["a", "b", " ", "\n"][random(4)]).join("");
    const solid = (of: string) => of.replace(/\s+/g, "");
    for (let i = 0; i < 20000; i++) {
      const given = [
        random(3) ? `${text(random(6))}\n` : "",
        text(random(6)),
        random(3) ? `\n${text(random(6))}` : "",
      ] as const;
      // What a formatter makes that changes spaces and line breaks alone.
      const answer = [...solid(given.join(""))]
        .map((letter) => letter + ["", "", " ", "\n", "\n "][random(5)])
        .join("");
      const code = made(given, ["", "\n", " "][random(3)] + answer, "respaced");
      if (code !== null) expect(solid(code), JSON.stringify([given, answer])).toBe(solid(given[1]));
    }
  });

  it("renames in the code, and is refused if it changes one place around it", () => {
    const renamed = CODE.replaceAll("x", "z");
    expect(made(parts, SETUP + renamed + AFTER, "kept")).toBe(renamed);
    expect(made(parts, SETUP + renamed + AFTER.replace("x", "z"), "kept")).toBeNull();
    expect(made(parts, SETUP.replace("s", "t") + CODE + AFTER, "kept")).toBeNull();
  });
});

describe("an edit becomes what it changes", () => {
  const change = (own: string, answer: string) =>
    codeChanges(own, { from: 0, to: own.length }, whole(own, answer), "respaced");

  it("line by line, so that the cursor beside it stays", () => {
    expect(change("a\nb=1\nc\nd=1", "a\nb = 1\nc\nd = 1")).toEqual([
      { from: 3, to: 4, insert: " = " },
      { from: 9, to: 10, insert: " = " },
    ]);
    expect(change("a\nb", "a\nb")).toEqual([]);
  });

  it("and makes the text the server gave, whole lines come and gone too", () => {
    const texts = ["", "\n", "a", "a\n", "a\nb", "\na\n\nb", "b\na", "a\nx\nb\n", "a\r\nb\r\n"];
    for (const own of texts.slice(0, -1))
      for (const answer of texts)
        expect(
          applyTextChanges(own, change(own, answer) ?? []),
          JSON.stringify([own, answer]),
        ).toBe(answer.replaceAll("\r", ""));
  });

  it("is refused if it overlaps another, or a small one changes the text around the code", () => {
    const at = (line: number, from: number, to: number, newText = "z") => ({
      range: { start: { line, character: from }, end: { line, character: to } },
      newText,
    });
    const document = "pre\ncode";
    const code = { from: 4, to: 8 };
    expect(codeChanges(document, code, [at(1, 0, 2), at(1, 1, 3)], "kept")).toBeNull();
    for (const around of ["kept", "respaced"] as const)
      expect(codeChanges(document, code, [at(0, 0, 1), at(1, 0, 1)], around)).toBeNull();
    // Other spaces around the code are left out of a format.
    expect(codeChanges(document, code, [at(0, 3, 3, "  "), at(1, 0, 1)], "respaced")).toEqual([
      { from: 0, to: 1, insert: "z" },
    ]);
    // A line that goes from the code to above the text before it: half of that would lose the line.
    const moved = [at(0, 0, 0, "import b\n"), { ...at(1, 0, 0, ""), range: range(1, 2) }];
    expect(
      codeChanges("import c\nimport b\nprint(b)", { from: 9, to: 26 }, moved, "respaced"),
    ).toBeNull();
    // An insertion at either end is the code's.
    expect(codeChanges(document, code, [at(1, 0, 0)], "kept")).toHaveLength(1);
  });
});
