import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { expect, it, vi } from "vitest";
import { linkOver } from "../../kernel/node.ts";
import { fake } from "../lsp-fake.ts";
import { LspConnection } from "../lsp-session.ts";
import { SessionLink, sessionOf } from "./link.ts";

it("places an answer for a text that has a new prefix before the editor does (D92)", async () => {
  const server = fake({ textDocumentSync: 1 });
  const doc = "old\ncode";
  const session = (await LspConnection.start(linkOver(server.channel))).open("t:/a", "toy", doc);
  let link: SessionLink;
  const view = {
    state: EditorState.create({ doc, extensions: sessionOf.of(session) }),
    dispatch(spec: TransactionSpec) {
      const tr = this.state.update(spec);
      this.state = tr.state;
      link.update({ docChanged: tr.docChanged, changes: tr.changes, state: tr.state } as never);
    },
  };
  link = new SessionLink(view as unknown as EditorView);
  /** What the document has now where the text of `version` has the `o` of `code`. */
  const found = (version: number, line: number) =>
    view.state.sliceDoc(link.place(version, { line, character: 1 }) ?? 0);
  const first = session.version;
  // The page asks the server something before the editor took the prefix.
  session.update("newer\nprefix\ncode");
  session.flush();
  const second = session.version;
  expect([found(first, 1), found(second, 2)]).toEqual(["ode", "ode"]);
  view.dispatch({ changes: { from: 0, to: 3, insert: "newer\nprefix" } });
  expect([found(first, 1), found(second, 2)]).toEqual(["ode", "ode"]);
  session.close();
});

it("cancels the question that a newer one of its kind replaces, and no other (D229)", async () => {
  let answer: (value: unknown) => void = () => {};
  const later = new Promise((resolve) => {
    answer = resolve;
  });
  const server = fake(
    { hoverProvider: true, foldingRangeProvider: true, documentHighlightProvider: true },
    {
      "textDocument/hover": () => later.then(() => ({ contents: "a name" })),
      "textDocument/foldingRange": () => later.then(() => [{ startLine: 0, endLine: 1 }]),
    },
  );
  const session = (await LspConnection.start(linkOver(server.channel))).open("t:/a", "toy", "a\nb");
  const view = { state: EditorState.create({ doc: "a\nb", extensions: sessionOf.of(session) }) };
  const link = new SessionLink({ ...view, dispatch() {} } as unknown as EditorView);
  const at = { line: 0, character: 0 };
  const hover = () => session.hover(at, { signal: link.question("hover") });
  const cancelled = () => server.seen.filter((m) => m.method === "$/cancelRequest").length;
  const [first, second] = [hover(), hover()];
  const folding = session.foldingRanges({ signal: link.question("folding") });
  await vi.waitFor(() => expect(cancelled()).toBe(1));
  answer(undefined);
  expect(await first).toBeNull();
  expect((await second)?.contents[0]?.value).toBe("a name");
  expect(await folding).toHaveLength(1);
  // What it still waits for goes with the editor.
  void hover();
  link.destroy();
  await vi.waitFor(() => expect(cancelled()).toBe(2));
  session.close();
});
