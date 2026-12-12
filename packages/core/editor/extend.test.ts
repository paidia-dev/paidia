import { EditorState, Facet, type TransactionSpec } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { extender } from "./extend.ts";

/** A facet that lists the values the configuration gives it, in order. */
const seen = Facet.define<string>();

/** An editor's state with its own configuration, and `extend()` on it. */
function editor() {
  let state = EditorState.create({ extensions: [seen.of("own")] });
  const dispatch = (spec: TransactionSpec) => {
    state = state.update(spec).state;
  };
  return { extend: extender(dispatch), values: () => state.facet(seen) };
}

describe("extend() (D138)", () => {
  it("adds after the editor's own configuration, replaces and empties in place", () => {
    const { extend, values } = editor();
    const slot = extend(seen.of("a"));
    expect(values()).toEqual(["own", "a"]);
    slot.set([seen.of("b"), seen.of("c")]);
    expect(values()).toEqual(["own", "b", "c"]);
    slot.remove();
    expect(values()).toEqual(["own"]);
    slot.set(seen.of("d"));
    expect(values()).toEqual(["own", "d"]);
  });

  it("keeps two slots apart, each in the place it was added", () => {
    const { extend, values } = editor();
    const first = extend(seen.of("a"));
    const second = extend(seen.of("x"));
    first.set(seen.of("b"));
    expect(values()).toEqual(["own", "b", "x"]);
    second.remove();
    expect(values()).toEqual(["own", "b"]);
    first.remove();
    second.set(seen.of("y"));
    expect(values()).toEqual(["own", "y"]);
  });
});
