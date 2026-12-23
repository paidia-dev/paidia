// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, expectTypeOf, it } from "vitest";
import { deferred, METHOD, METHODS, type Method, method } from "./methods.ts";
import { is, object, type Schema, unknown } from "./schema.ts";

/** A value the schema takes, as the line's host or a real worker sends it, and one it refuses. */
interface Sample {
  takes: unknown;
  refuses: unknown;
}

const uri = "playground:///p1/main";
const textDocument = { uri };
const position = { line: 0, character: 4 };
const range = { start: position, end: position };
const options = { tabSize: 2, insertSpaces: true };
const text = { kind: "text/plain", data: "42\n" };

/** The parameters of questions about a position. */
const at: Sample = { takes: { textDocument, position }, refuses: { textDocument } };
const ran: Sample = {
  takes: { status: "ok", items: [text] },
  refuses: { status: "ok", items: 5 },
};
const nothing: Sample = { takes: null, refuses: {} };

/** Every row's parameters, and its answer where the table checks it: a row without a sample does not compile. */
const SAMPLES: Record<keyof typeof METHOD, { params: Sample; answer?: Sample }> = {
  initialize: {
    params: { takes: { processId: null, locale: "de", capabilities: {} }, refuses: { locale: 5 } },
    answer: { takes: { capabilities: { hoverProvider: true } }, refuses: null },
  },
  initialized: { params: { takes: {}, refuses: undefined } },
  shutdown: { params: { takes: undefined, refuses: {} }, answer: nothing },
  exit: { params: { takes: undefined, refuses: {} } },
  cancelRequest: { params: { takes: { id: "pg-1" }, refuses: { id: null } } },
  didOpen: {
    params: {
      takes: { textDocument: { uri, languageId: "toy", version: 1, text: "x" } },
      refuses: { textDocument },
    },
  },
  didChange: {
    params: {
      takes: {
        textDocument: { uri, version: 2 },
        contentChanges: [{ range, text: "y" }, { text: "z" }],
      },
      refuses: { textDocument: { uri, version: 2 }, contentChanges: [{ range }] },
    },
  },
  didClose: { params: { takes: { textDocument }, refuses: { textDocument: {} } } },
  produce: {
    params: {
      takes: { output: "run", textDocument, trigger: "run", session: "nb:foreign" },
      refuses: { output: "run", textDocument, trigger: "run", session: "nb foreign" },
    },
    answer: ran,
  },
  action: {
    params: {
      takes: { output: "run", textDocument, item: "goal", action: "intro" },
      refuses: { output: "run", textDocument, item: "goal" },
    },
    answer: ran,
  },
  reset: { params: { takes: { session: "nb" }, refuses: { session: ":nb" } }, answer: nothing },
  release: {
    params: {
      takes: { refs: ["r1"], sessions: ["nb", "nb:foreign"] },
      refuses: { refs: [], sessions: Array.from({ length: 65 }, (_, i) => `s${i}`) },
    },
  },
  items: {
    params: { takes: { request: "pg-1", items: [text] }, refuses: { request: "pg-1", items: "x" } },
  },
  progress: {
    params: { takes: { request: "pg-1", step: "line 3" }, refuses: { request: "pg-1", step: 3 } },
  },
  input: {
    params: {
      takes: { request: 7, prompt: "name? " },
      refuses: { request: 7, prompt: "x".repeat(1001) },
    },
    answer: { takes: { eof: true }, refuses: { text: "x".repeat(65_537) } },
  },
  canvas: {
    params: {
      takes: { request: 7, width: 400, height: 300, alt: "A pendulum", keys: true },
      refuses: { request: 7, width: 400, height: 300, alt: "" },
    },
    answer: {
      takes: { ratio: 1.5, scheme: "dark", held: false },
      refuses: { ratio: 0, scheme: "dark", held: false },
    },
  },
  canvasState: {
    params: {
      takes: { request: 7, alt: "It hangs still", held: true },
      refuses: { request: 7, held: true },
    },
  },
  canvasEvents: {
    params: {
      takes: { request: "p1", events: [{ type: "pointer", x: 3.5, y: 0, buttons: 1 }] },
      refuses: { request: "p1", events: [{ type: "pointer", x: -1, y: 0, buttons: 1 }] },
    },
  },
  step: {
    params: {
      takes: { textDocument, from: position, to: "next" },
      refuses: { textDocument, to: "last" },
    },
    answer: { takes: { position }, refuses: { position: { line: -1, character: 0 } } },
  },
  inspect: {
    params: {
      takes: { output: "goals", textDocument, item: "g1", tag: "t1" },
      refuses: { output: "goals", textDocument, item: "g1", tag: "" },
    },
    answer: {
      takes: { contents: "`nat`", definition: range },
      refuses: { contents: "x".repeat(65_537) },
    },
  },
  viewRange: { params: { takes: { textDocument, range }, refuses: { textDocument } } },
  documentContext: {
    params: {
      takes: {
        textDocument: { uri, version: 1 },
        firstLine: 2,
        codeStart: 20,
        afterLength: 0,
        files: [{ name: "lib/x.h", text: "" }],
      },
      refuses: {
        textDocument: { uri, version: 1 },
        firstLine: 2,
        codeStart: 20,
        afterLength: 0,
        files: [{ name: "../x.h", text: "" }],
      },
    },
  },
  checking: {
    params: {
      takes: { textDocument: { uri, version: 3 }, ranges: [range] },
      refuses: { textDocument, ranges: Array.from({ length: 101 }, () => range) },
    },
  },
  hover: { params: at },
  completion: {
    params: {
      takes: { textDocument, position, context: { triggerKind: 2, triggerCharacter: "." } },
      refuses: { textDocument, position, context: { triggerKind: 4 } },
    },
  },
  completionResolve: { params: { takes: { label: "map", data: 7 }, refuses: { data: 7 } } },
  signatureHelp: {
    params: {
      takes: { textDocument, position, context: { triggerKind: 1, isRetrigger: false } },
      refuses: { textDocument, position, context: { triggerKind: 1 } },
    },
  },
  definition: { params: at },
  declaration: { params: at },
  typeDefinition: { params: at },
  implementation: { params: at },
  references: {
    params: {
      takes: { textDocument, position, context: { includeDeclaration: true } },
      refuses: { textDocument, position },
    },
  },
  documentHighlight: { params: at },
  foldingRange: { params: { takes: { textDocument }, refuses: {} } },
  inlayHint: { params: { takes: { textDocument, range }, refuses: { textDocument } } },
  semanticTokens: { params: { takes: { textDocument }, refuses: {} } },
  codeAction: {
    params: {
      takes: {
        textDocument,
        range,
        context: { diagnostics: [{ range, message: "unused", severity: 2 }], only: ["quickfix"] },
      },
      refuses: { textDocument, range, context: { diagnostics: ["unused"] } },
    },
  },
  codeActionResolve: { params: { takes: { title: "Import it", data: 7 }, refuses: { data: 7 } } },
  formatting: { params: { takes: { textDocument, options }, refuses: { textDocument } } },
  rangeFormatting: {
    params: { takes: { textDocument, range, options }, refuses: { textDocument, options } },
  },
  textDocumentContent: {
    params: { takes: { uri: "playground://outside/fmt/print.go" }, refuses: { uri } },
  },
  prepareRename: { params: at },
  rename: {
    params: {
      takes: { textDocument, position, newName: "y" },
      refuses: { textDocument, position, newName: null },
    },
  },
  diagnostics: {
    params: {
      takes: { uri, version: null, diagnostics: [{ range, message: "no" }] },
      refuses: { uri },
    },
  },
  createProgress: { params: { takes: { token: 1 }, refuses: {} }, answer: nothing },
  registerCapability: {
    params: { takes: { registrations: [{ id: "1", method: "x" }] }, refuses: {} },
    answer: nothing,
  },
  unregisterCapability: {
    params: { takes: { unregisterations: [{ id: "1", method: "x" }] }, refuses: {} },
    answer: nothing,
  },
  showMessageRequest: {
    params: { takes: { type: 3, message: "Reload?", actions: null }, refuses: { type: 3 } },
    answer: { takes: null, refuses: "OK" },
  },
  workspaceFolders: {
    params: { takes: undefined, refuses: "all" },
    answer: { takes: null, refuses: [uri] },
  },
  configuration: {
    params: { takes: { items: [{ section: "toy" }] }, refuses: {} },
    answer: { takes: [null], refuses: null },
  },
  applyEdit: {
    params: {
      takes: { edit: { changes: { [uri]: [{ range, newText: "y" }] } } },
      refuses: { edit: null },
    },
    answer: { takes: { applied: true }, refuses: null },
  },
};

/** Why `schema` does not judge what `sample` says it should. */
function unfit(schema: Schema<unknown>, sample: Sample): string[] {
  return [
    ...(is(schema, sample.takes) ? [] : ["refuses what is sent"]),
    ...(is(schema, sample.refuses) ? ["takes what it should refuse"] : []),
  ];
}

/** What is wrong with a row's schemas and its `document`, given its samples. */
function faults(row: Method, samples: { params: Sample; answer?: Sample }): string[] {
  const found = unfit(row.params, samples.params).map((why) => `params ${why}`);
  if (row.document && row.document(samples.params.takes) !== uri)
    found.push("document is not the one its parameters name");
  if (row.result === deferred) {
    if (row.from === "worker") found.push("the page's answer to a worker is deferred");
  } else if (row.result !== undefined)
    found.push(
      ...(samples.answer
        ? unfit(row.result, samples.answer).map((why) => `result ${why}`)
        : ["result has no sample"]),
    );
  return found;
}

describe("the table of methods", () => {
  it.each(Object.entries(METHOD) as [keyof typeof METHOD, Method][])(
    "%s: its schemas take what is sent and refuse something",
    (key, row) => expect(faults(row, SAMPLES[key])).toEqual([]),
  );

  it("finds a row whose schema is no check, and one that defers what the kernel must check", () => {
    const sample: Sample = { takes: {}, refuses: 5 };
    const asked = { name: "x", from: "worker", kind: "request", role: "lsp" } as const;
    const real = object({});
    expect(
      faults(method({ ...asked, params: unknown(), result: real }), {
        params: sample,
        answer: sample,
      }),
    ).toEqual(["params takes what it should refuse"]);
    expect(
      faults(method({ ...asked, params: real, result: deferred }), { params: sample }),
    ).toHaveLength(1);
    expect(
      faults(method({ ...asked, params: deferred, result: real }), {
        params: sample,
        answer: sample,
      }),
    ).toEqual(["params refuses what is sent"]);
  });

  it("names each method once, and a method valid during a request names requests the page sends", () => {
    const rows: Method[] = Object.values(METHOD);
    const byName = new Map(rows.map((row) => [row.name, row]));
    expect(byName.size).toBe(rows.length);
    for (const row of rows)
      for (const name of row.during ?? [])
        expect(byName.get(name), name).toMatchObject({ from: "host", kind: "request" });
  });

  it("judges an item by its kind, entry by entry", () => {
    const { items } = METHOD.items.entries;
    expect(is(items, text)).toBe(true);
    expect(is(items, { kind: "text/plain", data: 7 })).toBe(false);
    expect(METHOD.produce.entries.items).toBe(items);
  });

  it("forgets every session when reset says none, and names the input it answers", () => {
    expect(is(METHOD.reset.params, undefined)).toBe(true);
    expect(is(METHOD.reset.params, {})).toBe(true);
    expect(is(METHOD.release.params, { sessions: ["nb"] })).toBe(false);
    expect(is(METHOD.input.result, { text: "x".repeat(65_536) })).toBe(true);
    expect(is(METHOD.input.result, { eof: false })).toBe(false);
    expect(METHOD.input).toMatchObject({
      during: ["playground/produce"],
      feature: { side: "host", name: "input" },
      limits: { pending: 1, holdMs: 600_000 },
    });
  });

  it("takes a step of any length: an empty one and a long one count too", () => {
    for (const step of ["", "x".repeat(300)])
      expect(is(METHOD.progress.params, { request: "pg-1", step })).toBe(true);
  });

  it("keeps the names of the playground's methods, as literals", () => {
    expect(METHODS).toEqual({
      produce: "playground/produce",
      items: "playground/items",
      progress: "playground/progress",
      input: "playground/input",
      canvas: "playground/canvas",
      canvasState: "playground/canvasState",
      canvasEvents: "playground/canvasEvents",
      action: "playground/action",
      release: "playground/release",
      reset: "playground/reset",
      step: "playground/step",
      inspect: "playground/inspect",
      viewRange: "playground/viewRange",
      documentContext: "playground/documentContext",
      checking: "playground/checking",
    });
    expectTypeOf(METHODS).toEqualTypeOf<{
      readonly produce: "playground/produce";
      readonly items: "playground/items";
      readonly progress: "playground/progress";
      readonly input: "playground/input";
      readonly canvas: "playground/canvas";
      readonly canvasState: "playground/canvasState";
      readonly canvasEvents: "playground/canvasEvents";
      readonly action: "playground/action";
      readonly release: "playground/release";
      readonly reset: "playground/reset";
      readonly step: "playground/step";
      readonly inspect: "playground/inspect";
      readonly viewRange: "playground/viewRange";
      readonly documentContext: "playground/documentContext";
      readonly checking: "playground/checking";
    }>();
  });

  it("cannot be changed by a page that imports it", () => {
    const write = (target: object, key: string, value: unknown) => () => {
      (target as Record<string, unknown>)[key] = value;
    };
    expect(write(METHOD, "produce", METHOD.hover)).toThrow(TypeError);
    expect(write(METHOD.produce, "admits", "none")).toThrow(TypeError);
    expect(write(METHOD.items.during, "0", "x")).toThrow(TypeError);
    expect(write(METHOD.initialize.limits, "timeoutMs", 1)).toThrow(TypeError);
    expect(write(METHOD.hover.params, "check", () => true)).toThrow(TypeError);
    expect(write(METHOD.items.entries.items, "check", () => true)).toThrow(TypeError);
  });
});
