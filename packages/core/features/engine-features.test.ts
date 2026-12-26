/**
 * The features that talk to an engine, each alone on the model core (docs/plan.md D117), over
 * the echo fixture's worker started under Node (`node-rig.ts`): the language server's queries,
 * and a cell that builds on another.
 */
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cells } from "../cells.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import { fakeRegistry } from "../kernel-fake.ts";
import type { Model } from "../facade.ts";
import { createModel } from "../model/model.ts";
import type { CellsKeys, LspKeys, PlaygroundOptions } from "../model/types.ts";
import type { Feature, FeatureHost, StartQuestion } from "../model/feature.ts";
import { cells } from "./cells.ts";
import { lsp } from "./lsp.ts";
import { echoLanguage, type TestEngine, type TestRemote } from "./node-rig.ts";
import { remote } from "./remote.ts";
import { METHOD, PlaygroundError } from "../../protocol/index.ts";
import { unknown } from "../../protocol/schema.ts";
import { readerToken } from "../../kernel/node.ts";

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
  return beside(options);
}

/** Another playground on the engine of the last `echoModel`. */
function beside(options: Omit<PlaygroundOptions, "language">): Model {
  const model = createModel({ ...options, language: "echo", scope: `engine-${scopes}` });
  models.push(model);
  return model;
}

/** A model's state, also with the error it has not. */
const stateOf = (model: Model) => ({ error: undefined, ...model.snapshot.state });

/** An editor of the site's own, with no page: it holds the text, and `type` is the reader's typing. */
function siteEditor() {
  let text = "";
  let options: EditorOptions | undefined;
  const nothing = () => {};
  const editor: EditorAdapter = {
    setReadOnly: nothing,
    applyRemote: nothing,
    applyLocal: nothing,
    selection: () => ({ from: 0, to: 0 }),
    setText: nothing,
    text: () => text,
    insert: () => false,
    focus: nothing,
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
      options?.onLocalChange?.({ changes: [{ from: at, to: at, insert }], text, typed: true });
      options?.onChange?.({ text, remote: false });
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

  it("holds no playground that is gone, nor the one that started the server, while another stays", async () => {
    /** Has the server; then only `models` holds it. */
    const served = async (model: Model) => {
      model.use(lsp);
      await model.activate();
      await vi.waitFor(() => expect(model.state.server).toBe("ready"), { timeout: 10000 });
      return new WeakRef(model);
    };
    const first = await served(echoModel({ code: "one" }));
    const second = await served(beside({ code: "two" }));
    const stays = await served(beside({ code: "stays" }));
    const leave = () => {
      for (const model of models.splice(0, 2)) model.dispose();
    };
    leave();
    setFlagsFromString("--expose-gc");
    const collect = runInNewContext("gc") as () => void;
    await vi.waitFor(
      () => {
        collect();
        const held = [first, second, stays].map((model) => model.deref() !== undefined);
        expect(held).toEqual([false, false, true]);
      },
      { timeout: 10000 },
    );
    const server = await stays.deref()?.feature("lsp");
    expect((await server?.hover(1))?.text).toContain("5 characters");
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
    await model.attach(new EventTarget() as HTMLElement, { editor: page.make, defer: true });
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
    await model.attach(new EventTarget() as HTMLElement, { editor: page.make });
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

  it("leaves Run working when the remote refuses a restart, and is asked for again by the next Run", async () => {
    const server: TestRemote = { agreed: true };
    const model = echoModel({ code: 'echo "here"', live: "all" }, server);
    model.use(remote);
    const queries = model.use(lsp);
    const page = siteEditor();
    await model.attach(new EventTarget() as HTMLElement, { editor: page.make, defer: true });
    await model.activate();
    const state = (expected: object) =>
      vi.waitFor(() => expect(stateOf(model)).toMatchObject(expected), { timeout: 10000 });
    await state({ server: "ready", remote: { status: "connected" }, running: [] });
    server.refuses = refuses;
    await server.restart?.("a worker failed");
    const without = {
      engine: "ready",
      server: "failed",
      error: { code: "remote-refused" },
      remote: { status: "refused" },
    };
    await state(without);
    // The start and the restart asked; the live output follows what the reader types, and does not.
    const checked = new Promise((done) => model.addEventListener("playground-items", done));
    page.type("!");
    await checked;
    await state({ ...without, running: [] });
    expect(server.asked).toBe(2);
    // A Run asks once, and runs whatever the answer.
    expect((await model.run("run")).outputs["run"]).toMatchObject({ status: "ok" });
    expect(server.asked).toBe(3);
    await state(without);
    // The remote has room again: the next Run brings the server, with the text as it is now, and
    // the refusal is gone.
    const whole = {
      engine: "ready",
      server: "ready",
      error: undefined,
      remote: { status: "connected" },
    };
    server.refuses = undefined;
    expect((await model.run("run")).outputs["run"]).toMatchObject({ status: "ok" });
    expect(server.asked).toBe(4);
    await state(whole);
    expect((await queries.hover(1))?.text).toContain("12 characters");
    // Refused at one restart and back at the next: nobody had to press.
    server.refuses = refuses;
    await server.restart?.("a worker failed");
    await state(without);
    server.refuses = undefined;
    await server.restart?.("a worker failed");
    await state({ engine: "ready", server: "ready", remote: { status: "connected" } });
  }, 30000);

  it("has the server again with no press once a remote that was deployed is back (D226)", async () => {
    const server: TestRemote = { agreed: true };
    const model = echoModel({ code: 'echo "here"' }, server);
    model.use(remote);
    model.use(lsp);
    await model.attach(new EventTarget() as HTMLElement, {
      editor: siteEditor().make,
      defer: true,
    });
    await model.activate();
    const state = (expected: object) =>
      vi.waitFor(() => expect(stateOf(model)).toMatchObject(expected), { timeout: 10000 });
    const lot = vi.spyOn(Math, "random").mockReturnValue(0);
    server.refuses = Object.assign(new PlaygroundError("remote-refused", "a deploy"), {
      closeCode: 4512,
      retrySeconds: 1,
    });
    await server.restart?.("a worker failed");
    expect(stateOf(model)).toMatchObject({
      server: "failed",
      remote: { status: "refused", retrySeconds: 1, again: 1 },
    });
    server.refuses = undefined;
    await state({ server: "ready", error: undefined, remote: { status: "connected" } });
    expect(stateOf(model)).not.toHaveProperty("remote.again");
    expect(server.asked).toBe(3);
    lot.mockRestore();
  }, 30000);

  it("leaves a playground nobody pressed as it is, while the engine runs for another", async () => {
    const server: TestRemote = { agreed: true };
    // Each shows another author's code (D115), which goes to no worker before the reader's press.
    const foreign: Feature = {
      name: "acme.part",
      install: (host) => {
        host.document.contribute(() => ({ before: [{ name: "before", code: 'echo "before"' }] }));
        return {};
      },
    };
    const shown = async (model: Model) => {
      model.use(foreign);
      model.use(remote);
      model.use(lsp);
      await model.attach(new EventTarget() as HTMLElement, { editor: siteEditor().make });
      return model;
    };
    const pressed = await shown(echoModel({ code: 'echo "one"' }, server));
    const other = await shown(beside({ code: 'echo "two"' }));
    const both = (expected: object) =>
      vi.waitFor(
        () => {
          expect(stateOf(pressed)).toMatchObject(expected);
          expect(stateOf(other)).toMatchObject(expected);
        },
        { timeout: 10000 },
      );
    const whole = {
      engine: "ready",
      server: "ready",
      error: undefined,
      remote: { status: "connected" },
      running: [],
    };
    const press = () => pressed.run("run", { by: readerToken() });
    await press();
    await both(whole);
    server.refuses = refuses;
    await server.restart?.("a worker failed");
    await both({ engine: "ready", server: "failed", error: { code: "remote-refused" } });
    server.refuses = undefined;
    await press();
    await both(whole);
    // The start, the restart and the second press: the other playground asked for nothing.
    expect(server.asked).toBe(3);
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
  const part = (provenance?: "site" | "reader" | "foreign"): Feature => ({
    name: `acme.part${provenance ?? ""}`,
    install: (host) =>
      host.document.contribute(() => ({
        before: [{ name: "before", code: 'echo "before"', ...(provenance ? { provenance } : {}) }],
      })),
  });

  it("takes a part that does not say who wrote it for foreign: the site's own call is refused", async () => {
    const model = echoModel({ code: 'echo "own"' });
    model.use(part());
    await expect(model.run("run")).rejects.toMatchObject({ code: "foreign-code" });
  }, 30000);

  it("runs a part the page wrote with the model's own code after it", async () => {
    const model = echoModel({ code: 'echo "own"' });
    model.use(part("site"));
    const done = await model.run("run");
    const text = JSON.stringify(done.outputs["run"]?.items);
    expect(text.indexOf("before")).toBeLessThan(text.indexOf("own"));
  }, 30000);
});

describe("the hosts, as a site's feature uses them, over a real worker (D137)", () => {
  /** What the run output shows: the document the worker holds, then stdin and argv. */
  const shown = (snapshot: { items?: readonly unknown[] } | undefined) =>
    JSON.stringify(snapshot?.items ?? []);

  it("a run waits for beforeRun, told who asked, and takes what inputs adds", async () => {
    const model = echoModel({ code: 'echo "own"' });
    const asked: unknown[] = [];
    model.use({
      name: "acme.run",
      install(host) {
        host.run.beforeRun(async (by) => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          asked.push(by);
        });
        host.run.inputs((output, given, trigger) => ({ ...given, argv: [output, trigger] }));
      },
    });
    const done = await model.run("run");
    expect(asked).toEqual(["site"]);
    expect(shown(done.outputs["run"])).toContain("run run");
  }, 30000);

  it("an output is produced as the site's own call, and made stale", async () => {
    const model = echoModel({ code: 'echo "own"' });
    let host!: FeatureHost;
    model.use({ name: "acme.out", install: (given) => (host = given) });
    void model.run("run");
    await vi.waitFor(() => expect(model.output("run").status).toBe("ok"), { timeout: 10000 });
    expect(model.snapshot.state.stale).toEqual([]);
    host.outputs.invalidate(["run"]);
    expect(model.snapshot.state.stale).toEqual(["run"]);
  }, 30000);

  it("a hold holds a start back, told what kind of start, until it lets go", async () => {
    const model = echoModel({ code: 'echo "own"' });
    const asked: StartQuestion[] = [];
    let release!: () => void;
    model.use({
      name: "acme.hold",
      install(host) {
        release = host.hold((question) => {
          asked.push(question);
          return true;
        });
      },
    });
    expect((await model.run("run")).outputs).toEqual({});
    expect(asked).toEqual([{ kind: "site", check: false }]);
    release();
    expect((await model.run("run")).outputs["run"]).toMatchObject({ status: "ok" });
  }, 30000);

  it("a query of the site's own on a foreign document is about the text the reader admitted, not a later one", async () => {
    const model = echoModel({ code: 'echo "own"' });
    let host!: FeatureHost;
    model.use({ name: "acme.ask", install: (given) => (host = given) });
    model.use(lsp);
    const held = async () => {
      const answer = await host.engine.call(METHOD.hover, { position: { line: 0, character: 1 } });
      const read = answer.validate(unknown());
      return read.ok ? JSON.stringify(read.value) : read;
    };
    model.loadText('echo "theirs"', { provenance: "foreign" });
    await model.activate({ by: readerToken() });
    await vi.waitFor(() => expect(model.snapshot.state.server).toBe("ready"), { timeout: 10000 });
    expect(await held()).toContain("13 characters");
    // Not the reader's: the worker never gets this text, and the site's run of it is refused.
    model.loadText('echo "other"', { provenance: "foreign" });
    expect(await held()).toContain("13 characters");
    await expect(model.run("run")).rejects.toMatchObject({ code: "foreign-code" });
  }, 30000);
});
