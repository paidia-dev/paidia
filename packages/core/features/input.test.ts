/**
 * The `input` feature over the echo fixture's real worker (docs/plan.md D91): what the fields
 * hold reaches the run, argv has only the page's text to start from, and a program kept or shared
 * carries stdin and options but never arguments.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeRegistry } from "../kernel-fake.ts";
import { createModel, type Model } from "../model/model.ts";
import type { InputKeys, PlaygroundOptions } from "../model/types.ts";
import { decodeProgram, encodeProgram, type Program, type Storage } from "../storage.ts";
import { storage } from "./stored.ts";
import { echoLanguage } from "./node-rig.ts";
import { splitArgv } from "../argv.ts";
import { argv } from "./argv.ts";
import { cleanInput, input } from "./input.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
});

let scopes = 0;
function echoModel(options: Omit<PlaygroundOptions, "language">): Model {
  const scope = `input-${++scopes}`;
  fakes.set(
    scope,
    fakeRegistry(() => echoLanguage()),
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

describe("the input feature", () => {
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

  it("ignores a stored program's input without the feature, and sends the page's argv alone, as it is now", async () => {
    const store: Storage = {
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

  it("keeps stdin and the options with a program and never argv; a link is cut to what a run may take", async () => {
    const saved: Program[] = [];
    const store: Storage = {
      list: async () => ({ entries: [] }),
      load: async () => ({
        language: "echo",
        files: [{ name: "main", text: "y" }],
        input: { run: { stdin: "kept", options: { mode: "upper" } } },
        provenance: "reader",
      }),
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
      argv: "page",
      options: { mode: "upper" },
    });
    api.set("run", { stdin: "more", argv: "typed" });
    await model.use(storage).flush();
    expect(saved.at(-1)?.input).toEqual({ run: { stdin: "more", options: { mode: "upper" } } });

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
});
