// SPDX-License-Identifier: MIT OR Apache-2.0
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type FormulaNode,
  MAX_FORMULA_DEPTH,
  MAX_OUTPUT_FORMULAS_LENGTH,
  parseFormula,
  planFormulas,
} from "./formula.ts";

/** A tree as it would be typed, or why there is none. */
const read = (text: string): string => {
  const typed = ({ name, attributes, children }: FormulaNode): string =>
    `${name}${attributes.map(([key, value]) => ` ${key}=${value}`).join("")}(${children
      .map((child) => (typeof child === "string" ? JSON.stringify(child) : typed(child)))
      .join(" ")})`;
  const tree = parseFormula(text);
  return typeof tree === "string" ? `refused: ${tree}` : typed(tree);
};

describe("parseFormula (D194)", () => {
  it("reads what tools write: a declaration, a prefix, comments, references, an annotation", () => {
    expect(
      read(`<?xml version="1.0"?>
        <m:math xmlns:m="http://www.w3.org/1998/Math/MathML" display='block'>
          <m:semantics><m:mrow><!-- <mi>no</mi> -->
            <m:msup><m:mi mathvariant="normal">x</m:mi><m:mn>2</m:mn></m:msup>
            <m:mo stretchy="false">&lt;</m:mo><m:mo>&#x2062;</m:mo><m:mo>&InvisibleTimes;</m:mo><m:mspace width=".5em"/>
          </m:mrow>
          <m:annotation encoding="application/x-tex">x^2 &unknown;</m:annotation
          ></m:semantics></m:math>`),
    ).toBe(
      'math(mrow(msup(mi mathvariant=normal("x") mn("2")) mo stretchy=false("<") mo("\u2062") mo("\u2062") mspace width=.5em()))',
    );
    expect(
      read(
        '<math><semantics><mi>x</mi><annotation-xml encoding="text/html"><img src="x"/><p>a</p></annotation-xml></semantics></math>',
      ),
    ).toBe('math(mi("x"))');
  });

  it("leaves out an attribute that is not in the list, or whose value is not", () => {
    for (const attribute of [
      'href="javascript:alert(1)"',
      'xlink:href="https://example.com"',
      'style="position:fixed"',
      'class="pg-run"',
      'id="x"',
      'onclick="alert(1)"',
      'tabindex="0"',
      'mathcolor="red"',
      'mathbackground="url(x)"',
      'mathsize="900%"',
      'dir="LTR"',
      'scriptlevel="99"',
      'constructor="x"',
    ])
      expect(read(`<math ${attribute}><mi ${attribute}>x</mi></math>`), attribute).toBe(
        'math(mi("x"))',
      );
    expect(read('<math><mspace width="9999em" height="1e9em" depth="calc(1em)"/></math>')).toBe(
      "math(mspace())",
    );
    expect(read('<math><mtd rowspan="0" columnspan="2" columnspan="3"/></math>')).toBe(
      "math(mtd columnspan=2())",
    );
  });

  it("gives each cell its column's side: its own, else its row's, else its table's, the last for the rest", () => {
    const sides = (text: string) =>
      read(`<math>${text}</math>`)
        .match(/mtd[^()]*/g)
        ?.map((cell) => cell.split("columnalign=")[1] ?? "");
    const row = "<mtd/><mtd/><mtd/>";
    expect(
      sides(
        `<mtable columnalign="right  left"><mtr>${row}</mtr><mtr columnalign="center left right">${row}</mtr><mtr><mtd columnspan="2"/><mtd columnalign="center"/></mtr></mtable>`,
      ),
    ).toEqual(["right", "left", "left", "", "left", "right", "right", ""]);
    // A table in a cell has its own.
    expect(
      sides(
        `<mtable columnalign="left"><mtr><mtd><mtable><mtr><mtd/></mtr></mtable></mtd></mtr></mtable>`,
      ),
    ).toEqual(["left", ""]);
    for (const value of ["start", "left;color:red", "left, right", "LEFT", ""])
      expect(
        sides(`<mtable columnalign="${value}"><mtr><mtd columnalign="${value}"/></mtr></mtable>`),
      ).toEqual([""]);
    expect(read('<math><mrow columnalign="left"/></math>')).toBe("math(mrow())");
  });

  it("refuses the whole formula for what is not in the list, and for what is no XML", () => {
    for (const [text, why] of [
      ["<math><maction><mi>x</mi></maction></math>", "<maction> is not taken"],
      ["<math><mtext><img src='x' onerror='alert(1)'/></mtext></math>", "<img> is not taken"],
      ["<math><mglyph/></math>", "<mglyph> is not taken"],
      ["<math><style>*{}</style></math>", "<style> is not taken"],
      ["<math><a href='x'><mi>x</mi></a></math>", "<a> is not taken"],
      ["<math><MI>x</MI></math>", "<MI> is not taken"],
      ["<math><constructor/></math>", "<constructor> is not taken"],
      ["<svg/>", "<svg> is not taken"],
      ["<mi>x</mi>", "<math> is the one outermost element"],
      ["<math><math/></math>", "<math> is the one outermost element"],
      ["<math/><math/>", "more than one element"],
      ["<math><mi><mi>x</mi></mi></math>", "<mi> in <mi>"],
      ["<math>x</math>", "text outside of mi, mn, mo, ms, mtext"],
      ["<math/>x", "text outside of mi, mn, mo, ms, mtext"],
      ["<math><mi>x</math>", "</math> ends no element"],
      ["<math><mi>x</mi>", "<math> has no end"],
      ["<math><mi>&eacute;</mi></math>", "&eacute; is not a character"],
      ["<math><mi>&#0;</mi></math>", "&#0; is not a character"],
      ["<math><mi>&#xd800;</mi></math>", "&#xd800; is not a character"],
      ["<math><mi>a & b</mi></math>", "& b is not a character"],
      ["<math><mi x=1>x</mi></math>", "<mi> is no XML"],
      ["<math><![CDATA[x]]></math>", "no XML"],
      ["<!DOCTYPE math><math/>", "no XML"],
      ["<math><semantics/></math>", "<semantics> is empty"],
      ["", "no <math>"],
    ] as const)
      expect(read(text), text).toBe(`refused: ${why}`);
    const nested = (depth: number) =>
      `<math>${"<mrow>".repeat(depth - 1)}${"</mrow>".repeat(depth - 1)}</math>`;
    expect(read(nested(MAX_FORMULA_DEPTH))).toMatch(/^math\(mrow/);
    expect(read(nested(MAX_FORMULA_DEPTH + 1))).toBe("refused: nested too deep");
  });

  it("draws the formulas of one output up to a length together, those that are refused not counted", () => {
    const formula = (mathml: string) => ({
      kind: "application/mathml+xml" as const,
      data: { mathml, alt: "x" },
    });
    const long = `<math><mi>${"x".repeat(MAX_OUTPUT_FORMULAS_LENGTH / 2)}</mi></math>`;
    const short = "<math/>";
    const items = [
      formula(short),
      formula(`${long}x`),
      formula(long),
      formula(long),
      formula(short),
    ];
    const plan = planFormulas(items);
    expect(items.map((item) => typeof plan.get(item))).toEqual([
      "object",
      "string",
      "object",
      "string",
      "object",
    ]);
  });

  it("answers any text, and in a time that grows with its length alone", async () => {
    await fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom(
            "<math>",
            "</math>",
            "<mi>",
            "</mi>",
            "<",
            ">",
            "&",
            ";",
            "<!--",
            "-->",
            " a='",
            "'",
            "x",
            "<annotation>",
            "</annotation>",
          ),
        ),
        (parts) => {
          parseFormula(parts.join(""));
        },
      ),
    );
    for (const part of [
      "<!--",
      "<math ",
      "&",
      "&#",
      "<mi a='",
      "<?xml ",
      "<",
      " ",
      "<annotation>",
    ]) {
      const start = performance.now();
      parseFormula(`<math>${part.repeat(65_536 / part.length)}`);
      expect(performance.now() - start, part).toBeLessThan(1000);
    }
  });
});
