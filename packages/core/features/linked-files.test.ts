/**
 * The `linked-files` feature (docs/plan.md D262) over the echo fixture's worker under Node (`node-rig.ts`): what a
 * file holds that another playground makes, which run comes first, and whose the file is.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { mintAutorun } from "../../kernel/admit.ts";
import { readerToken } from "../../kernel/node.ts";
import { Cells } from "../cells.ts";
import type { Model } from "../facade.ts";
import { fakeRegistry } from "../kernel-fake.ts";
import { createModel } from "../model/model.ts";
import type { CellsKeys, NotesKeys, PlaygroundOptions } from "../model/types.ts";
import { cells } from "./cells.ts";
import { linkedFiles } from "./linked-files.ts";
import { echoLanguage } from "./node-rig.ts";
import { notes } from "./notes.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
});

let scopes = 0;
/** The playgrounds of one page. */
function page() {
  const registry = new Cells();
  return (
    id: string,
    options: Omit<PlaygroundOptions, "language">,
    language = echoLanguage(),
  ): Model => {
    const scope = `linked-${++scopes}`;
    fakes.set(
      scope,
      fakeRegistry(() => language),
    );
    const model = createModel({ ...options, id, cells: registry, language: "echo", scope });
    models.push(model);
    model.use(cells);
    if (options.files) {
      model.use(notes);
      model.use(linkedFiles);
    }
    return model;
  };
}

type Keys = CellsKeys & NotesKeys;
const keys = (model: Model) => model.snapshot as unknown as Keys;
const fileOf = (model: Model) => keys(model).files?.[0]?.text;
/** Who wrote a playground's document, as the kernel weighs a run of it. */
function writerOf(model: Model) {
  let provenance: string | undefined;
  model.use({
    name: "acme.writer",
    install(host) {
      provenance = host.document.composed().provenance;
      return {};
    },
  });
  return provenance;
}
/** What a run of `run` shows. */
const ran = async (model: Model) =>
  JSON.stringify((await model.run("run")).outputs["run"]?.items ?? []);
/** How often each output of a model ran. */
function runs(model: Model): string[] {
  const seen: string[] = [];
  model.addEventListener("playground-items", (event) => {
    const { final, output } = (event as CustomEvent<{ final: boolean; output: string }>).detail;
    if (final) seen.push(output);
  });
  return seen;
}
const table = (from: string, text = "", output = "lines") => [
  { name: "rows.csv", from, output, text },
];
const statusOf = (model: Model, output: string) => model.output(output).status;

/** Holds each run of `model` back before it is sent; the function returned lets them go. */
function holdRuns(model: Model): () => void {
  let go = () => {};
  const gate = new Promise<void>((resolve) => {
    go = resolve;
  });
  model.use({ name: "test.gate", install: (host) => void host.run.beforeRun(() => gate) });
  return go;
}

describe("a file that is another playground's program (D262)", () => {
  it("is what that playground runs, as the reader has it now, and is named with the cells", async () => {
    const make = page();
    make("base", { code: "one" });
    const style = make("style", { code: "two", setup: "set", dependsOn: ["base"] });
    const user = make("user", {
      code: "own",
      files: [
        { name: "card.css", text: "the page's", from: "style" },
        { name: "plain.txt", text: "plain" },
      ],
    });
    expect(fileOf(user)).toBe("one\nset\ntwo");
    expect(keys(user).uses).toEqual([{ id: "style", label: "style" }]);
    expect(await ran(user)).toContain("[file card.css: 11]\\n[file plain.txt: 5]");

    style.loadText("three");
    await vi.waitFor(() => expect(fileOf(user)).toBe("one\nset\nthree"));
    expect(user.state.stale).toContain("run");
    expect(await ran(user)).toContain("[file card.css: 13]");
    expect(user.state.stale).not.toContain("run");
  }, 8000);

  it("goes both ways between two playgrounds, and says which one is missing", async () => {
    const make = page();
    const a = make("a", { code: "aaa", files: [{ name: "b.txt", text: "", from: "b" }] });
    await a.ready;
    expect(keys(a).usesError?.message).toBe(
      'the file "b.txt" is made by "b", and no playground here has this id',
    );
    await expect(a.run("run")).rejects.toMatchObject({ code: "dependency-missing" });
    const b = make("b", { code: "bb", files: [{ name: "a.txt", text: "", from: "a" }] });
    await vi.waitFor(() => expect(keys(a).usesError).toBeUndefined());
    expect([fileOf(a), fileOf(b)]).toEqual(["bb", "aaa"]);
    expect(await ran(b)).toContain("[file a.txt: 3]");
  }, 8000);
});

describe("a file that is another playground's output (D262)", () => {
  it("is its last good result, which a run asks for first where it is not there or of an older program", async () => {
    const make = page();
    const query = make("query", { code: 'a\n=b,"c"' });
    const user = make("user", { code: "own", files: table("query", "the page's") });
    const ofQuery = runs(query);
    expect(fileOf(user)).toBe("the page's");
    await user.run("run");
    expect(fileOf(user)).toBe('line\na\n"=b,""c"""\n');
    expect(user.state.stale).toEqual([]);
    await user.run("run");
    expect(ofQuery).toEqual(["lines"]);
    // Not the site's own: what the reader typed there may be in it.
    expect(writerOf(user)).toBe("reader");

    // The file stays as it was, and is out of date.
    query.loadText("changed");
    await vi.waitFor(() => expect(user.state.stale).toContain("run"));
    expect(fileOf(user)).toContain("a\n");
    await user.run("run");
    expect(fileOf(user)).toBe("line\nchanged\n");
    expect(ofQuery).toEqual(["lines", "lines"]);

    // One that gives no result keeps this one from running, on the program it would lack.
    query.loadText("!bang");
    await vi.waitFor(() => expect(query.state.stale).toContain("lines"));
    const { outputs } = await user.run("run");
    expect(outputs["run"]).toMatchObject({
      status: "failed",
      error: { code: "dependency-failed" },
    });
    expect(fileOf(user)).toBe("line\nchanged\n");
  }, 8000);

  it("is asked for also where the other package is not loaded yet, and its run ends with this one's (D98)", async () => {
    const make = page();
    const user = make("user", { code: "own", files: table("query", "the page's", "session") });
    await user.ready;
    const late = new Promise((resolve) => setTimeout(resolve, 300)).then(() => echoLanguage());
    const query = make("query", { code: "use late" }, late);
    await user.run("run");
    expect(fileOf(user)).toContain("late: undefined");

    query.loadText("hang");
    const stopped = user.run("run");
    await vi.waitFor(() => expect(statusOf(query, "session")).toBe("running"));
    user.stop();
    expect((await stopped).outputs["run"]?.status).toBe("cancelled");
    await vi.waitFor(() => expect(statusOf(query, "session")).toBe("cancelled"));

    user.update({ runTimeoutMs: 400 });
    expect((await user.run("run")).outputs["run"]?.status).toBe("timeout");
    await vi.waitFor(() => expect(statusOf(query, "session")).toBe("timeout"));
  }, 15000);

  it("waits for a run of it that goes on, which a Stop here leaves to whoever began it", async () => {
    const make = page();
    const query = make("query", { code: "use one" });
    const user = make("user", { code: "own", files: table("query", "", "session") });
    await Promise.all([query.ready, user.ready]);
    const go = holdRuns(query);
    const ofQuery = runs(query);
    // The output comes second there.
    const theirs = query.run(["lines", "session"], { by: readerToken() });
    await vi.waitFor(() => expect(statusOf(query, "lines")).toBe("running"));
    const stopped = user.run("run");
    await vi.waitFor(() => expect(statusOf(user, "run")).toBe("running"));
    user.stop();
    expect((await stopped).outputs["run"]?.status).toBe("cancelled");
    expect(statusOf(query, "lines")).toBe("running");

    const waits = user.run("run");
    go();
    expect((await waits).outputs["run"]?.status).toBe("ok");
    expect(fileOf(user)).toContain("one: undefined");
    await theirs;
    expect(ofQuery).toEqual(["lines", "session"]);

    // One that leaves the page while this one waits gives nothing.
    query.loadText("hang");
    void query.run("session", { by: readerToken() });
    await vi.waitFor(() => expect(statusOf(query, "session")).toBe("running"));
    const left = user.run("run");
    await vi.waitFor(() => expect(statusOf(user, "run")).toBe("running"));
    query.dispose();
    expect((await left).outputs["run"]?.error?.code).toBe("dependency-failed");
  }, 15000);

  it("is of one run for all who wait for it, which ends with the last of them or by its own Stop", async () => {
    const make = page();
    const query = make("query", { code: "use one" });
    const users = ["a", "b"].map((id) => make(id, { code: id, files: table("query") }));
    await Promise.all([query, ...users].map(({ ready }) => ready));
    const ofQuery = runs(query);
    let go: (() => void) | undefined;
    query.use({
      name: "test.held",
      install: (host) =>
        void host.run.beforeRun(() => new Promise<void>((resolve) => (go = resolve))),
    });
    const press = async () => {
      go = undefined;
      const runs = users.map((user) => user.run("run", { by: readerToken() }));
      // A run that is held, and engines that are there: a turn later both wait for it.
      await vi.waitFor(
        () => {
          expect(go).toBeDefined();
          for (const user of users) expect(user.snapshot.state.engine).toBe("ready");
        },
        { timeout: 10_000 },
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      return async () => (await Promise.all(runs)).map(({ outputs }) => outputs["run"]);
    };
    const first = await press();
    users[0]?.stop();
    go?.();
    expect((await first()).map((run) => run?.status)).toEqual(["cancelled", "ok"]);

    query.loadText("use two");
    const second = await press();
    query.stop();
    expect((await second()).map((run) => run?.error?.code)).toEqual([
      ...["dependency-failed", "dependency-failed"],
    ]);

    query.loadText("use three");
    await press();
    for (const user of users) user.stop();
    await vi.waitFor(() => expect(ofQuery).toEqual(["lines", "lines", "lines"]));
    expect(statusOf(query, "lines")).toBe("cancelled");

    // The reader's own run there gives them its result, also where they type there meanwhile.
    void query.run("lines", { by: readerToken() });
    const last = await press();
    query.applyChanges([{ from: 0, to: 0, insert: "half a " }], { provenance: "reader" });
    go?.();
    expect((await last()).map((run) => run?.status)).toEqual(["ok", "ok"]);
    expect(ofQuery).toHaveLength(4);
  }, 15000);

  it("is an error where the output is none, or where two need each other's result", async () => {
    const make = page();
    const a = make("a", { code: "a", files: table("b") });
    const b = make("b", { code: "b", files: [{ ...table("a")[0], output: "lnies" } as never] });
    await vi.waitFor(() =>
      expect(keys(b).usesError?.message).toBe(
        'the file "rows.csv" is made by "a", which has no output "lnies"',
      ),
    );
    b.update({ files: table("a") });
    await vi.waitFor(() => expect(keys(a).usesError?.code).toBe("dependency-cycle"));
    await expect(b.run("run")).rejects.toMatchObject({ code: "dependency-cycle" });
  }, 8000);
});

describe("whose a file is that another playground makes (D115, D262)", () => {
  it("is foreign as soon as that playground's program is: the site's call does not run it", async () => {
    const make = page();
    const style = make("style", { code: "ok" });
    const user = make("user", { code: "own", files: [{ name: "a.css", text: "", from: "style" }] });
    await user.run("run");
    expect(user.foreign).toBe(false);
    style.loadText("evil", { provenance: "foreign" });
    await vi.waitFor(() => expect(user.foreign).toBe(true));
    expect(user.provenance).toBe("site");
    await expect(user.run("run")).rejects.toMatchObject({ code: "foreign-code" });
    // The reader's press, once they see it, admits it.
    await user.run("run", { by: readerToken() });
    expect(fileOf(user)).toBe("evil");
  }, 8000);

  it("is foreign where a stranger's program gave the output, and nothing of it runs for another's press", async () => {
    const make = page();
    const query = make("query", { code: "ok" });
    const user = make("user", { code: "own", files: table("query") });
    await user.run("run");
    query.loadText("evil", { provenance: "foreign" });
    const ofQuery = runs(query);
    const { outputs } = await user.run("run", { by: readerToken() });
    expect(outputs["run"]?.error?.code).toBe("dependency-failed");
    expect(ofQuery).toEqual([]);

    await query.run("lines", { by: readerToken() });
    await vi.waitFor(() => expect(fileOf(user)).toBe("line\nevil\n"));
    expect(user.foreign).toBe(true);
    expect((await user.run("run")).outputs["run"]?.error?.code).toBe("foreign-code");
  }, 8000);
});

describe("what runs with such a file (D109, D115, D262)", () => {
  it("is as foreign as the package that the other playground is in, whoever wrote its code", async () => {
    const make = page();
    const foreign = echoLanguage().then((it) =>
      Object.assign(it as object, { provenance: "foreign" }),
    );
    const style = make("style", { code: "ok" }, foreign);
    const user = make("user", { code: "own", files: [{ name: "a.css", text: "", from: "style" }] });
    await Promise.all([style.ready, user.ready]);
    await vi.waitFor(() => expect(user.foreign).toBe(true));
    expect([style.provenance, user.provenance]).toEqual(["site", "site"]);
    await expect(user.run("run")).rejects.toMatchObject({ code: "foreign-code" });
  }, 8000);

  it("is as if nobody had pressed where the file turned foreign by what the press ran first", async () => {
    const make = page();
    const query = make("query", { code: "ok" });
    const user = make("user", { code: "own", files: table("query") });
    await Promise.all([query.ready, user.ready]);
    query.loadText("a stranger's", { provenance: "foreign" });
    // The reader admitted that program for itself.
    await query.run("run", { by: readerToken() });
    const both = ["run", "graph"];
    const { outputs } = await user.run(both, { by: readerToken() });
    expect(fileOf(user)).toBe("line\na stranger's\n");
    expect(user.foreign).toBe(true);
    for (const id of both) {
      expect(outputs[id]?.status, id).toBe("cancelled");
      expect(user.output(id), id).toMatchObject({ status: "idle", items: [] });
    }
    // The next press is for what the reader sees now.
    const next = await user.run("run", { by: readerToken() });
    expect(next.outputs["run"]?.status).toBe("ok");
  }, 8000);

  it("does not run by itself where the file is an output: what the reader typed may be in that", async () => {
    const make = page();
    const query = make("query", { code: "ok" });
    const user = make("user", { code: "own", files: table("query") });
    await Promise.all([query.ready, user.ready]);
    expect((await user.run("run", { by: mintAutorun() })).outputs).toEqual({});
    expect([statusOf(query, "lines"), statusOf(user, "run")]).toEqual(["idle", "idle"]);
  }, 8000);
});

describe("an output that `live` names (D193, D262)", () => {
  it("runs again once what the playground is built on changed and has its result, after the reader ran it", async () => {
    const make = page();
    const base = make("base", { code: "one" });
    const query = make("query", { code: "q" });
    const user = make("user", {
      code: "own",
      dependsOn: ["base"],
      files: table("query"),
      live: ["run"],
    });
    const ofUser = runs(user);
    const change = async (model: Model, code: string, output: string) => {
      model.loadText(code);
      await vi.waitFor(() => expect(user.state.stale).toContain("run"));
      await model.run(output);
    };
    await user.run("run");
    await change(base, "two", "run");
    // The site ran it, not the reader: it waits.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(ofUser).toEqual(["run"]);

    await user.run("run", { by: readerToken() });
    await change(query, "changed", "lines");
    await vi.waitFor(() => expect(ofUser).toHaveLength(3), 5000);
    expect(user.state.stale).toEqual([]);
    await change(base, "three", "run");
    await vi.waitFor(() => expect(ofUser).toHaveLength(4), 5000);

    // A press that has the file made first gives the result itself.
    query.loadText("again");
    await vi.waitFor(() => expect(user.state.stale).toContain("run"));
    const { outputs } = await user.run("run", { by: readerToken() });
    expect([outputs["run"]?.status, ofUser.length]).toEqual(["ok", 5]);
  }, 8000);

  it("follows a file that is a program at once, which has no result of its own to wait for", async () => {
    const make = page();
    const style = make("style", { code: "one" });
    const files = [{ name: "a.css", text: "", from: "style" }];
    const user = make("user", { code: "own", files, live: ["run"] });
    await user.run("run", { by: readerToken() });
    const ofUser = runs(user);
    style.loadText("two");
    await vi.waitFor(() => expect(ofUser).toEqual(["run"]), 5000);
    expect(user.state.stale).toEqual([]);
  }, 8000);
});
