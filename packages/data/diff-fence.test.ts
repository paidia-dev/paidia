// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, test } from "vitest";
import { splitDiff } from "./diff-fence.ts";

describe("splitDiff", () => {
  test("the after text, the inserted lines marked, the deleted ones set apart", () => {
    const found = splitDiff(" a\n-b\n+c\n+d\n e\n-f");
    expect(found.code).toBe("a\nc\nd\ne");
    expect(found.markers).toEqual([{ lines: [2, 3], type: "ins" }]);
    expect(found.removed).toEqual([
      { before: 2, text: "b" },
      { before: 5, text: "f" },
    ]);
  });

  test("a line with no sign is kept whole, and an empty text is one empty line", () => {
    expect(splitDiff("x\n\n+y").code).toBe("x\n\ny");
    expect(splitDiff("")).toEqual({ code: "", markers: [], removed: [] });
  });

  test("two runs of inserted lines are two markers", () => {
    expect(splitDiff("+a\n b\n+c").markers).toEqual([
      { lines: [1, 1], type: "ins" },
      { lines: [3, 3], type: "ins" },
    ]);
  });
});
