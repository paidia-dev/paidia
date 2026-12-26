/** What a language server's snippets are read as (docs/plan.md D207). */
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  asIs,
  indented,
  MAX_PLACES,
  MAX_REPEATED,
  type Place,
  readSnippet,
  type Snippet,
} from "./snippet.ts";

/** The text with each place in order: `1[x]` is the first, holding `x`; `1` alone is an empty one. */
function drawn({ text, places }: Snippet): string {
  const marks = places.flatMap(({ spans }, n) =>
    spans.flatMap(({ from, to, open, close }) =>
      from === to && close === open + 1
        ? [{ at: from, order: open, mark: `<${n + 1}>` }]
        : [
            { at: from, order: open, mark: `<${n + 1}:` },
            { at: to, order: close, mark: ">" },
          ],
    ),
  );
  let out = "";
  let read = 0;
  for (const { at, mark } of marks.sort((a, b) => a.order - b.order)) {
    out += text.slice(read, at) + mark;
    read = at;
  }
  return out + text.slice(read);
}

/** LSP 3.17's grammar, for a host that sets no variable. */
test.each([
  ["a tab stop is empty", `f($1, \${2})$0`, "f(<1>, <2>)<3>"],
  ["the end of the text is where the cursor goes with no $0", "f($1)", "f(<1>)<2>"],
  ["and $0 is, wherever it is", `\${2:b}($0)\${1:a}`, "<2:b>(<3>)<1:a>"],
  ["one with nowhere to go on is its text", "f()$0", "f()"],
  ["an empty place at the end is that end", "f $1", "f "],
  ["also before $0", "f $1$0 x", "f <1> x"],
  [
    "a placeholder is its text, also inside another",
    `\${1:a \${2:b}} \${3:}c`,
    "<1:a <2:b>> <3>c<4>",
  ],
  ["a choice is its first text", `\${1|one,two,three|}`, "<1:one><2>"],
  ["a comma and a bar can be escaped in it", `\${1|a\\,\\|b,c|}`, "<1:a,|b><2>"],
  [
    "an escaped character is itself",
    `\\$1 \\\${1:x} \\\\$1 \${1:a\\}b}`,
    `$1 \${1:x} \\<1:a}b> <1:a}b><2>`,
  ],
  ["a backslash before any other one stays", "C:\\dir \\, \\", "C:\\dir \\, \\"],
  [
    "a number twice is one place, with its first text",
    `$1 \${1:a} \${1:b \${2:c}}`,
    "<1:a> <1:a> <1:a><2>",
  ],
  [
    "and with a text that others are part of",
    `\${1:a $2} $1 \${2:b \${3:c}}`,
    "<1:a <2:b c>> <1:a b c> <2:b <3:c>><4>",
  ],
  ["one inside itself is a part of it", `\${1:a $1 \${1:b}}`, "<1:a  b><2>"],
  ["of two that hold each other, one does", `\${1:a $2} \${2:b $1}`, "<1:a > <2:b <1:a >><3>"],
  [
    "a variable not set is empty or its default",
    `<$TM_FILENAME \${TM_LINE_INDEX:a$1b}>`,
    "< a<1>b><2>",
  ],
  [
    "an unknown one is a place with its name",
    `$name \${2:x}$1 \${name}`,
    "<3:name> <2:x><1> <3:name><4>",
  ],
  ["or with its default", `\${name:a \${of}}`, "<1:a <2:of>><3>"],
  ["a transform is nothing", `<\${TM_FILENAME/(.*)\\..+$/\${1:/upcase}/g}>`, "<>"],
  ["what never ends stays as written", `\${1:a \${2:b} \${3|c`, `\${1:a <1:b> \${3|c<2>`],
  ["what the grammar does not have stays as written", `$ } \${} \${1/a/b/}`, `$ } \${} \${1/a/b/}`],
  ["no character is a mark of the reader's own", "\ue000$1x \ue000\\}", "\ue000<1>x \ue000}<2>"],
])("%s", (_what, snippet, expected) => {
  expect(drawn(readSnippet(snippet))).toBe(expected);
});

test("a choice keeps its texts, an empty one too", () => {
  const choices = (snippet: string) => readSnippet(snippet).places[0]?.choices;
  expect(choices(`\${1|a\\,\\|b,,c|}`)).toStrictEqual(["a,|b", "", "c"]);
  expect(choices(`\${1|a,|}`)).toStrictEqual(["a", ""]);
  expect(choices(`\${1:a}`)).toBeUndefined();
});

test("the first place that never closes is named", () => {
  expect(readSnippet(`\${1:a \${2:b} \${x:c`).unclosed).toBe(`\${1:`);
  expect(readSnippet(`\${1:a}`).unclosed).toBeUndefined();
});

test("further lines go in as the line they start on, their tabs as its indentation", () => {
  const lines = indented("    ", "  ");
  const { text, places } = readSnippet(`do\r\n\t\${1:x}\n\t\ty\tz\n$0end`, lines);
  expect(text).toBe("do\n      x\n        y\tz\n    end");
  expect(places.map(({ spans: [{ from }] }) => from)).toStrictEqual([9, 27]);
  expect(asIs("a\r\n\tb\rc")).toBe("a\n\tb\nc");
});

describe("a snippet of any server", () => {
  test("over a bound is its text alone", () => {
    const stops = (count: number) => Array.from({ length: count }, (_, i) => `$${i + 1},`).join("");
    expect(readSnippet(stops(MAX_PLACES)).places).toHaveLength(MAX_PLACES + 1);
    expect(readSnippet(stops(MAX_PLACES + 1))).toStrictEqual({
      text: ",".repeat(MAX_PLACES + 1),
      places: [],
    });
    const long = "a".repeat(MAX_REPEATED);
    expect(readSnippet(`\${1:${long}}$1`).text).toHaveLength(2 * MAX_REPEATED);
    expect(readSnippet(`\${1:${long}b}$1`)).toStrictEqual({ text: `${long}b`, places: [] });
    // Each doubles the one after it.
    const doubled = Array.from({ length: 30 }, (_, i) => `\${${i + 1}:$${i + 2}$${i + 2}}`);
    expect(readSnippet(`${doubled.join("")}\${31:x}`)).toStrictEqual({ text: "x", places: [] });
  });

  test("is read in time that grows with its length", () => {
    for (const part of [
      `\${1:`,
      `\${1|a`,
      `\${a/`,
      "\\",
      "}",
      `\${a/(/\${1:/`,
      "$1",
      `\${1|a,|}`,
    ]) {
      const started = process.threadCpuUsage();
      readSnippet(part.repeat(200_000));
      // In microseconds of work, not of waiting for a busy machine.
      expect(process.threadCpuUsage(started).user, part).toBeLessThan(2_000_000);
    }
  });

  const piece = fc.constantFrom(
    ...["$1", "$2", "$0", "$x", "a", "\n", "\\$", "}", "}", "}"],
    ...[`\${1:`, `\${2:`, `\${3:`, `\${x:`, `\${TM_FILENAME:`, `\${1|a,bc|}`, `\${3|,b|}`],
  );
  const { nested } = fc.letrec<{ nested: string }>((tie) => ({
    nested: fc.oneof(
      { depthSize: "medium", withCrossShrink: true },
      fc.constantFrom("$1", "$2", "$3", "a", "$x"),
      fc
        .tuple(fc.constantFrom("1", "2", "3", "x"), fc.array(tie("nested"), { maxLength: 4 }))
        .map(([name, inner]) => `\${${name}:${inner.join("")}}`),
    ),
  }));
  const snippets = fc
    .oneof(fc.array(piece, { maxLength: 40 }), fc.array(nested, { maxLength: 6 }))
    .map((pieces) => pieces.join(""));
  const spansOf = (places: readonly Place[]) => places.flatMap(({ spans }) => spans);

  test("has places that nest, in its text, each number's with one text", async () => {
    await fc.assert(
      fc.property(snippets, (snippet) => {
        const { text, places } = readSnippet(snippet);
        for (const { spans, choices } of places) {
          const [lead, ...others] = spans.map(({ from, to }) => text.slice(from, to));
          for (const other of others) expect(other).toBe(lead);
          if (choices) expect(lead).toBe(choices[0]);
        }
        const all = spansOf(places);
        for (const { from, to, open, close } of all) {
          expect(0 <= from && from <= to && to <= text.length && open < close).toBe(true);
          for (const other of all) {
            if (other.close < open) expect(other.to).toBeLessThanOrEqual(from);
            if (open < other.open && other.open < close) {
              expect(other.close).toBeLessThan(close);
              expect(from <= other.from && other.to <= to).toBe(true);
            }
          }
        }
        expect(new Set(all.flatMap(({ open, close }) => [open, close])).size).toBe(2 * all.length);
      }),
    );
  });

  test("of text alone is that text, escaped or not", async () => {
    await fc.assert(
      fc.property(fc.string({ unit: "binary" }), (text) => {
        const escaped = text.replace(/[$}\\]/g, "\\$&");
        expect(readSnippet(escaped)).toStrictEqual({ text: asIs(text), places: [] });
      }),
    );
  });
});
