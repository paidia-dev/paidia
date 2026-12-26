/** Going on in what a completion put in (docs/plan.md D207), on editor states, without a DOM. */
import { CompletionContext } from "@codemirror/autocomplete";
import { history, redo, undo } from "@codemirror/commands";
import {
  EditorSelection,
  EditorState,
  type Extension,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { type EditorView, keymap } from "@codemirror/view";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { TextChange } from "../changes.ts";
import { MAX_REPEATED, readSnippet } from "../queries/snippet.ts";
import { accepted, sessionCompletion } from "./completion.ts";
import { codeReader } from "./code.ts";
import { broughtExtension, typedOver } from "./brought.ts";
import { placesExtension, standing } from "./places.ts";

/** A reader at the end of `doc`. */
function reader(doc = "", extensions: Extension = []) {
  let state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [history(), placesExtension, broughtExtension, extensions],
  });
  const dispatch = (...specs: TransactionSpec[]) => {
    state = state.update(...specs).state;
  };
  const view = {
    get state() {
      return state;
    },
    dispatch: (first: Transaction | TransactionSpec) => {
      if (first instanceof Transaction) state = first.state;
      else dispatch(first);
    },
  } as unknown as EditorView;
  const me = {
    text: () => state.doc.toString(),
    selection: () => state.selection.main,
    /** Control+Space, as a completion source sees it. */
    asked: () => new CompletionContext(state, state.selection.main.head, true),
    /** The document, `[` and `]` or `|` around the selection. */
    code: (): string => {
      const { from, to } = state.selection.main;
      const text = me.text();
      const chosen = from === to ? "|" : `[${text.slice(from, to)}]`;
      return `${text.slice(0, from)}${chosen}${text.slice(to)}`;
    },
    /** The texts of the places that stand, the pieces of one together, and the one the reader is at. */
    places: () => {
      const now = standing(state);
      return (
        now && {
          at: now.active,
          texts: now.places.map(({ spans }) =>
            spans.map(({ from, to }) => state.sliceDoc(from, to)).join("="),
          ),
        }
      );
    },
    /** Accepts `snippet` in place of the last `typed` characters before the cursor. */
    accept: (snippet: string, typed = 0, besides: TextChange[] = []) => {
      const { text, places } = readSnippet(snippet);
      const to = state.selection.main.to;
      dispatch(accepted(state, { from: to - typed, to, insert: text }, besides, places));
      return me;
    },
    type: (insert: string) => {
      dispatch(state.replaceSelection(insert), { userEvent: "input.type" });
      return me;
    },
    /** Types `characters` one by one, over what a snippet brought. */
    keys: (characters: string) => {
      for (const c of characters) {
        const over = typedOver(state, c);
        if (over) state = over.state;
        else me.type(c);
      }
      return me;
    },
    /** Deletes the character before the cursor. */
    back: () => {
      const { from, to, empty } = state.selection.main;
      const start = empty ? Math.max(0, from - 1) : from;
      dispatch({
        changes: { from: start, to },
        selection: { anchor: start },
        userEvent: "delete.backward",
      });
      return me;
    },
    select: (anchor: number, head = anchor) => {
      dispatch({ selection: EditorSelection.single(anchor, head) });
      return me;
    },
    /** Presses a key; whether a binding of the places took it. */
    press: (key: "Tab" | "Shift-Tab" | "Escape") => {
      const shift = key === "Shift-Tab";
      const name = shift ? "Tab" : key;
      const [binding] = state
        .facet(keymap)
        .flat()
        .filter((b) => b.key === name);
      return (shift ? binding?.shift : binding?.run)?.(view) ?? false;
    },
    tab: () => {
      me.press("Tab");
      return me;
    },
    dispatch,
    undo: () => {
      undo(view);
      return me;
    },
    redo: () => {
      redo(view);
      return me;
    },
  };
  return me;
}

describe("Tab goes through the places of a completion", () => {
  it("from the first, selected, to the last, where it indents again", () => {
    const e = reader("let y = m").accept(`max(\${1:a}, $2)`, 1, [
      { from: 0, to: 0, insert: "use\n" },
    ]);
    expect(e.code()).toBe("use\nlet y = max([a], )");
    expect(e.press("Shift-Tab")).toBe(false);
    e.type("12");
    expect(e.press("Tab")).toBe(true);
    expect(e.code()).toBe("use\nlet y = max(12, |)");
    expect(e.press("Shift-Tab")).toBe(true);
    expect(e.code()).toBe("use\nlet y = max([12], )");
    e.tab().type("b").tab();
    expect(e.code()).toBe("use\nlet y = max(12, b)|");
    expect(e.places()).toBeNull();
    expect([e.press("Tab"), e.press("Shift-Tab")]).toStrictEqual([false, false]);
  });

  it("and one undo takes the item, its import and its places back", () => {
    const e = reader("m").accept("max($1)", 1, [{ from: 0, to: 0, insert: "use\n" }]);
    expect(e.undo().code()).toBe("m|");
    expect(e.places()).toBeNull();
    expect(e.press("Tab")).toBe(false);
  });

  it("only while the reader is at one: elsewhere they end", () => {
    const at = (offset: number) => reader("ab ").accept("f($1, $2, $3)").select(offset);
    // f( is 3 to 5: the first place is 5, the second 7, the third 9, the end 10.
    expect(at(7).places()?.at).toBe(1);
    expect(at(7).tab().code()).toBe("ab f(, , |)");
    for (const offset of [0, 6, 10]) expect(at(offset).places()).toBeNull();
  });

  it("Escape ends them and stays the editor's", () => {
    const e = reader().accept("f($1)");
    expect(e.press("Escape")).toBe(false);
    expect(e.press("Tab")).toBe(false);
    expect(e.code()).toBe("f(|)");
  });

  it("not in an editor nobody may type in, nor where the item could not go in", () => {
    const fixed = reader("", EditorState.readOnly.of(true)).accept("f($1)");
    expect(fixed.press("Tab")).toBe(false);
    const setup = codeReader.of(({ doc }) => ({ from: 5, to: doc.length, numberedFrom: 5 }));
    expect(reader("abcd", setup).accept("f($1)", 1).places()).toBeNull();
  });
});

it("a place with a choice lists its texts, until the reader types there", async () => {
  const e = reader("x").accept(`\${1|one,two|}!`, 1);
  const listed = () => sessionCompletion()(e.asked());
  expect(await listed()).toMatchObject({
    from: 0,
    to: 3,
    options: [{ label: "one" }, { label: "two" }],
  });
  e.type("o");
  expect(await listed()).toBeNull();
});

describe("a number that comes twice", () => {
  it("is typed once, in one step to undo", () => {
    const e = reader().accept("<$1 class=$2></$1>");
    e.type("p").type("r").type("e").back();
    expect(e.code()).toBe("<pr| class=></pr>");
    e.tab().type("x").press("Shift-Tab");
    e.type("a");
    expect(e.code()).toBe("<a| class=x></a>");
    expect(e.undo().places()).toStrictEqual({ at: 0, texts: ["pr=pr", "x", ""] });
    expect(e.code()).toBe("<[pr] class=x></pr>");
    expect(e.type("b").code()).toBe("<b| class=x></b>");
    expect(e.undo().redo().places()).toStrictEqual({ at: 0, texts: ["b=b", "x", ""] });
  });

  it("also where its pieces touch, or are part of another's text", () => {
    expect(reader().accept("$1$1$1,").type("a").type("b").code()).toBe("ab|abab,");
    const e = reader().accept(`\${1:a $2} $1 \${2:b}`).tab();
    expect(e.type("c").places()?.texts).toStrictEqual(["a c=a c", "c=c", ""]);
  });

  it("is not where an edit is not the reader's, or theirs changed the piece", () => {
    const e = reader().accept(`\${1:a} $1`);
    // Somebody else's, at the start of the place, then in the piece that repeats it.
    e.dispatch({ changes: { from: 0, insert: "z" } });
    expect(e.code()).toBe("z[a] a");
    e.dispatch({ changes: { from: 3, to: 4, insert: "q" } });
    expect(e.type("b").code()).toBe("zb| q");
  });

  it("ends where it would repeat more text than a snippet may", () => {
    const e = reader()
      .accept("$1 $1")
      .type("a".repeat(MAX_REPEATED))
      .type("a".repeat(MAX_REPEATED));
    expect(e.places()).toBeNull();
  });
});

describe("while places stand", () => {
  it("a completion in one adds its own before the next", () => {
    const e = reader().accept("f($1, $2)").type("g").accept(`g(\${1:x})`, 1);
    expect(e.code()).toBe("f(g([x]), )");
    expect(e.tab().code()).toBe("f(g(x)|, )");
    expect(e.tab().type("h").code()).toBe("f(g(x), h|)");
    expect(e.tab().code()).toBe("f(g(x), h)|");
    expect(e.places()).toBeNull();
    // A text alone stays a part of the place, and of its other pieces.
    expect(reader().accept("$1 = $1;").type("n").accept("name", 1).code()).toBe("name| = name;");
    expect(reader().accept("$1 = $1;").type("n").accept("n($1)", 1).type("x").code()).toBe(
      "n(x|) = n(x);",
    );
  });

  it("an edit elsewhere moves them, and one that deletes the reader's ends them", () => {
    const e = reader("ab\n").accept("f($1, $2)");
    e.dispatch({ changes: { from: 0, to: 1, insert: "import" } });
    expect(e.tab().code()).toBe("importb\nf(, |)");
    e.dispatch({ changes: { from: 8, to: 13 } });
    expect(e.places()).toBeNull();
  });

  it("whatever is done, each piece is in the text and the pieces of the edited one agree", async () => {
    const snippet = fc.constantFrom(
      `f($1, \${2:b}, $1)`,
      `\${1:a \${2:b}} $1 $2`,
      `$1$1\${2:$1}`,
      `\${1:x}\${2:y}$1$0$2`,
      `<\${1:\${2:p}} \${3:q $2}>$3</$1>`,
    );
    const step = fc.oneof(
      fc.constantFrom("Tab", "Shift-Tab", "back", "undo", "redo"),
      fc.record({ type: fc.constantFrom("a", "bc", "\n") }),
      fc.record({ accept: snippet }),
      fc.record({ other: fc.nat(60), length: fc.nat(3), insert: fc.constantFrom("", "z", "zz") }),
      fc.record({ select: fc.nat(60) }),
    );
    await fc.assert(
      fc.property(fc.array(step, { maxLength: 30 }), (steps) => {
        const e = reader("start ").accept(`<\${1:p} $2>$1</$1>`);
        for (const s of steps) {
          const inside = (offset: number) => Math.min(offset, e.text().length);
          if (s === "Tab" || s === "Shift-Tab") e.press(s);
          else if (typeof s === "string") e[s as "back" | "undo" | "redo"]();
          else if ("type" in s) e.type(s.type);
          else if ("accept" in s) e.accept(s.accept);
          else if ("select" in s) e.select(inside(s.select));
          else {
            const from = inside(s.other);
            const changes = { from, to: inside(from + s.length), insert: s.insert };
            // CodeMirror turns the ends of a selection round when a text replaces more than it.
            const chosen = e.selection();
            if (!chosen.empty && from < chosen.from && changes.to > chosen.to) continue;
            e.dispatch({ changes, annotations: Transaction.remote.of(true) });
          }
          const now = e.places();
          if (!now) continue;
          expect(now.at).toBeLessThan(now.texts.length - 1);
          if (typeof s === "object" && ("type" in s || "accept" in s))
            expect(new Set(now.texts[now.at]?.split("=")).size).toBe(1);
        }
      }),
    );
  });
});

describe("a closing character that a snippet brought", () => {
  it("is typed over, once", () => {
    const e = reader("P").accept(`Print("$1")`, 1).keys('hi")');
    expect(e.code()).toBe('Print("hi")|');
    expect(e.keys(")").code()).toBe('Print("hi"))|');
    // Typed over, it is the reader's.
    expect(reader().accept("f($1)").keys(")").select(2).keys(")").code()).toBe("f()|)");
    // Also where there is one place only, the end.
    expect(reader().accept("f($0)").keys("a)").code()).toBe("f(a)|");
  });

  it("is no other text of the snippet, nor of the document", () => {
    // What the snippet does not open, what it opens later, and what stood there before.
    expect(reader().accept("a$1) b").keys(")").code()).toBe("a)|) b");
    expect(reader().accept(`f($1"b")`).keys('"').code()).toBe('f("|"b")');
    expect(reader(")").select(0).accept("f$1").keys(")").code()).toBe("f)|)");
  });

  it("keeps its place through edits, and counts while the cursor is in the snippet", () => {
    const e = reader("x\n")
      .accept("f(g($1), $2)")
      .keys("a")
      .back()
      .keys("b)")
      .select(10)
      .keys("c)");
    expect(e.code()).toBe("x\nf(g(b), c)|");
    expect(reader("x\n").accept("f($1)").select(0).select(4).keys(")").code()).toBe("x\nf()|)");
    expect(reader().accept("f($1)").undo().accept("f($1)").keys(")").code()).toBe("f()|");
  });

  it("is what closes in the language", () => {
    const language = EditorState.languageData.of(() => [
      { closeBrackets: { brackets: ["(", '"', '"""', "«", "»"] } },
    ]);
    expect(reader("", language).accept(`f("""$1""")`).keys('a""")').code()).toBe('f("""a""")|');
    expect(reader("", language).accept("«$1»").keys("»").code()).toBe("«»|");
    expect(reader("", language).accept("»$1«").keys("«").code()).toBe("»«|");
    expect(reader("", language).accept("[$1]").keys("]").code()).toBe("[]|]");
  });
});
