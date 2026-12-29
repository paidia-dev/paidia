/**
 * The `input` feature over the echo fixture's real worker (docs/plan.md D91): what the fields
 * hold reaches the run, argv has only the page's text to start from, and a program kept or shared
 * carries stdin and options but never arguments.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Manifest } from "../../protocol/index.ts";
import { fakeRegistry } from "../kernel-fake.ts";
import type { Model } from "../facade.ts";
import { createModel } from "../model/model.ts";
import type { InputKeys, PlaygroundOptions } from "../model/types.ts";
import { decodeProgram, encodeProgram, type Program, type ProgramStorage } from "../storage.ts";
import { storage } from "./stored.ts";
import { echoLanguage, type TestEngine } from "./node-rig.ts";
import { splitArgv } from "../argv.ts";
import { argv } from "./argv.ts";
import { canAsk, cleanInput, input } from "./input.ts";
import { share } from "./share.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
});

let scopes = 0;
function echoModel(options: Omit<PlaygroundOptions, "language">, engine?: TestEngine): Model {
  const scope = `input-${++scopes}`;
  fakes.set(
    scope,
    fakeRegistry(() => echoLanguage(undefined, engine)),
  );
  const model = createModel({ ...options, language: "echo", scope });
  models.push(model);
  return model;
}

/** The text of the `run` output's items. */
const printed = (done: Awaited<ReturnType<Model["run"]>>) =>
  JSON.stringify(done.outputs["run"]?.items);

describe("splitArgv", () => {
  it("splits as a shell without expansion does", () => {
    expect(splitArgv(`  a  "b c" 'd "e"' f\\ g "" h"i"j \\"k`)).toEqual([
      "a",
      "b c",
      'd "e"',
      "f g",
      "",
      "hij",
      '"k',
    ]);
    expect(splitArgv("")).toEqual([]);
    expect(splitArgv('"a\\"b\\\\c\\d"')).toEqual(['a"b\\c\\d']);
  });
});

describe("whether a program can ask while it runs (D177)", () => {
  const variant = (features: string[]) => ({ features });
  const workers = (...workers: object[]) => ({ workers }) as unknown as Pick<Manifest, "workers">;
  const outputs = workers({ serves: ["outputs"], variants: [variant(["input"]), variant([])] });
  const away = { ...outputs.workers[0], remote: { build: "", features: ["input"] } };
  it.each([
    ["the variant that runs declares it", outputs, 0, false, true],
    ["the fallback does not", outputs, 1, false, false],
    ["the remote declares it", workers({ ...away, variants: [] }), 0, true, true],
    ["the remote does not, a variant does", workers({ ...away, remote: {} }), 0, true, false],
    ["a worker with nothing for the remote runs its variant there", outputs, 0, true, true],
    [
      "only the language server declares it",
      workers(
        { serves: ["lsp"], variants: [variant(["input"])] },
        { serves: ["outputs"], variants: [variant([])] },
      ),
      0,
      false,
      false,
    ],
  ])("%s", (_, manifest, at, remote, expected) => {
    expect(canAsk(manifest, at, remote)).toBe(expected);
  });
});

describe("the input feature", () => {
  it("says whether the program can ask as the variant that started does (D177)", async () => {
    const model = echoModel({ code: "x", inputs: true }, { fallsBack: true });
    model.use(input);
    await model.ready;
    const asks = () => (model.snapshot as unknown as InputKeys).input["run"]?.asks;
    expect(asks()).toBe(true);
    await model.run("run");
    expect(model.snapshot.variant?.index).toBe(1);
    expect(asks()).toBe(false);
  }, 30000);

  it("sends the fields' values with each run, and a call's own values win", async () => {
    const model = echoModel({ code: "x", argv: "--page one", inputs: true });
    const api = model.use(input);
    await model.ready;
    const values = () => (model.snapshot as unknown as InputKeys).input;
    // argv starts as the page's text; an output that takes nothing has no fields.
    expect(values()["run"]).toMatchObject({
      kinds: ["stdin", "argv", "options"],
      stdin: "",
      argv: "--page one",
      options: {},
    });
    expect(values()["lines"]).toBeUndefined();
    api.set("run", { stdin: "|in", options: { mode: "upper" } });
    expect(printed(await model.run("run"))).toContain("X|in--page one");
    api.set("run", { argv: "'two words' three" });
    const out = printed(await model.run("run", { stdin: "|call" }));
    expect(out).toContain("X|calltwo words three");
  }, 30000);

  it("produces what follows the code again as the reader chooses another option of it, and after a Reset", async () => {
    const model = echoModel(
      { code: 'echo "said"', inputs: ["options"], live: ["run"] },
      { follows: true },
    );
    const api = model.use(input);
    const shown = () => JSON.stringify(model.output("run").items);
    await model.activate();
    await vi.waitFor(() => expect(shown()).toContain("said"));
    api.set("run", { options: { mode: "upper" } });
    // What is there until then is of the option before.
    expect(model.state.stale).toContain("run");
    await vi.waitFor(() => expect(shown()).toContain("SAID"));
    expect(model.state.stale).not.toContain("run");
    await model.reset();
    await vi.waitFor(() => expect(shown()).toContain("said"));
  });

  it("ignores a stored program's input without the feature, and sends the page's argv alone, as it is now", async () => {
    const store: ProgramStorage = {
      list: async () => ({ entries: [] }),
      load: async () => ({
        language: "echo",
        files: [{ name: "main", text: "y" }],
        input: { run: { stdin: "|kept", options: { mode: "upper" } } },
        provenance: "reader",
      }),
      save: async () => ({ key: "k", updated: "" }),
      delete: async () => {},
    };
    const model = echoModel({
      code: "x",
      argv: "page 'two words'",
      storage: store,
      storageKey: "k",
    });
    model.use(storage);
    model.use(argv);
    await model.ready;
    await vi.waitFor(() => expect(model.code).toBe("y"));
    expect(model.installed("input")).toBeUndefined();
    const out = printed(await model.run("run"));
    expect(out).toContain("ypage two words");
    expect(out).not.toContain("kept");
    expect(out).not.toContain("Y");
    // The option as it is when the run starts (D91).
    model.update({ argv: "later" });
    expect(printed(await model.run("run"))).toContain("ylater");
  }, 30000);

  it("fills a run's stdin with the page's text: the field's text with `inputs`, else each run's, as it is now (D152)", async () => {
    const withFields = echoModel({ code: "x", stdin: "|page", inputs: true });
    const api = withFields.use(input);
    await withFields.ready;
    expect((withFields.snapshot as unknown as InputKeys).input["run"]?.stdin).toBe("|page");
    expect(printed(await withFields.run("run"))).toContain("x|page");
    api.set("run", { stdin: "|typed" });
    expect(printed(await withFields.run("run"))).toContain("x|typed");

    const bare = echoModel({ code: "x", stdin: "|page" });
    bare.use(argv);
    await bare.ready;
    expect(printed(await bare.run("run"))).toContain("x|page");
    expect(printed(await bare.run("run", { stdin: "|call" }))).toContain("x|call");
    bare.update({ stdin: "|later" });
    expect(printed(await bare.run("run"))).toContain("x|later");
  }, 30000);

  it("follows the page's values in the fields the reader left alone, and the kinds it asks for (D220)", async () => {
    const model = echoModel({ code: "x", inputs: true, argv: "one", stdin: "|first" });
    const api = model.use(input);
    await model.ready;
    const run = () => (model.snapshot as unknown as InputKeys).input["run"];
    model.update({ argv: "two", stdin: "|second" });
    expect(run()).toMatchObject({ argv: "two", stdin: "|second" });
    expect(printed(await model.run("run"))).toContain("x|secondtwo");
    expect(api.carried()).toBeUndefined();
    // What the reader typed stands, while the page shows its field.
    api.set("run", { argv: "typed", stdin: "|typed" });
    model.update({ argv: "three", stdin: "|third", inputs: ["stdin"] });
    expect(run()).toMatchObject({ kinds: ["stdin"], argv: "three", stdin: "|typed" });
    expect(printed(await model.run("run"))).toContain("x|typedthree");
    expect(api.carried()).toEqual({ run: { stdin: "|typed" } });
    await model.reset();
    expect(run()).toMatchObject({ argv: "three", stdin: "|third" });
    await model.undoReset();
    model.update({ inputs: true });
    expect(run()).toMatchObject({ argv: "typed", stdin: "|typed" });
  }, 30000);

  it("keeps stdin and the options with a program and never argv; a link is cut to what a run may take", async () => {
    const saved: Program[] = [];
    const store: ProgramStorage = {
      list: async () => ({ entries: [] }),
      load: async (key) =>
        key === "k"
          ? {
              language: "echo",
              files: [{ name: "main", text: "y" }],
              input: { run: { stdin: "kept", options: { mode: "upper" } } },
              provenance: "reader",
            }
          : undefined,
      save: async (_key, program) => {
        saved.push(program);
        return { key: "k", updated: "" };
      },
      delete: async () => {},
    };
    const model = echoModel({
      code: "x",
      argv: "page",
      inputs: ["stdin", "options"],
      storage: store,
      storageKey: "k",
    });
    model.use(storage);
    const api = model.use(input);
    await model.ready;
    await vi.waitFor(() => expect(model.code).toBe("y"));
    // What the program carried is in the fields; the page's argv stays.
    expect((model.snapshot as unknown as InputKeys).input["run"]).toEqual({
      kinds: ["stdin", "options"],
      stdin: "kept",
      asks: false,
      argv: "page",
      options: { mode: "upper" },
      params: {},
    });
    api.set("run", { stdin: "more", argv: "typed" });
    await model.use(storage).flush();
    expect(saved.at(-1)?.input).toEqual({ run: { stdin: "more", options: { mode: "upper" } } });
    // `undefined` is the page's own again.
    api.set("run", { stdin: undefined });
    expect(api.carried()).toEqual({ run: { options: { mode: "upper" } } });

    // A program that a key begins with has its own input, kept with the reader's first edit alone (D236).
    await model.use(storage).flush();
    const before = saved.length;
    await model.use(storage).openKey("k:example", "z", { stdin: "its own" });
    expect(api.carried()).toEqual({ run: { stdin: "its own" } });
    await model.use(storage).flush();
    expect(saved.length).toBe(before);
    await model.use(storage).openKey("k:other", "z");
    expect(api.carried()).toBeUndefined();

    const link = await decodeProgram(
      await encodeProgram({
        language: "echo",
        files: [{ name: "main", text: "x" }],
        input: {
          run: { stdin: "in", options: { mode: "upper", "Bad Id": "x" } },
          "Not An Id": { stdin: "no" },
          lines: { stdin: 3 as unknown as string },
        },
      }),
    );
    expect(cleanInput(link?.input)).toEqual({ run: { stdin: "in", options: { mode: "upper" } } });
    expect(cleanInput({ run: { argv: ["a"] } })).toBeUndefined();
  }, 30000);

  it("reads stored input by own key only: stdin, options or an output on Object.prototype reach no run", async () => {
    const model = echoModel({ code: "x", inputs: true });
    const api = model.use(input);
    await model.ready;
    const values = () => (model.snapshot as unknown as InputKeys).input;
    const proto = Object.prototype as Record<string, unknown>;
    try {
      proto["stdin"] = "|polluted";
      proto["options"] = { mode: "upper" };
      expect(cleanInput({ run: { stdin: "in" } })).toEqual({ run: { stdin: "in" } });
      api.take({ run: { options: { mode: "upper" } } });
      expect(values()["run"]).toMatchObject({ stdin: "", options: { mode: "upper" } });
      delete proto["stdin"];
      delete proto["options"];
      proto["run"] = { stdin: "|polluted" };
      api.take({ other: { stdin: "y" } });
      expect(values()["run"]).toMatchObject({ stdin: "" });
      delete proto["run"];
      // An output that asks for nothing gets no fields, whatever the prototype holds.
      proto["lines"] = { kinds: ["stdin"], stdin: "", argv: "", options: {} };
      api.set("lines", { stdin: "|polluted" });
      delete proto["lines"];
      expect(Object.hasOwn(values(), "lines")).toBe(false);
    } finally {
      for (const key of ["stdin", "options", "run", "lines"]) delete proto[key];
    }
  }, 30000);

  it("takes a share link's input by own key only: one on Object.prototype fills no field", async () => {
    const packed = await encodeProgram({
      language: "echo",
      files: [{ name: "main", text: "linked" }],
    });
    vi.stubGlobal("location", { href: "https://site.test/", hash: `#pg.a=${packed}` });
    const proto = Object.prototype as Record<string, unknown>;
    try {
      // Not enumerable, so that a `for…in` elsewhere (the grammar's clone) does not walk it.
      Object.defineProperty(proto, "input", {
        value: { run: { stdin: "|polluted" } },
        configurable: true,
        writable: true,
      });
      const model = echoModel({ inputs: true, id: "a", share: true });
      model.use(input);
      model.use(share);
      await model.ready;
      await vi.waitFor(() => expect(model.code).toBe("linked"));
      delete proto["input"];
      expect((model.snapshot as unknown as InputKeys).input["run"]).toMatchObject({ stdin: "" });
    } finally {
      delete proto["input"];
      vi.unstubAllGlobals();
    }
  }, 30000);
});
