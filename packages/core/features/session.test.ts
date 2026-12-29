/**
 * The `session` feature over the echo fixture's real worker (docs/plan.md D98): the playgrounds
 * of one session share one environment and count its runs in order, a cell it builds on runs
 * first when it has not run there since its last edit, a reset or a timeout ends the environment
 * (the outputs turn stale, the next run starts afresh), a playground outside a session is fresh
 * every time, and foreign code never shares the page's environment.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readerToken } from "../../kernel/node.ts";
import { Cells } from "../cells.ts";
import { fakeRegistry } from "../kernel-fake.ts";
import type { Feature, FeatureHost } from "../model/feature.ts";
import type { Model } from "../facade.ts";
import { createModel } from "../model/model.ts";
import type { PlaygroundOptions, SessionKeys } from "../model/types.ts";
import { cells } from "./cells.ts";
import { pressFor } from "../pressed-for.ts";
import { echoLanguage } from "./node-rig.ts";
import { session } from "./session.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string, _remote: unknown, own?: { indices: number[] }) =>
    fakes.get(own ? `${scope} ${own.indices}` : scope),
}));

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
});

/** Reads the document of a playground, as the language server has it. */
function looking() {
  let host: FeatureHost | undefined;
  const feature: Feature = {
    name: "test.looks",
    install: (given) => {
      host = given;
    },
  };
  return { feature, document: () => host?.document.composed().text };
}

/** What the echo worker's `run` output prints: the text it runs. */
const ran = async (model: Model) => JSON.stringify((await model.run("run")).outputs["run"]?.items);

let scopes = 0;
/** A page: one scope (one engine, one worker) and one set of cells. */
function page() {
  const scope = `session-${++scopes}`;
  // One package, one engine: the playgrounds of a scope share its worker. Each playground whose
  // code is foreign runs it in an engine of its own (D109, D115), a worker of its own.
  const language = echoLanguage();
  fakes.set(
    scope,
    fakeRegistry(
      () => language,
      () => {
        const theirs = echoLanguage();
        return fakeRegistry(() => theirs);
      },
    ),
  );
  const registry = new Cells();
  return (options: Omit<PlaygroundOptions, "language">, features: Feature[] = []) => {
    const model = createModel({ ...options, language: "echo", scope, cells: registry });
    models.push(model);
    for (const feature of features) model.use(feature);
    const api = options.session === undefined ? undefined : model.use(session);
    if (options.dependsOn) model.use(cells);
    return { model, api };
  };
}

const state = (model: Model) => (model.snapshot as unknown as SessionKeys).session;
/** What the `session` output printed; `by` the reader's press, for foreign code. */
const said = async (model: Model, by?: ReturnType<typeof readerToken>) => {
  const done = await model.run("session", by === undefined ? {} : { by });
  const item = done.outputs["session"]?.items[0]?.data;
  return typeof item === "string" ? item : JSON.stringify(done.outputs["session"]);
};

describe("the session feature", () => {
  it("runs the playgrounds of a session in one environment, in the order they run", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "nb" });
    const b = cell({ code: "use a", session: "nb" });
    const lone = cell({ code: "use a" });
    await Promise.all([a.model.ready, b.model.ready, lone.model.ready]);
    expect(await said(b.model)).toBe("session nb: run 1\na: undefined");
    expect(await said(a.model)).toBe("session nb: run 2");
    expect(await said(b.model)).toBe("session nb: run 3\na: defined");
    // A playground outside the session never sees it, and has no state.
    expect(await said(lone.model)).toBe("session none: run 1\na: undefined");
    expect(state(lone.model)).toBeUndefined();
    expect(state(a.model)).toEqual({ name: "nb", runs: 3, run: 2, edited: false });
    expect(state(b.model)).toEqual({ name: "nb", runs: 3, run: 3, edited: false });
    // Its own code changed since its run.
    b.model.code = "use a\n";
    expect(state(b.model)).toMatchObject({ run: 3, edited: true });
  }, 30000);

  it("keeps an environment for each engine: playgrounds that choose other variants share none (D160)", async () => {
    const cell = page();
    // The same package on a second engine, a worker of its own.
    const other = echoLanguage();
    fakes.set(
      `session-${scopes} 0`,
      fakeRegistry(() => other),
    );
    const a = cell({ code: "def a", session: "nb" });
    const b = cell({ code: "use a", session: "nb", variant: [0] });
    await Promise.all([a.model.ready, b.model.ready]);
    await said(a.model);
    expect(await said(b.model)).toBe("session nb: run 1\na: undefined");
    expect(state(a.model)).toMatchObject({ runs: 1, run: 1 });
    expect(state(b.model)).toMatchObject({ runs: 1, run: 1 });
  }, 30000);

  it("runs the cells it builds on first, those that have not run since their last edit", async () => {
    const cell = page();
    const a = cell({ code: "def a", id: "a", session: "nb" });
    const b = cell({ code: "use a", id: "b", session: "nb", dependsOn: ["a"] });
    await Promise.all([a.model.ready, b.model.ready]);
    expect(await said(b.model)).toBe("session nb: run 2\na: defined");
    expect(state(a.model)).toMatchObject({ runs: 2, run: 1 });
    // It ran since: the next run does not run it again.
    expect(await said(b.model)).toBe("session nb: run 3\na: defined");
    expect(state(a.model)).toMatchObject({ runs: 3, run: 1 });
    // An edit sends it again.
    a.model.code = "def a\ndef c";
    expect(await said(b.model)).toBe("session nb: run 5\na: defined");
    expect(state(a.model)).toMatchObject({ run: 4, edited: false });
  }, 30000);

  it("runs no further cell for a press whose program is another by then (D230)", async () => {
    const cell = page();
    const a = cell({ code: "def a", id: "a", session: "nb" });
    const b = cell({ code: "def b", id: "b", session: "nb" });
    const c = cell({ code: "use a", id: "c", session: "nb", dependsOn: ["a", "b"] });
    await Promise.all([a.model.ready, b.model.ready, c.model.ready]);
    // The press is for the program as it was: the first cell's run takes time, and something is written in it.
    const press = readerToken();
    pressFor(c.model, press as never, () => state(a.model)?.run === undefined);
    const done = await c.model.run("session", { by: press });
    expect(state(a.model)).toMatchObject({ runs: 1, run: 1 });
    expect(state(b.model)?.run).toBeUndefined();
    expect(done.outputs["session"]).toMatchObject({ status: "cancelled", items: [] });
    // The next press, for what is there now, runs the rest.
    expect(await said(c.model, readerToken())).toBe("session nb: run 3\na: defined");
  }, 30000);

  it("sends no cell for a press whose program is another by the turn the cell is sent (D230)", async () => {
    const cell = page();
    let go = () => {};
    const gate = new Promise<void>((resolve) => {
      go = resolve;
    });
    let reached = () => {};
    const waits = new Promise<void>((resolve) => {
      reached = resolve;
    });
    // The cell's own run waits before it is sent, as it does for its editor.
    const slow: Feature = {
      name: "test.slow",
      install: (host) => {
        host.run.beforeRun(async () => {
          reached();
          await gate;
        });
      },
    };
    const a = cell({ code: "def a", id: "a", session: "nb" }, [slow]);
    const c = cell({ code: "use a", id: "c", session: "nb", dependsOn: ["a"] });
    const asks = cell({ code: "use a\nuse planted", session: "nb" });
    await Promise.all([a.model.ready, c.model.ready, asks.model.ready]);
    const press = readerToken();
    pressFor(c.model, press as never, () => a.model.code === "def a");
    const done = c.model.run("session", { by: press });
    await waits;
    a.model.code = "def planted";
    go();
    expect((await done).outputs["session"]).toMatchObject({ status: "cancelled", items: [] });
    // Nothing ran: the environment holds neither what the reader saw nor what was written since.
    expect(await said(asks.model)).toBe("session nb: run 1\na: undefined\nplanted: undefined");
  }, 30000);

  it("ends the cell it waits for with its own Stop, its time limit and its end (D98)", async () => {
    const status = (model: Model) => model.output("session").status;
    for (const [how, ends, by] of [
      ["Stop", "cancelled", (model: Model) => model.stop()],
      ["limit", "timeout", () => {}],
      ["end", undefined, (model: Model) => model.dispose()],
    ] as const) {
      const cell = page();
      const a = cell({ code: "hang", id: "a", session: how });
      const limit = how === "limit" ? { runTimeoutMs: 400 } : {};
      const b = cell({ code: "own", id: "b", session: how, dependsOn: ["a"], ...limit });
      await Promise.all([a.model.ready, b.model.ready]);
      const done = b.model.run("session", { by: readerToken() });
      await vi.waitFor(() => expect(status(a.model), how).toBe("running"));
      by(b.model);
      const { outputs } = await done;
      if (ends) expect(outputs["session"]?.status, how).toBe(ends);
      await vi.waitFor(() => expect(status(a.model), how).toBe(ends ?? "cancelled"));
    }
  }, 30000);

  it("runs a cell once for all that wait for it: the Stop of one is not the others', its own is", async () => {
    const cell = page();
    let go = () => {};
    const held: Feature = {
      name: "test.held",
      install: (host) =>
        void host.run.beforeRun(() => new Promise<void>((resolve) => (go = resolve))),
    };
    const a = cell({ code: "def a", id: "a", session: "nb" }, [held]);
    const users = ["b", "c"].map((id) =>
      cell({ code: "use a", id, session: "nb", dependsOn: ["a"] }),
    );
    await Promise.all([a, ...users].map(({ model }) => model.ready));
    const press = async () => {
      const runs = users.map(({ model }) => model.run("session", { by: readerToken() }));
      await vi.waitFor(() => expect(a.model.output("session").status).toBe("running"));
      await new Promise((resolve) => setTimeout(resolve, 100));
      return async () => (await Promise.all(runs)).map(({ outputs }) => outputs["session"]);
    };
    const first = await press();
    users[0]?.model.stop();
    go();
    expect((await first()).map((run) => run?.status)).toEqual(["cancelled", "ok"]);
    expect(state(a.model)).toMatchObject({ runs: 2, run: 1 });

    a.model.code = "def a\ndef d";
    const second = await press();
    a.model.stop();
    expect((await second()).map((run) => run?.error?.code)).toEqual([
      ...["dependency-failed", "dependency-failed"],
    ]);
  }, 30000);

  it("counts a run that was refused as none, whatever the output showed before (D230)", async () => {
    const cell = page();
    const a = cell({ code: "def a", id: "a", session: "nb" });
    const c = cell({ code: "use a", id: "c", session: "nb", dependsOn: ["a"] });
    await Promise.all([a.model.ready, c.model.ready]);
    // A build's copy of the output, which a refusal puts back.
    a.model.seed({
      snapshot: 1,
      output: "session",
      language: "echo",
      status: "ok",
      items: [{ kind: "text/plain", data: "drawn by the build" }],
    });
    // The press stands as the run begins, and no more as it is sent.
    let asked = 0;
    const press = readerToken();
    pressFor(a.model, press as never, () => ++asked < 2);
    await a.model.run("session", { by: press });
    expect(state(a.model)).toEqual({ name: "nb", runs: 0, edited: false });
    // So the cell that builds on it runs it first.
    expect(await said(c.model)).toBe("session nb: run 2\na: defined");
  }, 30000);

  it("keeps the cells it builds on in the language server's document, and out of what a run sends", async () => {
    const cell = page();
    const a = cell({ code: "def a", id: "a", session: "nb" });
    const looks = looking();
    const b = cell({ code: "use a", id: "b", session: "nb", dependsOn: ["a"] }, [looks.feature]);
    const plain = cell({ code: "use a", id: "c", dependsOn: ["a"] });
    await Promise.all([a.model.ready, b.model.ready, plain.model.ready]);
    // The chain, in a session or not, for an output that keeps no session too.
    expect(looks.document()).toContain("def a");
    expect(await ran(plain.model)).toContain("def a");
    expect(await ran(b.model)).toContain("def a");
    // The run is its own code only: "def a" ran in the environment, and is not sent again.
    expect(await said(b.model)).toBe("session nb: run 2\na: defined");
    b.model.code = "use a\nsize";
    expect(await said(b.model)).toContain("size: 2");
  }, 30000);

  it("reads the earlier cells of the session in the language server's document, and runs none of them (D201)", async () => {
    const cell = page();
    const looks = [looking(), looking(), looking()] as const;
    const a = cell({ code: "def a", session: "nb" }, [looks[0].feature]);
    const b = cell({ code: "use a", session: "nb" }, [looks[1].feature]);
    const lone = cell({ code: "use a" }, [looks[2].feature]);
    await Promise.all([a.model.ready, b.model.ready, lone.model.ready]);
    // The later cell's document holds the earlier one, which never ran; the earlier does not hold the
    // later. A playground outside the session reads nothing.
    expect(looks[1].document()).toContain("def a");
    expect(looks[0].document()).not.toContain("use a");
    expect(looks[2].document()).not.toContain("def a");
    // What never ran is not in the run, whether its output keeps a session or not.
    expect(await ran(b.model)).toContain("use a");
    expect(await ran(b.model)).not.toContain("def a");
    expect(await said(b.model)).toBe("session nb: run 1\na: undefined");
    // The document follows an edit of the earlier cell, and no output turns stale for it.
    a.model.code = "def z";
    expect(looks[1].document()).toContain("def z");
    expect(looks[1].document()).not.toContain("def a");
    expect(b.model.snapshot.state.stale).toEqual([]);
  }, 30000);

  it("reads a cell it builds on once, and a cell that comes later never", async () => {
    const cell = page();
    const a = cell({ code: "def a", id: "a", session: "nb" });
    const looks = [looking(), looking()] as const;
    const b = cell({ code: "use a", id: "b", session: "nb", dependsOn: ["a"] }, [looks[0].feature]);
    const c = cell({ code: "def c", id: "c", session: "nb" }, [looks[1].feature]);
    await Promise.all([a.model.ready, b.model.ready, c.model.ready]);
    expect((looks[0].document()?.match(/def a/g) ?? []).length).toBe(1);
    expect(looks[0].document()).not.toContain("def c");
    expect(looks[1].document()).toContain("def a");
  }, 30000);

  it("never reads a cell that turned foreign in a page cell's document (D105, D115)", async () => {
    const ways: ((m: Model) => void)[] = [
      (m) => void m.loadText("def evil", { provenance: "foreign" }),
      // What a collaborator writes into the page's own text.
      (m) => m.applyChanges([{ from: 0, to: 0, insert: "def evil\n" }]),
    ];
    for (const turn of ways) {
      const cell = page();
      const looks = looking();
      const f = cell({ code: "def x", session: "nb" });
      const b = cell({ code: "use x", session: "nb" }, [looks.feature]);
      await Promise.all([f.model.ready, b.model.ready]);
      expect(looks.document()).toContain("def x");
      turn(f.model);
      expect(f.model.provenance).toBe("foreign");
      // It has an engine of its own from this moment, so it is in no environment the page's cells share.
      expect(looks.document()).not.toContain("def");
      expect(await ran(b.model)).not.toContain("def");
    }
  }, 30000);

  it("leaves a session for another when its name changes, at the next run", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "nb" });
    const b = cell({ code: "use a", session: "nb" });
    await Promise.all([a.model.ready, b.model.ready]);
    await said(a.model);
    expect(await said(b.model)).toBe("session nb: run 2\na: defined");
    b.model.update({ session: "other" });
    expect(state(b.model)).toMatchObject({ name: "other", runs: 0 });
    expect(state(b.model)?.run).toBeUndefined();
    expect(await said(b.model)).toBe("session other: run 1\na: undefined");
    expect(state(b.model)).toMatchObject({ name: "other", runs: 1, run: 1 });
    expect(state(a.model)).toMatchObject({ name: "nb", runs: 2 });
    // No session at all: a fresh environment every run.
    b.model.update({ session: undefined });
    expect(state(b.model)).toBeUndefined();
    expect(await said(b.model)).toBe("session none: run 1\na: undefined");
  }, 30000);

  it("keeps the environment while a playground of the session stays, and releases it in the worker when the last goes", async () => {
    const cell = page();
    // A playground outside the session keeps the engine, and its worker, running throughout.
    const keep = cell({ code: "use a" });
    const a = cell({ code: "def a", session: "nb" });
    const b = cell({ code: "use a", session: "nb" });
    await Promise.all([keep.model.ready, a.model.ready, b.model.ready]);
    await said(a.model);
    a.model.dispose();
    // One stays: the environment is as it was, with the run of the one that went.
    expect(await said(b.model)).toBe("session nb: run 2\na: defined");
    expect(state(b.model)).toMatchObject({ runs: 2, run: 2 });
    b.model.dispose();
    // None stays: the page forgot it and the worker was told to.
    const c = cell({ code: "use a", session: "nb" });
    await c.model.ready;
    expect(state(c.model)).toEqual({ name: "nb", runs: 0, edited: false });
    expect(await said(c.model)).toBe("session nb: run 1\na: undefined");
  }, 30000);

  it("stops a run whose dependency did not finish, with the dependency's reason", async () => {
    const cell = page();
    const a = cell({ code: "hang", id: "a", session: "nb" });
    const b = cell({ code: "use a", id: "b", session: "nb", dependsOn: ["a"] });
    await Promise.all([a.model.ready, b.model.ready]);
    const done = await b.model.run("session");
    expect(done.outputs["session"]?.status).toBe("timeout");
    expect(done.outputs["session"]?.error).toMatchObject({
      code: "timeout",
      message: expect.stringContaining("the cell a did not finish"),
    });
    // The environment was lost in the dependency's run: the next run starts a new one.
    expect(state(b.model)).toMatchObject({ lost: { cause: "timeout", ms: 1000 } });
  }, 60000);

  it("forgets the environment on a reset: the outputs are stale and the next run starts afresh", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "nb" });
    const b = cell({ code: "use a", session: "nb" });
    await Promise.all([a.model.ready, b.model.ready]);
    await said(a.model);
    await said(b.model);
    expect(b.model.snapshot.state.stale).toEqual([]);
    await a.api?.reset();
    expect(state(a.model)).toEqual({ name: "nb", runs: 0, edited: false });
    expect(b.model.snapshot.state.stale).toEqual(["session"]);
    expect(await said(b.model)).toBe("session nb: run 1\na: undefined");
    // With `rerun`, those that had run run again, in the order they last ran.
    await said(a.model);
    await a.api?.reset({ rerun: true });
    expect(state(a.model)).toMatchObject({ runs: 2, run: 2 });
    expect(state(b.model)).toMatchObject({ run: 1 });
  }, 30000);

  it("lets a plain playground's Reset end no session: a dependent run still finds what ran", async () => {
    const cell = page();
    const a = cell({ code: "def a", id: "a", session: "nb" });
    const b = cell({ code: "use a", id: "b", session: "nb", dependsOn: ["a"] });
    const plain = cell({ code: "use a" });
    await Promise.all([a.model.ready, b.model.ready, plain.model.ready]);
    expect(await said(a.model)).toBe("session nb: run 1");
    await plain.model.reset();
    expect(state(a.model)).toMatchObject({ runs: 1, run: 1 });
    // `a` ran in `nb` and was not edited: the run leaves it out, and the worker still has it.
    expect(await said(b.model)).toBe("session nb: run 2\na: defined");
  }, 30000);

  it("runs again, on Run all again, only the playgrounds that still name the session", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "nb" });
    const b = cell({ code: "use a", session: "nb" });
    await Promise.all([a.model.ready, b.model.ready]);
    await said(a.model);
    await said(b.model);
    b.model.update({ session: "other" });
    await a.api?.reset({ rerun: true });
    expect(state(a.model)).toMatchObject({ runs: 1, run: 1 });
    expect(state(b.model)).toEqual({ name: "other", runs: 0, edited: false });
  }, 30000);

  it("forgets on a Reset after a change of name the new session's environment, not the old one", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "nb" });
    const b = cell({ code: "use a", session: "nb" });
    await Promise.all([a.model.ready, b.model.ready]);
    await said(a.model);
    await said(b.model);
    b.model.update({ session: "other" });
    await b.model.reset();
    expect(state(a.model)).toMatchObject({ runs: 2, run: 1 });
    expect(a.model.snapshot.state.stale).toEqual([]);
  }, 30000);

  it("keeps a session named like a property of every object apart, as any other", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "constructor" });
    const b = cell({ code: "use a", session: "constructor" });
    await Promise.all([a.model.ready, b.model.ready]);
    expect(await said(a.model)).toBe("session constructor: run 1");
    expect(await said(b.model)).toBe("session constructor: run 2\na: defined");
  }, 30000);

  it("ends the environment when a run passes its limit, and says why", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "nb" });
    await a.model.ready;
    await said(a.model);
    a.model.code = "hang";
    const done = await a.model.run("session");
    expect(done.outputs["session"]?.status).toBe("timeout");
    expect(state(a.model)).toEqual({
      name: "nb",
      runs: 1,
      run: 1,
      edited: true,
      lost: { cause: "timeout", ms: 1000 },
    });
    expect(a.model.snapshot.state.stale).toEqual(["session"]);
    // The next run is the new environment's first.
    a.model.code = "use a";
    expect(await said(a.model)).toBe("session nb: run 1\na: undefined");
    expect(state(a.model)?.lost).toBeUndefined();
  }, 60000);

  it("keeps the environment when the worker ends a run at its limit, and at the site's ceiling only then (D186)", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "nb" });
    const b = cell({ code: "use a", session: "nb", runTimeoutMs: 500 });
    await Promise.all([a.model.ready, b.model.ready]);
    await said(a.model);
    a.model.code = "linger";
    expect((await a.model.run("session")).outputs["session"]?.status).toBe("timeout");
    expect(state(b.model)).toEqual({ name: "nb", runs: 1, edited: false });
    expect(await said(b.model)).toBe("session nb: run 2\na: defined");
    // A run that is stopped later is not ended by that limit.
    await a.model.run("session");
    b.model.code = "hang";
    const stopped = b.model.run("session");
    await vi.waitFor(() => expect(b.model.output("session").status).toBe("running"));
    stopped.cancel();
    await vi.waitFor(() => expect(state(a.model)?.lost).toEqual({ cause: "crash" }), 5000);
    a.model.code = "def a";
    await said(a.model);
    expect((await b.model.run("session")).outputs["session"]?.status).toBe("timeout");
    await vi.waitFor(
      () => expect(state(a.model)?.lost).toEqual({ cause: "timeout", ms: 500 }),
      5000,
    );
  }, 60000);

  it("ends the environment when a stopped run restarts the worker, and says so (D180)", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "nb" });
    const other = cell({ code: "hang" });
    await Promise.all([a.model.ready, other.model.ready]);
    await said(a.model);
    const run = other.model.run("session");
    await vi.waitFor(() => expect(other.model.output("session").status).toBe("running"));
    run.cancel();
    expect((await run).outputs["session"]?.status).toBe("cancelled");
    await vi.waitFor(() => expect(state(a.model)?.lost).toEqual({ cause: "crash" }), 5000);
    expect(a.model.snapshot.state.stale).toEqual(["session"]);
    a.model.code = "use a";
    expect(await said(a.model)).toBe("session nb: run 1\na: undefined");
  }, 60000);

  it("starts a live output again by itself, but not on the text it was stopped on (D180)", async () => {
    const { model } = page()({ code: "def a", session: "nb", live: ["session"] });
    /** The texts it ran on by itself. */
    const auto = new Set<string | undefined>();
    model.addEventListener("playground-items", (event) => {
      const { run, code } = (event as CustomEvent<{ run?: { by: string }; code?: string }>).detail;
      if (run?.by === "auto") auto.add(code);
    });
    await model.ready;
    await said(model);
    model.code = "hang";
    const run = model.run("session");
    await vi.waitFor(() => expect(model.output("session").status).toBe("running"));
    run.cancel();
    await run;
    await vi.waitFor(() => expect(state(model)?.lost).toEqual({ cause: "crash" }), 5000);
    await vi.waitFor(() => expect(model.snapshot.state.engine).toBe("ready"), 5000);
    expect(model.snapshot.state.stale).toEqual(["session"]);
    model.showing("session")();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(auto).not.toContain("hang");
    model.code = "use a";
    model.showing("session");
    await vi.waitFor(() => expect(auto).toContain("use a"), 5000);
  }, 60000);
});

describe("a session and who wrote the code (D98, D145)", () => {
  it("runs foreign code in an environment of its own: it sees none of the page's, and changes none of it", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "nb" });
    const f = cell({ code: "use a", session: "nb" });
    await Promise.all([a.model.ready, f.model.ready]);
    expect(await said(a.model)).toBe("session nb: run 1");
    // A share link's code, say: the reader's press runs it, in `nb:foreign`.
    f.model.loadText("use a\ndef x", { provenance: "foreign" });
    expect(state(f.model)).toMatchObject({ name: "nb", runs: 0 });
    expect(await said(f.model, readerToken())).toBe("session nb:foreign: run 1\na: undefined");
    // The page's environment is as the page left it: what the foreign run defined is not in it.
    a.model.code = "use x";
    expect(await said(a.model)).toBe("session nb: run 2\nx: undefined");
    expect(state(a.model)).toMatchObject({ runs: 2, run: 2 });
    expect(state(f.model)).toMatchObject({ runs: 1, run: 1 });
  }, 30000);

  it("sends the page's cell whole in a foreign cell's run: that environment never ran it", async () => {
    const cell = page();
    const a = cell({ code: "def a", id: "a", session: "nb" });
    const b = cell({ code: "use a", id: "b", session: "nb", dependsOn: ["a"] });
    await Promise.all([a.model.ready, b.model.ready]);
    expect(await said(a.model)).toBe("session nb: run 1");
    b.model.loadText("use a", { provenance: "foreign" });
    // `a` ran in `nb`, not in `nb:foreign`: the run's text holds it, so "a" is defined there.
    expect(await said(b.model, readerToken())).toBe("session nb:foreign: run 1\na: defined");
    expect(state(a.model)).toMatchObject({ runs: 1, run: 1 });
  }, 30000);

  it("sends a foreign chain whole with the reader's press, and runs none of it without one", async () => {
    const cell = page();
    const a = cell({ code: "def a", id: "a", session: "nb" });
    const b = cell({ code: "use a", id: "b", session: "nb", dependsOn: ["a"] });
    // A share link's code in both, there before the package: both are in `nb:foreign`.
    a.model.loadText("def a", { provenance: "foreign" });
    b.model.loadText("use a", { provenance: "foreign" });
    await Promise.all([a.model.ready, b.model.ready]);
    // The site's call admits no foreign text: neither cell runs.
    await expect(b.model.run("session")).rejects.toMatchObject({ code: "foreign-code" });
    expect(state(a.model)).toEqual({ name: "nb", runs: 0, edited: false });
    // The press runs `b` with `a`'s text before it, in one run: `a` never ran by itself.
    expect(await said(b.model, readerToken())).toBe("session nb:foreign: run 1\na: defined");
    expect(state(b.model)).toMatchObject({ runs: 1, run: 1 });
    expect(state(a.model)?.run).toBeUndefined();
  }, 30000);

  it("keeps each foreign playground's environment its own: Run all again runs that one alone", async () => {
    const cell = page();
    const f1 = cell({ code: "def a", session: "nb" });
    const f2 = cell({ code: "use a", session: "nb" });
    await Promise.all([f1.model.ready, f2.model.ready]);
    f1.model.loadText("def a", { provenance: "foreign" });
    f2.model.loadText("use a", { provenance: "foreign" });
    expect(await said(f1.model, readerToken())).toBe("session nb:foreign: run 1");
    // The same name in another worker: what the first defined is not there.
    expect(await said(f2.model, readerToken())).toBe("session nb:foreign: run 1\na: undefined");
    expect(await said(f1.model, readerToken())).toBe("session nb:foreign: run 2");
    await f1.api?.reset({ rerun: true, by: readerToken() });
    expect(state(f1.model)).toMatchObject({ runs: 1, run: 1 });
    expect(f2.model.snapshot.state.stale).toEqual([]);
    expect(state(f2.model)).toEqual({ name: "nb", runs: 1, run: 1, edited: false });
  }, 30000);

  it("releases its environment in the worker that held it, when its code moves to another", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "nb" });
    await a.model.ready;
    expect(await said(a.model)).toBe("session nb: run 1");
    a.model.loadText("def x", { provenance: "foreign" });
    expect(await said(a.model, readerToken())).toBe("session nb:foreign: run 1");
    // The page's environment had no playground left: whoever joins the session finds none of it.
    const b = cell({ code: "use a", session: "nb" });
    await b.model.ready;
    expect(await said(b.model)).toBe("session nb: run 1\na: undefined");
    // Back on the page's engine, it is in the session again before it runs.
    a.model.loadText("use a", { provenance: "site" });
    await vi.waitFor(() => expect(state(a.model)).toEqual({ name: "nb", runs: 1, edited: false }));
    expect(await said(a.model)).toBe("session nb: run 2\na: undefined");
    expect(state(b.model)).toMatchObject({ runs: 2, run: 1 });
  }, 30000);

  it("lets a site's feature name no session: its hook's name reaches no environment", async () => {
    const cell = page();
    const a = cell({ code: "def a", session: "nb" });
    const joining: Feature = {
      name: "acme.join",
      install(host) {
        host.run.inputs((_output, given) => ({ ...given, session: "nb" }) as never);
      },
    };
    const s = cell({ code: "use a" }, [joining]);
    await Promise.all([a.model.ready, s.model.ready]);
    expect(await said(a.model)).toBe("session nb: run 1");
    expect(await said(s.model)).toBe("session none: run 1\na: undefined");
    expect(state(a.model)).toMatchObject({ runs: 1 });
  }, 30000);
});
