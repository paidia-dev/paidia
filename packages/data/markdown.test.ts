// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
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
        "**Step 1 of 2: i\\*2**\n\n```text\na\n```\n\n**Step 2 of 2**\n\n*(The run has more steps than these.)*",
        "*(a canvas: a \\*ball\\* falls)*",
      ].join("\n\n"),
    );
  });

  it("copies the text of an item whose kind has no Markdown (D211)", () => {
    for (const kind of ["image/svg+xml", "text/html", "audio/wav"])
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
});
