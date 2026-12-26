// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, test } from "vitest";
import { notePieces, noteWords, numbered } from "./note-text.ts";
import { NOTES_LIMITS, NotationError, parseNotation, readNotes, takeNotes } from "./notes.ts";

/** The source line `parseNotation` names for `text`, 0 if it reads it. */
function fails(text: string): number {
  try {
    parseNotation(text, "//");
  } catch (error) {
    if (error instanceof NotationError) return error.line;
    throw error;
  }
  return 0;
}

describe("parseNotation", () => {
  test("notes answer the line above, at the caret's column, and are not code", () => {
    const n = parseNotation(
      ["let x = 1", "//  ^?", "let y = x", "//  ^|", "//  ^^^^", "print(y)"].join("\n"),
      "//",
    );
    expect(n.code).toBe("let x = 1\nlet y = x\nprint(y)");
    expect(n.notes).toEqual([
      { kind: "hover", line: 0, character: 4 },
      { kind: "completion", line: 1, character: 4 },
      { kind: "highlight", line: 1, character: 4, length: 4 },
    ]);
  });

  test("cuts: above is the setup, below the text after the code, a span is hidden but kept", () => {
    const n = parseNotation(
      [
        "# a",
        "# ---cut---",
        "x = 1",
        "# ---cut-start---",
        "hidden = 2",
        "# ---cut-end---",
        "y = 3",
        "# ---cut-after---",
        "print(x)",
      ].join("\n"),
      "#",
    );
    expect(n.setup).toBe("# a");
    expect(n.code).toBe("x = 1\nhidden = 2\ny = 3");
    expect(n.after).toBe("print(x)");
    expect(n.spans).toEqual([{ from: 6, to: 17 }]);
  });

  test("files: the last is the reader's; errors and noErrors are read", () => {
    const n = parseNotation(
      [
        "// @filename: lib.rs",
        "pub fn f() {}",
        "// @filename: main.rs",
        "// @errors: E0425 E0308",
        "// @noErrors",
        "fn main() {}",
      ].join("\n"),
      "//",
    );
    expect(n.files).toEqual([{ name: "lib.rs", text: "pub fn f() {}\n" }]);
    expect(n.code).toBe("fn main() {}");
    expect(n.errors).toEqual(["E0425", "E0308"]);
    expect(n.noErrors).toBe(true);
  });

  test("a directive it cannot follow names its source line", () => {
    expect(fails("// ^?\nx")).toBe(1);
    expect(fails("x\n// ---cut-start---\ny")).toBe(2);
    expect(fails("x\n// ---cut-end---")).toBe(2);
    expect(fails("x\n// ---cut-start---\n// ---cut-start---")).toBe(3);
    expect(fails("junk\n// @filename: a\nx")).toBe(1);
    for (const path of ["../a", "/etc/passwd", "a\\b", "C:/a", "a/../../b", ".", "a/"])
      expect(fails(`// @filename: ${path}\nx`), path).toBe(1);
    for (const other of ["a", "./a"])
      expect(fails(`// @filename: a\nx\n// @filename: ${other}\ny`), other).toBe(3);
    expect(fails("// @filename: a/b\nx\n// @filename: a\ny")).toBe(3);
    expect(fails("abcdef\n//   ^?")).toBe(0);
    expect(fails("a\n//   ^?")).toBe(2);
    expect(fails("x\n// ---cut-after---\ny\n// ---cut---")).toBe(4);
    // A note under a hidden line, and one inside a span still open.
    expect(fails("x\n// ---cut-start---\nhidden\n// ---cut-end---\n// ^?")).toBe(5);
    expect(fails("x\n// ---cut-start---\nhidden\n// ^?\n// ---cut-end---")).toBe(4);
  });

  test("reads a long line of blanks that is no directive in linear time", () => {
    const blanks = " ".repeat(4000);
    for (const line of [`//@filename:${blanks}\r`, `//@errors:${blanks}\r`, `//${blanks}x\r`]) {
      const before = process.threadCpuUsage();
      try {
        parseNotation(`${line}\nx`, "//");
      } catch {
        // A refusal is an answer too: the time is what counts.
      }
      // In microseconds of work, not of waiting for a busy machine.
      const used = process.threadCpuUsage(before).user;
      expect(used, JSON.stringify(line.slice(0, 12))).toBeLessThan(100_000);
    }
  });

  test("refuses more than its limits, naming the line past them", () => {
    const files = Array.from(
      { length: NOTES_LIMITS.files + 1 },
      (_, i) => `// @filename: f${i}\nx`,
    ).join("\n");
    expect(fails(files)).toBe(2 * NOTES_LIMITS.files + 1);
    const notes = Array.from({ length: NOTES_LIMITS.notes + 1 }, () => "xxxx\n// ^?").join("\n");
    expect(fails(notes)).toBe(2 * NOTES_LIMITS.notes + 2);
    const codes = `// @errors: ${Array.from({ length: NOTES_LIMITS.codes + 1 }, (_, i) => `E${i}`).join(" ")}\nx`;
    expect(fails(codes)).toBe(1);
  });

  test("a language with no line comment has no notation", () => {
    expect(() => parseNotation("x", "")).toThrow(NotationError);
  });
});

describe("readNotes", () => {
  test("keeps a valid list and drops anything else", () => {
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
    expect(readNotes(JSON.stringify([{ kind: "hover", range, text: "t" }]))).toHaveLength(1);
    expect(readNotes(JSON.stringify([{ kind: "x", range }]))).toEqual([]);
    expect(readNotes(JSON.stringify([{ kind: "hover", range, html: "<b>" }]))).toEqual([]);
    expect(readNotes("{")).toEqual([]);
  });
});

describe("an author's notes (D206)", () => {
  test("are on the line above, the lines that follow the same note, and are not code", () => {
    const n = parseNotation(
      [
        "  one two  ",
        "// @note: First, `x`.",
        "  //   @note:",
        "//@note:   - indented",
        "// ^^^",
        "three",
        "// @note: On three.",
        "// @notes: code",
        "// ---cut-after---",
        "after",
        "// @note: Below.",
      ].join("\n"),
      "//",
    );
    expect(n.code).toBe("  one two  \nthree\n// @notes: code");
    expect(n.after).toBe("after");
    expect(n.notes).toEqual([
      { kind: "note", line: 0, character: 2, length: 7, text: "First, `x`.\n\n  - indented" },
      { kind: "highlight", line: 0, character: 3, length: 3 },
      { kind: "note", line: 1, character: 0, length: 5, text: "On three." },
      { kind: "note", line: 0, character: 0, length: 5, text: "Below.", part: "after" },
    ]);
    expect(takeNotes("a\n# @note: One.\nb", "#")).toEqual({
      text: "a\nb",
      notes: [{ kind: "note", line: 0, character: 0, length: 1, text: "One." }],
    });
  });

  test("that no line can have name their own line", () => {
    expect(fails("// @note: x")).toBe(1);
    expect(fails("a\n\n// @note: x")).toBe(3);
    expect(fails("a\n// @note:  ")).toBe(2);
    expect(fails("a\n// @note: x\n// ---cut---\nb")).toBe(2);
    expect(fails("a\n// ---cut-start---\nh\n// @note: x\n// ---cut-end---")).toBe(4);
    expect(fails("a\n// ---cut-after---\n// @note: x")).toBe(3);
    expect(fails(`a\n// @note: ${"x".repeat(20_001)}`)).toBe(2);
    expect(fails("a\n// @note: x\n".repeat(NOTES_LIMITS.notes + 1))).toBe(
      2 * NOTES_LIMITS.notes + 2,
    );
  });

  test("are numbered through the prelude, the code and the text after it", () => {
    const order = numbered([
      { line: 4 },
      { line: 0, part: "after" },
      { line: 1 },
      { line: 9, part: "prelude" },
    ]);
    expect(order.map(({ note, n }) => [n, note.part, note.line])).toEqual([
      [1, "prelude", 9],
      [2, undefined, 1],
      [3, undefined, 4],
      [4, "after", 0],
    ]);
  });

  test("without a renderer are paragraphs, with what is code, strong, emphasis or a link told", () => {
    const link = { href: "https://a.org/x_y_z?q=1", host: "a.org" };
    expect(notePieces(`a \`b*c*\` **s _both_** [w *x*](${link.href})\n\n \nd \` e\nf`)).toEqual([
      [
        { text: "a " },
        { text: "b*c*", code: true },
        { text: " " },
        { text: "s ", strong: true },
        { text: "both", strong: true, em: true },
        { text: " " },
        { text: "w ", link },
        { text: "x", link, em: true },
      ],
      [{ text: "d ` e\nf" }],
    ]);
    expect(notePieces(`See ${link.href}.`)[0]?.[1]).toEqual({ text: link.href, link });
    // The address is the one that the renderer finds, pairs of parentheses in it and a title after it too.
    const wiki = { href: "https://a.org/a_(b)", host: "a.org" };
    for (const text of [`[w](${wiki.href})`, `[w](${wiki.href} "t")`, `[w](<${wiki.href}>)`])
      expect(notePieces(text)).toEqual([[{ text: "w", link: wiki }]]);
    expect(notePieces(`*(${wiki.href}).*`)[0]?.[1]).toEqual({
      text: wiki.href,
      link: wiki,
      em: true,
    });
    // One that may not be a link there is its words here (D115), and no text is drawn backwards.
    for (const href of ["https://me@a.org", `https://a.org/?${"q".repeat(64)}`])
      expect(notePieces(`[w\u202e](${href})`)).toEqual([[{ text: "w" }]]);
    // Not Markdown: names and sums, an escaped star, another scheme, HTML; or an address that is not told for sure.
    for (const text of [
      "[w](https://a.org/a_(b)",
      "[w](https://a.org/a\\_b)",
      "![w](https://a.org/a)",
      "[https://a.org/a](b)",
      '<a href="https://a.org">w</a>',
      "snake_case_name",
      "2 * 3 * 4",
      "__init",
      "[x](javascript:alert)",
      "<b>b</b>",
    ])
      expect(notePieces(text)).toEqual([[{ text }]]);
    expect(notePieces("\\*a\\*")).toEqual([[{ text: "*a*" }]]);
    expect(noteWords("Use **`fold`**.\n\nThen [run](https://a.org).")).toBe(
      "Use fold.\n\nThen run.",
    );
  });

  test("without a renderer take time in proportion to the length", () => {
    const start = process.threadCpuUsage();
    for (const open of ["*a ", "**a ", "_a ", "__a ", "[a ", "`a``b "]) {
      const text = open.repeat(100_000).trimEnd();
      expect(noteWords(text).length).toBeGreaterThan(100_000);
    }
    // Pairs in pairs, an address that ends in marks, and code with a blank on one side only.
    expect(noteWords("*".repeat(100_001))).toMatch(/^\*+$/);
    expect(noteWords(`https://a.org/${")!".repeat(100_000)}`)).toHaveLength(200_014);
    expect(notePieces(`\` ${"a".repeat(100_000)}\``)[0]).toHaveLength(1);
    expect(process.threadCpuUsage(start).user).toBeLessThan(5_000_000);
  });
});
