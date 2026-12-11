/**
 * The features that talk to an engine, each alone on the model core (docs/plan.md D117), over
 * the echo fixture's worker started under Node (`node-rig.ts`): the language server's queries,
 * and a cell that builds on another.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cells } from "../cells.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import { fakeRegistry } from "../kernel-fake.ts";
import { createModel, type Model } from "../model/model.ts";
import type { CellsKeys, LspKeys, PlaygroundOptions } from "../model/types.ts";
import type { Feature } from "../model/feature.ts";
import { cells } from "./cells.ts";
import { lsp } from "./lsp.ts";
import { echoLanguage, type TestEngine, type TestRemote } from "./node-rig.ts";
import { remote } from "./remote.ts";
import { PlaygroundError } from "../../protocol/index.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
});

let scopes = 0;
function echoModel(
  options: Omit<PlaygroundOptions, "language">,
  server?: TestRemote,
  driven?: TestEngine,
): Model {
  const scope = `engine-${++scopes}`;
  const language = echoLanguage(server, driven);
  fakes.set(
    scope,
    fakeRegistry(() => language),
  );
  const model = createModel({ ...options, language: "echo", scope });
  models.push(model);
  return model;
}

/** An editor of the site's own, with no page: it holds the text, and `type` is the reader's typing. */
function siteEditor() {
  let text = "";
  let options: EditorOptions | undefined;
  const nothing = () => {};
  const editor: EditorAdapter = {
    setServer: nothing,
    setReadOnly: nothing,
    setKeymap: async () => {},
    applyRemote: nothing,
    applyLocal: nothing,
    selection: () => ({ from: 0, to: 0 }),
    setText: nothing,
    prefixLines: 0,
    setPrefix: nothing,
    link: nothing,
    mark: nothing,
    text: () => text,
    diagnostics: () => [],
    onDiagnostics: () => nothing,
    insert: () => false,
    focus: nothing,
    setTranslator: nothing,
    destroy: nothing,
  };
  return {
    make(given: EditorOptions): EditorAdapter {
      options = given;
      text = given.doc;
      return editor;
    },
    type(insert: string): void {
      const at = text.length;
      text += insert;
      options?.onLocalChange?.([{ from: at, to: at, insert }], text, true);
      options?.onChange?.(text, false);
    },
  };
}

describe("the lsp feature over a real worker", () => {
  it("answers the server's hover, completion and diagnostics", async () => {
    const model = echoModel({ code: "abc" });
    const server = model.use(lsp);
    await model.activate();
    await vi.waitFor(() => expect(model.snapshot.state.server).toBe("ready"), { timeout: 10000 });
    expect((await server.hover(1))?.text).toContain("3 characters");
    expect((await server.complete(0)).map((c) => c.label)).toContain("shout");
    model.loadText("fine\n!wrong");
    await server.diagnosticsSettled();
    expect((model.snapshot as unknown as LspKeys).diagnostics.length).toBeGreaterThan(0);
  }, 30000);

  it("comes back with the engine when a restart cut its start short", async () => {
    const engine: TestEngine = {};
    const model = echoModel({ code: "abc" }, undefined, engine);
    const server = model.use(lsp);
    let restarted: Promise<void> | undefined;
    model.addEventListener("playground-state", () => {
      if (model.state.server === "starting") restarted ??= engine.restart?.("a worker failed");
    });
    await model.activate();
    expect(restarted).toBeDefined();
    await restarted;
    await vi.waitFor(() => expect(model.snapshot.state.server).toBe("ready"), { timeout: 10000 });
    expect((await server.hover(1))?.text).toContain("3 characters");
  }, 30000);
});

describe("a language server on the site's remote, Run in the browser (D125)", () => {
  const refuses = new PlaygroundError("remote-refused", "the remote is in maintenance");

  it("runs where no feature asks the reader, with no server, also where the site agrees for them", async () => {
    for (const agreed of [false, true]) {
      const model = echoModel({ code: 'echo "here"' }, { agreed, refuses });
      model.use(lsp);
      await model.activate();
      const { outputs } = await model.run("run");
      expect(outputs["run"]).toMatchObject({ status: "ok" });
      expect(model.snapshot.state).toMatchObject({ engine: "ready", server: "none" });
    }
  }, 30000);

  it("starts for the host what runs here, and leaves the server to the reader's agreement", async () => {
    const server: TestRemote = { agreed: false };
    const model = echoModel({ code: 'echo "here"' }, server);
    model.use(remote);
    model.use(lsp);
    await model.activate();
    expect(model.snapshot.state).toMatchObject({
      engine: "ready",
      server: "none",
      remote: { status: "consent", check: true },
    });
    expect(model.snapshot.state.error).toBeUndefined();
    expect(server.asked).toBe(0);
  }, 30000);

  it("runs, and says the server failed, when the remote refuses it: asked once by a press, never by typing", async () => {
    const server: TestRemote = { agreed: true, refuses };
    const model = echoModel({ code: 'echo "here"', live: "all" }, server);
    model.use(remote);
    model.use(lsp);
    const page = siteEditor();
    // The press makes the editor too.
    await model.attach({} as HTMLElement, { editor: page.make, defer: true });
    await model.activate();
    expect(server.asked).toBe(1);
    // The refusal did not stop Run's worker, which would have started twice.
    expect(server.here).toBe(1);
    expect(model.snapshot.state).toMatchObject({
      engine: "ready",
      server: "failed",
      error: { code: "remote-refused" },
      remote: { status: "refused" },
    });
    // The live output follows what the reader types, and the server is not asked for again.
    const checked = new Promise((done) => model.addEventListener("playground-items", done));
    page.type("!");
    await checked;
    await vi.waitFor(() => expect(model.snapshot.state.running).toEqual([]), { timeout: 10000 });
    expect(server.asked).toBe(1);
    // A Run asks once, whatever it runs; an editor made after it does not.
    const { outputs } = await model.run(["run", "rich"]);
    expect(outputs["run"]).toMatchObject({ status: "ok" });
    expect(server.asked).toBe(2);
    model.detach();
    await model.attach({} as HTMLElement, { editor: page.make });
    expect(server.asked).toBe(2);
    expect(model.snapshot.state).toMatchObject({ engine: "ready", server: "failed" });
    // Nor does an editor that had no server for a while.
    model.update({ editor: "basic" });
    model.update({ editor: "full" });
    await new Promise((done) => setTimeout(done, 50));
    expect(server.asked).toBe(2);
    // So does `activate()`.
    await model.activate();
    expect(server.asked).toBe(3);
    // The remote has room again: the next Run brings the server.
    server.refuses = undefined;
    await model.run("run");
    expect(server.asked).toBe(4);
    expect(model.snapshot.state).toMatchObject({
      server: "ready",
      remote: { status: "connected" },
    });
  }, 30000);

  it("is connected again once a restart succeeds after one that the remote refused", async () => {
    const server: TestRemote = { agreed: true };
    const model = echoModel({ code: 'echo "here"' }, server);
    model.use(remote);
    model.use(lsp);
    await model.activate();
    const state = (expected: object) =>
      vi.waitFor(() => expect(model.snapshot.state).toMatchObject(expected), { timeout: 10000 });
    await state({ engine: "ready", server: "ready", remote: { status: "connected" } });
    server.refuses = refuses;
    await server.restart?.("a worker failed");
    await state({ engine: "failed", server: "failed", remote: { status: "refused" } });
    server.refuses = undefined;
    await server.restart?.("a run after a failure");
    await state({ engine: "ready", remote: { status: "connected" } });
  }, 30000);
});

describe("the cells feature over a real worker", () => {
  it("puts the cells it builds on before its own code, in one document", async () => {
    const registry = new Cells();
    const defs = echoModel({ id: "defs", code: 'echo "defs"', cells: registry });
    defs.use(cells);
    const user = echoModel({
      id: "user",
      code: 'echo "user"',
      cells: registry,
      dependsOn: ["defs"],
    });
    user.use(cells);
    expect((user.snapshot as unknown as CellsKeys).uses).toEqual([{ id: "defs", label: "defs" }]);
    const done = await user.run("run");
    const text = JSON.stringify(done.outputs["run"]?.items);
    expect(text.indexOf("defs")).toBeGreaterThan(-1);
    expect(text.indexOf("defs")).toBeLessThan(text.indexOf("user"));
  }, 30000);

  it("says a missing dependency fails the run, and what the snapshot shows", async () => {
    const user = echoModel({
      id: "u",
      code: 'echo "u"',
      cells: new Cells(),
      dependsOn: ["nobody"],
    });
    user.use(cells);
    expect((user.snapshot as unknown as CellsKeys).usesError).toMatchObject({
      code: "dependency-missing",
    });
    await expect(user.run("run")).rejects.toMatchObject({ code: "dependency-missing" });
  }, 30000);
});

describe("the composed document's parts on the model core", () => {
  const part = (provenance?: "page" | "reader" | "foreign"): Feature => ({
    name: `acme.part${provenance ?? ""}`,
    install: (host) =>
      host.document(() => ({
        before: [{ code: 'echo "before"', ...(provenance ? { provenance } : {}) }],
      })),
  });

  it("takes a part that does not say who wrote it for foreign: the site's own call is refused", async () => {
    const model = echoModel({ code: 'echo "own"' });
    model.use(part());
    await expect(model.run("run")).rejects.toMatchObject({ code: "foreign-code" });
  }, 30000);

  it("runs a part the page wrote with the model's own code after it", async () => {
    const model = echoModel({ code: 'echo "own"' });
    model.use(part("page"));
    const done = await model.run("run");
    const text = JSON.stringify(done.outputs["run"]?.items);
    expect(text.indexOf("before")).toBeLessThan(text.indexOf("own"));
  }, 30000);
});
