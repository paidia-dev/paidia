// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import type { State } from "../protocol/state.ts";
import { itemsToHtml } from "./items-html.ts";
import { type DrawnCell, drawCells } from "./state-cells.ts";

/**
 * A drawing in letters: a list's cells on lines, a box in brackets, `→` a pointer, `!` what changed, `-` what it was,
 * `^` who points at it, `{}` the halves of a row, `_` the room of a box that a row does not have.
 */
function read(drawn: DrawnCell | string): string {
  if (typeof drawn === "string") return drawn;
  const { tag, look, isSilent, children } = drawn;
  const is = (name: string) => look.split(" ").includes(`pg-${name}`);
  const inner = children.map(read).filter(Boolean);
  if (is("cells-none")) return "_";
  if (is("cells-half")) return `{${inner.join(" ")}}`;
  if (is("cell-box")) return `[${inner.join(" ")}]`;
  if (is("cell-marks")) return `^${inner.join("+")}`;
  if (is("cell-was")) return `-${inner}`;
  if (is("cell-value"))
    return `${tag === "strong" ? "!" : ""}${is("cell-points") ? "→" : ""}${inner}`;
  if (is("cell-flag")) return `${is("cell-flag-on") ? "+" : "-"}${inner}`;
  if (isSilent && tag === "small") return `${inner}:`;
  return inner.join(tag === "ul" || tag === "div" ? "\n" : " ");
}
const draw = (...groups: State["groups"]) =>
  read(drawCells({ groups }, (count) => `(${count} more)`));

test("a register is a box: a pointer, what is not used, flags, and what a value was", () => {
  expect(
    draw({
      title: "Registers",
      cells: [
        {
          name: "t0 (x5)",
          value: "0x10010004",
          note: "numbers+4",
          to: { name: "nowhere" },
          was: "0",
        },
        { name: "rsp", value: "0x4ffffffffe50", to: { name: "rax" }, note: "0x4ffffffffe50" },
        { name: "rax", value: "0x4ffffffffe50", was: null },
        { name: "rcx", value: "0", unused: true },
        { name: "x0", value: "0x40", note: "numbers", to: { name: "nowhere" } },
        { name: "x1", value: "0x40", note: "64" },
        { name: "flags", value: "ZF CF", was: "ZF", flags: ["ZF", "SF", "CF"] },
      ],
    }),
  ).toBe(
    "Registers (1 more)\n[t0 (x5) -0 !→numbers+4]\n[rsp →…fe50]\n[rax !0x4ffffffffe50] ^rsp\n[x0 →numbers]\n[x1 0x40 64]\n[flags ZF CF +ZF -SF +CF]",
  );
});

test("a vector is a row of halves, as long as its size says, and its register stands over its array", () => {
  const four = "1.5 2 0.5 4";
  const vectors = [
    { name: "ymm0", value: `${four} ${four}`, count: 8, size: 32 },
    { name: "xmm1", value: four, was: "1.5 3 0.5 4", count: 4, size: 16 },
    { name: "xmm2", value: "1 2", count: 2, size: 16 },
  ];
  const row = "{{{[0: 1.5] [1: 2]} {[2: 0.5] [3: 4]}} {{[4: 1.5] [5: 2]} {[6: 0.5] [7: 4]}}}";
  expect(draw({ cells: vectors })).toBe(
    `ymm0 ${row}\nxmm1 {{{[0: 1.5] [1: -3 !2]} {[2: 0.5] [3: 4]}} _}\nxmm2 {{[0: 1] [1: 2]} _}`,
  );
  const memory = {
    cells: [
      { name: "0x402000 price", value: "1 2 3", count: 3 },
      { name: "0x40200c total", value: "0" },
      // Not so many values as it says, and none of the memory's: a box of its own.
      { name: "i", value: "2", to: { name: "0x402000 price", index: 2 } },
      { name: "j", value: "9", to: { name: "0x402000 price", index: 9 } },
    ],
  };
  expect(draw(memory)).toBe(
    "price …2000 {{[0: 1] [1: 2]} {[2: 3] ^i _}}\ntotal …200c {{[0] _} _}\n[i →2]\n[j →9]",
  );
  expect(draw({ cells: [{ value: "?", count: 4 }] })).toBe("[?]");
  // Sizes that are all the same say nothing.
  expect(draw({ cells: [{ name: "eax", value: "1", size: 4 }] })).toBe("[eax 1]");
  // A long one is lines of 64.
  const long = drawCells(
    { groups: [{ cells: [{ value: Array(130).fill("0").join(" "), count: 130 }] }] },
    String,
  );
  expect(JSON.stringify(long).match(/pg-cells-half-64/g)).toHaveLength(3);
});

test("a stack is places on each other, in parts, under the room that it will need", () => {
  expect(
    draw(
      {
        title: "Registers",
        cells: [{ name: "rbp", value: "0x4ffffffffe60", to: { name: "0x4ffffffffe60" } }],
      },
      {
        title: "Stack",
        layout: "stack",
        room: 5,
        cells: [
          { name: "0x4ffffffffe58", value: "1", section: "fact", unused: true },
          { name: "0x4ffffffffe60", value: "0x4ffffffffe80", note: "saved rbp", to: { name: "x" } },
          { name: "0x4ffffffffe68", value: "0x401032", note: "return to main+5", section: "main" },
        ],
      },
    ),
  ).toBe(
    "Registers\n[rbp →…fe60]\nStack\n[]\n[]\nfact …fe58 [1]\n…fe60 [→…fe80 saved rbp] ^rbp\nmain …fe68 [return to main+5]",
  );
  expect(draw({ layout: "stack", cells: [] })).toBe("[]");
});

test("a static page has the same drawing, its words in the page's language and the item's in their own", () => {
  const state = {
    kind: "application/vnd.playground.state+json",
    lang: "de",
    data: {
      groups: [{ title: "Werte<", cells: [{ value: "<b>" }, { value: "0", unused: true }] }],
    },
  };
  const trace = {
    kind: "application/vnd.playground.trace+json",
    data: { steps: [{ items: [state] }] },
  };
  const drawing =
    '<div class="pg-item pg-item-cells"><div class="pg-cells"><div class="pg-cells-rest"><div class="pg-cells-group">' +
    '<p class="pg-cells-title"><span lang="de">Werte&lt;</span><small class="pg-cell-pale">1 other</small></p>' +
    '<ul class="pg-cells-grid" lang="de"><li class="pg-cell"><span class="pg-cell-box"><span class="pg-cell-value">&lt;b&gt;</span></span></li></ul></div></div></div></div>';
  const options = { view: "cells", words: { stateUnused: "{count} other" } } as const;
  expect(itemsToHtml([state], options)).toBe(drawing);
  expect(itemsToHtml([trace], options)).toContain(`</p>${drawing}</div>`);
  expect(itemsToHtml([state])).not.toContain("pg-cells");
});
