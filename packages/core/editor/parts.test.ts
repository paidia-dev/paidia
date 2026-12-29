/**
 * The features' editor parts (docs/plan.md D138), as a site's feature adds them: the model
 * extends each into every editor it mounts, after the site's `editorExtensions` and in the order
 * they were added, and makes each again when the editor's context changes. On an editor of the
 * site's own that offers `extend()`, over a state of `@codemirror/state` with no view. A part's
 * `lines` are called with the lines of the built-in field on `plain` (a stand-in here) and those
 * the core makes of the static code a page hands to `attach()` on `none` (D152).
 */
import { EditorState, type Extension, Facet, type TransactionSpec } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Channel } from "../../kernel/channel.ts";
import type { EngineState } from "../../kernel/engine.ts";
import type { Manifest } from "../../protocol/index.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import type { CodeLines, EditorContext, EditorPart, FeatureHost } from "../model/feature.ts";
import type { PlaygroundModel } from "../facade.ts";
import type { Model } from "../facade.ts";
import { createModel } from "../model/model.ts";
import type { PlaygroundOptions } from "../model/types.ts";
import { extender } from "./extend.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
/** The built-in field, as the `plain` rung loads it: a stand-in whose lines say which field made them. */
/** The lines of each plain field the mock made, in order. */
const plainLines = vi.hoisted(() => [] as { hidden: number }[]);
vi.mock("./plain.ts", () => {
  let fields = 0;
  return {
    createPlainEditor: (options: { doc: string }) => {
      const name = `field${++fields}`;
      // The field's lines: their one element is the field's name; `hidden` counts the lines hidden.
      const lines = {
        hidden: 0,
        elements: () => [name],
        hide: () => {
          lines.hidden++;
          return () => lines.hidden--;
        },
        number: () => 1,
        onChange: () => () => {},
        describe: () => () => {},
      };
      plainLines.push(lines);
      return {
        linesWith: () => lines,
        applyRemote: () => {},
        applyLocal: () => {},
        setText: () => {},
        text: () => options.doc,
        selection: () => ({ from: 0, to: 0 }),
        setReadOnly: () => {},
        setKeymap: async () => {},
        setPrefix: () => {},
        destroy: () => {},
      };
    },
  };
});
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const manifest = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [{ id: "w", serves: ["outputs"], variants: [] }],
  outputs: [],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
});

let rigs = 0;
function modelOf(options: Partial<PlaygroundOptions> = {}): Model {
  const engine = {
    state: { kind: "idle" } as EngineState,
    onState: () => () => {},
    downloadOf: () => ({ variant: 0, runtime: "wasm", bytes: 1 }),
    stuck: () => false,
    remoteWorkers: [],
    remote: undefined,
    channel: {} as Channel,
  };
  const scope = `parts-${++rigs}`;
  fakes.set(
    scope,
    fakeRegistry(async () => fakeLanguage({ manifest, engine: engine as never })),
  );
  const model = createModel({ language: "toy", code: "a", scope, editor: "basic", ...options });
  models.push(model);
  return model;
}

/** What the configuration gives the editor, in order. */
const seen = Facet.define<string>();

/** The site's own editor: a CodeMirror state with `extend()`, and the options it was made with. */
function siteEditors() {
  const made: {
    options: EditorOptions;
    values: () => readonly string[];
    /** Puts a text above the code. */
    above(text: string): void;
  }[] = [];
  const make = (options: EditorOptions): EditorAdapter => {
    let state = EditorState.create({ extensions: seen.of("own") });
    const dispatch = (spec: TransactionSpec) => {
      state = state.update(spec).state;
    };
    made.push({
      options,
      values: () => state.facet(seen),
      above: (insert) => dispatch({ changes: { from: 0, insert } }),
    });
    const editor: Partial<EditorAdapter> = {
      extend: extender(dispatch),
      readersCode: ({ doc }) => ({ from: doc.length, to: doc.length, numberedFrom: doc.length }),
      text: () => options.doc,
      selection: () => ({ from: 0, to: 0 }),
      setReadOnly: () => {},
      setKeymap: async () => {},
      destroy: () => {},
    };
    return editor as EditorAdapter;
  };
  const last = () => made[made.length - 1];
  return { make, made, values: () => last()?.values() ?? [], last };
}

/** A site's feature that adds `part`; the disposer of its part. */
function addPart(model: Model, name: string, part: EditorPart): () => void {
  let dispose = () => {};
  model.use({
    name,
    install(host: FeatureHost) {
      dispose = host.editor.part(part);
    },
  });
  return dispose;
}

const named =
  (name: string) =>
  ({ rung, readersCode }: EditorContext): Extension =>
    seen.compute(["doc"], (state) => `${name} ${rung} ${readersCode(state).from}`);

describe("a feature's editor part (D138)", () => {
  it("is extended into every editor in the order the parts were added, after the site's extensions, and follows its context", async () => {
    const model = modelOf({ editorExtensions: [seen.of("site")] });
    let loadFirst = () => {};
    // The first part's module loads last: it keeps its place before the second.
    addPart(model, "acme.first", {
      codemirror: {
        load: () =>
          new Promise((resolve) => {
            loadFirst = () => resolve(named("first"));
          }),
      },
    });
    const second = vi.fn(named("second"));
    const removeSecond = addPart(model, "acme.second", {
      codemirror: { load: async () => second },
    });
    const editors = siteEditors();
    await model.attach({} as HTMLElement, { editor: editors.make });
    await vi.waitFor(() => expect(editors.values()).toEqual(["own", "site", "second basic 0"]));
    loadFirst();
    await vi.waitFor(() =>
      expect(editors.values()).toEqual(["own", "site", "first basic 0", "second basic 0"]),
    );

    // The code's start moved: each part asks the editor's state again, and none is made again (D213).
    editors.last()?.above("x".repeat(12));
    expect(editors.values()).toEqual(["own", "site", "first basic 12", "second basic 12"]);
    expect(second).toHaveBeenCalledTimes(1);

    // A higher rung keeps the editor; a part added while it is mounted comes after the others.
    model.update({ editor: "full" });
    addPart(model, "acme.third", { codemirror: { load: async () => named("third") } });
    await vi.waitFor(() =>
      expect(editors.values()).toEqual([
        "own",
        "site",
        "first full 12",
        "second full 12",
        "third full 12",
      ]),
    );

    // A part taken away leaves the editor; a remade editor takes the others, its module not loaded again.
    removeSecond();
    expect(editors.values()).toEqual(["own", "site", "first full 12", "third full 12"]);
    model.update({ label: "Again" });
    await vi.waitFor(() => expect(editors.made).toHaveLength(2));
    await vi.waitFor(() =>
      expect(editors.values()).toEqual(["own", "site", "first full 0", "third full 0"]),
    );
    expect(second).toHaveBeenCalledTimes(2);

    // The site's extensions follow the rung as the parts do: none on `plain`, back on `basic`.
    model.update({ editor: "plain" });
    expect(editors.values()).toEqual(["own"]);
    model.update({ editor: "basic" });
    await vi.waitFor(() =>
      expect(editors.values()).toEqual(["own", "site", "first basic 0", "third basic 0"]),
    );
  });

  it("that does not load is said once, the editor goes on with the others, and a press in it asks again (D247)", async () => {
    const model = modelOf();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    let away = true;
    const load = async () => {
      if (away) throw new Error("offline");
      return named("late");
    };
    addPart(model, "acme.broken", { codemirror: { load } });
    addPart(model, "acme.fine", { codemirror: { load: async () => named("fine") } });
    const editors = siteEditors();
    const host = new EventTarget();
    await model.attach(host as HTMLElement, { editor: editors.make });
    await vi.waitFor(() => expect(editors.values()).toEqual(["own", "fine basic 0"]));
    model.update({ editor: "full" });
    await vi.waitFor(() => expect(editors.values()).toEqual(["own", "fine full 0"]));
    expect(errors.mock.calls).toEqual([
      ['the editor part of the feature "acme.broken" did not load: offline'],
    ]);
    away = false;
    host.dispatchEvent(new Event("pointerdown"));
    await vi.waitFor(() => expect(editors.values()).toEqual(["own", "late full 0", "fine full 0"]));
    errors.mockRestore();
  });

  it("comes after the site's extensions; extensions CodeMirror refuses are said, and the editor starts", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    // What a second copy of `@codemirror/state` gives: a value this copy does not know.
    const model = modelOf({ editorExtensions: [seen.of("site"), {}] });
    addPart(model, "acme.part", { codemirror: { load: async () => named("part") } });
    const editors = siteEditors();
    await model.attach({} as HTMLElement, { editor: editors.make });
    await vi.waitFor(() => expect(editors.values()).toEqual(["own", "part basic 0"]));
    expect(String(errors.mock.calls[0]?.[0])).toMatch(/two copies of @codemirror\/state/);
    expect(String(errors.mock.calls[0]?.[1])).toMatch(/Unrecognized extension value/);
    errors.mockRestore();
    const fine = modelOf({ editorExtensions: [seen.of("site")] });
    addPart(fine, "acme.part", { codemirror: { load: async () => named("part") } });
    const more = siteEditors();
    await fine.attach({} as HTMLElement, { editor: more.make });
    await vi.waitFor(() => expect(more.values()).toEqual(["own", "site", "part basic 0"]));
  });
});

describe("a feature's lines part (D152)", () => {
  it("is called with the static code's lines until an editor is there and on none, and with the field's on plain, at each mount and change of rung, its disposer first", async () => {
    const model = modelOf({ editor: "plain", code: "a\nb\nc" });
    const calls: string[] = [];
    let held: CodeLines | undefined;
    addPart(model, "acme.lines", {
      codemirror: { load: async () => named("cm") },
      lines: {
        load:
          async () =>
          (lines, { rung, disabled }) => {
            const first: unknown = lines.elements()[0];
            const name = typeof first === "string" ? first : "static";
            held = lines;
            calls.push(`on ${name} ${rung} ${[...disabled].join()}`);
            return () => calls.push(`off ${name}`);
          },
      },
    });
    // The static code's lines, as a view hands them: one element per line, drawn again on a change.
    const elements = [{ hidden: false }, { hidden: false }, { hidden: false }] as HTMLElement[];
    let drew = () => {};
    const shown = {
      elements: () => elements,
      onDraw: (listener: () => void) => {
        drew = listener;
        return () => {};
      },
    };
    const host = {} as HTMLElement;
    // `attach()` passes `lines` on.
    const attached = (model as unknown as PlaygroundModel).attach(host, { lines: shown });
    // A part that comes after the first drawing waits for the editor (D182), but one that moves nothing (D261).
    const late: string[] = [];
    for (const still of [undefined, true] as const)
      addPart(model, `acme.late${still ? "-still" : ""}`, {
        lines: {
          ...(still && { still }),
          load:
            async () =>
            (lines, { rung }) => {
              late.push(`${still ? "still" : "late"} ${lines.elements() === elements} ${rung}`);
              return () => {};
            },
        },
      });
    await attached;
    await vi.waitFor(() =>
      expect(calls).toEqual(["on static plain ", "off static", "on field1 plain "]),
    );
    expect(late.sort()).toEqual(["late false plain", "still false plain", "still true plain"]);

    // Down to none: the field's lines go, the core's of the static code come.
    model.update({ editor: "none" });
    await vi.waitFor(() => expect(calls.slice(3)).toEqual(["off field1", "on static none "]));
    expect(held?.elements()).toBe(elements);
    held?.hide(1, 1);
    expect(elements.map((e) => e.hidden)).toEqual([false, true, false]);
    expect([0, 1, 2].map((l) => held?.number(l))).toEqual([1, undefined, 2]);
    // The hidden line follows a change of the code, at the next drawing.
    model.code = "z\na\nb\nc";
    drew();
    expect(held?.number(2)).toBeUndefined();
    // A change of context calls the part again.
    model.update({ disable: ["hover"] });
    await vi.waitFor(() => expect(calls.slice(5)).toEqual(["off static", "on static none hover"]));
    // Up to plain: the static code's lines until the new field is there, then the field's.
    model.update({ editor: "plain" });
    await vi.waitFor(() =>
      expect(calls.slice(7)).toEqual([
        "off static",
        "on static plain hover",
        "off static",
        "on field2 plain hover",
      ]),
    );
    // A site's own editor gives no lines on plain: the static code's until it is there.
    const editors = siteEditors();
    model.detach();
    await model.attach(host, { editor: editors.make });
    await vi.waitFor(() => expect(editors.made.length).toBeGreaterThan(0));
    expect(calls.slice(11)).toEqual(["off field2", "on static plain hover", "off static"]);
    // Back to none: the static code's lines stay with the host after the detach.
    model.update({ editor: "none" });
    await vi.waitFor(() => expect(calls.slice(14)).toEqual(["on static none hover"]));
    model.detach();
    expect(calls.slice(15)).toEqual(["off static"]);
  });

  it("hides nothing while the document is foreign, and shows every hidden line when it becomes foreign, on plain and none", async () => {
    for (const rung of ["plain", "none"] as const) {
      const model = modelOf({ editor: rung, code: "a\nb\nc" });
      let held: CodeLines | undefined;
      addPart(model, "acme.lines", {
        lines: {
          load: async () => (lines) => {
            held = lines;
            return () => {};
          },
        },
      });
      const elements = [{ hidden: false }, { hidden: false }, { hidden: false }] as HTMLElement[];
      const shown = { elements: () => elements, onDraw: () => () => {} };
      await (model as unknown as PlaygroundModel).attach({} as HTMLElement, { lines: shown });
      await vi.waitFor(() => expect(held).toBeDefined());
      /** How many lines are hidden now, on this rung. */
      const hiddenNow = () =>
        rung === "plain"
          ? (plainLines.at(-1)?.hidden ?? 0)
          : elements.filter((e) => e.hidden).length;
      held?.hide(1, 1);
      expect(hiddenNow(), rung).toBe(1);
      // A share link's text: what a part hid shows again, and it hides nothing more.
      model.loadText("x\ny\nz", { provenance: "foreign" });
      expect(hiddenNow(), rung).toBe(0);
      held?.hide(0, 0);
      expect(hiddenNow(), rung).toBe(0);
      model.detach();
    }
  });
});
