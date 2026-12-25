// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { tableCsv } from "./csv.ts";

describe("tableCsv (D194)", () => {
  const line = (...cells: (string | number | boolean | null)[]) =>
    tableCsv({ columns: ["c"], rows: [cells] }).slice("c\r\n".length);

  it("is RFC 4180: the columns first, a cell quoted where it must be, each line ended", () => {
    expect(
      tableCsv({
        columns: ["a", 'b "c"'],
        rows: [
          [1, "x, y"],
          [null, true],
          ["two\nlines", " z"],
        ],
      }),
    ).toBe('a,"b ""c"""\r\n1,"x, y"\r\n,true\r\n"two\nlines"," z"\r\n');
  });

  it("writes an empty text in quotes, and a cell without a value as nothing (D236)", () => {
    expect(line(null, "", "NULL")).toBe(',"",NULL\r\n');
  });

  it("puts an apostrophe before what a spreadsheet would run, and none before a number", () => {
    expect(line("=1+1", "+A1", "-A1", "@SUM(A1)", "\uff1d1")).toBe(
      "'=1+1,'+A1,'-A1,'@SUM(A1),'\uff1d1\r\n",
    );
    // Where a spreadsheet cuts at semicolons or tabs, a cell begins inside this one.
    expect(line('a;=HYPERLINK("x")', "b\t=1", "c\n=1")).toBe(
      `"a;'=HYPERLINK(""x"")","b\t'=1","c\n'=1"\r\n`,
    );
    expect(line(-1.5, "-1.5", "+3", "-1e-7", "a-b", "- 1")).toBe("-1.5,-1.5,+3,-1e-7,a-b,'- 1\r\n");
    expect(tableCsv({ columns: ["=a"], rows: [] })).toBe("'=a\r\n");
  });
});
