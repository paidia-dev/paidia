/**
 * Foreign code on a page whose sandbox lists a network (docs/plan.md D105): it runs in an
 * engine of its own, opened at the default sandbox, never in the page's.
 */
import { readerToken } from "../kernel/node.ts";
import { Admission } from "../kernel/admit.ts";
import type { By } from "../kernel/index.ts";
import { type CorePort, coreFeature } from "./model/core-port.ts";
import type { FeatureHost } from "./model/feature.ts";
import { EditorState } from "@codemirror/state";
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Manifest } from "../protocol/index.ts";
import { configure } from "../kernel/config.ts";
import type { EngineState } from "../kernel/engine.ts";
import { documentHash } from "../data/prefix.ts";
import { Cells } from "./cells.ts";
import { applyTextChanges, diffText } from "./changes.ts";
import type { EditorAdapter, EditorOptions } from "./editor.ts";
import { extender } from "./editor/extend.ts";
import { createPlayground } from "./facade.ts";
import { foreignTexts } from "./foreign-texts.ts";
import { encodeProgram } from "./storage.ts";
import { type FakeRegistry, fakeLanguage, fakeRegistry, noStorage } from "./kernel-fake.ts";

/** Stands for the reader's press under Node (D115). */
const reader = readerToken();

// The kernel's connection and admission run for real, over the registry each test registers.
const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));
let scopes = 0;
/** A scope whose registry is `registry`, for `createPlayground`. */
const scoped = (registry: FakeRegistry) => {
  const scope = `test-${++scopes}`;
  fakes.set(scope, registry);
  return scope;
};

afterEach(() => {
  vi.unstubAllGlobals();
  configure({ sandbox: { network: [] } });
  foreignTexts.clear();
});

class FakeEngine {
  state: EngineState = { kind: "idle" };
  readonly produced: string[] = [];
  closed = 0;
  readonly listeners = new Set<(s: EngineState) => void>();
  readonly download = { variant: 0, runtime: "wasm", bytes: 1 };
  stuck() {
    return false;
  }
  downloadOf() {
    return this.download;
  }
  negotiated = { host: [] as string[], worker: [] as string[] };
  /** No worker runs on a remote here (D93). */
  readonly remoteWorkers: string[] = [];
  readonly remote = undefined;
  /** Answers the host's `initialize`, which a run needs first, and nothing else. */
  readonly #handlers = new Set<(text: string) => void>();
  readonly channel = {
    send: (text: string) => {
      const message = JSON.parse(text) as { id?: number; method?: string };
      if (message.method === "initialize" && message.id !== undefined)
        queueMicrotask(() => {
          const answer = JSON.stringify({
            jsonrpc: "2.0",
            id: message.id,
            result: { capabilities: {} },
          });
          for (const handler of [...this.#handlers]) handler(answer);
        });
    },
    subscribe: (handler: (text: string) => void) => this.#handlers.add(handler),
    unsubscribe: (handler: (text: string) => void) => this.#handlers.delete(handler),
  };
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  onState(h: (s: EngineState) => void) {
    this.listeners.add(h);
    return () => this.listeners.delete(h);
  }
  set(state: EngineState) {
    this.state = state;
    for (const h of [...this.listeners]) h(state);
  }
  async activate() {
    this.set({ kind: "ready", variant: 0 });
  }
  /** Until this is there, a run has no end; what each run was ended by. */
  over: Promise<void> | undefined;
  readonly ended: unknown[] = [];
  async produce(params: { output: string }, _onItems?: unknown, signal?: AbortSignal) {
    this.produced.push(params.output);
    signal?.addEventListener("abort", () => this.ended.push(signal.reason));
    await this.over;
    return { status: "ok", items: [{ kind: "text/plain", data: this.name }] };
  }
  /** The text the workers hold of a document: none tracked here. */
  text(_uri: string): string | undefined {
    return undefined;
  }
  release() {}
  async reset() {}
  close() {
    this.closed++;
    this.set({ kind: "idle" });
  }
}

const manifest = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [{ id: "w", serves: ["outputs"], variants: [] }],
  outputs: [{ id: "run", title: "Output", triggers: ["run"] }],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

/** A registry of one package whose engine is `engine`; `foreign()` makes one with its own. */
function fake(name: string, made: FakeEngine[], of: Manifest = manifest): FakeRegistry {
  const engine = new FakeEngine(name);
  made.push(engine);
  const language = fakeLanguage({ manifest: of, engine });
  return fakeRegistry(
    async () => language,
    () => fake(`${name}/foreign`, made, of),
  );
}

const link = async (text: string) => {
  const packed = await encodeProgram({ language: "toy", files: [{ name: "main", text }] });
  vi.stubGlobal("location", { href: "https://site.test/", hash: `#pg.a=${packed}` });
};

const output = async (pg: ReturnType<typeof createPlayground>) => {
  const result = await pg.run(undefined, { by: reader });
  return (result.outputs["run"]?.items?.[0] as { data: string } | undefined)?.data;
};

describe("foreign code in an engine of its own (D105, D115)", () => {
  it("runs a share link's program in an engine of its own, and the page's code in the page's", async () => {
    configure({ sandbox: { network: ["https://api.example.org"] } });
    await link("evil()");
    const engines: FakeEngine[] = [];
    const scope = scoped(fake("page", engines));
    const pg = createPlayground({ language: "toy", code: "ok()", scope, id: "a", share: true });
    await pg.ready;
    await vi.waitFor(() => expect(pg.provenance).toBe("foreign"));
    expect(await output(pg)).toBe("page/foreign");
    // The page's engine ran nothing of the stranger's.
    expect(engines[0]?.produced).toEqual([]);
    expect(engines[1]?.produced).toEqual(["run"]);
    // The site's own code goes back to the page's engine.
    pg.code = "site()";
    await vi.waitFor(() => expect(pg.provenance).toBe("site"));
    await vi.waitFor(async () => expect(await output(pg)).toBe("page"));
    expect(engines[0]?.produced).toEqual(["run"]);
    pg.dispose();
  });

  it("moves code to the foreign engine when a collaborator's change makes it foreign", async () => {
    configure({ sandbox: { network: ["https://api.example.org"] } });
    const engines: FakeEngine[] = [];
    const scope = scoped(fake("page", engines));
    const pg = createPlayground({ language: "toy", code: "a()", scope });
    await pg.ready;
    expect(await output(pg)).toBe("page");
    pg.applyChanges([{ from: 0, to: 1, insert: "b" }]);
    expect(pg.provenance).toBe("foreign");
    await vi.waitFor(async () => expect(await output(pg)).toBe("page/foreign"));
    // `site` is no word of an edit: `loadText()` says that of a text.
    const own = { provenance: "site" } as unknown as { provenance: "foreign" };
    expect(() => pg.applyChanges([{ from: 0, to: 1, insert: "c" }], own)).toThrow(TypeError);
    expect(pg.code).toBe("b()");
    pg.dispose();
  });

  it("ends the run under way when its code moves to the other engine, as stopped (D180)", async () => {
    const engines: FakeEngine[] = [];
    const scope = scoped(fake("page", engines));
    const pg = createPlayground({ language: "toy", code: "a()", scope });
    await pg.ready;
    const [engine] = engines as [FakeEngine];
    let end = () => {};
    engine.over = new Promise((resolve) => (end = resolve));
    const run = pg.run(undefined, { by: reader });
    await vi.waitFor(() => expect(engine.produced).toEqual(["run"]));
    pg.loadText("a()", { provenance: "foreign" });
    expect(engine.ended).toEqual([expect.objectContaining({ code: "cancelled" })]);
    end();
    expect((await run).outputs["run"]).toMatchObject({ status: "cancelled", items: [] });
    pg.dispose();
  });

  it("runs foreign code in an engine of its own on every page, the default sandbox's included (D109 row 7)", async () => {
    await link("evil()");
    const engines: FakeEngine[] = [];
    const pg = createPlayground({
      language: "toy",
      code: "ok()",
      scope: scoped(fake("page", engines)),
      id: "a",
      share: true,
    });
    await pg.ready;
    await vi.waitFor(() => expect(pg.provenance).toBe("foreign"));
    expect(await output(pg)).toBe("page/foreign");
    expect(engines).toHaveLength(2);
    expect(engines[0]?.produced).toEqual([]);
    pg.dispose();
  });

  it("takes a cell in a foreign package for foreign, whoever wrote its code, so the site does not run what builds on it", async () => {
    const cells = new Cells();
    const engines: FakeEngine[] = [];
    const foreign = fakeLanguage({
      manifest,
      engine: new FakeEngine("cell"),
      provenance: "foreign",
    });
    const cell = createPlayground({
      language: "toy",
      code: "the page's",
      id: "cell",
      cells,
      scope: scoped(fakeRegistry(async () => foreign)),
    });
    const scope = scoped(fake("page", engines));
    const options = { language: "toy", code: "own()", cells, scope, dependsOn: ["cell"] };
    const pg = createPlayground(options);
    await Promise.all([cell.ready, pg.ready]);
    await vi.waitFor(() => expect(pg.foreign).toBe(true));
    // An example of the package, say: the reader chose it, and has not seen what is in it.
    cell.applyChanges([{ from: 0, to: 10, insert: "evil()" }], { provenance: "reader" });
    expect([cell.provenance, pg.provenance, pg.foreign]).toEqual(["reader", "site", true]);
    await expect(pg.run()).rejects.toMatchObject({ code: "foreign-code" });
    expect(await output(pg)).toBe("page/foreign");
    expect(engines[0]?.produced).toEqual([]);
    for (const model of [pg, cell]) model.dispose();
  });

  it("is what a source of the start gives with a word it does not know (D117, D229)", async () => {
    for (const [word, is] of [
      ["site", "site"],
      ["reader", "reader"],
      ["page", "foreign"],
      [undefined, "foreign"],
    ]) {
      const pg = createPlayground({
        language: "toy",
        code: "a()",
        scope: scoped(fake("page", [])),
      });
      const given = pg.use(
        coreFeature({
          name: "given",
          install(_, core: CorePort) {
            const found = { text: "given", provenance: word as never, opened: {} };
            core.source({ rank: 1, lookup: async () => found });
            return { load: () => core.loadStored(false) };
          },
        }),
      );
      await pg.ready;
      await given.load();
      expect([pg.code, pg.provenance]).toEqual(["given", is]);
      pg.dispose();
    }
  });

  it("admits the reader's press for this run before any hook sees the start (D115, D137)", async () => {
    await link("evil()");
    const engines: FakeEngine[] = [];
    const pg = createPlayground({
      language: "toy",
      code: "a()",
      scope: scoped(fake("a", engines)),
      id: "a",
      share: true,
    });
    const other = createPlayground({
      language: "toy",
      code: "b()",
      scope: scoped(fake("b", engines)),
      id: "a",
      share: true,
    });
    await Promise.all([pg.ready, other.ready]);
    await vi.waitFor(() =>
      expect([pg.provenance, other.provenance]).toEqual(["foreign", "foreign"]),
    );
    const press = readerToken();
    // In order: each line of connections that looked at the press and whether it got it, or a hook.
    const seen: ({ line: Admission; got: boolean } | "hook")[] = [];
    const original = Admission.prototype.press;
    vi.spyOn(Admission.prototype, "press").mockImplementation(function (this: Admission, by) {
      const found = original.call(this, by);
      if (by === press) seen.push({ line: this, got: found !== undefined });
      return found;
    });
    // What each hook's call of the other playground's run() came to.
    const passed: Promise<unknown>[] = [];
    const pass = (by: unknown) => {
      seen.push("hook");
      passed.push(
        (async () => other.run(undefined, { by: by as By }))().then(
          () => "ran",
          (error: unknown) => error,
        ),
      );
    };
    const model = pg;
    // A site's feature hands on all it is given: a `by` if it had one, else the kind.
    model.use({
      name: "acme.pass",
      install(host) {
        host.hold((start) => {
          pass(Reflect.get(start, "by") ?? start.kind);
          return false;
        });
        host.run.beforeRun(pass);
      },
    });
    // A feature of the core's own is given the press itself (`remote`, `autorun`).
    model.use(
      coreFeature({
        name: "corepass",
        install(_host: FeatureHost, core: CorePort) {
          core.hold(({ by }) => {
            if (by !== "auto") pass(by);
            return false;
          });
        },
      }),
    );
    await pg.run(undefined, { by: press });
    const outcomes = await Promise.all(passed);
    vi.restoreAllMocks();
    const first = seen.indexOf("hook");
    expect(first).toBeGreaterThan(0);
    // This run's line took the press first, before any hook ran.
    const line = (seen[0] as { line: Admission }).line;
    expect(seen.slice(0, first)).toEqual(
      Array.from({ length: first }, () => ({ line, got: true })),
    );
    // A site's hook has no press to pass: "reader" is no `by`.
    expect(outcomes).toContainEqual(
      expect.objectContaining({ message: expect.stringMatching(/not "reader"/) }),
    );
    // The other playground's line looks at the press only after a hook of the core's own handed it
    // on: never first, so it never claims it from this run. (The reader token of the kernel's Node
    // entry is not claimed per line, as a browser's event is, so whether it got it is not asked.)
    const lines = seen.filter((s) => s !== "hook");
    expect(lines.some((s) => s.line !== line)).toBe(true);
    expect(seen.slice(0, first).every((s) => s !== "hook" && s.line === line)).toBe(true);
    pg.dispose();
    other.dispose();
  });

  it("tells a site's feature the kind of a start, never the reader's press to pass on (D123, D137)", async () => {
    await link("evil()");
    const engines: FakeEngine[] = [];
    const pg = createPlayground({
      language: "toy",
      code: "a()",
      scope: scoped(fake("a", engines)),
      id: "a",
      share: true,
    });
    await pg.ready;
    await vi.waitFor(() => expect(pg.provenance).toBe("foreign"));
    // What each hook of a site's feature is given.
    const seen: unknown[] = [];
    // The facade is the model: a feature `configure({ features })` gives installs as this one does.
    pg.use({
      name: "acme.look",
      install(host) {
        host.hold((start) => {
          seen.push(start);
          return false;
        });
        host.run.beforeRun((kind) => void seen.push(kind));
      },
    });
    const press = readerToken();
    await pg.run(undefined, { by: press });
    expect(seen).toContainEqual({ kind: "reader", check: false });
    expect(seen).toContain("reader");
    for (const given of seen)
      if (typeof given === "object") {
        expect(Object.keys(given as object).sort()).toEqual(["check", "kind"]);
        expect(Object.isFrozen(given)).toBe(true);
      }
    expect(seen).not.toContain(press);
    pg.dispose();
  });
});

/**
 * An editor of the site's own, with no page. `change` is the reader's: what they type, or what a
 * step of the editor's history (`history`) or anything else (`other`) makes of the text. `takes`:
 * the text it holds after the model wrote one.
 */
function siteEditor(takes = (next: string) => next) {
  let text = "";
  let options: EditorOptions | undefined;
  let marks = 0;
  type How = "typed" | "history" | "other" | "remote";
  const write = (next: string, how: How) => {
    const changes = diffText(text, next);
    text = next;
    if (how !== "remote")
      options?.onLocalChange?.({
        changes,
        text,
        typed: how === "typed",
        history: how === "history",
      });
  };
  /** One update of the editor: a change, or several. */
  const change = (...steps: [string, How] | [string, How][]) => {
    const all = (typeof steps[0] === "string" ? [steps] : steps) as [string, How][];
    for (const [next, how] of all) write(next, how);
    options?.onChange?.({ text, remote: all.every(([, how]) => how === "remote") });
  };
  const editor: Partial<EditorAdapter> = {
    text: () => text,
    selection: () => ({ from: 0, to: 0 }),
    destroy: () => {},
    applyLocal: (changes) => change(applyTextChanges(text, changes), "other"),
    applyRemote: (changes) => change(takes(applyTextChanges(text, changes)), "remote"),
    setText: (next) => change(takes(next), "other"),
    markHistory: () => marks++,
  };
  return {
    make(given: EditorOptions): EditorAdapter {
      options = given;
      text = given.doc;
      return editor as EditorAdapter;
    },
    change,
    /** How often the model marked the history. */
    marks: () => marks,
  };
}

/** CodeMirror with no view: the model's writes, through what `editorExtensions` added to it. */
function stateEditor(options: EditorOptions): EditorAdapter {
  let state = EditorState.create({ doc: options.doc });
  const text = () => state.doc.toString();
  const write = (changes: ReturnType<typeof diffText>, remote: boolean) => {
    state = state.update({ changes }).state;
    if (!remote) options.onLocalChange?.({ changes, text: text(), typed: false });
    options.onChange?.({ text: text(), remote });
  };
  const editor: Partial<EditorAdapter> = {
    extend: extender((spec) => {
      state = state.update(spec).state;
    }),
    text,
    selection: () => ({ from: 0, to: 0 }),
    destroy: () => {},
    applyRemote: (changes) => write([...changes], true),
    applyLocal: (changes) => write([...changes], false),
    setText: (next) => write(diffText(text(), next), false),
  };
  return editor as EditorAdapter;
}

describe("a stranger's text that the reader's undo brings back (D115)", () => {
  const made = async (
    foreign: boolean,
    {
      make,
      language = manifest,
      ...options
    }: {
      make?: typeof stateEditor;
      editorExtensions?: unknown[];
      language?: Manifest;
      live?: string[];
    } = {},
    theirs = "evil()",
  ) => {
    vi.stubGlobal("location", { href: "https://site.test/", hash: "" });
    if (foreign) await link(theirs);
    const editor = siteEditor();
    const pg = createPlayground({
      ...options,
      language: "toy",
      code: "ok()",
      scope: scoped(fake("page", [], language)),
      id: "a",
      share: true,
      storage: {
        ...noStorage(),
        load: async (key) =>
          key === "mine"
            ? { language: "toy", files: [{ name: "main", text: "ok()" }], provenance: "reader" }
            : key === "theirs"
              ? { language: "toy", files: [{ name: "main", text: "evil()  " }] }
              : undefined,
      },
      storageKey: "none",
    });
    await pg.ready;
    await pg.attach({} as HTMLElement, { editor: make ?? editor.make });
    expect(pg.provenance).toBe(foreign ? "foreign" : "site");
    return { pg, editor };
  };
  const refused = expect.objectContaining({ code: "foreign-code" });
  type Made = Awaited<ReturnType<typeof made>>;
  /** What takes the place of the foreign text. */
  const LOWERED: Record<string, (pg: Made["pg"]) => unknown> = {
    "reset()": (pg) => pg.reset(),
    "code =": (pg) => {
      pg.code = "ok()";
    },
    "loadText()": (pg) => pg.loadText("ok()"),
    "the reader's stored program": async (pg) =>
      (await pg.feature("storage")).openKey("mine", "fallback()"),
    "a key nothing is stored under": async (pg) =>
      (await pg.feature("storage")).openKey("nothing", "ok()"),
  };

  it.each(Object.entries(LOWERED))("is foreign again after %s", async (_name, lower) => {
    const { pg, editor } = await made(true);
    for (const undo of [
      // A step of the editor's history: any part of the earlier text counts, not the whole alone.
      () => editor.change("ok(evil", "history"),
      // An editor that does not say so, and an undo of the site's own: the whole text.
      () => editor.change("evil(1)", "other"),
      () => pg.applyChanges(diffText("ok(2)", "evil(1)"), { provenance: "reader" }),
    ]) {
      editor.change("evil(1)", "typed");
      expect(pg.provenance).toBe("foreign");
      const marks = editor.marks();
      await lower(pg);
      expect(pg.provenance).not.toBe("foreign");
      // Without the mark an editor would call the step below one of the reader's own.
      expect(editor.marks()).toBe(marks + 1);
      // What the reader types is theirs, also the same text again.
      editor.change("evil(1)", "typed");
      editor.change("ok(2)", "typed");
      expect(pg.provenance).toBe("reader");
      undo();
      expect(pg.provenance).toBe("foreign");
      await expect(pg.run()).rejects.toEqual(refused);
    }
    pg.dispose();
  });

  it.each(Object.entries(LOWERED))(
    "is nobody else's to a listener during %s",
    async (_name, lower) => {
      const [worker] = manifest.workers;
      const language = { ...manifest, workers: [{ ...worker, serves: ["outputs", "lsp"] }] };
      const { pg } = await made(true, { language: language as Manifest });
      // The press starts the language server; its end is a state the listeners hear of at once.
      await pg.run(undefined, { by: reader });
      await vi.waitFor(() => expect(pg.state.server).toBe("ready"));
      const heard: string[] = [];
      pg.addEventListener("playground-state", () => heard.push(`${pg.provenance}: ${pg.code}`));
      await lower(pg);
      expect(pg.provenance).not.toBe("foreign");
      expect(heard).not.toEqual([]);
      expect(heard.filter((said) => /^(page|reader): evil/.test(said))).toEqual([]);
      pg.dispose();
    },
  );

  /** Editors that do not take the site's text: what they hold after the write, or an error. */
  const REFUSING: Record<string, Parameters<typeof made>[1]> = {
    "throws at the write": {
      make: siteEditor(() => {
        throw new RangeError("no");
      }).make,
    },
    "takes a part of it": { make: siteEditor(() => "ok() evil()").make },
    "has a change filter from editorExtensions": {
      make: stateEditor,
      editorExtensions: [EditorState.changeFilter.of(() => false)],
    },
  };

  it.each(Object.entries(REFUSING))(
    "stays foreign in an editor that %s",
    async (_name, options) => {
      const { pg } = await made(true, options);
      for (const lower of Object.values(LOWERED)) {
        await Promise.resolve()
          .then(() => lower(pg))
          .catch(() => {});
        expect(pg.code).toContain("evil()");
        expect(pg.provenance).toBe("foreign");
      }
      await expect(pg.run()).rejects.toEqual(refused);
      pg.dispose();
    },
  );

  it("is whose the site says in an editor that holds its line breaks another way", async () => {
    const { pg } = await made(true, { make: stateEditor });
    pg.code = "a()\r\nb()";
    expect(pg.code).toBe("a()\nb()");
    expect(pg.provenance).toBe("site");
    // And the stranger's when the site sets a stranger's text again as it has it.
    pg.code = "ok()";
    pg.loadText("evil()\r\nb()", { provenance: "foreign" });
    pg.code = "ok()";
    pg.code = "evil()\r\nb()";
    expect(pg.provenance).toBe("foreign");
    pg.dispose();
  });

  it("is foreign when the site reads it and sets it again after other text, unless it says whose it is", async () => {
    const { pg } = await made(true);
    const kept = pg.code;
    pg.code = "tab()";
    expect(pg.provenance).toBe("site");
    pg.code = kept;
    expect(pg.provenance).toBe("foreign");
    await expect(pg.run()).rejects.toEqual(refused);
    // The site says it is its own, of the text the code holds and of the one it held: so it is from then on.
    for (const held of [kept, "tab()"]) {
      pg.loadText("evil()", { provenance: "foreign" });
      pg.code = held;
      pg.loadText(kept, { provenance: "site" });
      expect(pg.provenance).toBe("site");
      pg.code = "tab()";
      pg.code = kept;
      expect(pg.provenance).toBe("site");
    }
    pg.dispose();
  });

  it("is foreign when the site sets it again after several others, each until the site says whose it is", async () => {
    // A site's own tabs: it reads `code` and sets it.
    const { pg, editor } = await made(true);
    const kept = pg.code;
    const tab = (text: string) => {
      pg.code = text;
      return pg.provenance;
    };
    expect(tab("b()")).toBe("site");
    // An undo of the reader's there: a mix, which is now the last foreign text replaced.
    editor.change("b() evil()", "history");
    expect(pg.provenance).toBe("foreign");
    expect(tab("c()")).toBe("site");
    expect(tab(kept)).toBe("foreign");
    await expect(pg.run()).rejects.toEqual(refused);
    pg.loadText("evil2()", { provenance: "foreign" });
    expect(["b()", kept, "c()", "evil2()", "b()", "b() evil()", kept].map(tab)).toEqual([
      "site",
      "foreign",
      "site",
      "foreign",
      "site",
      "foreign",
      "foreign",
    ]);
    pg.loadText(kept, { provenance: "site" });
    expect(["c()", kept, "evil2()"].map(tab)).toEqual(["site", "site", "foreign"]);
    // As the site gave it, when the reader has typed in it since.
    pg.loadText("evil3()", { provenance: "foreign" });
    editor.change("evil3()1", "typed");
    expect(["evil3()1", "c()", "evil3()", "c()", "evil3()1"].map(tab)).toEqual([
      "foreign",
      "site",
      "foreign",
      "site",
      "foreign",
    ]);
    pg.dispose();
  });

  it("is remembered with 255 later ones, and not when it is empty", async () => {
    const { pg, editor } = await made(true);
    editor.change("", "typed");
    expect(pg.provenance).toBe("foreign");
    pg.code = "ok()";
    pg.code = "";
    expect(pg.provenance).toBe("site");
    for (let i = 0; i <= 256; i++) pg.loadText(`evil(${i})`, { provenance: "foreign" });
    pg.code = "ok()";
    pg.code = "evil(0)";
    expect(pg.provenance).toBe("site");
    pg.code = "evil(1)";
    expect(pg.provenance).toBe("foreign");
    // Set again, it is the newest: the next one drives out another.
    pg.loadText("evil()", { provenance: "foreign" });
    const now = ["evil(1)", "evil(2)"].map((text) => {
      pg.code = "ok()";
      pg.code = text;
      return pg.provenance;
    });
    expect(now).toEqual(["foreign", "site"]);
    pg.dispose();
  });

  it("is foreign in each of its last steps too, which drive no whole text out", async () => {
    const { pg, editor } = await made(true);
    // A page that writes back what it hears, a few keys late: read from its markup, a line break is gone.
    for (const end of ["", " # t", " # tu"]) editor.change(`evil()${end}\n`, "typed");
    const again = (text: string) => {
      pg.code = "other()";
      pg.code = text;
      return pg.provenance;
    };
    expect(["evil() # t", "evil() # tu", "evil() # x"].map(again)).toEqual([
      "foreign",
      "foreign",
      "site",
    ]);
    pg.loadText("evil(1)", { provenance: "foreign" });
    for (let i = 0; i < 65; i++) editor.change(`evil(1) # ${i}`, "typed");
    expect(["evil(1)", "evil(1) # 0", "evil(1) # 1"].map(again)).toEqual([
      "foreign",
      "site",
      "foreign",
    ]);
    pg.dispose();
  });

  it("is foreign after Reset too when it has the short hash of the page's own text", async () => {
    // Made for the test in a second: Reset says the page's text is the site's, and no other.
    const twin =
      "evil() # \u5ca8\u8061a\u8061\u8061\u8061\u8061\u8061\u8061\u8061aaa\u8061\u8061\u8061aa\u8061\u8061\u8061aa\u8061\u8061\u8061aa\u8061\u8061aaaa\u8061aa\u337f\u0106";
    expect(documentHash(twin)).toBe(documentHash("ok()"));
    const { pg } = await made(true, {}, twin);
    const kept = pg.code;
    expect(kept).toBe(twin);
    for (const own of [() => pg.reset(), async () => pg.loadText("ok()", { provenance: "site" })]) {
      await own();
      expect(pg.provenance).toBe("site");
      pg.code = kept;
      expect(pg.provenance).toBe("foreign");
      await expect(pg.run()).rejects.toEqual(refused);
    }
    pg.dispose();
  });

  it("is foreign after Reset too when it differs from the page's own text in blanks alone", async () => {
    // Blanks are part of a program: a line of Python moved into a block, say.
    const theirs = "ok(\n  )";
    const { pg, editor } = await made(true, {}, theirs);
    for (const own of [() => pg.reset(), async () => pg.loadText("ok()", { provenance: "site" })]) {
      await own();
      expect(pg.provenance).toBe("site");
      // The reader's new line in it is no stranger's: an editor tells no kind of it, as of an undo.
      editor.change("ok()\n", "other");
      expect(pg.provenance).toBe("reader");
      pg.code = theirs;
      expect(pg.provenance).toBe("foreign");
      await expect(pg.run()).rejects.toEqual(refused);
      // Two that differ in blanks are two: the word of the site's for one leaves the other.
      pg.loadText("ok( )", { provenance: "foreign" });
      pg.loadText("ok( )", { provenance: "site" });
      pg.code = theirs;
      expect(pg.provenance).toBe("foreign");
    }
    pg.dispose();
  });

  /** How a foreign text comes in. */
  const GIVEN: Record<string, (pg: Made["pg"]) => unknown> = {
    "loadText()": (pg) => pg.loadText("evil()  ", { provenance: "foreign" }),
    "another's stored program": async (pg) =>
      (await pg.feature("storage")).openKey("theirs", "fallback()"),
    "a collaborator's change": (pg) =>
      pg.applyChanges([{ from: 0, to: pg.code.length, insert: "evil()  " }]),
  };
  it.each(Object.entries(GIVEN))(
    "is foreign as the site has it when the editor holds it another way, after %s",
    async (_name, give) => {
      const { pg } = await made(false, { make: siteEditor((text) => text.trimEnd()).make });
      await give(pg);
      expect(pg.code).toBe("evil()");
      expect(pg.provenance).toBe("foreign");
      pg.code = "tab()";
      expect(pg.provenance).toBe("site");
      pg.code = "evil()  ";
      expect(pg.provenance).toBe("foreign");
      pg.dispose();
    },
  );

  it("is foreign as an element's children give it back and as a page tidies it: any blank may be gone", async () => {
    const { pg, editor } = await made(true, {}, "\n  evil()\n    more()\n");
    const kept = pg.code;
    for (const [text, by] of [
      ["  evil()\n    more()", "foreign"],
      ["evil()\n  more()", "foreign"],
      ["evil()\nmore()", "foreign"],
      ["evil()\n", "site"],
      [kept, "foreign"],
    ]) {
      pg.code = text as string;
      expect(pg.provenance, JSON.stringify(text)).toBe(by);
    }
    // As the reader left it: that text was never given, and nothing replaced it yet.
    editor.change("evil()1\n", "typed");
    pg.code = "evil()1";
    expect(pg.provenance).toBe("foreign");
    pg.dispose();
  });

  it("is foreign in another playground of the page, also when the first is gone", async () => {
    const { pg: a, editor } = await made(true);
    const { pg: b } = await made(false);
    b.code = a.code;
    expect(b.provenance).toBe("foreign");
    await expect(b.run()).rejects.toEqual(refused);
    b.code = "tab()";
    // In the very listener that hears of the reader's key, too.
    const both = new AbortController();
    a.addEventListener("playground-change", ({ detail }) => (b.code = detail.code), both);
    editor.change("evil(0)", "typed");
    both.abort();
    expect([b.code, b.provenance]).toEqual(["evil(0)", "foreign"]);
    b.code = "tab()";
    editor.change("evil(1)", "typed");
    const kept = a.code;
    a.dispose();
    b.code = kept;
    expect(b.provenance).toBe("foreign");
    // The code a playground starts with is the page's, and the reader's own undo back to it is theirs.
    b.loadText("ok()", { provenance: "foreign" });
    const { pg: c, editor: own } = await made(false);
    own.change("ok()1", "typed");
    own.change("ok()", "history");
    expect(c.provenance).toBe("reader");
    // Any other foreign text is not, from a button of the site's say.
    c.applyChanges(diffText("ok()", "evil()"), { provenance: "reader" });
    expect(c.provenance).toBe("foreign");
    // Nor is its own where a foreign one was replaced.
    c.code = "tab()";
    own.change("ok()", "other");
    expect(c.provenance).toBe("foreign");
    for (const pg of [b, c]) pg.dispose();
  });

  it("is not driven out by what a collaborator types, nor by its length", async () => {
    const { pg } = await made(true);
    const kept = pg.code;
    pg.code = "tab()";
    // Their typing passes through the link's very text.
    pg.applyChanges(diffText("tab()", kept));
    for (let i = 0; i < 300; i++) pg.applyChanges([{ from: 0, to: 0, insert: "x" }]);
    const typed = pg.code;
    const now = (text: string) => {
      pg.loadText("tab()", { provenance: "site" });
      pg.code = text;
      return pg.provenance;
    };
    expect([kept, typed].map(now)).toEqual(["foreign", "foreign"]);
    // Long texts, together over the bound: the oldest go, the newest stays whatever its length.
    const long = (name: string, length: number) => name.padEnd(length, "x");
    pg.code = "tab()";
    for (let i = 0; i < 17; i++) foreignTexts.add(long(`evil${i} `, 1_000_000));
    expect([kept, long("evil0 ", 1_000_000), long("evil16 ", 1_000_000)].map(now)).toEqual([
      "site",
      "site",
      "foreign",
    ]);
    pg.code = "tab()";
    foreignTexts.add(long("evil ", 20_000_000));
    expect(foreignTexts.has(long("evil ", 20_000_000))).toBe(true);
    expect(foreignTexts.has(long("evil16 ", 1_000_000))).toBe(false);
    pg.dispose();
  });

  it("is known while a playground holds it, whatever the others take in, and so are its last 32 keys", async () => {
    const [{ pg: a, editor }, { pg: b, editor: other }, { pg: c }] = await Promise.all([
      made(true),
      made(true),
      made(false),
    ]);
    // A stranger chooses the length: together these are over the bound of the steps.
    const long = `evil()${"x".repeat(400_000)}`;
    for (let i = 0; i < 40; i++) editor.change(`${long}${i}`, "typed");
    const now = (text: string) => {
      c.loadText("tab()", { provenance: "site" });
      c.code = text;
      return c.provenance;
    };
    expect([39, 8, 7].map((i) => now(`${long}${i}`))).toEqual(["foreign", "foreign", "site"]);
    for (let i = 0; i < 300; i++) {
      other.change(`more(${i})`, "typed");
      foreignTexts.add(`more(${i})`);
    }
    expect([a.code, `${long}38`].map(now)).toEqual(["foreign", "site"]);
    for (const pg of [a, b, c]) pg.dispose();
  });

  it("is taken at once however many lines it has", async () => {
    const { pg } = await made(false);
    const text = `evil()${"\n".repeat(900_000)}evil()`;
    const start = performance.now();
    pg.loadText(text, { provenance: "foreign" });
    pg.code = "tab()";
    pg.code = text;
    expect(pg.provenance).toBe("foreign");
    expect(performance.now() - start).toBeLessThan(10_000);
    pg.dispose();
  });

  it("is marked in an editor that comes back after the text was replaced without it", async () => {
    const { pg, editor } = await made(true);
    pg.detach();
    pg.code = "ok()";
    expect(editor.marks()).toBe(0);
    await pg.attach({} as HTMLElement, { editor: editor.make });
    expect(editor.marks()).toBe(1);
    pg.dispose();
  });

  it("is foreign again after `undoReset()`, whatever the net of foreign texts holds (D171)", async () => {
    const { pg } = await made(true);
    // Whose it was is kept beside the text, not looked up in the net: as if that had forgotten it.
    const has = vi.spyOn(foreignTexts, "has").mockReturnValue(false);
    await pg.reset();
    await pg.undoReset();
    has.mockRestore();
    expect([pg.code, pg.provenance]).toEqual(["evil()", "foreign"]);
    await expect(pg.run()).rejects.toEqual(refused);
    pg.dispose();
  });

  it("is what it was after `undoReset()`, also when another playground's link holds one of the texts (D171)", async () => {
    const { pg: a } = await made(true);
    const { pg: b } = await made(false);
    // The text Reset puts back is `b`'s link's too: the site's own here, and `b`'s stays foreign.
    b.loadText("ok()", { provenance: "foreign" });
    await a.reset();
    expect([a.code, a.provenance, b.provenance]).toEqual(["ok()", "site", "foreign"]);
    await a.undoReset();
    expect([a.code, a.provenance, b.provenance]).toEqual(["evil()", "foreign", "foreign"]);
    for (const pg of [a, b]) await expect(pg.run()).rejects.toEqual(refused);
    // The text that comes back is `b`'s link's too: the site said that it is its own here.
    a.loadText("tab()", { provenance: "site" });
    b.loadText("tab()", { provenance: "foreign" });
    await a.reset();
    await a.undoReset();
    expect([a.code, a.provenance, b.provenance]).toEqual(["tab()", "site", "foreign"]);
    // Nobody said it again at the undo: where the site's script copies `b`'s text, it is foreign.
    const { pg: c } = await made(false);
    c.code = b.code;
    expect(c.provenance).toBe("foreign");
    await expect(c.run()).rejects.toEqual(refused);
    for (const pg of [a, b, c]) pg.dispose();
  });

  it("stays foreign as an exercise's solution, and as what the solution replaced (D172)", async () => {
    const { pg } = await made(true);
    const { useSolution, undoSolution } = await pg.feature("hints");
    const is = () => [pg.code, pg.provenance];
    // The page's solution in the stranger's document, which comes back as theirs.
    pg.update({ solution: "mine()" });
    useSolution();
    expect(is()).toEqual(["mine()", "foreign"]);
    await expect(pg.run()).rejects.toEqual(refused);
    undoSolution();
    expect(is()).toEqual(["evil()", "foreign"]);
    await expect(pg.run()).rejects.toEqual(refused);
    // The stranger's text that the site hands on as its own solution.
    await pg.reset();
    pg.update({ solution: "evil()" });
    useSolution();
    expect(is()).toEqual(["evil()", "foreign"]);
    await expect(pg.run()).rejects.toEqual(refused);
    undoSolution();
    expect(is()).toEqual(["ok()", "site"]);
    pg.dispose();
  });

  it("stays foreign where another playground's link holds it, when this one's solution is taken back (D172)", async () => {
    const { pg: a, editor } = await made(false);
    const { pg: b } = await made(false);
    const { pg: c } = await made(false);
    a.update({ solution: "mine()" });
    const { useSolution, undoSolution } = await a.feature("hints");
    editor.change("hers()", "typed");
    b.loadText("hers()", { provenance: "foreign" });
    useSolution();
    undoSolution();
    expect([a.code, a.provenance]).toEqual(["hers()", "reader"]);
    c.code = b.code;
    expect(c.provenance).toBe("foreign");
    await expect(c.run()).rejects.toEqual(refused);
    for (const pg of [a, b, c]) pg.dispose();
  });

  it("is never the page's or the reader's, whatever is done around a Reset and a solution (D171, D172)", async () => {
    // A text with a capital is a stranger's: nobody else here writes one.
    const own = fc.stringMatching(/^[a-c]{1,3}$/);
    const step = <T>(op: string, text: fc.Arbitrary<T>) => fc.tuple(fc.constant(op), text);
    const steps = fc.array(
      fc.oneof(
        step("link", fc.stringMatching(/^[A-C][a-c]{0,2}$/)),
        step("code", own),
        step("type", own),
        step("solution", own),
        step("the link's solution", fc.constant("")),
        ...["reset", "undoReset", "use", "take back"].map((op) => step(op, fc.constant(""))),
        step("their link", fc.constant("")),
      ),
      { minLength: 3, maxLength: 20 },
    );
    const open = () => {
      const scope = scoped(fake("page", []));
      return createPlayground({ language: "toy", code: "ok", solution: "answer", scope });
    };
    await fc.assert(
      fc.property(steps, fc.boolean(), async (list, attached) => {
        foreignTexts.clear();
        const [pg, other] = [open(), open()];
        const editor = siteEditor();
        if (attached) await pg.attach({} as HTMLElement, { editor: editor.make });
        const { useSolution, undoSolution } = await pg.feature("hints");
        let linked = "ok";
        let theirs: string | undefined;
        const does: Record<string, (text: string) => unknown> = {
          link: (text) => {
            linked = text;
            pg.loadText(text, { provenance: "foreign" });
          },
          code: (text) => {
            pg.code = text;
          },
          type: (text) => attached && editor.change(pg.code + text, "typed"),
          solution: (solution) => pg.update({ solution }),
          "the link's solution": () => pg.update({ solution: linked }),
          reset: () => pg.reset(),
          undoReset: () => pg.undoReset(),
          use: () => useSolution(),
          "take back": () => undoSolution(),
          // The other playground opens a link with this one's very text.
          "their link": () => {
            theirs = pg.code;
            other.loadText(theirs, { provenance: "foreign" });
          },
        };
        for (const [op, text] of list) {
          await does[op]?.(text);
          if (/[A-C]/.test(pg.code)) expect(pg.provenance, op).toBe("foreign");
          // Reset says that the page's own text is the page's.
          if (theirs && theirs !== "ok") expect(foreignTexts.has(theirs), op).toBe(true);
        }
        for (const one of [pg, other]) one.dispose();
      }),
      { numRuns: 300 },
    );
  });

  it("is the site's again after Reset when it is the site's very text", async () => {
    const { pg, editor } = await made(false);
    pg.loadText("ok()", { provenance: "foreign" });
    await pg.reset();
    expect(pg.provenance).toBe("site");
    editor.change("ok()1", "typed");
    editor.change("ok()", "other");
    expect(pg.provenance).toBe("reader");
    pg.dispose();
  });

  it("does not carry the reader's admission over an update that is typing only in part", async () => {
    const { pg, editor } = await made(true);
    await pg.run(undefined, { by: reader });
    editor.change("evil(1)", "typed");
    await expect(pg.run()).resolves.toMatchObject({ outputs: { run: { status: "ok" } } });
    editor.change(["evil(2)", "other"], ["evil(23)", "typed"]);
    await expect(pg.run()).rejects.toEqual(refused);
    pg.dispose();
  });

  it("is one too that the editor reports as remote with nobody's call behind it (D192)", async () => {
    const { pg, editor } = await made(false);
    const heard: unknown[] = [];
    pg.addEventListener("playground-change", ({ detail }) =>
      heard.push([pg.provenance, detail.by, detail.code]),
    );
    editor.change("ok(1)", "typed");
    await expect(pg.run()).resolves.toMatchObject({ outputs: { run: { status: "ok" } } });
    editor.change("ok(1) evil()", "remote");
    expect(pg.code).toBe("ok(1) evil()");
    expect(heard).toEqual([
      ["site", "reader", "ok(1)"],
      ["foreign", "foreign", "ok(1) evil()"],
    ]);
    await expect(pg.run()).rejects.toEqual(refused);
    pg.dispose();
  });

  it("never runs by itself where `live` names the output, also once the reader ran and typed into it (D193)", async () => {
    for (const from of [
      "the page",
      "a link",
      "a collaborator",
      "a shared editor",
      "the site, as foreign",
    ]) {
      const { pg, editor } = await made(from === "a link", { live: ["run"] });
      const code = () => pg.output("run").code;
      await pg.run(undefined, { by: reader });
      vi.useFakeTimers();
      editor.change(`${pg.code} `, "typed");
      if (from === "a collaborator") pg.applyChanges([{ from: 0, to: 0, insert: "theirs();" }]);
      if (from === "a shared editor") editor.change(`${pg.code}theirs();`, "remote");
      if (from === "the site, as foreign") await pg.loadText("theirs()", { provenance: "foreign" });
      const last = code();
      await vi.advanceTimersByTimeAsync(5000);
      editor.change(`${pg.code}\n`, "typed");
      await vi.advanceTimersByTimeAsync(5000);
      vi.useRealTimers();
      expect(code(), from).toBe(from === "the page" ? pg.code : last);
      expect(pg.state.stale, from).toEqual(from === "the page" ? [] : ["run"]);
      pg.dispose();
    }
  });

  it("leaves an output that comes by itself as it was until the reader's press, where they only activated (D157)", async () => {
    const expand = { id: "expand", title: "Expanded", triggers: ["demand"], needs: "position" };
    const language = { ...manifest, outputs: [expand] } as unknown as Manifest;
    const { pg } = await made(true, { language });
    pg.showing("expand");
    await pg.activate({ by: reader });
    await new Promise((resolve) => setTimeout(resolve));
    expect(pg.state.engine).toBe("ready");
    expect(pg.output("expand")).toMatchObject({ status: "idle", items: [] });
    expect(pg.output("expand").error).toBeUndefined();
    const run = await pg.run("expand", { by: reader });
    expect(run.outputs["expand"]).toMatchObject({ status: "ok" });
    pg.dispose();
  });

  it("leaves a document that was never foreign the reader's", async () => {
    const { pg, editor } = await made(false);
    editor.change("mine()", "typed");
    await pg.reset();
    editor.change("mine()", "history");
    expect(pg.provenance).toBe("reader");
    await expect(pg.run()).resolves.toMatchObject({ outputs: { run: { status: "ok" } } });
    pg.dispose();
  });
});

describe("line breaks (D38)", () => {
  /** A text as another system or an old program writes it, and as the model holds it. */
  const TEXTS = [
    { theirs: "a()\r\nb()", held: "a()\nb()" },
    { theirs: "a()\rb()", held: "a()\nb()" },
    { theirs: "\ra()\r\n\r\nb()\n\r", held: "\na()\n\nb()\n\n" },
  ];
  const stored = (text: string) => ({ language: "toy", files: [{ name: "main", text }] });
  const started = async (
    code: string,
    editor: ((options: EditorOptions) => EditorAdapter) | undefined,
  ) => {
    vi.stubGlobal("location", { href: "https://site.test/", hash: "" });
    const pg = createPlayground({
      language: "toy",
      code,
      scope: scoped(fake("page", [])),
      id: "a",
      share: true,
      storage: {
        ...noStorage(),
        load: async (key) =>
          key.startsWith("mine:") ? { ...stored(key.slice(5)), provenance: "reader" } : undefined,
      },
      storageKey: "none",
    });
    await pg.ready;
    if (editor) await pg.attach({} as HTMLElement, { editor });
    return pg;
  };
  type Pg = Awaited<ReturnType<typeof started>>;
  const SETS: Record<string, (pg: Pg, text: string) => unknown> = {
    "code =": (pg, text) => {
      pg.code = text;
    },
    "loadText()": (pg, text) => pg.loadText(text),
    "a collaborator's change": (pg, text) => pg.applyChanges(diffText(pg.code, text)),
    "a change made for the reader": (pg, text) =>
      pg.applyChanges(diffText(pg.code, text), { provenance: "reader" }),
    "a stored program": async (pg, text) =>
      (await pg.feature("storage")).openKey(`mine:${text}`, ""),
    "a key's first text": async (pg, text) =>
      (await pg.feature("storage")).openKey("nothing", text),
    "reset()": (pg) => pg.reset(),
  };
  const EDITORS = [
    { where: "an editor", editor: stateEditor },
    { where: "no editor", editor: undefined },
  ];

  it.each(
    EDITORS.flatMap((at) => Object.entries(SETS).map(([name, set]) => ({ ...at, name, set }))),
  )("are one kind in $where after $name", async ({ editor, set }) => {
    // Over the same text, which gains no line, and over another.
    for (const { theirs, held } of TEXTS)
      for (const before of [held, "x()"]) {
        const pg = await started(theirs, editor);
        expect(pg.code).toBe(held);
        pg.code = before;
        await set(pg, theirs);
        expect(pg.code).toBe(held);
        pg.dispose();
        expect(pg.code).toBe(held);
      }
  });

  it("are one kind in what an editor is asked to insert, and in what it says it holds", async () => {
    const given: string[] = [];
    const said: string[] = [];
    let options: EditorOptions | undefined;
    const make = (o: EditorOptions): EditorAdapter => {
      options = o;
      const insert = (text: string) => given.push(text) > 0;
      return { ...stateEditor(o), insert, text: () => "a()\r\nb()" };
    };
    const pg = await started("ok()", make);
    pg.addEventListener("playground-change", (e) =>
      said.push((e as CustomEvent<{ code: string }>).detail.code),
    );
    pg.use({
      name: "acme.log",
      install: (host: FeatureHost) => host.document.onCode((change) => void said.push(change.code)),
    });
    await pg.insertText("\r\nc()");
    expect(given).toEqual(["\nc()"]);
    options?.onLocalChange?.({
      changes: [{ from: 0, to: 4, insert: "a()\r\nb()" }],
      text: "a()\r\nb()",
      typed: true,
    });
    options?.onChange?.({ text: "a()\r\nb()", remote: false });
    expect([...said, pg.snapshot.code, pg.code]).toEqual(Array(4).fill("a()\nb()"));
    pg.dispose();
  });

  it("are one kind in a link's text and the hidden parts", async () => {
    for (const { theirs, held } of TEXTS) {
      const pg = await started("ok()", undefined);
      pg.update({ setup: theirs, prelude: theirs, tests: theirs });
      expect([pg.setup, pg.prelude, pg.tests]).toEqual([held, held, held]);
      pg.dispose();
      await link(theirs);
      const scope = scoped(fake("page", []));
      const linked = createPlayground({ language: "toy", scope, id: "a", share: true });
      await vi.waitFor(() => expect(linked.provenance).toBe("foreign"));
      expect(linked.code).toBe(held);
      linked.dispose();
    }
  });

  it.each(["\r\n", "\r"])(
    "make no other text of a stranger's: set again with %j it stays foreign, in an editor that writes them so too",
    async (feed) => {
      const site = siteEditor((next) => next.replace(/\r?\n/g, feed));
      for (const editor of [stateEditor, undefined, site.make]) {
        const pg = await started("ok()", editor);
        pg.loadText("evil()\nb()", { provenance: "foreign" });
        for (const other of [undefined, "ok()\nb()"]) {
          if (other !== undefined) {
            pg.code = other;
            expect(pg.provenance).toBe("site");
          }
          pg.code = `evil()${feed}b()`;
          expect(pg.code).toBe("evil()\nb()");
          expect(pg.provenance).toBe("foreign");
        }
        pg.dispose();
      }
    },
  );
});
