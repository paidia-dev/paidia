// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { svgTitle } from "./svg-title.ts";

describe("svgTitle", () => {
  it("reads the title that is the root's child, as text", () => {
    const head =
      '<?xml version="1.0"?>\n<!DOCTYPE svg [<!ENTITY x "<title>no</title>">]><!-- <title>no</title> -->';
    expect(
      svgTitle(
        `${head}<svg xmlns="x" data-a="a > b"><desc>d</desc><rect/><title lang='en'>A &lt;b&gt;\n  &amp; <![CDATA[<c>]]> &#x3bb;&#33;</title><title>second</title></svg>`,
      ),
    ).toBe("A <b> & <c> λ!");
    expect(svgTitle('<s:svg xmlns:s="x"><s:title>prefixed</s:title></s:svg>')).toBe("prefixed");
  });

  it("takes no other title: a part's, one outside the root, one of another vocabulary", () => {
    for (const svg of [
      "<svg><g><title>a part</title></g></svg>",
      "<svg><title/><text>drawn</text></svg>",
      "<svg></svg><title>after</title>",
      "<html><title>a page</title></html>",
      '<svg xmlns:dc="x"><dc:title>metadata</dc:title></svg>',
      "<svg><rect <title>broken</title>",
      "no SVG",
      "",
    ])
      expect(svgTitle(svg), svg).toBe("");
  });

  it("bounds foreign text: one line, no right-to-left override, 300 characters, from the SVG's start", () => {
    expect(svgTitle("<svg><title>a\u202eb &#x202e;c &nope; &#0; &#99999999;</title></svg>")).toBe(
      "ab c &nope; &#0; &#99999999;",
    );
    expect(svgTitle(`<svg><title>${"x".repeat(1000)}</title></svg>`)).toHaveLength(300);
    // Cut before a character that would lose its half.
    expect(svgTitle(`<svg><title>${"x".repeat(299)}😀</title></svg>`)).toBe("x".repeat(299));
    expect(svgTitle(`<svg>${" ".repeat(70_000)}<title>far</title></svg>`)).toBe("");
    // Read once from the start, whatever it holds: the best of three, as the machine may be busy.
    const pieces = [
      "<",
      "<!--",
      "<a ",
      "<a b='",
      "&",
      "<!",
      "<![CDATA[",
      "<!-- >",
      "<![CDATA[]>",
      "<?>",
    ];
    const times = [1, 2, 3].map(() => {
      const began = performance.now();
      for (const piece of pieces) svgTitle(`<svg>${piece.repeat(65_536 / piece.length)}`);
      for (const open of ["<", "</", "<!", "<a "]) svgTitle(`<svg>${open}${"a".repeat(65_536)}`);
      return performance.now() - began;
    });
    expect(Math.min(...times)).toBeLessThan(100);
  });
});
