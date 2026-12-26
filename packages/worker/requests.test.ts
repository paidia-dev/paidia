// SPDX-License-Identifier: MIT OR Apache-2.0
/** A language server's handlers: typed, checked, and announced by the table of methods (docs/plan.md D215). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { member } from "../protocol/freeze.ts";
import { deferred, METHOD, type Method } from "../protocol/methods.ts";
import { QUERIES, type Query } from "../protocol/queries.ts";
import { formatIssues, validate } from "../protocol/schema.ts";
import { type Diagnostic, type Requests, type Server, serve } from "./index.ts";

const uri = "playground:///a.toy";
const position = { line: 0, character: 1 };
const range = { start: { line: 0, character: 0 }, end: position };
const at = { textDocument: { uri }, position };

/** The answers of a server with one open document, to `initialize` and then to `asks`. */
async function answers(server: Omit<Server, "name">, ...asks: [method: string, params: unknown][]) {
  const out: { id?: number; result?: unknown; error?: { code: number; message: string } }[] = [];
  let receive: (text: string) => void = () => {};
  serve(
    { name: "toy", ...server },
    { post: (m) => void out.push(JSON.parse(m)), listen: (h) => (receive = h) },
  );
  const send = (message: object) => receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
  send({ id: 0, method: "initialize", params: {} });
  const textDocument = { uri, languageId: "toy", version: 1, text: "ab" };
  send({ method: "textDocument/didOpen", params: { textDocument } });
  for (const [i, [method, params]] of asks.entries()) send({ id: i + 1, method, params });
  await vi.waitFor(() =>
    expect(out.filter((m) => m.id !== undefined)).toHaveLength(asks.length + 1),
  );
  const [first, ...rest] = out
    .filter((m) => m.id !== undefined)
    .sort((a, b) => Number(a.id) - Number(b.id))
    .map(({ error, result }) => error ?? result);
  return { capabilities: member(first, "capabilities"), answers: rest };
}

describe("a language server's handlers", () => {
  afterEach(() => void vi.restoreAllMocks());

  it("have a row for each question whose answer the table of methods defers", () => {
    const rows = Object.entries<Method>(METHOD).filter(([, row]) => row.result === deferred);
    expect(Object.keys(QUERIES).sort()).toEqual(rows.map(([key]) => key).sort());
  });

  it("turn their capabilities on by themselves; `capabilities` adds what they cannot say, and wins", async () => {
    const legend = { tokenTypes: ["keyword"], tokenModifiers: [] };
    const all = Object.fromEntries(
      Object.keys(QUERIES).map((key) => [METHOD[key as keyof typeof QUERIES].name, () => null]),
    ) as unknown as Requests;
    const { capabilities } = await answers({
      requests: all,
      capabilities: {
        completionProvider: { triggerCharacters: ["."] },
        renameProvider: true,
        semanticTokensProvider: { legend },
        hoverProvider: false,
        workspace: { textDocumentContent: { schemes: ["toy"] } },
      },
    });
    expect(capabilities).toMatchObject({
      textDocumentSync: 1,
      hoverProvider: false,
      definitionProvider: true,
      completionProvider: { resolveProvider: true, triggerCharacters: ["."] },
      codeActionProvider: { resolveProvider: true },
      renameProvider: { prepareProvider: true },
      semanticTokensProvider: { full: true, legend },
      workspace: { textDocumentContent: { schemes: ["toy"] } },
    });
    // One alone, and none.
    const one = await answers({ requests: { "textDocument/definition": () => null } });
    expect(one.capabilities).toMatchObject({ definitionProvider: true });
    expect(one.capabilities).not.toHaveProperty("hoverProvider");
  });

  it("are refused where they cannot work", () => {
    const refused = (server: object) => () => serve({ name: "toy", ...server } as Server, noEnd);
    const noEnd = { post: () => {}, listen: () => {} };
    expect(refused({ requests: { "textDocument/defintion": () => null } })).toThrow(
      new TypeError("serve: requests: the page never asks for textDocument/defintion"),
    );
    expect(refused({ hover: () => null, requests: { "textDocument/hover": () => null } })).toThrow(
      TypeError,
    );
    expect(refused({ requests: { "textDocument/semanticTokens/full": () => null } })).toThrow(
      "needs capabilities.semanticTokensProvider.legend",
    );
    // The page asks these only after another question, which nobody would answer.
    for (const [method, first] of [
      ["completionItem/resolve", "textDocument/completion"],
      ["codeAction/resolve", "textDocument/codeAction"],
      ["textDocument/prepareRename", "textDocument/rename"],
    ] as const) {
      const error = new TypeError(`serve: ${method} needs a handler of ${first}`);
      expect(refused({ requests: { [method]: () => null } })).toThrow(error);
      expect(refused({ requests: { [method]: () => null, [first]: () => null } })).not.toThrow();
    }
    expect(
      refused({ completion: () => [], requests: { "completionItem/resolve": () => null } }),
    ).not.toThrow();
  });

  it("get parameters that fit, and answer only what fits: an error goes to the console too, one of an answer names the place", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: unknown[] = [];
    const wrong = { bogus: true } as never;
    // As a compiler's runtime throws: no `Error`.
    const broke = { name: "ExitStatus", message: "the index is gone" };
    const { answers: got } = await answers(
      {
        hover: () => ({ contents: "a", range: null }) as never,
        completion: ({ text }, { line }) =>
          // Half of a long list is wrong.
          line === 0
            ? [{ label: "a" }, { label: "b", detail: null } as never]
            : Array.from(text.repeat(500), (label, i) => (i % 2 ? { label } : wrong)),
        requests: {
          "textDocument/definition": (params, _, document) => {
            seen.push(params, document.text);
            return params.position.line === 0 ? undefined : wrong;
          },
          "textDocument/rename": () => {
            throw broke;
          },
          // The server's own object comes back whole.
          "completionItem/resolve": (item) => ({ ...item, detail: String(item.data) }),
        },
      },
      ["textDocument/definition", { nonsense: 1 }],
      ["textDocument/definition", { ...at, textDocument: { uri: "playground:///other" } }],
      ["textDocument/definition", at],
      ["textDocument/definition", { ...at, position: { line: 1, character: 0 } }],
      ["textDocument/hover", at],
      ["textDocument/completion", at],
      ["textDocument/completion", { ...at, position: { line: 1, character: 0 } }],
      ["completionItem/resolve", { label: "a", data: 7 }],
      ["textDocument/references", at],
      ["textDocument/rename", { ...at, newName: "b" }],
    );
    const unfit = (method: string, faults: string) =>
      `${method}: the answer does not fit the protocol: ${faults}`;
    const refused = [
      unfit("textDocument/definition", "uri: missing\nrange: missing"),
      unfit("textDocument/hover", "range: expected an object, got null"),
      unfit("textDocument/completion", "[1].detail: expected a string, got null"),
      unfit(
        "textDocument/completion",
        "[0].label: missing\n[2].label: missing\n[4].label: missing\nand at least 97 more",
      ),
    ];
    expect(got).toMatchObject([
      { code: -32602, message: expect.stringContaining("textDocument/definition: textDocument") },
      { code: -32602, message: "no open document playground:///other" },
      {},
      ...refused.map((message) => ({ code: -32603, message })),
      { label: "a", data: 7, detail: "7" },
      { code: -32601 },
      { code: -32603, message: broke.message },
    ]);
    // Once each, since the page shows no error of a question.
    const thrown = said.mock.calls.filter((args) => args.length > 1);
    expect(thrown).toEqual([["toy: textDocument/rename failed:", broke]]);
    const others = said.mock.calls.filter((args) => args.length === 1);
    expect(others.flat().sort()).toEqual(refused.map((message) => `toy: ${message}`).sort());
    expect(got[2]).toBeNull();
    expect(seen).toEqual([at, "ab", { ...at, position: { line: 1, character: 0 } }, "ab"]);
  });

  it("say nothing of an answer that nobody waits for any more", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const out: { id?: number; error?: { code: number } }[] = [];
    let receive: (text: string) => void = () => {};
    let answer: (wrong: never) => void = () => {};
    const hover = () =>
      new Promise<never>((resolve) => {
        answer = resolve;
      });
    serve(
      { name: "toy", hover },
      { post: (m) => void out.push(JSON.parse(m)), listen: (h) => (receive = h) },
    );
    const send = (message: object) => receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
    send({ id: 0, method: "initialize", params: {} });
    const textDocument = { uri, languageId: "toy", version: 1, text: "ab" };
    send({ method: "textDocument/didOpen", params: { textDocument } });
    send({ id: 1, method: "textDocument/hover", params: at });
    send({ method: "$/cancelRequest", params: { id: 1 } });
    answer({ bogus: true } as never);
    await vi.waitFor(() => expect(out.at(-1)).toMatchObject({ id: 1, error: { code: -32800 } }));
    expect(said).not.toHaveBeenCalled();
  });

  it("are typed by the same table", () => {
    const right: Requests = {
      "textDocument/definition": async (params, _signal, document) => ({
        uri: document.uri,
        range: { start: params.position, end: params.position },
      }),
      "textDocument/prepareRename": () => range,
    };
    // @ts-expect-error a wrong answer
    const wrong: Requests = { "textDocument/references": () => ({ bogus: true }) };
    // @ts-expect-error the page asks for no such method
    const misspelt: Requests = { "textDocument/defintion": () => null };
    // @ts-expect-error a file of the server's own is no open document
    const none: Requests = { "workspace/textDocumentContent": (_p, _s, { text }) => ({ text }) };
    // @ts-expect-error LSP has four severities
    const loud: Diagnostic = { range, message: "", severity: 9 };
    expect([right, wrong, misspelt, none, loud]).toHaveLength(5);
  });
});

it("a question may be answered in every form that LSP has for it", () => {
  const place = { uri, range };
  const link = { targetUri: uri, targetRange: range, targetSelectionRange: range };
  const edits = [{ range, newText: "" }];
  const forms: { [K in keyof typeof QUERIES]: unknown[] } = {
    hover: [
      { contents: "a" },
      { contents: { language: "toy", value: "a" } },
      { contents: ["a", { language: "toy", value: "b" }], range },
    ],
    completion: [[], { isIncomplete: true, items: [{ label: "a", tags: [1] }] }],
    completionResolve: [{ label: "a", textEdit: { range, newText: "a" } }],
    signatureHelp: [
      { signatures: [{ label: "f(a)", parameters: [{ label: [2, 3] }], activeParameter: null }] },
    ],
    definition: [place, [place], [link]],
    declaration: [place],
    typeDefinition: [[link]],
    implementation: [[]],
    references: [[place]],
    documentHighlight: [[{ range }, { range, kind: 3 }]],
    foldingRange: [[{ startLine: 0, endLine: 2, kind: "region" }]],
    inlayHint: [
      [
        { position, label: "a" },
        { position, label: [{ value: "b" }], kind: 1 },
      ],
    ],
    semanticTokens: [{ data: [0, 0, 1, 0, 0] }],
    codeAction: [
      [
        { title: "a", command: "toy.a" },
        { title: "b", command: { title: "b", command: "toy.b" } },
        { title: "c", edit: { changes: { [uri]: edits } } },
      ],
    ],
    codeActionResolve: [{ title: "c", edit: { documentChanges: [] } }],
    formatting: [edits],
    rangeFormatting: [[]],
    textDocumentContent: [{ text: "" }],
    prepareRename: [range, { range, placeholder: "a" }, { defaultBehavior: true }],
    rename: [
      {
        documentChanges: [
          { textDocument: { uri, version: null }, edits },
          { kind: "rename", oldUri: uri, newUri: uri },
        ],
      },
    ],
  };
  for (const [key, query] of Object.entries<Query>(QUERIES)) {
    const resolves = key.endsWith("Resolve");
    for (const value of [...forms[key as keyof typeof QUERIES], ...(resolves ? [] : [null])])
      expect(validate(query.answer, value), key).toMatchObject({ ok: true });
    // Of a rename's edit LSP needs no member.
    const wrong = key === "rename" ? { changes: 3 } : { bogus: true };
    expect(validate(query.answer, wrong).ok, key).toBe(false);
  }
  // Of an answer in one of several forms, the member that is there and wrong is named.
  const faults = (key: keyof typeof QUERIES, value: unknown) => {
    const query: Query = QUERIES[key];
    const read = validate(query.answer, value);
    return read.ok ? "" : formatIssues(read.issues);
  };
  expect(
    faults("codeAction", [{ title: "Fix", kind: null, edit: { changes: { [uri]: edits } } }]),
  ).toBe("[0].kind: expected a string, got null");
  // An action may have a command beside its edit; only a text in `command` makes it a `Command`.
  const edit = { changes: { [uri]: edits } };
  const command = { title: "Fix", command: "toy.fix" };
  const [kind, noEdit, preferred, noCommand] = [
    "[0].kind: expected a string, got null",
    "[0].edit: expected an object, got null",
    "[0].isPreferred: expected a boolean, got null",
    "[0].command: expected an object, got null",
  ];
  for (const [its, ...said] of [
    [{ kind: null, edit, command }, kind],
    [{ kind: null, edit: null, isPreferred: null, command }, kind, noEdit, preferred],
    [{ kind: null, isPreferred: null, edit, command: null }, kind, preferred, noCommand],
  ] as const)
    expect(
      faults("codeAction", [{ title: "Fix", ...its }])
        .split("\n")
        .sort(),
    ).toEqual(said.toSorted());
  expect(faults("codeAction", [{ title: "Fix", edit: null }])).toBe(
    "[0].edit: expected an object, got null",
  );
  expect(faults("definition", [{ ...link, targetRange: null, targetSelectionRange: null }])).toBe(
    "[0].targetRange: expected an object, got null\n[0].targetSelectionRange: expected an object, got null",
  );
  expect(faults("prepareRename", { defaultBehavior: "yes" })).toBe(
    "defaultBehavior: expected a boolean, got a string",
  );
  expect(faults("completion", [{ label: "a", insertTextFormat: 3, textEdit: null }])).toBe(
    "[0].insertTextFormat: expected one of 1, 2\n[0].textEdit: expected an object, got null",
  );
});
