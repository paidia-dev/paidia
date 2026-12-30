/**
 * The `steps` feature over a real worker (docs/plan.md D95): the steps test package checks its
 * document a sentence at a time. Driven as a site's feature would drive it: `feature("steps")` and
 * the snapshot. A model of its own has no language-server session: a step tells the worker the
 * document itself.
 */
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { documentHash } from "../../data/prefix.ts";
import type { StatesFile } from "../../data/states.ts";
import { readerToken } from "../../kernel/node.ts";
import type * as Reader from "../../kernel/reader.ts";
import { applyTextChanges } from "../changes.ts";
import type * as CodeRanges from "../code-ranges.ts";
import { controlSnapshot } from "../controls/control.ts";
import { step } from "../controls/stepping.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import type * as Session from "../model/session.ts";
import { fakeRegistry } from "../kernel-fake.ts";
import type { Model } from "../facade.ts";
import { createModel } from "../model/model.ts";
import { askedBy } from "../runs.ts";
import type { StepsKeys } from "../model/types.ts";
import { languageFrom, type TestRemote } from "./node-rig.ts";
import { follow } from "./follow.ts";
import { remote } from "./remote.ts";
import { noEngineAnswers, type StepsApi, steps, VIEW_DELAY } from "./steps.ts";
import { FEATURES } from "./table.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));
// Node makes no trusted event: what the kernel reads of one here, by the event.
const presses = vi.hoisted(() => new Map<unknown, Reader.Press>());
vi.mock("../../kernel/reader.ts", async (original) => {
  const real = await original<typeof Reader>();
  return {
    ...real,
    eventOf: (by: unknown) => (presses.has(by) ? by : real.eventOf(by)),
    inspect: (by: Event, now?: number) => presses.get(by) ?? real.inspect(by, now),
  };
});
// The `checking` handler converts each set of ranges it is handed once: its calls are counted.
const handed = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../code-ranges.ts", async (original) => {
  const real = await original<typeof CodeRanges>();
  return {
    ...real,
    toCodeRanges: (...args: Parameters<typeof real.toCodeRanges>) => {
      handed.calls++;
      return real.toCodeRanges(...args);
    },
  };
});

// As with an editor: the reader's typing tells the worker nothing until a session holds the
// document (`editor-attach.ts`), and an edit can come while a step's sync waits for the worker.
const typing = vi.hoisted(() => ({ silent: false, during: undefined as (() => void) | undefined }));
vi.mock("../model/session.ts", async (original) => {
  const real = await original<typeof Session>();
  return {
    ...real,
    syncHeadless: (...args: Parameters<typeof real.syncHeadless>) =>
      typing.silent ? Promise.resolve() : real.syncHeadless(...args),
    syncForCheck: (...args: Parameters<typeof real.syncForCheck>) => {
      const told = real.syncForCheck(...args);
      typing.during?.();
      return told;
    },
  };
});

const prover = join(import.meta.dirname, "..", "..", "..", "tests", "packages", "steps");
const models: Model[] = [];
afterEach(() => {
  for (const m of models.splice(0)) m.dispose();
});

const CODE = "intro n.\nintro m.\nsimpl.\n";

let scopes = 0;
async function stepping(code = CODE, provenance?: "foreign", away?: TestRemote) {
  const scope = `steps-${++scopes}`;
  const language = languageFrom(prover, away);
  fakes.set(
    scope,
    fakeRegistry(() => language),
  );
  const model = createModel({ language: "steps", scope, code });
  models.push(model);
  if (away) model.use(remote);
  const api: StepsApi = model.use(steps);
  if (provenance) model.loadText(code, { provenance });
  await model.ready;
  return { model, api };
}
const keys = (model: Model) => model.snapshot as unknown as StepsKeys;
const goals = async (model: Model, by?: ReturnType<typeof readerToken>) => {
  await model.run("goals", by ? { by } : {});
  return JSON.stringify(model.output("goals").items);
};

describe("the steps feature", () => {
  it("is loaded for a package whose variant steps, says what it checks or gives a tag's detail", () => {
    const when = FEATURES.find((row) => row.name === "steps")?.when.manifest;
    const options = Object.freeze({ language: "toy" });
    const manifest = (features?: string[]) =>
      ({ workers: [{ variants: [{}, features ? { features } : {}] }] }) as never;
    for (const feature of ["steps", "checking", "inspect"])
      expect(when?.(manifest([feature]), options)).toBe(true);
    expect(when?.(manifest(["input", "viewRange"]), options)).toBe(false);
    expect(when?.(manifest(), options)).toBe(false);
  });

  it.each([undefined, "foreign"] as const)(
    "asks for the site's remote at the reader's step, and answers the step once they agreed (%s, D125)",
    async (provenance) => {
      const away: TestRemote = { agreed: false };
      // A text of its own: one that came from a stranger stays theirs on the page.
      const code = provenance ? "intro a.\nsimpl.\n" : CODE;
      const { model, api } = await stepping(code, provenance, away);
      await api.step("next", { by: readerToken() });
      expect(model.state.remote).toMatchObject({ status: "consent", asks: 1, check: true });
      expect(keys(model).checked).toBeUndefined();
      away.agreed = true;
      // What the question's button does.
      await askedBy.get(model)?.again?.(readerToken({ named: "question" }) as unknown as Event);
      expect(keys(model).checked).toBeDefined();
    },
    30000,
  );

  it("steps on, back and to a place; says what the worker still checks; an edit before the step moves it back", async () => {
    const { model, api } = await stepping();
    expect(keys(model).checked).toBeUndefined();
    expect(await goals(model)).toContain('"sum 0"');
    await api.step("next");
    expect(keys(model).checked).toMatchObject({ from: 0, to: 8 });
    // The worker said what it checks, then that nothing is left: the host named `checking`.
    await vi.waitFor(() => expect(keys(model).checking).toEqual([]));
    await api.step("next");
    expect(keys(model).checked?.to).toBe(17);
    expect(await goals(model)).toContain('"names":["m"]');
    await api.step("previous");
    expect(keys(model).checked?.to).toBe(8);
    // A place: an offset of the reader's code, or a position; the last sentence before it.
    await api.step(20);
    expect(keys(model).checked?.to).toBe(17);
    await api.step({ line: 2, character: 6 });
    expect(keys(model).checked?.to).toBe(24);
    // An edit inside the checked text moves its end back to the edit; one after it moves nothing.
    model.applyChanges([{ from: 5, to: 5, insert: "x" }]);
    expect(keys(model).checked).toMatchObject({ from: 0, to: 5 });
    model.applyChanges([{ from: 20, to: 20, insert: "y" }]);
    expect(keys(model).checked?.to).toBe(5);
    // Code set whole keeps what it starts with.
    model.code = "intro z.\n";
    expect(keys(model).checked?.to).toBe(5);
    api.leave();
    expect(keys(model).checked).toBeUndefined();
  }, 30000);

  it("the first step goes on from a hidden setup, not into it", async () => {
    const { model, api } = await stepping();
    model.update({ setup: "intro s.\nintro t." });
    await api.step("next");
    expect(keys(model).checked).toMatchObject({ from: 0, to: 8 });
    await api.step("previous");
    expect(keys(model).checked).toMatchObject({ from: 0, to: 0 });
  }, 30000);

  it("a press on Step made while the feature loads is for the text it saw: a foreign text that comes meanwhile is not stepped, nor admitted", async () => {
    /** The reader presses Step, `meanwhile` happens, and only then the feature is in. */
    const pressed = async (model: Model, api: StepsApi, meanwhile: () => void) => {
      let arrive = () => {};
      const arrived = new Promise<void>((resolve) => (arrive = resolve));
      vi.spyOn(model, "feature").mockImplementation(async () => {
        await arrived;
        return api as never;
      });
      const click = new Event("click");
      const none = new Set<string>();
      presses.set(click, {
        event: click,
        stamp: performance.now(),
        acts: new Set(["activate"]),
        chord: false,
        hosts: none,
        asked: none,
      });
      const press = step.press?.(model, click, controlSnapshot(model));
      meanwhile();
      arrive();
      await press;
    };
    const foreign = "intro z.\n";
    const { model, api } = await stepping();
    await pressed(model, api, () => model.loadText(foreign, { provenance: "foreign" }));
    expect(keys(model).checked).toBeUndefined();
    await expect(api.step("next")).rejects.toMatchObject({ code: "foreign-code" });
    // The same press on a text that was there steps it, the page's or a foreign one.
    await pressed(model, api, () => {});
    expect(keys(model).checked?.to).toBe(8);
    const own = await stepping();
    await pressed(own.model, own.api, () => {});
    expect(keys(own.model).checked?.to).toBe(8);
  }, 30000);

  it("moves the step back for code set while an editor holds it: the site's and a collaborator's", async () => {
    const { model, api } = await stepping();
    let text = "";
    let given: EditorOptions | undefined;
    const editor: Partial<EditorAdapter> = {
      text: () => text,
      selection: () => ({ from: 0, to: 0 }),
      destroy: () => {},
      applyRemote: (changes) => {
        text = applyTextChanges(text, changes);
        given?.onChange?.({ text, remote: true });
      },
    };
    const make = (options: EditorOptions) => {
      given = options;
      text = options.doc;
      return editor as EditorAdapter;
    };
    await model.attach({} as HTMLElement, { editor: make });
    const at17 = async () => {
      await api.step(20);
      expect(keys(model).checked?.to).toBe(17);
    };
    await at17();
    model.applyChanges([{ from: 5, to: 5, insert: "x" }]);
    expect(keys(model).checked?.to).toBeLessThanOrEqual(5);
    model.loadText(CODE);
    await at17();
    model.loadText(`${CODE.slice(0, 5)}y${CODE.slice(5)}`);
    expect(keys(model).checked?.to).toBeLessThanOrEqual(5);
  }, 30000);

  it("tells the worker the document before it steps, with no run before it", async () => {
    const { model, api } = await stepping();
    // The first act after the start: nothing told the worker the code before.
    await api.step("next");
    expect(keys(model).checked).toMatchObject({ from: 0, to: 8 });
    // Code set while the engine runs, then a step.
    model.code = "intro a.\nintro bb.\n";
    await api.step({ line: 1, character: 9 });
    expect(keys(model).checked?.to).toBe(18);
  }, 30000);

  it("counts as checked no edit the worker was not told while the step's sync waited", async () => {
    const { model, api } = await stepping();
    typing.silent = true;
    typing.during = () => {
      typing.during = undefined;
      model.applyChanges([{ from: 0, to: 0, insert: "X" }], { provenance: "reader" });
    };
    try {
      // The worker steps "intro n." of the text it was told; the code is now "Xintro n.".
      await api.step("next");
    } finally {
      typing.silent = false;
      typing.during = undefined;
    }
    expect(model.code.startsWith("Xintro n.")).toBe(true);
    expect(keys(model).checked?.to ?? 0).toBe(0);
  }, 30000);

  it("produces what follows the cursor at the step position while the reader steps", async () => {
    const { model, api } = await stepping();
    // The facade loads it from the table; a model of its own is given it. An output follows once
    // it is live: produced, and not stale.
    model.use(follow);
    await goals(model);
    await api.step({ line: 1, character: 8 });
    await vi.waitFor(() =>
      expect(JSON.stringify(model.output("goals").items)).toContain("asked at line 1, character 8"),
    );
    expect(JSON.stringify(model.output("goals").items)).toContain(`"names":["m"]`);
  }, 30000);

  it("steps foreign text as its own press admits it, right after it is loaded", async () => {
    const { model, api } = await stepping(CODE, "foreign");
    await api.step("next", { by: readerToken() });
    expect(keys(model).checked?.to).toBe(8);
    model.loadText("intro long.\nsimpl.\n", { provenance: "foreign" });
    await api.step("next", { by: readerToken() });
    expect(keys(model).checked?.to).toBe(11);
  }, 30000);

  it("supersedes a step that waits, which then moves nothing", async () => {
    const { model, api } = await stepping();
    await goals(model);
    const first = api.step("next");
    const second = api.step({ line: 1, character: 8 });
    await Promise.all([first, second]);
    expect(keys(model).checked?.to).toBe(17);
  }, 30000);

  it("takes a step for each of several quick presses, and none after an edit or another step", async () => {
    const { model, api } = await stepping();
    await goals(model);
    await Promise.all([api.step("next"), api.step("next"), api.step("next")]);
    expect(keys(model).checked?.to).toBe(CODE.length - 1);
    await Promise.all([api.step("previous"), api.step("previous")]);
    expect(keys(model).checked?.to).toBe(8);
    // The text that the reader works on is not stepped over.
    const edited = [api.step("next"), api.step("next")];
    model.code = CODE.replace("intro m", "intro k");
    await Promise.all(edited);
    expect(keys(model).checked?.to).toBeLessThan(CODE.indexOf("simpl"));
    // Another step than the same one again ends those that wait.
    await api.step(0);
    await Promise.all([api.step("next"), api.step("next"), api.step({ line: 0, character: 8 })]);
    expect(keys(model).checked?.to).toBe(8);
  }, 30000);

  it("drops what the worker checks in a version of the document it no longer holds", async () => {
    const { model, api } = await stepping("intro n.\nstale.\n");
    await api.step("next");
    // The document changed, so the worker holds version 2; its word on version 1 comes after its
    // word that nothing is left.
    model.code = "intro m.\nstale.\n";
    handed.calls = 0;
    await api.step("next");
    await vi.waitFor(() => expect(handed.calls).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 300));
    expect(keys(model).checking).toEqual([]);
  }, 30000);

  it("runs a package whose outputs are all on demand on the reader's Run, on foreign text too (D157)", async () => {
    // The steps package with its goals on demand alone, for the whole document.
    const dir = await mkdtemp(join(tmpdir(), "demand-only-"));
    await cp(prover, dir, { recursive: true });
    const from = /"triggers": \["run", "demand"\],\s*"needs": "position",\s*"follow": "cursor"/;
    const text = await readFile(join(dir, "source.json"), "utf8");
    expect(text).toMatch(from);
    await writeFile(join(dir, "source.json"), text.replace(from, '"triggers": ["demand"]'));
    const scope = `steps-${++scopes}`;
    const language = languageFrom(dir);
    fakes.set(
      scope,
      fakeRegistry(() => language),
    );
    const model = createModel({ language: "steps", scope, code: "" });
    models.push(model);
    model.loadText(CODE, { provenance: "foreign" });
    await model.ready;
    // The site's own call is refused; the reader's press runs the goals.
    await expect(model.run()).rejects.toMatchObject({ code: "foreign-code" });
    const { outputs } = await model.run(undefined, { by: readerToken() });
    expect(Object.keys(outputs)).toEqual(["goals"]);
    expect(JSON.stringify(model.output("goals").items)).toContain('"sum 0"');
  }, 30000);

  it("keeps the newest of a flood of checking notifications, so the last word arrives", async () => {
    const { model, api } = await stepping("flood.\nintro n.\n");
    await goals(model);
    handed.calls = 0;
    const start = performance.now();
    await api.step("next");
    await new Promise((r) => setTimeout(r, Math.max(0, 900 - (performance.now() - start))));
    // 201 notifications in a moment, past the row's 30 a second: no more than 30 and the
    // newest held are handed on in the first second, and the last one, none left, counts.
    expect(handed.calls).toBeGreaterThan(0);
    expect(handed.calls).toBeLessThanOrEqual(31);
    await vi.waitFor(() => expect(keys(model).checking).toEqual([]), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 1200));
    expect(keys(model).checking).toEqual([]);
  }, 30000);

  it("never shows as checked text that changed while the step waited", async () => {
    // `slow` makes the worker answer a step after 300 ms.
    const code = "slow.\nintro n.\nintro m.\n";
    const { model, api } = await stepping(code);
    await goals(model);
    const late = async (change: () => void) => {
      api.leave();
      const asked = api.step({ line: 2, character: 8 });
      await new Promise((r) => setTimeout(r, 100));
      change();
      // Foreign text stops the engine, and the step with it.
      await asked.catch(() => {});
      return keys(model).checked?.to ?? 0;
    };
    // The reader's own edit before the step's place: checked up to the edit.
    const own = { provenance: "reader" } as const;
    expect(await late(() => model.applyChanges([{ from: 0, to: 0, insert: "EDIT " }], own))).toBe(
      0,
    );
    // An edit past the step's place moves nothing.
    expect(await late(() => model.applyChanges([{ from: 29, to: 29, insert: "x" }], own))).toBe(28);
    // Foreign text loaded meanwhile: none of it checked.
    expect(await late(() => model.loadText("z".repeat(28), { provenance: "foreign" }))).toBe(0);
  }, 30000);

  // The HTML, and words only for foreign code, are a browser's: `tests/hostile-methods.spec.ts`.
  it("gives a tag's detail, with where the tag stands; null for none", async () => {
    const { model, api } = await stepping();
    await goals(model);
    await api.step({ line: 1, character: 8 });
    const detail = await api.inspect("goals", "goal", "t-m");
    expect(detail?.text).toContain("natural numbers");
    expect(detail?.text).toContain("of m");
    expect(detail?.definition).toMatchObject({ from: 9, to: 17 });
    expect(await api.inspect("goals", "goal", "sum")).toBeNull();
    const signal = AbortSignal.abort();
    await expect(api.inspect("goals", "goal", "t-m", { signal })).rejects.toThrow();
  }, 30000);

  it("tells the worker the lines in view once calls rest", async () => {
    const { model, api } = await stepping();
    await goals(model);
    api.viewRange({ from: 0, to: 8 });
    api.viewRange({ from: 9, to: 24 });
    await new Promise((r) => setTimeout(r, VIEW_DELAY + 100));
    expect(await goals(model)).toContain("in view: lines 1 to 2");
  }, 30000);

  it("steps a foreign document only once the reader's press admitted it", async () => {
    const { model, api } = await stepping(CODE, "foreign");
    await expect(api.step("next")).rejects.toMatchObject({ code: "foreign-code" });
    expect(keys(model).checked).toBeUndefined();
    await goals(model, readerToken());
    await api.step({ line: 1, character: 8 });
    expect(keys(model).checked?.to).toBe(17);
    // Foreign text the reader has not admitted: the kernel's admission refuses the step itself.
    model.loadText(`${CODE}intro k.\n`, { provenance: "foreign" });
    await expect(api.step("next")).rejects.toMatchObject({ code: "foreign-code" });
    expect(keys(model).checked?.to).toBe(17);
  }, 30000);

  describe("with the states a build published (D199)", () => {
    const goalsAt = (n: number) => ({
      output: "goals",
      status: "ok" as const,
      items: [{ id: "goal", kind: "text/plain" as const, data: `published ${n}` }],
    });
    const published = (hash = documentHash(CODE)): StatesFile => ({
      states: 1,
      language: "steps",
      documentHash: hash,
      steps: [
        { at: 0, outputs: [goalsAt(0)] },
        { at: 8, outputs: [goalsAt(1)] },
        { at: 17, outputs: [goalsAt(2)] },
        { at: 24 },
      ],
    });
    const source = {
      states: 1 as const,
      src: "https://site.test/states.json",
      documentHash: documentHash(CODE),
    };
    const here = "https://site.test/page";
    /** A `fetch` that, as a browser's with `mode: "same-origin"`, refuses another origin. */
    const serving = (file: StatesFile | undefined, failures = 0) => {
      let failing = failures;
      const fetching = vi.fn(async (url: string, init?: { mode?: string }) => {
        if (init?.mode === "same-origin" && new URL(url).origin !== new URL(here).origin)
          throw new TypeError("Failed to fetch");
        if (failing-- > 0) throw new TypeError("Failed to fetch");
        return { ok: file !== undefined, json: async () => file };
      });
      vi.stubGlobal("fetch", fetching);
      return fetching;
    };
    afterEach(() => vi.unstubAllGlobals());
    const shown = (model: Model) =>
      (model.output("goals").items[0] as { data: string } | undefined)?.data;

    it("answers a step from them while the code is as published: nothing starts, and the goals are the published ones", async () => {
      const fetching = serving(published());
      const { model, api } = await stepping();
      model.publish(source);
      // Nothing is fetched before the first press.
      expect(fetching).not.toHaveBeenCalled();
      await api.step("next");
      expect(keys(model).checked).toMatchObject({ from: 0, to: 8 });
      expect(shown(model)).toBe("published 1");
      await api.step("next");
      expect(shown(model)).toBe("published 2");
      await api.step(30);
      expect(keys(model).checked?.to).toBe(24);
      expect(shown(model)).toBe("published 2");
      await api.step("previous");
      expect(keys(model).checked?.to).toBe(17);
      // The last step has no further one.
      await api.step("next");
      await api.step("next");
      expect(keys(model).checked?.to).toBe(24);
      expect(fetching).toHaveBeenCalledTimes(1);
      expect(model.snapshot.state.engine).toBe("idle");
      api.leave();
      expect(keys(model).checked).toBeUndefined();
      expect(model.snapshot.state.engine).toBe("idle");
      // The goals at a step are no result of the page's code as a whole: a Reset shows none of them (D229).
      await model.reset();
      expect(shown(model)).toBeUndefined();
    }, 30000);

    it("leaves a text that was edited to the engine, which answers as for any text", async () => {
      const fetching = serving(published());
      const { model, api } = await stepping();
      model.publish(source);
      await api.step("next");
      expect(model.snapshot.state.engine).toBe("idle");
      model.applyChanges([{ from: 20, to: 20, insert: " " }]);
      await api.step("next", { by: readerToken() });
      expect(keys(model).checked?.to).toBe(17);
      expect(model.snapshot.state.engine).toBe("ready");
      // What was shown is of the text as it was.
      expect(model.isStale(model.output("goals"))).toBe(true);
      expect(fetching).toHaveBeenCalledTimes(1);
    }, 30000);

    it("never answers a stranger's text from them for its hash, but answers the page's own text, whoever wrote it", async () => {
      const other = "intro z.\nintro y.\nsimpl.\n";
      const fetching = serving(published(documentHash(other)));
      const stranger = await stepping();
      stranger.model.loadText(other, { provenance: "foreign" });
      stranger.model.publish({ ...source, documentHash: documentHash(other) });
      await expect(stranger.api.step("next")).rejects.toMatchObject({ code: "foreign-code" });
      expect(fetching).not.toHaveBeenCalled();
      // A stranger's text equal to the page's, character by character, is the page's text.
      serving(published());
      const same = await stepping(CODE, "foreign");
      same.model.publish(source);
      await same.api.step("next");
      expect(shown(same.model)).toBe("published 1");
      expect(same.model.snapshot.state.engine).toBe("idle");
    }, 30000);

    it("answers again once the reader's edit is undone", async () => {
      serving(published());
      const { model, api } = await stepping();
      model.publish(source);
      await api.step("next");
      model.applyChanges([{ from: 24, to: 24, insert: "x" }]);
      model.applyChanges([{ from: 24, to: 25, insert: "" }]);
      await api.step("next", { by: readerToken() });
      expect(shown(model)).toBe("published 2");
      expect(model.snapshot.state.engine).toBe("idle");
      expect(model.isStale(model.output("goals"))).toBe(false);
    }, 30000);

    it.each([
      ["no-variant", "idle", true],
      ["engine-failed", "failed", true],
      ["foreign-code", "idle", false],
      ["remote-consent", "idle", false],
      ["aborted", "ready", false],
    ])(
      "takes the refusal %s with the engine %s as a failure of the engine: %s",
      (code, engine, failed) => {
        expect(noEngineAnswers(code, engine)).toBe(failed);
      },
    );

    it("runs the outputs again at the first step the engine answers after the file did", async () => {
      serving(published(), 1);
      const { model, api } = await stepping();
      model.publish(source);
      await goals(model, readerToken());
      // The first file did not come: the engine answers and holds the goals at 8.
      await api.step("next", { by: readerToken() });
      expect(keys(model).checked?.to).toBe(8);
      // The file comes at the next press and answers it.
      await api.step("next");
      expect(shown(model)).toBe("published 2");
      model.applyChanges([{ from: 24, to: 24, insert: " " }]);
      // The engine goes back to 8 and must produce the goals there, not leave the published ones.
      await api.step(8, { by: readerToken() });
      await vi.waitFor(() => expect(shown(model) ?? "").not.toContain("published"), {
        timeout: 5000,
      });
      // As for the site's text and a stranger's, whose step the reader's press admits.
      for (const provenance of ["site", "foreign"] as const) {
        const { model, api } = await stepping();
        model.publish(source);
        await api.step("next");
        expect(shown(model)).toBe("published 1");
        model.loadText(`${CODE}intro z.\n`, { provenance });
        await api.step(8, { by: readerToken() });
        await vi.waitFor(() => expect(shown(model) ?? "").not.toContain("published"));
        await vi.waitFor(() => expect(model.output("goals").status).toBe("ok"));
      }
    }, 30000);

    it("leaves the host's name on Run after a step that shows the goals there: it is no Run (D249)", async () => {
      serving(published());
      const away: TestRemote = { agreed: false };
      const { model, api } = await stepping(CODE, undefined, away);
      model.use(follow);
      model.publish(source);
      await api.step("next");
      model.code = `${CODE}intro y.\n`;
      await api.step("next", { by: readerToken() });
      away.agreed = true;
      await askedBy.get(model)?.again?.(readerToken({ named: "question" }) as unknown as Event);
      await vi.waitFor(() => expect(shown(model) ?? "").not.toContain("published"));
      await vi.waitFor(() => expect(model.output("goals").status).toBe("ok"));
      expect(model.state.remote).toMatchObject({ status: "connected", namesHost: true });
      // The next step shows them too, though the reader has agreed to checks alone.
      const before = shown(model);
      await api.step("next", { by: readerToken() });
      await vi.waitFor(() => expect(shown(model)).not.toBe(before));
      expect(model.output("goals").status).toBe("ok");
      expect(model.state.remote).toMatchObject({ status: "connected", namesHost: true });
      await goals(model, readerToken({ named: "label" }));
      expect(model.state.remote).not.toHaveProperty("namesHost");
    }, 30000);

    it("does not take a file that is not of this text, or that cannot be had, nor one of another site", async () => {
      for (const [file, address] of [
        [published("another"), source.src],
        [undefined, source.src],
        [published(), "https://elsewhere.test/states.json"],
      ] as const) {
        const fetching = serving(file);
        const { model, api } = await stepping();
        model.publish({ ...source, src: address });
        await api.step("next");
        expect(keys(model).checked?.to).toBe(8);
        expect(model.snapshot.state.engine).toBe("ready");
        expect(shown(model) ?? "").not.toContain("published");
        expect(fetching.mock.calls.length).toBe(1);
        expect(fetching.mock.calls[0]?.[1]).toMatchObject({ mode: "same-origin" });
        vi.unstubAllGlobals();
      }
    }, 30000);
  });
});
