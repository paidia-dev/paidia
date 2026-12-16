/**
 * The features' editor parts (docs/plan.md D138), as a site's feature adds them: the model
 * extends each into every editor it mounts, after the site's `editorExtensions` and in the order
 * they were added, and makes each again when the editor's context changes. On an editor of the
 * site's own that offers `extend()`, over a state of `@codemirror/state` with no view.
 */
import { EditorState, type Extension, Facet, type TransactionSpec } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Channel } from "../../kernel/channel.ts";
import type { EngineState } from "../../kernel/engine.ts";
import type { Manifest } from "../../protocol/index.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import type { EditorContext, EditorPart, FeatureHost } from "../model/feature.ts";
import { createModel, type Model } from "../model/model.ts";
import type { PlaygroundOptions } from "../model/types.ts";
import { extender } from "./extend.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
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
  const made: { options: EditorOptions; values: () => readonly string[] }[] = [];
  const make = (options: EditorOptions): EditorAdapter => {
    let state = EditorState.create({ extensions: seen.of("own") });
    const dispatch = (spec: TransactionSpec) => {
      state = state.update(spec).state;
    };
    made.push({ options, values: () => state.facet(seen) });
    const editor: Partial<EditorAdapter> = {
      extend: extender(dispatch),
      text: () => options.doc,
      selection: () => ({ from: 0, to: 0 }),
      setReadOnly: () => {},
      setKeymap: async () => {},
      destroy: () => {},
    };
    return editor as EditorAdapter;
  };
  const last = () => made[made.length - 1];
  return { make, made, values: () => last()?.values() ?? [], options: () => last()?.options };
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
  ({ rung, codeStart }: EditorContext): Extension =>
    seen.of(`${name} ${rung} ${codeStart}`);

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

    // The code's start moved: each part is made again for it; nothing else called it again.
    editors.options()?.onPrefix?.(12);
    await vi.waitFor(() =>
      expect(editors.values()).toEqual(["own", "site", "first basic 12", "second basic 12"]),
    );
    expect(second).toHaveBeenCalledTimes(2);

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
    expect(second).toHaveBeenCalledTimes(3);

    // The site's extensions follow the rung as the parts do: none on `plain`, back on `basic`.
    model.update({ editor: "plain" });
    expect(editors.values()).toEqual(["own"]);
    model.update({ editor: "basic" });
    await vi.waitFor(() =>
      expect(editors.values()).toEqual(["own", "site", "first basic 0", "third basic 0"]),
    );
  });

  it("that fails to load is said once, and the editor goes on with the others", async () => {
    const model = modelOf();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    addPart(model, "acme.broken", {
      codemirror: { load: () => Promise.reject(new Error("offline")) },
    });
    addPart(model, "acme.fine", { codemirror: { load: async () => named("fine") } });
    const editors = siteEditors();
    await model.attach({} as HTMLElement, { editor: editors.make });
    await vi.waitFor(() => expect(editors.values()).toEqual(["own", "fine basic 0"]));
    model.update({ editor: "full" });
    await vi.waitFor(() => expect(editors.values()).toEqual(["own", "fine full 0"]));
    expect(errors).toHaveBeenCalledTimes(1);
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
