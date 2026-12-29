import { describe, expect, test } from "vitest";
import type { CompletionItem, ServerDiagnostic } from "../../protocol/public.ts";
import { QUERIES, type Query } from "../../protocol/queries.ts";
import { validate } from "../../protocol/schema.ts";
import { capabilitiesOf } from "./capabilities.ts";
import * as shape from "./shape.ts";

const at = (line: number, character: number) => ({ line, character });
const span = (start: number, end: number) => ({ start: at(0, start), end: at(0, end) });
const R = span(1, 2);
/** A workspace edit whose `changes`, an object with no prototype, compares with a literal. */
const edit = (raw: unknown) => {
  const read = shape.workspaceEdit(raw);
  return read && { ...read, changes: { ...read.changes } };
};
/** The items without the server's own objects, which resolving sends back. */
const completed = (raw: unknown) => {
  const { items, incomplete } = shape.completion(raw);
  return { items: items.map(({ raw: _, ...item }) => item), incomplete };
};
/** What is no range: each form leaves out the range, or the entry that needs one. */
const noRange = { start: at(0, 1), end: { line: 0, character: -1 } };

/**
 * A language server's answers, as a package's program could write them (docs/plan.md D85): what a
 * parser reads from each, and what it leaves out. One entry that does not fit never loses the list.
 */
const answers: Record<string, [what: string, read: unknown, expected: unknown][]> = {
  range: [
    [
      "only its own members",
      shape.range({ start: { ...at(1, 2), x: 1 }, end: at(3, 4), y: 2 }),
      { start: at(1, 2), end: at(3, 4) },
    ],
    ["a position below zero", shape.range(noRange), undefined],
    ["half a character", shape.range({ start: at(0, 0.5), end: at(0, 1) }), undefined],
    ["no end", shape.range({ start: at(0, 0) }), undefined],
    ["a list", shape.range([at(0, 0), at(0, 1)]), undefined],
    ["nothing", shape.range(null), undefined],
  ],
  markup: [
    ["a string", shape.markup("a"), { kind: "plaintext", value: "a" }],
    ["a string of Markdown", shape.markup("a", "markdown"), { kind: "markdown", value: "a" }],
    [
      "MarkupContent",
      shape.markup({ kind: "markdown", value: "a" }),
      { kind: "markdown", value: "a" },
    ],
    [
      "a kind nobody knows",
      shape.markup({ kind: "html", value: "a" }, "markdown"),
      { kind: "plaintext", value: "a" },
    ],
    [
      "a MarkedString, its language's characters filtered",
      shape.markup({ language: "c++`\n<b>#.-", value: "a" }),
      { kind: "markdown", value: "```c++b#.-\na\n```" },
    ],
    ["a language that is no string", shape.markup({ language: 1, value: "a" })?.kind, "plaintext"],
    ["a value that is no string", shape.markup({ kind: "markdown", value: 1 }), undefined],
    ["a list", shape.markup(["a"]), undefined],
  ],
  hover: [
    [
      "a list of every form, and its range",
      shape.hover({
        contents: ["a", "", { language: "ml", value: "b" }, 7, { kind: "plaintext", value: "c" }],
        range: R,
      }),
      {
        contents: [
          { kind: "markdown", value: "a" },
          { kind: "markdown", value: "```ml\nb\n```" },
          { kind: "plaintext", value: "c" },
        ],
        range: R,
      },
    ],
    [
      "one content, and a range that does not fit",
      shape.hover({ contents: { kind: "markdown", value: "a" }, range: noRange }),
      { contents: [{ kind: "markdown", value: "a" }] },
    ],
    ["nothing to say", shape.hover({ contents: [""] }), null],
    ["no contents", shape.hover({}), null],
    ["null", shape.hover(null), null],
  ],
  completion: [
    [
      "a list: every field that fits, each on its own",
      completed([
        {
          label: "map",
          kind: 3,
          detail: "d",
          documentation: "doc",
          filterText: "f",
          sortText: "s",
          insertText: "never, beside an edit",
          textEdit: { range: R, newText: "map " },
          additionalTextEdits: [
            { range: R, newText: "import" },
            { range: noRange, newText: "" },
          ],
        },
        {
          label: "all wrong but the label",
          kind: -1,
          detail: "",
          documentation: 1,
          filterText: "",
          sortText: 2,
          insertText: 3,
          textEdit: "no",
          additionalTextEdits: { range: R, newText: "" },
        },
        { label: 1 },
        "no",
      ]),
      {
        items: [
          {
            label: "map",
            kind: 3,
            detail: "d",
            documentation: { kind: "plaintext", value: "doc" },
            insertText: "map ",
            range: R,
            filterText: "f",
            sortText: "s",
            additionalTextEdits: [{ range: R, newText: "import" }],
          },
          { label: "all wrong but the label", insertText: "all wrong but the label" },
        ],
        incomplete: false,
      },
    ],
    [
      "a CompletionList: a snippet's text and places, an InsertReplaceEdit's replace range",
      completed({
        isIncomplete: true,
        items: [
          { label: "f", insertText: `f(\${1:x}, \${2|a,b|})$0 \\}`, insertTextFormat: 2 },
          { label: "g", textEdit: { insert: span(1, 1), replace: R, newText: "g" } },
          { label: "h", insertText: "$1", textEdit: { range: noRange, newText: 1 } },
        ],
      }),
      {
        items: [
          {
            label: "f",
            insertText: "f(x, a) }",
            stops: [
              { spans: [{ from: 2, to: 3, open: 0, close: 1 }] },
              { spans: [{ from: 5, to: 6, open: 2, close: 3 }], choices: ["a", "b"] },
              { spans: [{ from: 7, to: 7, open: 4, close: 5 }] },
            ],
            places: [
              { ranges: [{ from: 2, to: 3 }] },
              { ranges: [{ from: 5, to: 6 }], choices: ["a", "b"] },
              { ranges: [{ from: 7, to: 7 }] },
            ],
          },
          { label: "g", insertText: "g", range: R },
          { label: "h", insertText: "$1" },
        ],
        incomplete: true,
      },
    ],
    [
      "at most 10,000 entries",
      completed(Array.from({ length: 10_001 }, () => ({ label: "a" }))).items.length,
      10_000,
    ],
    [
      "what is neither",
      [completed(null), completed({ items: 1, isIncomplete: 1 })],
      Array(2).fill({ items: [], incomplete: false }),
    ],
  ],
  signatureHelp: [
    [
      "labels as text and as offsets; what does not fit is left out",
      shape.signatureHelp({
        signatures: [
          {
            label: "f x y",
            documentation: "doc",
            activeParameter: 1,
            parameters: [
              { label: "x", documentation: { kind: "markdown", value: "X" } },
              { label: [4, 5], documentation: 1 },
              { label: [4, -5] },
              { label: [4, 5, 6] },
              {},
              "y",
            ],
          },
          { label: "g", documentation: 1, activeParameter: -1, parameters: "no" },
          { parameters: [] },
        ],
        activeSignature: 1,
        activeParameter: 2,
      }),
      {
        signatures: [
          {
            label: "f x y",
            documentation: { kind: "plaintext", value: "doc" },
            parameters: [
              { label: "x", documentation: { kind: "markdown", value: "X" } },
              { label: [4, 5] },
            ],
            activeParameter: 1,
          },
          { label: "g", parameters: [] },
        ],
        activeSignature: 1,
        activeParameter: 2,
      },
    ],
    [
      "an active signature out of range is the last one",
      shape.signatureHelp({ signatures: [{ label: "f" }], activeSignature: 9 }),
      { signatures: [{ label: "f", parameters: [] }], activeSignature: 0, activeParameter: 0 },
    ],
    [
      "an active signature that does not fit is the first one",
      shape.signatureHelp({
        signatures: [{ label: "f" }, { label: "g" }],
        activeSignature: -1,
        activeParameter: "1",
      }),
      {
        signatures: [
          { label: "f", parameters: [] },
          { label: "g", parameters: [] },
        ],
        activeSignature: 0,
        activeParameter: 0,
      },
    ],
    ["no signature that fits", shape.signatureHelp({ signatures: [{}] }), null],
    ["null", shape.signatureHelp(null), null],
  ],
  locations: [
    ["one Location", shape.locations({ uri: "a", range: R }), [{ uri: "a", range: R }]],
    [
      "Locations and LocationLinks, the selection before the whole",
      shape.locations([
        { uri: "a", range: R },
        { targetUri: "b", targetRange: span(0, 9), targetSelectionRange: R },
        { targetUri: "c", targetRange: R },
        { uri: "d" },
        { range: R },
        null,
      ]),
      ["a", "b", "c"].map((uri) => ({ uri, range: R })),
    ],
    ["nothing", [shape.locations(null), shape.locations("a")], [[], []]],
  ],
  highlights: [
    [
      "each kind; one nobody knows is text",
      shape.highlights([
        { range: R },
        { range: R, kind: 1 },
        { range: R, kind: 2 },
        { range: R, kind: 3 },
        { range: R, kind: "write" },
        { range: noRange },
      ]),
      ["text", "text", "read", "write", "text"].map((kind) => ({ range: R, kind })),
    ],
    ["no list", shape.highlights({}), []],
  ],
  foldingRanges: [
    [
      "each field that fits; a range that ends before it starts is left out",
      shape.foldingRanges([
        { startLine: 1, endLine: 2, startCharacter: 3, endCharacter: 4, kind: "comment" },
        { startLine: 1, endLine: 1, startCharacter: -3, endCharacter: "4", kind: "" },
        { startLine: 2, endLine: 1 },
        { startLine: 1 },
      ]),
      [
        { startLine: 1, endLine: 2, startCharacter: 3, endCharacter: 4, kind: "comment" },
        { startLine: 1, endLine: 1 },
      ],
    ],
    ["no list", shape.foldingRanges(null), []],
  ],
  inlayHints: [
    [
      "a label as text, as parts joined, or none that fits",
      shape.inlayHints([
        { position: at(0, 1), label: ": int", kind: 1, paddingLeft: true, paddingRight: true },
        {
          position: at(0, 2),
          label: [{ value: "a" }, { value: 1 }, "b", { value: "c" }],
          kind: "1",
          paddingLeft: 1,
          paddingRight: false,
        },
        { position: at(0, 3), label: 1 },
        { position: at(0, -3), label: "a" },
      ]),
      [
        { position: at(0, 1), label: ": int", kind: 1, paddingLeft: true, paddingRight: true },
        { position: at(0, 2), label: "ac", parts: [{ value: "a" }, { value: "c" }] },
        { position: at(0, 3), label: "", parts: [] },
      ],
    ],
    ["no list", shape.inlayHints("a"), []],
  ],
  textEdits: [
    [
      "what does not fit is left out",
      shape.textEdits([
        { range: R, newText: "" },
        { range: R, newText: 1 },
        { range: noRange, newText: "a" },
      ]),
      [{ range: R, newText: "" }],
    ],
    ["no list", shape.textEdits(undefined), []],
  ],
  workspaceEdit: [
    [
      "both forms joined by document",
      edit({
        changes: { a: [{ range: R, newText: "1" }, {}], b: "no" },
        documentChanges: [{ textDocument: { uri: "a" }, edits: [{ range: R, newText: "2" }] }],
      }),
      {
        changes: {
          a: [
            { range: R, newText: "1" },
            { range: R, newText: "2" },
          ],
          b: [],
        },
        unsupported: false,
      },
    ],
    [
      "a file operation, or a change of no document, is unsupported",
      [{ kind: "create", uri: "a" }, { textDocument: { uri: 1 }, edits: [] }, 1].map((change) =>
        edit({ changes: "no", documentChanges: [change] }),
      ),
      Array(3).fill({ changes: {}, unsupported: true }),
    ],
    [
      "a document named __proto__ is a document",
      Object.keys(shape.workspaceEdit(JSON.parse('{"changes":{"__proto__":[]}}'))?.changes ?? {}),
      ["__proto__"],
    ],
    [
      "a hole among the documents, which a structured clone keeps, and an undefined one",
      [Array(1), [undefined]].map((documentChanges) => edit(structuredClone({ documentChanges }))),
      Array(2).fill({ changes: {}, unsupported: true }),
    ],
    ["no object", shape.workspaceEdit([]), undefined],
    [
      "a Map, which a structured clone keeps: only a plain object has members",
      edit(new Map()),
      undefined,
    ],
  ],
  prepareRename: [
    ["a range", shape.prepareRename(R), { range: R }],
    [
      "a range and a placeholder of at most 200 characters",
      shape.prepareRename({ range: R, placeholder: "a".repeat(201) }),
      { range: R, placeholder: "a".repeat(200) },
    ],
    [
      "a placeholder that does not fit",
      shape.prepareRename({ range: R, placeholder: 1 }),
      { range: R },
    ],
    ["the host's own choice", shape.prepareRename({ defaultBehavior: true }), {}],
    [
      "a refusal, or what is none of these",
      [null, undefined, "a", {}, { defaultBehavior: 1 }, { placeholder: "a" }].map(
        shape.prepareRename,
      ),
      Array(6).fill(null),
    ],
  ],
  codeActions: [
    [
      "an action with an edit, one to resolve, one with a command; a bare Command is left out",
      shape
        .codeActions([
          {
            title: "a",
            kind: "quickfix",
            isPreferred: true,
            edit: { changes: { u: [] } },
            data: 1,
          },
          { title: "b", kind: "", isPreferred: 1, edit: "no", data: 1 },
          { title: "c", command: { title: "c", command: "x" } },
          { title: "d", command: "x" },
          { title: "e", command: 1 },
          { kind: "quickfix" },
        ])
        .map(({ raw, edit: e, ...action }) => ({
          ...action,
          edits: e && Object.keys(e.changes),
          data: raw["data"],
        })),
      [
        {
          title: "a",
          kind: "quickfix",
          isPreferred: true,
          edits: ["u"],
          hasCommand: false,
          needsResolve: false,
          data: 1,
        },
        { title: "b", edits: undefined, hasCommand: false, needsResolve: true, data: 1 },
        { title: "c", edits: undefined, hasCommand: true, needsResolve: false, data: undefined },
        { title: "e", edits: undefined, hasCommand: false, needsResolve: false, data: undefined },
      ],
    ],
    ["no list", shape.codeActions(null), []],
  ],
  semanticTokens: [
    [
      "deltas summed; a type outside the legend and an empty token are left out",
      shape.semanticTokens(
        { data: [0, 2, 3, 0, 0, 0, 4, 1, 1, 9, 2, 1, 1, 7, 0, 0, 1, 0, 1, 0, 0, 1] },
        ["keyword", "type"],
      ),
      [
        { line: 0, character: 2, length: 3, type: "keyword" },
        { line: 0, character: 6, length: 1, type: "type" },
      ],
    ],
    [
      "it ends at the first token that does not fit",
      shape.semanticTokens({ data: [0, 0, 1, 0, "any", 0, -1, 1, 0, 0, 0, 1, 1, 0, 0] }, ["a"]),
      [{ line: 0, character: 0, length: 1, type: "a" }],
    ],
    [
      "an undefined number is one that does not fit, and the numbers after it keep their place",
      shape.semanticTokens({ data: [0, 0, 1, 0, 0, undefined, 0, 5, 1, 1, 0] }, ["a", "b"]),
      [{ line: 0, character: 0, length: 1, type: "a" }],
    ],
    [
      "modifiers of any kind",
      shape.semanticTokens({ data: [0, 0, 1, 0, undefined, 3, 4, 2, 1, "no"] }, ["a", "b"]),
      [
        { line: 0, character: 0, length: 1, type: "a" },
        { line: 3, character: 4, length: 2, type: "b" },
      ],
    ],
    [
      "at most 10,000 numbers",
      shape.semanticTokens({ data: Array(10_005).fill(1) }, ["a", "b"]).length,
      2000,
    ],
    ["no data", [shape.semanticTokens(null, []), shape.semanticTokens({}, [])], [[], []]],
  ],
  diagnostics: [
    [
      "each field that fits, a source of at most 100 characters",
      shape.diagnostics([
        { range: R, message: "m", severity: 4, code: "E1", source: "s".repeat(101) },
        { range: R, message: "", severity: 5, code: 1.5, source: "" },
        { range: R, message: "n", severity: 0, code: 2, source: 1 },
        { range: noRange, message: "m" },
        { range: R },
      ]),
      [
        { range: R, message: "m", severity: 4, code: "E1", source: "s".repeat(100) },
        { range: R, message: "" },
        { range: R, message: "n", code: 2 },
      ],
    ],
    [
      "the page that describes a code, if it is an http(s) URL; else the diagnostic without it",
      shape.diagnostics([
        {
          range: R,
          message: "a",
          code: "E1",
          codeDescription: { href: "https://doc.test/E1", x: 1 },
        },
        { range: R, message: "b", codeDescription: { href: "javascript:alert(1)" } },
        { range: R, message: "c", codeDescription: { href: "https://" } },
        { range: R, message: "d", codeDescription: { href: "/E1" } },
        { range: R, message: "e", codeDescription: "https://doc.test/E1" },
      ]),
      [
        { range: R, message: "a", code: "E1", codeDescription: { href: "https://doc.test/E1" } },
        ...["b", "c", "d", "e"].map((message) => ({ range: R, message })),
      ],
    ],
    [
      "the first 8 other places that fit; else the diagnostic without them",
      shape.diagnostics([
        {
          range: R,
          message: "a",
          relatedInformation: Array(9).fill({
            location: { uri: "u", range: R, x: 1 },
            message: "m",
          }),
        },
        {
          range: R,
          message: "b",
          relatedInformation: [{ location: { range: R }, message: "m" }, { message: "m" }],
        },
        { range: R, message: "c", relatedInformation: "here" },
      ]),
      [
        {
          range: R,
          message: "a",
          relatedInformation: Array(8).fill({ location: { uri: "u", range: R }, message: "m" }),
        },
        ...["b", "c"].map((message) => ({ range: R, message })),
      ],
    ],
    [
      "the tags, whatever numbers they are; else the diagnostic without them",
      shape.diagnostics([
        { range: R, message: "a", tags: [1, 2, 9] },
        { range: R, message: "b", tags: ["1"] },
      ]),
      [
        { range: R, message: "a", tags: [1, 2, 9] },
        { range: R, message: "b" },
      ],
    ],
    ["no list", shape.diagnostics({}), []],
  ],
};

describe.each(Object.entries(answers))("%s", (_, rows) => {
  test.each(rows)("%s", (_what, read, expected) => {
    expect(read).toStrictEqual(expected);
  });
});

describe("the protocol's types", () => {
  /** The members of `value` that `read` asks for. */
  const asked = (value: object, read: (value: unknown) => unknown) => {
    const members = new Set<PropertyKey>();
    const get = (o: object, key: PropertyKey) => {
      members.add(key);
      return Reflect.get(o, key) as unknown;
    };
    read(new Proxy(value, { get }));
    return members;
  };

  test("have every member read here, of a completion item and of a diagnostic", () => {
    const item: Required<CompletionItem> = {
      label: "map",
      kind: 3,
      detail: "f",
      documentation: { kind: "markdown", value: "*m*" },
      filterText: "map",
      sortText: "0",
      insertText: "map($1)",
      insertTextFormat: 2,
      insertTextMode: 1,
      textEdit: { newText: "map($1)", insert: R, replace: R },
      additionalTextEdits: [{ range: R, newText: "x" }],
      data: { any: "thing" },
    };
    // `data` goes back to the server unread.
    expect(new Set([...asked(item, (one) => shape.completion([one])), "data"])).toEqual(
      new Set(Object.keys(item)),
    );
    expect(validate(QUERIES.completion.answer, [item])).toMatchObject({ ok: true });
    const diagnostic: Required<ServerDiagnostic> = {
      range: R,
      severity: 2,
      code: "E1",
      codeDescription: { href: "https://doc.test/E1" },
      source: "toy",
      tags: [1],
      message: "no",
      relatedInformation: [{ location: { uri: "toy:/a", range: R }, message: "here" }],
    };
    expect(asked(diagnostic, (one) => shape.diagnostics([one]))).toEqual(
      new Set(Object.keys(diagnostic)),
    );
  });

  test("offer by a handler alone what is read as its capability", () => {
    const offers = Object.values<Query>(QUERIES).map((query) => query.offers);
    expect(Object.values(capabilitiesOf(Object.assign({}, ...offers)))).not.toContain(false);
  });
});
