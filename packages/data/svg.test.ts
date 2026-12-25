// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { themeSvg } from "./svg.ts";

const tokens: Record<string, string> = { fg: "#e6edf3", accent: "rgb(68, 147, 248)" };
const token = (name: string) => tokens[name];

describe("themeSvg", () => {
  it("puts the page's tokens and text colour in place", () => {
    expect(
      themeSvg(
        '<svg><rect fill="var(--pg-fg)" stroke="var( --pg-accent , #000 )"/><text fill="currentColor">a</text></svg>',
        token,
        "rgb(1, 2, 3)",
      ),
    ).toBe(
      '<svg><rect fill="#e6edf3" stroke="rgb(68, 147, 248)"/><text fill="rgb(1, 2, 3)">a</text></svg>',
    );
  });

  it("keeps the SVG's fallback, or the token as written, when the page has none", () => {
    expect(themeSvg('<p fill="var(--pg-missing, rgb(1, 2, 3))"/>', token, undefined)).toBe(
      '<p fill="rgb(1, 2, 3)"/>',
    );
    expect(themeSvg('<p fill="var(--pg-missing)"/>', token, undefined)).toBe(
      '<p fill="var(--pg-missing)"/>',
    );
    // Not ours: left alone.
    expect(themeSvg('<p fill="var(--site-fg)"/>', token, undefined)).toBe(
      '<p fill="var(--site-fg)"/>',
    );
  });

  it("takes time in proportion to the length, also for a token that never closes", () => {
    const svg = `<p fill="var(--pg-a,${" ".repeat(200_000)}"/>`;
    const start = performance.now();
    expect(themeSvg(svg, token, undefined)).toBe(svg);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("escapes a value that could end an attribute or start markup", () => {
    expect(
      themeSvg('<p fill="var(--pg-x)"/>', () => '"/><script>alert(1)</script>', undefined),
    ).toBe('<p fill="&quot;/&gt;&lt;script&gt;alert(1)&lt;/script&gt;"/>');
  });
});
