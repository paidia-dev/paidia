import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { expect, it } from "vitest";
import { codeReader } from "./code.ts";
import type { SessionLink } from "./link.ts";
import { placesOf } from "./other-places.ts";

it("a problem's other place says where it is, what the server says of it, or else its line (D267)", () => {
  const state = EditorState.create({
    doc: "hidden\n  x := 1\nx := 2",
    extensions: codeReader.of(({ doc }) => ({ from: 7, to: doc.length, numberedFrom: 7 })),
  });
  const link = {
    session: { uri: "toy:/main", givesFile: () => false },
    place: (_: unknown, { line, character }: { line: number; character: number }) =>
      state.doc.line(line + 1).from + character,
  } as unknown as SessionLink;
  const at = (line: number, message: string, uri = "toy:/main") => ({
    location: {
      uri,
      range: { start: { line, character: 2 }, end: { line, character: 3 } },
    },
    message,
  });
  const named = [at(1, "declared here"), at(1, " "), at(0, ""), at(3, "", "toy:/a%20b")];
  const places = placesOf({ state } as EditorView, link, 1, named);
  expect(places.map(({ words }) => words)).toEqual(["1:3 declared here", "1:3 x := 1", "a b:4"]);
});
