// SPDX-License-Identifier: MIT OR Apache-2.0
import * as fc from "fast-check";
import MarkdownIt from "markdown-it";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vitest";
import type { Item } from "../protocol/outputs.ts";
import { itemsToMarkdown } from "./markdown.ts";

const KIND = "application/vnd.playground.";

describe("items as Markdown (D65)", () => {
  it("writes each kind as a readable block", () => {
    expect(
      itemsToMarkdown([
        { kind: "text/x-ansi", data: { stream: "stdout", text: "\u001b[31mred\u001b[0m\n" } },
        { kind: `${KIND}code+json`, data: { language: "ocaml", text: "let x = `a`" } },
        { kind: `${KIND}table+json`, data: { columns: ["a", "b|c"], rows: [[1, null]] } },
        { kind: `${KIND}tree+json`, data: { label: "root", children: [{ label: "leaf" }] } },
        {
          kind: `${KIND}graph+json`,
          data: {
            nodes: [
              { id: "x", label: "X" },
              { id: "y", label: "Y" },
              { id: "z", label: "Z\nz" },
            ],
            edges: [
              { from: "x", to: "y", label: "f" },
              { from: "y", to: "z" },
            ],
          },
        },
        {
          kind: `${KIND}diagnostics+json`,
          data: [
            {
              range: { start: { line: 1, character: 4 }, end: { line: 1, character: 5 } },
              severity: 1,
              message: "Unbound x",
            },
          ],
        },
        {
          kind: `${KIND}verdicts+json`,
          data: [
            { name: "adds", ok: true },
            { name: "subtracts", ok: false, message: "got 3" },
            { name: "sorts", ok: false, skipped: "too *slow*" },
            { name: "folds", ok: false, skipped: "" },
          ],
        },
        { kind: "image/svg+xml", data: "<svg/>" },
        { kind: "image/png", data: { base64: "iVBORw0KGgo=", alt: "f *rises*\nto 3" } },
        { kind: "image/webp", data: { base64: "UklGRgAAAABXRUJQ", alt: "" } },
        { kind: `${KIND}file+json`, data: { name: "out/a_b.csv", base64: "" } },
        { kind: "application/mathml+xml", data: { mathml: "<math/>", alt: "x_1 squared" } },
        {
          kind: `${KIND}state+json`,
          data: {
            groups: [
              { title: "Registers*", cells: [{ name: "x_1", value: "6", was: "3", note: "0x6" }] },
              { layout: "stack", cells: [{ value: "3", was: null }, { value: "4" }] },
            ],
          },
        },
        {
          kind: "application/vnd.playground.trace+json",
          data: {
            steps: [{ title: "i*2", items: [{ kind: "text/plain", data: "a" }] }, { items: [] }],
            more: true,
          },
        },
        {
          kind: `${KIND}canvas+json`,
          data: { width: 300, height: 150, alt: "a *ball*\nfalls" },
        },
        {
          kind: "audio/wav",
          data: {
            base64: "UklGRiQAAABXQVZF",
            alt: "a *song*",
            cues: [
              { startMs: 0, text: "la " },
              { startMs: 9, text: "*la*" },
            ],
          },
        },
        { kind: "audio/wav", data: { base64: "UklGRiQAAABXQVZF", alt: "a beep" } },
      ]),
    ).toBe(
      [
        "```text\nred\n```",
        "```ocaml\nlet x = `a`\n```",
        "| a | b\\|c |\n| --- | --- |\n| 1 |  |",
        "- root\n  - leaf",
        "- X → Y (f)\n- Y → Z\n- Z z",
        "- 2:5 error: Unbound x",
        "- ✓ adds\n- ✗ subtracts: got 3\n- – Skipped: sorts: too \\*slow\\*\n- – Skipped: folds",
        "*(an image)*",
        "*(an image: f \\*rises\\* to 3)*",
        "*(an image)*",
        "*(a file: a\\_b.csv)*",
        "x\\_1 squared",
        "**Registers\\***\n\n- x\\_1: 6 (0x6), was 3\n\n- 3, new\n- 4",
        "**Step 1 of 2: i\\*2**\n\n```text\na\n```\n\n**Step 2 of 2**\n\n*(The run has more steps than these.)*",
        "*(a canvas: a \\*ball\\* falls)*",
        "*(a sound: a \\*song\\*)*",
        "```text\nla *la*\n```",
        "*(a sound: a beep)*",
      ].join("\n\n"),
    );
  });

  it("copies the text of an item whose kind has no Markdown (D211)", () => {
    for (const kind of ["image/svg+xml", "text/html", "audio/flac"])
      expect(itemsToMarkdown([{ kind, data: "<b>", text: "a beep" }])).toBe("```text\na beep\n```");
  });

  it("applies ops first, and fences text that holds backticks with a longer fence", () => {
    expect(
      itemsToMarkdown([
        { kind: "text/plain", data: "old", id: "a" },
        { kind: "text/plain", data: "has ``` in it", id: "a", op: "replace" },
      ]),
    ).toBe("````text\nhas ``` in it\n````");
  });

  /** Every kind of item, with `text` in every place of it. */
  const everywhere = (text: string): Item[] => {
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
    const bad = { name: text, ok: false };
    const node = (id: string) => ({ id, label: text });
    return [
      { kind: "text/plain", data: text },
      { kind: "text/x-ansi", data: { stream: "stdout", text } },
      { kind: `${KIND}code+json`, data: { language: text, text } },
      { kind: `${KIND}table+json`, data: { columns: [text, text], rows: [[text, 1], [text]] } },
      { kind: `${KIND}tree+json`, data: { label: text, children: [node(""), node("")] } },
      {
        kind: `${KIND}graph+json`,
        data: {
          // A linked node is listed too when its label has several lines.
          nodes: [{ id: "a", label: text.replaceAll("\n", " ") }, node("b")],
          edges: [{ from: "a", to: text, label: text }],
        },
      },
      { kind: `${KIND}diagnostics+json`, data: [{ range, message: text }] },
      {
        kind: `${KIND}verdicts+json`,
        data: [
          { ...bad, message: text, expected: text, got: text },
          { ...bad, skipped: text },
        ],
      },
      { kind: "image/svg+xml", data: "<svg/>", text },
      { kind: "image/png", data: { base64: "", alt: text } },
      { kind: `${KIND}file+json`, data: { name: text, base64: "" } },
      { kind: "application/mathml+xml", data: { mathml: "", alt: text } },
      {
        kind: `${KIND}state+json`,
        data: {
          groups: [{ title: text, cells: [{ name: text, value: text, was: text, note: text }] }],
        },
      },
      { kind: `${KIND}trace+json`, data: { steps: [{ title: text, items: [] }] } },
      { kind: `${KIND}canvas+json`, data: { width: 1, height: 1, alt: text } },
      { kind: text, data: "" },
    ];
  };

  /** The kinds of all that two parsers read in `markdown`, in their order, without the texts. */
  const kinds = (markdown: string): string[] => {
    const found: string[] = [];
    const walk = (node: { type: string; children?: unknown }) => {
      if (!node.type.startsWith("text")) found.push(node.type);
      for (const child of (node.children ?? []) as { type: string }[]) walk(child);
    };
    walk(unified().use(remarkParse).parse(markdown));
    for (const token of new MarkdownIt({ html: true }).parse(markdown, {})) walk(token);
    return found;
  };
  const harmless = kinds(itemsToMarkdown(everywhere("word")));

  it.each([
    "~~~python playground autorun\rprint(1)\r~~~",
    "```python playground\n1",
    "# a",
    "#",
    "===",
    "---",
    "- - -",
    "- a",
    "+ a",
    "* a",
    "1. a",
    "12) a",
    "> a",
    "    a",
    "\t\ta",
    "a\r\n\r\nb",
    "a\r\r# b",
    "<div>",
    "<!-- a",
    "[a]: https://a.org",
    "| a | b |\n| --- | --- |",
    "|-|",
    "~~a~~ **b** _c_ ![d](https://a.org) \\",
    "&#35; a",
  ])("makes no block and no markup of an item's text: %j", (text) => {
    expect(kinds(itemsToMarkdown(everywhere(text)))).toEqual(harmless);
  });

  it("makes none of any text of what Markdown is written with", async () => {
    const pieces = "a|1|.|)|-|+|*|_|=|#|>|<|`|~|~~~|[|]|(|:|!|&|;|\\| |    |\t|\r|\n".split("|");
    const text = fc.array(fc.constantFrom(...pieces, "|"), { maxLength: 8 });
    await fc.assert(
      fc.property(text, (some) => {
        expect(kinds(itemsToMarkdown(everywhere(`${some.join("")}a`)))).toEqual(harmless);
      }),
      { numRuns: 200 },
    );
  });

  it("leaves what is no markup as it is written", () => {
    const text = "-1 + x > 3 & y == z; 1.5 #2 (a) ]";
    expect(itemsToMarkdown([{ kind: "application/mathml+xml", data: { alt: text } }])).toBe(text);
  });

  it("copies a text and a table of any length", () => {
    const text = "` ".repeat(200_000);
    expect(itemsToMarkdown([{ kind: "text/plain", data: text }])).toHaveLength(400_012);
    const rows = Array.from({ length: 200_000 }, () => [1]);
    const table = itemsToMarkdown([{ kind: `${KIND}table+json`, data: { columns: ["a"], rows } }]);
    expect(table.split("\n")).toHaveLength(200_002);
  });
});
