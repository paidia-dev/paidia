// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { composeDocument, documentHash, prefixLayout, withPrefix } from "./prefix.ts";

describe("a playground's prefix", () => {
  it("puts the setup, then the prelude, before the code, each on its own lines", () => {
    expect(withPrefix({ setup: "s1\ns2", prelude: "p" }, "code")).toBe("s1\ns2\np\ncode");
    expect(prefixLayout({ setup: "s1\ns2", prelude: "p" })).toEqual({
      text: "s1\ns2\np\n",
      usesEnd: 0,
      readsEnd: 0,
      setupEnd: 6,
      end: 8,
      usesLines: 0,
      readsLines: 0,
      setupLines: 2,
      preludeLines: 1,
    });
  });

  it("puts the cells read after the used ones and before the setup, in the hidden part (D201)", () => {
    const layout = prefixLayout({ uses: ["u"], reads: ["r1", "r2\nr3"], setup: "s", prelude: "p" });
    expect(layout.text).toBe("u\nr1\nr2\nr3\ns\np\n");
    expect(layout).toMatchObject({
      usesEnd: 2,
      readsEnd: 11,
      setupEnd: 13,
      end: 15,
      usesLines: 1,
      readsLines: 3,
    });
  });

  it("leaves out an empty part, and is nothing without one", () => {
    expect(withPrefix({ prelude: "p" }, "c")).toBe("p\nc");
    expect(withPrefix({ setup: "", prelude: "" }, "c")).toBe("c");
    expect(withPrefix(undefined, "c")).toBe("c");
    expect(prefixLayout().end).toBe(0);
  });
});

describe("composeDocument (D67)", () => {
  it("is the code alone without hidden parts", () => {
    expect(composeDocument({ code: "c" })).toEqual({ text: "c", firstLine: 0, codeStart: 0 });
  });

  it("puts the parts first, and says where the code starts", () => {
    expect(composeDocument({ setup: "s1\ns2", prelude: "p", code: "code" })).toEqual({
      text: "s1\ns2\np\ncode",
      firstLine: 3,
      codeStart: 8,
    });
  });

  it("closes each non-empty hidden part with the terminator, on a line of its own", () => {
    const manifest = { document: { terminator: ";;" } };
    expect(
      composeDocument({ setup: "let a = 1", prelude: "let b = 2\n", code: "b" }, manifest),
    ).toEqual({ text: "let a = 1\n;;\nlet b = 2\n;;\nb", firstLine: 4, codeStart: 26 });
    expect(composeDocument({ prelude: "let b = 2", code: "b" }, manifest).text).toBe(
      "let b = 2\n;;\nb",
    );
    // No hidden part, no terminator: the document is the reader's code.
    expect(composeDocument({ setup: "", code: "b" }, manifest)).toEqual({
      text: "b",
      firstLine: 0,
      codeStart: 0,
    });
  });

  it("counts the terminator in the layout's lines", () => {
    expect(prefixLayout({ setup: "s", prelude: "p1\np2", terminator: ";;" })).toMatchObject({
      text: "s\n;;\np1\np2\n;;\n",
      setupEnd: 5,
      setupLines: 2,
      preludeLines: 3,
    });
  });
});

describe("documentHash", () => {
  it("is stable and tells texts apart, hidden parts included", () => {
    expect(documentHash("a")).toBe(documentHash("a"));
    expect(documentHash("a")).not.toBe(documentHash("b"));
    expect(documentHash(composeDocument({ prelude: "x", code: "c" }).text)).not.toBe(
      documentHash(composeDocument({ prelude: "y", code: "c" }).text),
    );
    expect(documentHash("")).toMatch(/^[0-9a-f]{14}$/);
  });
});
