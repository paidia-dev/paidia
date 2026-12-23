// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { composeChain, dependencyOrder } from "./chain.ts";
import { composeDocument, prefixLayout } from "./prefix.ts";

describe("composeChain (D92)", () => {
  it("is composeDocument for a cell with no dependency", () => {
    const parts = { setup: "s", prelude: "p", code: "c" };
    expect(composeChain([parts])).toMatchObject(composeDocument(parts));
    expect(composeChain([parts])).toMatchObject({ usesEnd: 0, usesLines: 0 });
  });

  it("puts each dependency's whole document before the cell's own", () => {
    const doc = composeChain([
      { setup: "s1", code: "a" },
      { prelude: "p2", code: "b" },
      { setup: "s3", code: "c" },
    ]);
    expect(doc.text).toBe("s1\na\np2\nb\ns3\nc");
    expect(doc.firstLine).toBe(5);
    expect(doc.text.slice(doc.codeStart)).toBe("c");
    expect(doc.text.slice(0, doc.usesEnd)).toBe("s1\na\np2\nb\n");
    expect(doc.usesLines).toBe(4);
  });

  it("closes each dependency with the terminator, and the cell's own hidden parts too", () => {
    const manifest = { document: { terminator: ";;" } };
    const doc = composeChain(
      [
        { prelude: "let a = 1", code: "let b = a" },
        { setup: "open M", code: "b + 1" },
      ],
      manifest,
    );
    expect(doc.text).toBe("let a = 1\n;;\nlet b = a\n;;\nopen M\n;;\nb + 1");
    expect(doc.firstLine).toBe(6);
    expect(doc.text.slice(doc.codeStart)).toBe("b + 1");
  });

  it("puts a cell's after text after its own code, never after a later cell's (D152)", () => {
    const manifest = { document: { terminator: ";;" } };
    const doc = composeChain(
      [
        { code: "let a = 1", after: "assert (a = 1)\n" },
        { prelude: "p", code: "a + 1", after: "check ()" },
      ],
      manifest,
    );
    expect(doc.text).toBe("let a = 1\n;;\nassert (a = 1)\n;;\np\n;;\na + 1\n;;\ncheck ()\n");
    expect(doc.text.slice(doc.codeStart, doc.codeEnd)).toBe("a + 1");
    expect(doc.text.slice(0, doc.usesEnd)).toBe("let a = 1\n;;\nassert (a = 1)\n;;\n");
    expect(doc.usesLines).toBe(4);
    // Without one, the code ends the document.
    const plain = composeChain([{ code: "x" }]);
    expect(plain.codeEnd).toBe(plain.text.length);
    expect(composeChain([{ code: "x", after: "y" }]).text).toBe("x\ny\n");
  });

  it("puts a cell that is only read after the dependencies, counted in the lines before the code (D201)", () => {
    const doc = composeChain([
      { code: "r", reading: true },
      { code: "u" },
      { setup: "s", code: "c" },
    ]);
    expect(doc.text).toBe("u\nr\ns\nc");
    expect(doc).toMatchObject({ usesEnd: 2, usesLines: 2, firstLine: 3, codeStart: 6 });
  });

  it("leaves out a dependency with no text", () => {
    expect(
      composeChain([{ code: "" }, { code: "c" }], { document: { terminator: ";;" } }).text,
    ).toBe("c");
  });

  it("agrees with the prefix layout the editor draws", () => {
    const manifest = { document: { terminator: ";;" } };
    const doc = composeChain([{ code: "x" }, { setup: "s", code: "y" }], manifest);
    const layout = prefixLayout({ uses: ["x"], setup: "s", terminator: ";;" });
    expect(doc.text.slice(0, layout.end)).toBe(layout.text);
    expect(doc.codeStart).toBe(layout.end);
    expect(layout.usesEnd).toBe(doc.usesEnd);
    expect(layout.usesLines + layout.setupLines).toBe(doc.firstLine);
  });
});

describe("dependencyOrder (D92)", () => {
  type Cell = { id: string; deps: (Cell | string)[]; lang?: string };
  const cell = (id: string, deps: (Cell | string)[] = [], lang = "x"): Cell => ({ id, deps, lang });
  const order = (root: Cell) =>
    dependencyOrder(root, (c) => c.deps, { languageOf: (c) => c.lang, name: (c) => c.id });

  it("orders dependencies first, each once, in the order they are listed", () => {
    const a = cell("a");
    const b = cell("b", [a]);
    const c = cell("c", [a, b]);
    const d = cell("d", [c, b, a]);
    expect(order(d)).toEqual({ order: [a, b, c, d] });
  });

  it("fails on a cycle, naming it", () => {
    const a = cell("a");
    const b = cell("b", [a]);
    a.deps.push(b);
    const result = order(b);
    expect(result).toMatchObject({ failure: { code: "dependency-cycle", names: ["b", "a", "b"] } });
    const self = cell("s");
    self.deps.push(self);
    expect(order(self)).toMatchObject({ failure: { code: "dependency-cycle" } });
  });

  it("fails on a dependency of another language, but not when one is unknown", () => {
    expect(order(cell("a", [cell("b", [], "y")]))).toMatchObject({
      failure: { code: "dependency-language", names: ["b", "a"] },
    });
    const unknown = { id: "u", deps: [] };
    expect(order(cell("a", [unknown]))).toMatchObject({ order: [unknown, expect.anything()] });
  });

  it("fails on a name that is no cell", () => {
    expect(order(cell("a", ["nope"]))).toMatchObject({
      failure: { code: "dependency-missing", names: ["a", "nope"] },
    });
  });
});
