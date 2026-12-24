import {
  CompletionContext,
  type Completion,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { linkOver } from "../../kernel/node.ts";
import { fake, type Handler } from "../lsp-fake.ts";
import { LspConnection } from "../lsp-session.ts";
import { sessionCompletion } from "./completion.ts";
import { codeReader } from "./code.ts";
import { SessionLink, sessionOf } from "./link.ts";

const URI = "playground:///t/main.toy";
const at = (line: number, character: number) => ({ line, character });
const span = (line: number, from: number, to: number) => ({
  start: at(line, from),
  end: at(line, to),
});
const IMPORT = { range: span(1, 0, 0), newText: "import math\n" };

/**
 * An editor without a DOM, a client of a server that answers a completion with `items`; the reader's
 * code starts after the first line, `hidden`. `type` types at the end and `pick` takes the first item.
 */
async function editor(items: object[], resolve?: Handler, hidden = "module m") {
  const server = fake(
    { textDocumentSync: 1, completionProvider: { resolveProvider: resolve !== undefined } },
    {
      "textDocument/completion": () => items,
      ...(resolve ? { "completionItem/resolve": resolve } : {}),
    },
  );
  const begins = hidden.length + 1;
  const doc = `${hidden}\nlet x = 1\nran`;
  const session = (await LspConnection.start(linkOver(server.channel))).open(URI, "toy", doc);
  let link: SessionLink;
  const view = {
    state: EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [
        sessionOf.of(session),
        codeReader.of(({ doc }) => ({ from: begins, to: doc.length, numberedFrom: begins })),
      ],
    }),
    plugin: () => link,
    dispatch(...specs: TransactionSpec[]) {
      const tr = this.state.update(...specs);
      this.state = tr.state;
      link.update({ docChanged: tr.docChanged, changes: tr.changes, state: tr.state } as never);
    },
  };
  link = new SessionLink(view as unknown as EditorView);
  const asked = () => new CompletionContext(view.state, view.state.doc.length, true, view as never);
  const list = await sessionCompletion()(asked());
  const first = list?.options[0] as Completion;
  /** Where the word completed starts, as CodeMirror maps it. */
  let word = list?.from ?? 0;
  return {
    first,
    /** What the source gives when the reader types `insert` before the server answers. */
    ask: async (insert: string) => {
      const answer = sessionCompletion()(asked());
      if (insert) view.dispatch({ changes: { from: view.state.doc.length, insert } });
      return answer;
    },
    /** Types `insert`, and says whether CodeMirror keeps `answer` as the list of the word. */
    keeps: (answer: CompletionResult | null, insert: string) => {
      const to = view.state.doc.length + insert.length;
      view.dispatch({ changes: { from: view.state.doc.length, insert } });
      const { from, validFor } = answer as CompletionResult;
      if (typeof validFor !== "function") throw new Error("the list's word is a function's");
      return validFor(view.state.sliceDoc(from, to), from, to, view.state);
    },
    options: list?.options ?? [],
    /** Types `insert` at the end, or at `from` in the reader's code, where the cursor is not. */
    type: (insert: string, from?: number) => {
      const place = from === undefined ? view.state.doc.length : begins + from;
      if (from !== undefined) word += insert.length;
      view.dispatch({
        changes: { from: place, insert },
        ...(from === undefined ? { selection: { anchor: place + insert.length } } : {}),
      });
    },
    pick: () => {
      const { apply } = first;
      if (typeof apply !== "function") throw new Error("the item is a text");
      apply(view as never, first, word, view.state.doc.length);
    },
    /** The reader's code, `|` at the cursor. */
    code: () => {
      const { doc, selection } = view.state;
      const text = doc.toString();
      const { head } = selection.main;
      return `${text.slice(begins, head)}|${text.slice(head)}`;
    },
  };
}
const turn = () => new Promise((r) => setTimeout(r, 5));

describe("a completion that changes the document elsewhere too (D187)", () => {
  it("makes its edits with the name in one step, over what was typed since", async () => {
    const e = await editor([
      { label: "random", additionalTextEdits: [IMPORT, { range: span(1, 4, 5), newText: "yy" }] },
    ]);
    e.type("do");
    e.pick();
    expect(e.code()).toBe("import math\nlet yy = 1\nrandom|");
  });

  it("puts the name in alone if an edit reaches hidden code, the name itself or text that changed since", async () => {
    for (const range of [span(0, 0, 0), span(2, 1, 2), span(1, 6, 9)]) {
      const e = await editor([
        { label: "random", additionalTextEdits: [IMPORT, { range, newText: "?" }] },
      ]);
      e.type("2", 8);
      e.pick();
      expect(e.code()).toBe("let x = 21\nrandom|");
    }
  });

  it("asks a server that resolves for the item chosen, and makes the edits after the name if they come late", async () => {
    const resolve: Handler = ({ label, data }) => ({
      label,
      documentation: `about ${String(data)}`,
      additionalTextEdits: [IMPORT],
    });
    const early = await editor([{ label: "random", data: 7 }], resolve);
    // The list asks for the chosen item's documentation: here only for the item, as there is no DOM.
    await (early.first.info as () => Promise<unknown>)().catch(() => {});
    early.pick();
    expect(early.code()).toBe("import math\nlet x = 1\nrandom|");

    const late = await editor([{ label: "random", data: 7 }], resolve);
    late.pick();
    expect(late.code()).toBe("let x = 1\nrandom|");
    late.type("(");
    await turn();
    expect(late.code()).toBe("import math\nlet x = 1\nrandom(|");

    // After the name LSP does not say which text it counts from.
    const after = await editor([{ label: "random", data: 7 }], ({ label }) => ({
      label,
      additionalTextEdits: [{ range: span(2, 3, 3), newText: ";" }],
    }));
    after.pick();
    await turn();
    expect(after.code()).toBe("let x = 1\nrandom|");
  });

  it("replaces the server's own range with what was typed in it, and lists items as the server orders and matches them", async () => {
    const e = await editor([
      {
        label: "→ random",
        filterText: "x.random",
        sortText: "0",
        textEdit: { range: span(2, 1, 3), newText: "[r]" },
      },
      { label: "plain" },
    ]);
    expect(e.options).toMatchObject([
      { label: "x.random", displayLabel: "→ random", sortText: "0" },
      { label: "plain", apply: "plain" },
    ]);
    e.type("dom");
    e.pick();
    expect(e.code()).toBe("let x = 1\nr[r]|");
  });

  it("replaces the whole word in any script, and keeps the list while the word grows", async () => {
    const e = await editor([{ label: "größe" }]);
    for (const [word, more] of [
      [" grö", "ß"],
      [" na", "ï"],
      // The same letter as two characters.
      [" na", "ï"],
    ] as const) {
      const from = e.code().length;
      e.type(word);
      const list = await e.ask("");
      // The reader's code and `|`, and the blank before the word.
      expect(list?.from).toBe(from + "module m".length + 1);
      expect(e.keeps(list, more)).toBe(true);
      expect(e.keeps(list, " ")).toBe(false);
    }
  });

  it("is asked for again if the server had nothing and the reader typed on meanwhile", async () => {
    const e = await editor([]);
    expect(await e.ask("")).toBeNull();
    // CodeMirror asks again after an outdated list, and not after none.
    expect(await e.ask("d")).toMatchObject({ options: [] });
  });
});
