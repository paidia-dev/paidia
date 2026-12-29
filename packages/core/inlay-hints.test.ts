import { EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet } from "@codemirror/view";
import { expect, it } from "vitest";
import { Hint, hintsAt, hintsField, hintWords, setHints } from "./inlay-hints.ts";
import { inlayHints } from "./queries/shape.ts";

const position = { line: 0, character: 1 };
const range = { start: position, end: position };
const location = { uri: "file:///a", range };

it("keeps of a hint's label its parts, with what the server says of each and where it leads (D253)", () => {
  const parts = [
    { value: ": ", tooltip: "" },
    { value: "list", tooltip: { kind: "markdown", value: "*a list*" }, location, command: {} },
    { value: "!", tooltip: 5, location: "nowhere" },
  ];
  const [hint, plain] = inlayHints([
    { position, label: parts, tooltip: "a type", kind: 1 },
    { position, label: ": int", tooltip: "" },
    { position },
  ]);
  const list = { value: "list", tooltip: { kind: "markdown", value: "*a list*" }, location };
  expect(hint).toEqual({
    position,
    label: ": list!",
    parts: [{ value: ": " }, list, { value: "!" }],
    tooltip: { kind: "plaintext", value: "a type" },
    kind: 1,
  });
  expect(plain).toEqual({ position, label: ": int" });
  if (!hint) throw new Error("no hint");
  expect(hintWords(hint).map((said) => said.value)).toEqual(["*a list*", "a type"]);
  expect(hintWords(hint, [{ value: ": " }]).map((said) => said.value)).toEqual(["a type"]);
  // Drawn again only when something of it is new.
  expect(new Hint(hint).eq(new Hint({ ...hint, position: { line: 4, character: 0 } }))).toBe(true);
  expect(new Hint(hint).eq(new Hint({ ...hint, tooltip: { kind: "plaintext", value: "b" } }))).toBe(
    false,
  );
  // At the cursor, for a screen reader.
  const builder = new RangeSetBuilder<Decoration>();
  builder.add(1, 1, Decoration.widget({ widget: new Hint(hint), side: 1 }));
  const set = setHints.of(builder.finish() as DecorationSet);
  const state = EditorState.create({ doc: "abc", extensions: hintsField }).update({ effects: set });
  expect(hintsAt(state.state, 1)).toEqual([hint]);
  expect(hintsAt(state.state, 2)).toEqual([]);
});
