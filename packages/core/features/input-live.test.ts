/**
 * The `input-live` feature over a real worker that asks (docs/plan.md D97): the degrade test
 * package's first variant asks the reader for a line until the end of input. What the peer holds
 * (one request at a time per run, the answer's size, the hold and its budget, a request outside a
 * run) is tested in `model/feature.test.ts` and `kernel/peer.test.ts`.
 */
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_INPUT_TEXT_LENGTH } from "../../protocol/index.ts";
import { mintAutorun } from "../../kernel/admit.ts";
import { readerToken } from "../../kernel/node.ts";
import { fakeRegistry } from "../kernel-fake.ts";
import type { Model } from "../facade.ts";
import { type CorePort, coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import { createModel } from "../model/model.ts";
import { askedBy } from "../runs.ts";
import type { AskingKeys } from "../model/types.ts";
import { inputLive, type InputLiveApi } from "./input-live.ts";
import { languageFrom, type TestRemote } from "./node-rig.ts";
import { remote } from "./remote.ts";
import { FEATURES } from "./table.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const asker = join(import.meta.dirname, "..", "..", "..", "tests", "packages", "degrade");
const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
});

let scopes = 0;
function askingModel(code: string, away?: TestRemote, feature = inputLive) {
  const scope = `input-live-${++scopes}`;
  const language = languageFrom(asker, away);
  fakes.set(
    scope,
    fakeRegistry(() => language),
  );
  const model = createModel({ language: "degrade", scope, code });
  models.push(model);
  const api = model.use(feature);
  return { model, api };
}
const asking = (model: Model) => (model.snapshot as unknown as AskingKeys).asking;
const printed = (model: Model) => JSON.stringify(model.output("run").items);
/** Resolves once `holds` says yes of the model, however long its worker takes to start. */
const until = (model: Model, holds: () => boolean) =>
  new Promise<void>((resolve) => {
    const look = () => {
      if (!holds()) return;
      stop();
      resolve();
    };
    const stop = model.subscribe(look);
    look();
  });
/** The model's next request, once it has one. */
const asked = async (model: Model) => {
  await until(model, () => asking(model) !== null);
  return asking(model);
};

describe("the input-live feature", () => {
  it("is loaded for a package whose variant declares `input`, and for no other", () => {
    const when = FEATURES.find((row) => row.name === "input-live")?.when.manifest;
    const options = Object.freeze({ language: "toy" });
    const manifest = (features?: string[]) =>
      ({
        workers: [{ variants: [{}, features ? { features } : {}] }],
      }) as never;
    expect(when?.(manifest(["input"]), options)).toBe(true);
    expect(when?.(manifest(["steps"]), options)).toBe(false);
    expect(when?.(manifest(), options)).toBe(false);
  });

  it("names `input`, says the request and takes the run's answers and the end of input", async () => {
    const { model, api } = askingModel("Name?");
    await model.ready;
    const events: unknown[] = [];
    model.addEventListener("playground-ask", (e) => events.push((e as CustomEvent).detail));
    expect(asking(model)).toBeNull();
    const run = model.run("run");
    await asked(model);
    // The site's own call is not the reader's press: no focus. Nobody cancelled: the line is drawn.
    expect(asking(model)).toEqual({
      output: "run",
      run: run.id,
      prompt: "Name?",
      focus: false,
      line: true,
      timed: false,
    });
    expect(model.snapshot.states).toContain("asking");
    expect(events).toEqual([{ output: "run", prompt: "Name?", run: run.id }]);
    // Another run's id is not this request's; a wrong shape or a long text is the caller's error,
    // the length counted as `MAX_INPUT_TEXT_LENGTH` counts it, in UTF-16 code units.
    expect(api.answer({ text: "x" }, "another")).toBe(false);
    expect(api.answer({ text: "é".repeat(MAX_INPUT_TEXT_LENGTH) }, "another")).toBe(false);
    expect(() => api.answer({ text: "x".repeat(MAX_INPUT_TEXT_LENGTH + 1) })).toThrow(RangeError);
    expect(() => api.answer({ line: "x" } as never)).toThrow(TypeError);
    expect(() => api.answer({ eof: false } as never)).toThrow(TypeError);
    expect(api.answer({ text: "Ada" }, run.id)).toBe(true);
    await until(model, () => printed(model).includes("heard: Ada"));
    await asked(model);
    expect(api.answer({ eof: true as const })).toBe(true);
    expect((await run).outputs["run"]?.status).toBe("ok");
    expect(printed(model)).toContain("end of input");
    expect(asking(model)).toBeNull();
    expect(model.snapshot.states).not.toContain("asking");
    expect(api.answer({ text: "late" })).toBe(false);
  });

  it("focuses the line for the reader's press; a page that cancels the event draws none; Stop ends the request", async () => {
    const { model, api } = askingModel("Say?");
    await model.ready;
    const pressed = model.run("run", { by: readerToken() });
    expect(await asked(model)).toMatchObject({ focus: true, line: true });
    api.answer({ eof: true });
    await pressed;
    model.addEventListener("playground-ask", (e) => e.preventDefault());
    const run = model.run("run");
    expect(await asked(model)).toMatchObject({ prompt: "Say?", line: false });
    run.cancel();
    expect((await run).outputs["run"]?.status).toBe("cancelled");
    expect(asking(model)).toBeNull();
  });

  it("gives a run on the site's remote that the reader has not agreed to the end of input: no event, no line; their own run asks them (D123)", async () => {
    const away: TestRemote = { agreed: true };
    const { model, api } = askingModel("Name?", away);
    model.use(remote);
    await model.ready;
    const events: unknown[] = [];
    model.addEventListener("playground-ask", (e) => events.push((e as CustomEvent).detail));
    const { outputs } = await model.run("run", { by: mintAutorun() });
    expect(outputs["run"]?.status).toBe("ok");
    expect(printed(model)).toContain("end of input");
    expect([events, asking(model), away.asked]).toEqual([[], null, 1]);
    // A press of theirs that waits for the answer stays what the question's button does, whoever's program asks meanwhile.
    await model.run("run", { by: readerToken() });
    await model.run("run", { by: mintAutorun() });
    expect(askedBy.get(model)).toMatchObject({ held: true, again: expect.any(Function) });
    // The reader's press through an element that names the host agrees, and their run asks them.
    const pressed = model.run("run", { by: readerToken({ named: "label" }) });
    expect(await asked(model)).toMatchObject({ focus: true, line: true });
    api.answer({ text: "Ada" });
    await until(model, () => printed(model).includes("heard: Ada"));
    await asked(model);
    api.answer({ eof: true });
    expect((await pressed).outputs["run"]?.status).toBe("ok");
  }, 10000);

  it("gives an autorun the end of input also where a Run took its text along, whose own run asks them (D249)", async () => {
    // The kernel's answers for such a playground: this one's text may go, and only that Run may run it.
    const port = { mayGo: () => true, turned: () => false };
    const along = coreFeature({
      name: "input-live",
      install: (host, core): InputLiveApi =>
        (inputLive.install as (host: FeatureHost, core: CorePort) => InputLiveApi)(host, {
          ...core,
          ...port,
        }),
    });
    const { model, api } = askingModel("Name?", undefined, along);
    await model.ready;
    const { outputs } = await model.run("run", { by: mintAutorun() });
    expect(outputs["run"]?.status).toBe("ok");
    expect(printed(model)).toContain("end of input");
    const run = model.run("run");
    expect(await asked(model)).toMatchObject({ line: true });
    api.answer({ eof: true });
    expect((await run).outputs["run"]?.status).toBe("ok");
  }, 10000);

  it("says when the run's hold is spent: its time limit runs while it waits", async () => {
    // From before the engine starts: its clock must not run backwards, or the worker's share of
    // messages (so many a second) shrinks by the time that the process has been up.
    vi.useFakeTimers();
    try {
      const { model, api } = askingModel("Late?");
      await model.ready;
      await model.activate();
      const run = model.run("run");
      expect(await asked(model)).toMatchObject({ timed: false });
      await vi.advanceTimersByTimeAsync(600_000);
      expect(asking(model)).toMatchObject({ timed: true });
      api.answer({ text: "now" });
      // The next request of the same run holds nothing: it says so at once.
      expect(await asked(model)).toMatchObject({ timed: true });
      api.answer({ eof: true });
      expect((await run).outputs["run"]?.status).toBe("ok");
    } finally {
      vi.useRealTimers();
    }
  });
});
