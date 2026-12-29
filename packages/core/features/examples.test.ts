/**
 * An example of the package that has more than its code (docs/plan.md D263), over the echo fixture's worker under Node
 * (`node-rig.ts`): what the playground and a run get of it, when the page's own parts come back, and what the store and
 * a link keep. The menu is in `tests/controls.spec.ts`.
 */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isolateHistory, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { EditorState, Transaction } from "@codemirror/state";
import { diffText, type TextChange } from "../changes.ts";
import { clearHistory, noteOf, noting, undoHistory } from "../editor/history.ts";
import type { EditorAdapter, EditorOptions, HistoryNote } from "../editor.ts";
import { exampleParts } from "../examples.ts";
import { createPlayground, type PlaygroundModel } from "../facade.ts";
import { fakeRegistry } from "../kernel-fake.ts";
import { createModel } from "../model/model.ts";
import type { PlaygroundOptions } from "../model/types.ts";
import type { Manifest } from "../../protocol/index.ts";
import { openedOf, reopen } from "../opened.ts";
import { type Program, encodeProgram, webStorage } from "../storage.ts";
import { type ExamplesApi, examples as feature } from "./examples.ts";
import { input } from "./input.ts";
import { echoLanguage } from "./node-rig.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

/** The package's files: each holds its own name, but for those in `answers`. */
const answers = new Map<string, string | Response | Promise<string>>();
const hash = (path: string) => createHash("sha256").update(`in ${path}`).digest("hex");
const file = (path: string) => ({ path, hash: hash(path) });
const EXAMPLES: Manifest["examples"] = [
  { name: "Plain", ...file("plain.echo") },
  { name: "Reads", ...file("reads.echo"), stdin: file("reads.in") },
  {
    name: "Whole",
    ...file("whole.echo"),
    setup: "whole.set",
    tests: "whole.tests",
    files: [{ path: "a.txt", source: "whole.txt" }],
    stdin: file("whole.in"),
    argv: ["-v", "two words"],
    hashes: Object.fromEntries(
      ["whole.set", "whole.tests", "whole.txt"].map((path) => [path, hash(path)]),
    ),
  },
  { name: "Unhashed", ...file("plain.echo"), setup: "whole.set" },
  { name: "0", ...file("plain.echo"), argv: ["zero"] },
];

let warned: string[] = [];
const models: PlaygroundModel[] = [];
beforeEach(() => {
  warned = [];
  vi.spyOn(console, "warn").mockImplementation((text: string) => void warned.push(text));
  vi.stubGlobal("fetch", async (url: URL) => {
    const path = url.pathname.split("/").at(-1) ?? "";
    const answer = (await answers.get(path)) ?? `in ${path}`;
    return typeof answer === "string" ? new Response(answer) : answer.clone();
  });
});
afterEach(() => {
  for (const model of models.splice(0)) model.dispose();
  answers.clear();
  vi.unstubAllGlobals();
});

let scopes = 0;
async function open(
  options: Partial<PlaygroundOptions> = {},
  examples = EXAMPLES,
  before = (_made: PlaygroundModel) => {},
) {
  const scope = `examples-${++scopes}`;
  const language = (await echoLanguage()) as { manifest: Manifest };
  language.manifest = Object.freeze({ ...language.manifest, examples });
  fakes.set(
    scope,
    fakeRegistry(async () => language),
  );
  const model = createPlayground({ code: "the page's", language: "echo", scope, ...options });
  vi.spyOn(model.packages, "language").mockResolvedValue(language as never);
  models.push(model);
  before(model);
  await model.ready;
  await vi.waitFor(() => expect(model.state.package).toBe("loaded"));
  return { model, examples: (await model.feature("examples").catch(() => {})) as ExamplesApi };
}

/** What the playground has beside the code: nothing of what is empty. */
function beside(model: PlaygroundModel) {
  const { setup, tests, files = [], input } = model.snapshot;
  const { stdin, argv, kinds = [] } = input["run"] ?? {};
  return Object.fromEntries(
    Object.entries({
      ...{ setup, tests, stdin, argv },
      files: files.map(({ name, text }) => `${name}: ${text}`).join(),
      kinds: kinds.join(),
    }).filter(([, value]) => value),
  );
}
const WHOLE = {
  setup: "in whole.set",
  tests: "in whole.tests",
  files: "a.txt: in whole.txt",
  stdin: "in whole.in",
  argv: '-v "two words"',
  kinds: "stdin,argv",
};
/** Once the features that draw the parts are there. */
const has = (model: PlaygroundModel, parts: object) =>
  vi.waitFor(() => expect(beside(model)).toEqual(parts));
const code = (model: PlaygroundModel, insert: string) =>
  model.applyChanges([{ from: 0, to: model.code.length, insert }], { provenance: "reader" });

describe("an example that has more than its code (D263)", () => {
  it("is opened with all of it, and another one, Undo or the page takes it away again", async () => {
    const { model, examples } = await open();
    // `Reads` brings its field, as this page shows none; a file that the manifest vouches for in no way is not taken.
    const offered = [
      { id: "0", name: "Plain", code: "in plain.echo" },
      { id: "1", name: "Reads", code: "in reads.echo", parts: "Reads" },
      { id: "name:Whole", name: "Whole", code: "in whole.echo", parts: "Whole" },
      { id: "name:0", name: "0", code: "in plain.echo", parts: "0" },
    ];
    expect(await examples.offered()).toEqual(offered);
    expect((await examples.list()).map(({ name }) => name)).toEqual(["Plain", "Reads"]);

    // The list is another where the page has a field, and the ids are the same.
    const asked = vi.fn();
    const off = examples.onOffered(asked);
    model.update({ inputs: ["stdin", "argv"] });
    expect(asked).toHaveBeenCalledOnce();
    expect((await examples.offered()).map(({ id }) => id)).toEqual(offered.map(({ id }) => id));
    model.update({ inputs: [] });
    off();

    expect(await examples.open("name:Whole")).toBe(true);
    expect(model.code).toBe("in whole.echo");
    await has(model, WHOLE);
    const { outputs } = await model.run("run");
    const shown = JSON.stringify(outputs["run"]?.items);
    for (const part of ["in whole.echo", "a.txt", "in whole.in", "two words"])
      expect(shown).toContain(part);

    model.update({ prelude: "the page's own", setup: "the page's, since" });
    expect(await examples.open("0")).toBe(true);
    await has(model, { setup: "the page's, since" });
    expect(model.prelude).toBe("the page's own");
  }, 30000);

  it("puts its input and its arguments in fields that the reader had filled, and Undo gives those back", async () => {
    const { model, examples } = await open({ inputs: true, stdin: "the page's input" });
    const input = await model.feature("input");
    input.set("run", { argv: "typed" });
    await model.attach({} as HTMLElement, { editor: historyEditor().make });
    await examples.open("name:Whole");
    expect(beside(model)).toMatchObject({ stdin: "in whole.in", argv: '-v "two words"' });
    model.undo();
    expect(model.code).toBe("the page's");
    await vi.waitFor(() =>
      expect(beside(model)).toMatchObject({ stdin: "the page's input", argv: "typed" }),
    );
  }, 30000);

  it("is not offered beside parts that the page gives, nor opened there by its name", async () => {
    const { kept, storage } = store();
    const files = [{ name: "main", text: "in whole.echo" }];
    kept.set("other", JSON.stringify({ language: "echo", files, example: "Whole" }));
    const { model, examples } = await open({
      ...{ tests: "the page's", inputs: ["stdin"], storage, storageKey: "k" },
    });
    expect((await examples.offered()).map(({ id }) => id)).toEqual(["0", "1"]);
    expect(await examples.open("name:Whole")).toBe(false);
    await (await model.feature("storage")).openKey("other", "");
    expect(model.tests).toBe("the page's");
    expect(model.state.exampleFailed).toBe(true);
    expect(warned.join()).toContain('the example "Whole" is its code alone');
    await examples.open("0");
    expect(model.state.exampleFailed).toBeUndefined();
  });

  it("leaves to the page what the page names while it is open, also where both say the same", async () => {
    const { model, examples } = await open();
    await examples.open("name:Whole");
    model.update({ inputs: ["stdin", "argv"] });
    model.update({ code: "the page's, since", setup: "in whole.set" });
    await has(model, { setup: "in whole.set", kinds: "stdin,argv" });
  });

  it("is its code alone, and says so, in a model without what shows its files", async () => {
    await open();
    const bare = createModel({ code: "", language: "echo", scope: `examples-${scopes}` });
    models.push(bare as PlaygroundModel);
    bare.use(input);
    const its = bare.use(feature);
    expect(await its.open("name:Whole")).toBe(true);
    expect([bare.code, bare.setup, bare.state.exampleFailed]).toEqual([
      ...["in whole.echo", undefined, true],
    ]);
  });

  it("is left out alone where its code is not to be had, and says that its files are on their way", async () => {
    answers.set("reads.echo", new Response("", { status: 404 }));
    const { model, examples } = await open();
    expect((await examples.offered()).map(({ name }) => name)).toEqual(["Plain", "Whole", "0"]);
    expect(warned.join()).toContain("left out of the menu");
    let arrive = (_text: string) => {};
    answers.set("whole.txt", new Promise((resolve) => (arrive = resolve)));
    const opened = examples.open("name:Whole");
    await vi.waitFor(() => expect(model.state.exampleLoading).toBe("Whole"));
    arrive("in whole.txt");
    expect(await opened).toBe(true);
    expect(model.state.exampleLoading).toBeUndefined();
  });
});

/** The editor's history over CodeMirror's own, without a view. */
function historyEditor() {
  let state = EditorState.create();
  let told: EditorOptions | undefined;
  const text = () => state.doc.toString();
  const dispatch = (tr: Transaction) => {
    state = tr.state;
    const note = noteOf(tr);
    const remote = tr.annotation(Transaction.remote) === true;
    const changes: TextChange[] = [];
    tr.changes.iterChanges((from, to, _from, _to, insert) =>
      changes.push({ from, to, insert: insert.toString() }),
    );
    if (!remote && (note || tr.docChanged))
      told?.onLocalChange?.({ changes, text: text(), typed: false, note });
    if (tr.docChanged) told?.onChange?.({ text: text(), remote });
  };
  const step = (changes: readonly TextChange[], note?: HistoryNote) =>
    dispatch(
      state.update({ changes, effects: noting(note), annotations: isolateHistory.of("full") }),
    );
  const editor: Partial<EditorAdapter> = {
    text,
    selection: () => ({ from: 0, to: 0 }),
    destroy: () => {},
    applyRemote: (changes) =>
      dispatch(
        state.update({
          changes,
          annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
        }),
      ),
    applyLocal: step,
    setText: (next, note) => next !== text() && step(diffText(text(), next), note),
    clearHistory: () => clearHistory((spec) => dispatch(state.update(spec))),
    // One without it is made anew for other hidden code, and its history is gone.
    setPrefix: () => {},
    history: {
      get undoable() {
        return undoDepth(state) > 0;
      },
      get redoable() {
        return redoDepth(state) > 0;
      },
      undo: () => void undo({ state, dispatch }),
      redo: () => void redo({ state, dispatch }),
    },
  };
  return {
    make: (given: EditorOptions) => {
      told = given;
      state = EditorState.create({ doc: given.doc, extensions: undoHistory });
      return editor as EditorAdapter;
    },
    type: () => step([{ from: text().length, to: text().length, insert: "!" }]),
  };
}

/** Web Storage that lives as long as the test. */
function store() {
  const kept = new Map<string, string>();
  const web = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
    key: (i: number) => [...kept.keys()][i] ?? null,
    get length() {
      return kept.size;
    },
  };
  const program = (key: string) => JSON.parse(kept.get(key) ?? "{}") as Program;
  return { kept, program, storage: webStorage({ store: web, prefix: "" }) };
}

describe("the parts, the name and what is kept follow the code", () => {
  const PAGE = "the page's";
  const text = "in whole.echo";
  /** Each text with what was typed after it. A step from before the site wrote in its place may make one of two: no such. */
  const ONE = /^(in whole\.echo|in plain\.echo|the page's|the site's(, since)?)(!| # theirs)*$/;
  /** The example that `code` belongs to, by its text; that it `says`, where the text is of two. */
  const nameIn = (code = "", says?: string) =>
    ONE.test(code) ? (code.startsWith(text) ? "Whole" : undefined) : says;

  /** What the playground and the store are after one way of `names`, and after each two that follow it. */
  async function walk(first: string, options: Partial<PlaygroundOptions>, kept: () => Program[]) {
    const editor = historyEditor();
    const make = async () => {
      const its = await open(options);
      await its.model.attach({} as HTMLElement, { editor: editor.make });
      return its;
    };
    let { model, examples } = await make();
    let typed = 0;
    // Each with the code that is there then, where that does not depend on what came before.
    const WAYS: Record<string, () => unknown> = {
      whole: async () => {
        expect(await examples.open("name:Whole")).toBe(true);
        // Under its key there may be another text: what was typed after a Reset.
        if (!options.storage) expect(model.code).toBe(text);
      },
      plain: async () => {
        expect(await examples.open("0")).toBe(true);
      },
      undo: () => model.undo(),
      redo: () => model.redo(),
      reset: async () => {
        await model.reset();
        expect(model.code).toMatch(/^the (page|site)'s/);
      },
      undoReset: () => model.undoReset(),
      loadText: () => model.loadText("the site's"),
      update: () => model.update({ code: "the site's, since" }),
      // An option as the example has it in its place: it is the page's from then on.
      echo: () => model.loadText(model.code),
      script: () =>
        model.applyChanges([
          { from: model.code.length, to: model.code.length, insert: " # theirs" },
        ]),
      type: () => editor.type(),
      field: async () => (await model.feature("input")).set("run", { argv: `typed ${++typed}` }),
      // As the element does where an attribute changes that a model cannot take in place.
      remake: async () => {
        const [code, opened] = [model.code, openedOf(model)];
        model.dispose();
        ({ model, examples } = await make());
        model.loadText(code);
        void exampleParts(model, opened.example);
        reopen(model, opened);
      },
    };
    const ownKey = async () => (await model.feature("storage")).openKey("k", PAGE);
    if (options.storage) Object.assign(WAYS, { ownKey });
    const names = Object.keys(WAYS);
    const steps = names.flatMap((a) => names.flatMap((b) => [first, a, b]));
    let reached = 0;
    /** The site wrote since the history began. */
    let written = false;
    const wrong: string[] = [];
    for (const [i, name] of steps.entries()) {
      const before = openedOf(model).id;
      await WAYS[name]?.();
      const isOther = openedOf(model).id !== before;
      if (/^(loadText|update)$/.test(name)) written = true;
      else if (name === "remake" || (options.storage && /^(whole|plain|ownKey)$/.test(name)))
        written = false;
      const { undo = false, redo = false } = model.snapshot.history ?? {};
      if ((!written && !ONE.test(model.code)) || (isOther && (undo || redo)))
        wrong.push(`${steps.slice(Math.max(0, i - 4), i + 1).join(", ")}: ${model.code}, of two`);
      // What an Undo brings comes once the editor's change is over.
      await new Promise((done) => setTimeout(done));
      if (options.storage) await (await model.feature("storage")).flush();
      if (wrong.length > 5) break;
      const whole = nameIn(model.code, openedOf(model).example);
      if (ONE.test(model.code) && whole) reached++;
      const its = whole
        ? { setup: "in whole.set", tests: "in whole.tests", files: 1, name: "Whole" }
        : { setup: "", tests: "", files: 0, name: undefined };
      const now = () => {
        const { setup = "", tests = "", files = [], state } = model.snapshot;
        return {
          ...{ setup, tests, files: files.length, name: openedOf(model).example },
          failed: state.exampleFailed,
          kept: kept().filter(
            ({ files: [main], example }) => nameIn(main?.text, example) !== example,
          ),
        };
      };
      // Again until then: the feature that shows files comes with the first of them.
      await vi
        .waitFor(() => expect(now()).toEqual({ ...its, failed: undefined, kept: [] }), 300)
        .catch(() =>
          wrong.push(
            `${steps.slice(Math.max(0, i - 4), i + 1).join(", ")}: ${model.code} ${JSON.stringify(now())}`,
          ),
        );
    }
    expect(wrong).toEqual([]);
    // After more than the first of each three.
    expect(reached).toBeGreaterThan(steps.length / 2);
  }

  it("when an example is opened and any two of the ways in which a text comes follow", async () => {
    await walk("whole", {}, () => []);
  }, 120000);

  it("and so does the store", async () => {
    const { kept, program, storage } = store();
    await walk("whole", { storage, storageKey: "k" }, () => [...kept.keys()].map(program));
  }, 120000);

  it("with nothing of before to undo where the same is opened again after a Reset", async () => {
    const { model, examples } = await open({ storage: store().storage, storageKey: "k" });
    await model.attach({} as HTMLElement, { editor: historyEditor().make });
    for (const _ of [1, 2]) {
      await examples.open("0");
      expect(model.undo()).toBe(false);
      await model.reset();
    }
  });

  it("with its input and arguments, which an undone Reset brings back too", async () => {
    const { model, examples } = await open({ inputs: ["argv"], argv: "page" });
    await examples.open("name:Whole");
    await model.reset();
    await has(model, { argv: "page", kinds: "argv" });
    expect(await model.undoReset()).toBe(true);
    await has(model, { ...WHOLE, kinds: "argv,stdin" });
  });
});

describe("a program that belongs to one", () => {
  const link = async (program: Partial<Program>) => {
    const packed = await encodeProgram({
      language: "echo",
      files: [{ name: "main", text: "linked" }],
      ...program,
    });
    vi.stubGlobal("location", { href: "https://site.test/", hash: `#pg.a=${packed}` });
  };

  it("names it in a link, which brings no part of its own, and its text stays a stranger's", async () => {
    await link({ example: "Whole", input: { run: { stdin: "typed" } }, setup: "theirs" } as object);
    const { model, examples } = await open({ id: "a", share: true });
    await vi.waitFor(() => expect(model.code).toBe("linked"));
    await has(model, { ...WHOLE, stdin: "typed" });
    expect(model.provenance).toBe("foreign");
    expect(examples.carried()).toBe("Whole");
    const shared = await (await model.feature("share")).shareLink();
    vi.stubGlobal("location", { href: shared, hash: new URL(shared).hash });
    const { model: next } = await open({ id: "a", share: true });
    await vi.waitFor(() => expect(next.code).toBe("linked"));
    await has(next, { ...WHOLE, stdin: "typed" });
  }, 30000);

  it("is its code alone, and the page says so, where the package has no such example any more", async () => {
    await link({ example: "Older" });
    const { model } = await open({ id: "a", share: true });
    await vi.waitFor(() => expect(model.code).toBe("linked"));
    await has(model, {});
    expect(model.state.exampleFailed).toBe(true);
    await model.reset();
    expect(model.state.exampleFailed).toBeUndefined();
  }, 30000);

  it("keeps the name where the file of the feature does not load, which is asked for again", async () => {
    await link({ example: "Whole" });
    const { model } = await open({ id: "a", share: true }, EXAMPLES, (made) => {
      const { feature } = made;
      vi.spyOn(made, "feature").mockImplementation((name) =>
        name === "examples" ? Promise.reject(new Error("no such file")) : feature.call(made, name),
      );
    });
    await vi.waitFor(() => expect(model.code).toBe("linked"));
    expect([model.state.exampleFailed, openedOf(model).example]).toEqual([true, "Whole"]);
    vi.mocked(model.feature).mockRestore();
    // The next turn to the playground, whether the link's program may run or not.
    await model.run("run").catch(() => {});
    await has(model, WHOLE);
    expect(model.state.exampleFailed).toBeUndefined();
  }, 30000);

  it("gets nothing that the manifest does not vouch for", async () => {
    await link({ example: "Unhashed" });
    const { model, examples } = await open({ id: "a", share: true });
    await vi.waitFor(() => expect(model.code).toBe("linked"));
    expect(model.state.exampleFailed).toBe(true);
    expect(warned.join()).toContain("no hash");
    // A file that is not the one of its hash, also where an example without one had it first.
    await link({ example: "Whole" });
    answers.set("whole.txt", "tampered with");
    const loose = [...EXAMPLES, { name: "Loose", path: "whole.txt" }];
    const { model: next, examples: its } = await open({ id: "a", share: true }, loose);
    await vi.waitFor(() => expect(next.code).toBe("linked"));
    expect((await its.offered()).at(-1)?.code).toBe("tampered with");
    expect(await its.open("name:Whole")).toBe(true);
    expect(next.state.exampleFailed).toBe(true);
    for (const one of [model, next]) await has(one, {});
    expect(await examples.open("name:Unhashed")).toBe(false);
  }, 30000);

  it("loses what the link chose once the site writes the code, or calls the link's its own", async () => {
    await link({ example: "Whole", input: { run: { stdin: "theirs" } } } as object);
    for (const given of ["the site's", "linked"]) {
      const { model } = await open({ id: "a", share: true });
      await vi.waitFor(() => expect(model.code).toBe("linked"));
      await has(model, { ...WHOLE, stdin: "theirs" });
      model.loadText(given, { provenance: "site" });
      expect(model.provenance).toBe("site");
      await has(model, {});
    }
  }, 30000);

  it("is kept with its name, and opening one or a Reset overwrites no other program", async () => {
    const { program, storage: its } = store();
    const text = (key: string) => program(key).files?.[0]?.text;
    const options = { storage: its, storageKey: "k" };
    const { model, examples } = await open(options);
    const storage = await model.feature("storage");
    code(model, "the reader's work");
    await storage.flush();
    await examples.open("name:Whole");
    await has(model, WHOLE);
    code(model, "edited");
    await storage.flush();
    expect(program("k:name:Whole")).toMatchObject({ example: "Whole" });

    // The page's own program, and the example as it was left.
    await storage.openKey("k", "the page's");
    expect(model.code).toBe("the reader's work");
    await has(model, {});
    await examples.open("name:Whole");
    expect(model.code).toBe("edited");
    await has(model, WHOLE);

    // The key stays the example's: what the reader has under their own is not on the screen.
    await model.reset();
    code(model, "typed after it");
    await storage.flush();
    expect([text("k"), text("k:name:Whole")]).toEqual(["the reader's work", "typed after it"]);
    const { model: next } = await open(options);
    await vi.waitFor(() => expect(next.code).toBe("the reader's work"));
    await has(next, {});
  }, 30000);
});
