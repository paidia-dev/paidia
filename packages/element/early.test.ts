/**
 * What the element reads of its children before its chunk is there, over a DOM of plain objects;
 * what the browser's own parser makes of them is in `tests/exercise.spec.ts`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { codeAs, codeOf, hintsOf, templateText } from "./early.ts";

class FakeElement {
  readonly localName: string = "x";
  hasAttribute(_name: string): boolean {
    return false;
  }
}
/** `role`: the word after `data-`. A framework's template holds its text as a child, not in `content`. */
class FakeTemplate extends FakeElement {
  override readonly localName = "template";
  readonly role: string;
  readonly content: { textContent: string };
  readonly textContent: string;
  constructor(role: string, text: string, framework = false) {
    super();
    this.role = role;
    this.content = { textContent: framework ? "" : text };
    this.textContent = framework ? text : "";
  }
}

beforeAll(() => {
  vi.stubGlobal("Element", FakeElement);
  vi.stubGlobal("Comment", class {});
  vi.stubGlobal("HTMLPreElement", class {});
  vi.stubGlobal("HTMLTemplateElement", FakeTemplate);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const hostOf = (...childNodes: (FakeTemplate | { textContent: string })[]): Element => {
  const all = (selector: string) => {
    const role = /^:scope > template\[data-([a-z]+)\]$/.exec(selector)?.[1];
    return childNodes.filter((node) => node instanceof FakeTemplate && node.role === role);
  };
  const host = {
    childNodes,
    querySelectorAll: all,
    querySelector: (selector: string) => all(selector)[0] ?? null,
    previousElementSibling: null,
    hasAttribute: () => false,
  };
  return host as unknown as Element;
};

describe("an exercise's templates (D172)", () => {
  it("are read as `tests` is, dedented; every hint, in order, and an empty one is none", () => {
    const text = "\n    one\n      two\n  ";
    const host = hostOf(
      new FakeTemplate("hint", text),
      new FakeTemplate("tests", text),
      new FakeTemplate("hint", ""),
      new FakeTemplate("solution", text),
      new FakeTemplate("hint", "last", true),
    );
    expect(templateText(host, "tests")).toBe("one\n  two");
    expect(templateText(host, "solution")).toBe("one\n  two");
    expect(hintsOf(host)).toEqual(["one\n  two", "last"]);
    const none = hostOf(new FakeTemplate("hint", ""), new FakeTemplate("solution", ""));
    expect([hintsOf(none), templateText(none, "solution")]).toEqual([undefined, undefined]);
    expect(hintsOf(hostOf())).toBeUndefined();
  });

  it("are no part of the code, which may be the element's own text", () => {
    const host = hostOf(
      { textContent: "\ncode\n" },
      new FakeTemplate("hint", "a hint", true),
      new FakeTemplate("solution", "answer", true),
    );
    expect(codeOf(host)).toBe("code");
    expect(codeAs(host, "\n  a\n    b\n\n")).toBe("a\n  b");
  });
});
