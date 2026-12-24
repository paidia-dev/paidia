import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { expect, it } from "vitest";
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
