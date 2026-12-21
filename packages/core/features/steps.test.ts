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
import { readerToken } from "../../kernel/node.ts";
import type * as Reader from "../../kernel/reader.ts";
import { applyTextChanges } from "../changes.ts";
import type * as CodeRanges from "../code-ranges.ts";
import { controlSnapshot } from "../controls/control.ts";
import { step } from "../controls/stepping.ts";
import type { EditorAdapter, EditorOptions } from "../editor.ts";
import type * as Session from "../model/session.ts";
import { fakeRegistry } from "../kernel-fake.ts";
import { createModel, type Model } from "../model/model.ts";
import type { StepsKeys } from "../model/types.ts";
import { languageFrom } from "./node-rig.ts";
import { follow } from "./follow.ts";
import { type StepsApi, steps, VIEW_DELAY } from "./steps.ts";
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
async function stepping(code = CODE, provenance?: "foreign") {
  const scope = `steps-${++scopes}`;
  const language = languageFrom(prover);
  fakes.set(
    scope,
    fakeRegistry(() => language),
  );
  const model = createModel({ language: "steps", scope, code });
  models.push(model);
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
        given?.onChange?.(text, true);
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
      model.applyChanges([{ from: 0, to: 0, insert: "X" }], { as: "reader" });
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
    // The steps package with its goals on demand alone, as a prover's often are.
    const dir = await mkdtemp(join(tmpdir(), "demand-only-"));
    await cp(prover, dir, { recursive: true });
    for (const [file, from, to] of [
      ["source.json", '"triggers": ["run", "demand"]', '"triggers": ["demand"]'],
      ["worker.js", 'triggers: ["run", "demand"]', 'triggers: ["demand"]'],
    ] as const) {
      const text = await readFile(join(dir, file), "utf8");
      expect(text).toContain(from);
      await writeFile(join(dir, file), text.replace(from, to));
    }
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
    const own = { as: "reader" } as const;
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
});
