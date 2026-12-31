import { afterEach, beforeAll, describe, expect, expectTypeOf, test, vi } from "vitest";
import { createTranslator, type MessageKey } from "../i18n.ts";
import type { Model } from "../facade.ts";
import { english } from "../../data/messages.ts";
import type * as ItemsText from "../../protocol/items-text.ts";
import type * as Reader from "../../kernel/reader.ts";
import { type Capabilities, NO_CAPABILITIES } from "../queries/capabilities.ts";
import { CONTROLS, type LazyControl } from "./builtin.ts";
import { createModel } from "../model/model.ts";
import { runOutputs } from "../runs.ts";
import { type Expansion, offerExpansion, pressControl, strokeOf } from "./control.ts";
import {
  ACKNOWLEDGED_MS,
  acknowledgement,
  type Control,
  type ControlSnapshot,
  control,
  controlNamed,
  controlNames,
  controlSnapshot,
  defineControl,
  isBuiltIn,
  type KeyedControl,
  keyed,
  keyOf,
  loadControl,
  onAcknowledgement,
  onKeyed,
} from "./index.ts";

/** The length of each list of items printed as text: Copy's state prints none whole (D143). */
const printed = vi.hoisted(() => [] as number[]);
vi.mock("../../protocol/items-text.ts", async (real) => {
  const module = await real<typeof ItemsText>();
  return {
    ...module,
    itemsToText: (items: Parameters<typeof module.itemsToText>[0]) => {
      printed.push(items.length);
      return module.itemsToText(items);
    },
  };
});

/**
 * The reader's press, which Node cannot make (no trusted event): the kernel's predicate (D153) also
 * takes this one object, here only. The browser specs hold the real presses.
 */
const PRESS = vi.hoisted(() => Object.freeze({ type: "click" }) as Event);
vi.mock("../../kernel/reader.ts", async (real) => {
  const module = await real<typeof Reader>();
  return { ...module, isReaderPress: (by: unknown) => by === PRESS || module.isReaderPress(by) };
});

const t = createTranslator("en");
/** The built-in controls that load on demand, but Copy and Download, whose own tests load them (D91, D94, D130). */
const LAZY = [
  "check",
  "expand",
  "format",
  "hint",
  "mark",
  "pin",
  "rename",
  "code-actions",
  "reset-session",
  "rerun-session",
  "solution",
  "step",
  "step-back",
  "step-to",
  "undo",
  "redo",
  "undo-reset",
  "wrap",
];
/** The built-in controls these tests read at once: every one but Copy, Download and Share. */
const LOADED = CONTROLS.map((row) => row.name).filter(
  (name) => !["copy", "download", "share"].includes(name),
);
beforeAll(async () => {
  for (const name of LAZY) await loadControl(name);
});
type State = ControlSnapshot["state"];

/** A snapshot by hand: a package that runs, loaded and idle, unless the test says otherwise. */
function snap(
  over: Omit<Partial<ControlSnapshot>, "state"> & {
    state?: Partial<State>;
    /** The package's outputs, a shorthand for `language.outputs`. */
    declared?: { id: string; triggers: string[]; needs?: string; tests?: true }[];
  } = {},
): ControlSnapshot {
  const { state, declared = [{ id: "run", triggers: ["run"] }], ...rest } = over;
  return {
    outputs: {},
    progress: {},
    usesError: undefined,
    readOnly: false,
    keymap: undefined,
    examples: 0,
    capabilities: NO_CAPABILITIES,
    language: {
      name: "Echo",
      download: 840_000,
      foreign: false,
      outputs: declared,
    } as unknown as ControlSnapshot["language"],
    state: {
      package: "loaded",
      editorReady: true,
      engine: "idle",
      server: "none",
      running: [],
      stale: [],
      ...state,
    },
    ...rest,
  } as ControlSnapshot;
}
const stateOf = (name: string, s: ControlSnapshot) => {
  const definition = controlNamed(name);
  if (!definition) throw new Error(name);
  return definition.state(s, t);
};

describe("Download, of the project", () => {
  afterEach(() => vi.unstubAllGlobals());
  test("refuses a file of the package that is not the one the manifest lists, and reports it (D51)", async () => {
    vi.stubGlobal("fetch", async () => new Response("the CDN's own"));
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const manifest = {
      extensions: [".echo"],
      project: { files: [{ path: "b", source: "b", hash: "0".repeat(64) }] },
    };
    const at = "https://x.test/pg/";
    const entry = { manifest, provenance: "site", base: new URL(`${at}echo/`), root: new URL(at) };
    const { pg } = fakePlayground();
    Object.assign(pg, {
      language: { id: "echo", foreign: false },
      packages: { language: async () => entry },
      code: "",
    });
    await pressControl(pg, "download", PRESS);
    expect(reported).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("the project of echo: b is not the file"),
      }),
    );
  });

  test("leaves out the later of two files that no disk holds beside each other (D179)", async () => {
    const saved: Blob[] = [];
    vi.stubGlobal("URL", {
      createObjectURL: (blob: Blob) => `blob:${saved.push(blob)}`,
      revokeObjectURL() {},
    });
    vi.stubGlobal("document", { createElement: () => ({ click() {} }) });
    const entry = { manifest: { extensions: [".echo"] }, provenance: "site" };
    const files = ["./a", "a", "a//b", "c/d", "c", "main.echo/x", "ab/c"];
    const { pg } = fakePlayground({
      language: { id: "echo", foreign: false },
      packages: { language: async () => entry },
      code: "[code]",
      snapshot: { ...snap(), files: files.map((name) => ({ name, text: `[${name}]` })) },
    });
    await pressControl(pg, "download", PRESS);
    // Each file's text, as the archive stores it, is its name in brackets. Only the letters of a name count:
    // the archive also holds the time, whose bytes can be brackets around another one.
    const kept = Array.from(
      (await saved[0]?.text())?.matchAll(/\[([\w./]+)\]/g) ?? [],
      (m) => m[1],
    );
    expect(kept).toEqual(["code", "./a", "c/d", "ab/c"]);
  });
});

describe("the built-in definitions", () => {
  test("the controls whose press starts the workers say so (D141)", () => {
    expectTypeOf<Control["starts"]>().toEqualTypeOf<true | undefined>();
    const starting = CONTROLS.filter((row) => "starts" in row && row.starts === true);
    expect(starting.map((row) => row.name)).toEqual(["run"]);
    expect(controlNamed("check")?.starts).toBe(true);
  });

  test("one table names every built-in control, none with a dot, and each message key exists", () => {
    expect(CONTROLS.map((row) => row.name)).toEqual([
      "check",
      "code-actions",
      "copy",
      "download",
      "edit",
      "examples",
      "expand",
      "format",
      "hint",
      "keymap",
      "mark",
      "pin",
      "redo",
      "rename",
      "rerun-session",
      "reset",
      "reset-session",
      "run",
      "share",
      "solution",
      "step",
      "step-back",
      "step-to",
      "stop",
      "undo",
      "undo-reset",
      "wrap",
    ]);
    for (const name of LOADED)
      for (const key of controlNamed(name)?.messages ?? [])
        expect(english).toHaveProperty(key as MessageKey);
  });

  test("Reset session is there in a session, Run all again once its environment ended (D98)", () => {
    expect(stateOf("reset-session", snap())).toMatchObject({ hidden: true });
    expect(stateOf("rerun-session", snap())).toMatchObject({ hidden: true });
    const live = { name: "nb", runs: 2, edited: false };
    expect(stateOf("reset-session", snap({ session: live }))).toEqual({ label: "Reset session" });
    expect(stateOf("rerun-session", snap({ session: live }))).toMatchObject({ hidden: true });
    const lost = { ...live, lost: { cause: "crash" as const } };
    expect(stateOf("rerun-session", snap({ session: lost }))).toEqual({
      label: "Run all again",
      act: "run",
    });
  });

  test("Run shows its label and the download until the engine has loaded", () => {
    const idle = stateOf("run", snap());
    expect(idle).toMatchObject({ label: "Run", disabled: false, busy: false });
    expect(idle.detail).toBe("(840 kB)");
    expect(idle.words).toBe("Run: downloads Echo, 840 kB");
    const ready = stateOf("run", snap({ state: { engine: "ready" } }));
    expect(ready).toEqual({ label: "Run", disabled: false, busy: false, act: "run" });
  });

  test("Run names the site's remote while the state says so, when the view draws it that way", () => {
    const remote = { name: "run", host: "run.example.org" };
    const naming = { ...remote, namesHost: true as const };
    const asking = snap({ notice: true, state: { remote: { ...naming, status: "consent" } } });
    expect(stateOf("run", asking).label).toBe("Run on run.example.org");
    expect(stateOf("run", { ...asking, notice: false }).label).toBe("Run");
    // The reader agreed in another playground: this one's first Run goes there all the same (D249).
    const elsewhere = snap({ notice: true, state: { remote: { ...naming, status: "idle" } } });
    expect(stateOf("run", elsewhere).label).toBe("Run on run.example.org");
    const agreed = snap({ notice: true, state: { remote: { ...remote, status: "connected" } } });
    expect(stateOf("run", agreed).label).toBe("Run");
    expect(stateOf("run", { ...asking, output: "run" }).label).toBe("Run");
  });

  test("Run is disabled and busy while the engine loads, starts and runs", () => {
    for (const engine of ["loading", "starting"] as const) {
      const state = { engine, awaitsEngine: true } as const;
      expect(stateOf("run", snap({ state }))).toMatchObject({ disabled: true, busy: true });
      // Another playground started the engine they share: a press here waits for the same start (D12).
      expect(stateOf("run", snap({ state: { engine } }))).toMatchObject({
        disabled: false,
        busy: false,
      });
    }
    expect(stateOf("run", snap({ state: { engine: "ready", running: ["run"] } }))).toMatchObject({
      label: "Run",
      disabled: true,
      busy: true,
    });
  });

  test("a package with nothing to run has Activate until its server runs", () => {
    const check = snap({ declared: [{ id: "check", triggers: ["change"] }] });
    expect(stateOf("run", check).label).toBe("Activate");
    const served = snap({
      declared: [{ id: "check", triggers: ["change"] }],
      state: { server: "ready", engine: "ready" },
    });
    expect(stateOf("run", served).hidden).toBe(true);
  });

  test("a package whose outputs are all on demand has Run, which runs them (D157)", async () => {
    const demand = snap({ declared: [{ id: "goals", triggers: ["demand"] }] });
    expect(stateOf("run", demand)).toMatchObject({ label: "Run", act: "run" });
    const { pg, calls } = fakePlayground();
    await controlNamed("run")?.press?.(pg, PRESS, demand);
    expect(calls).toEqual([["run", undefined, { by: PRESS }]]);
  });

  test("an output that needs a place in the code is no answer to Run: Activate, and its own Refresh (D157)", () => {
    const declared = [{ id: "expand", triggers: ["demand"], needs: "position" }];
    expect(stateOf("run", snap({ declared }))).toMatchObject({ label: "Activate" });
    const state = { server: "ready", engine: "ready" } as const;
    expect(stateOf("run", snap({ declared, state })).hidden).toBe(true);
    expect(stateOf("run", snap({ declared, state, output: "expand" })).label).toBe("Refresh");
  });

  test("until the package's outputs are known Run says Run and runs (D106)", async () => {
    const loading = snap({ declared: [], state: { package: "loading" } });
    expect(stateOf("run", loading).label).toBe("Run");
    expect(stateOf("run", loading).act).toBe("run");
    const { pg, calls } = fakePlayground();
    const event = new Event("click");
    await controlNamed("run")?.press?.(pg, event, loading);
    expect(calls).toEqual([["run", undefined, { by: event }]]);
  });

  test("Stop is there only while a run is in progress", () => {
    expect(stateOf("stop", snap()).hidden).toBe(true);
    expect(stateOf("stop", snap({ state: { running: ["run"] } }))).toEqual({ label: "Stop" });
    // One that follows a control of the page changes no button in its first second (D274).
    const quiet = snap({
      state: { running: ["run"] },
      progress: { run: { live: true, quiet: true } },
    });
    expect(stateOf("stop", quiet).hidden).toBe(true);
    expect(stateOf("run", quiet)).toMatchObject({ busy: false, disabled: false });
  });

  test("Reset is always there and always resets, Undo reset while there is one to take back (D171)", async () => {
    const taken = snap({ canUndoReset: true });
    for (const s of [snap(), taken]) expect(stateOf("reset", s)).toEqual({ label: "Reset" });
    expect(stateOf("undo-reset", snap()).hidden).toBe(true);
    expect(stateOf("undo-reset", taken)).toEqual({ label: "Undo reset" });
    const { pg, calls } = fakePlayground({ snapshot: taken });
    await control(pg, "reset").press();
    const event = new Event("click");
    await control(pg, "undo-reset").press(event);
    expect(calls).toEqual([
      ["reset", { by: "site" }],
      ["undoReset", { by: event }],
    ]);
  });

  test("Undo and Redo follow the editor's history, and are not there where the editor has none (D171)", async () => {
    const history = { undo: true, redo: false };
    const ready = { state: { editorReady: true as const } };
    const shown = snap({ ...ready, history, editorRung: "full" });
    expect(stateOf("undo", shown)).toEqual({ label: "Undo", disabled: false });
    expect(stateOf("redo", shown)).toEqual({ label: "Redo", disabled: true });
    expect(stateOf("undo", { ...shown, readOnly: true }).disabled).toBe(true);
    // Before the editor is there they keep their place; one without a history has none.
    const coming = snap({ state: { editorReady: false }, editorRung: "full" });
    expect(stateOf("undo", coming)).toEqual({ label: "Undo", disabled: true });
    expect(stateOf("undo", snap(ready)).hidden).toBe(true);
    for (const editorRung of ["none", "plain"] as const)
      expect(stateOf("undo", snap({ editorRung })).hidden).toBe(true);
    const { pg, calls } = fakePlayground();
    await control(pg, "undo").press();
    await control(pg, "redo").press();
    expect(calls).toEqual([["undo"], ["redo"]]);
  });

  test("Hint and Solution are there where the page wrote something for them; Hint says how many are left (D172)", async () => {
    const hints = { shown: ["a"], left: 1, solution: { text: "x", shown: false, used: false } };
    for (const name of ["hint", "solution"]) {
      expect(stateOf(name, snap()).hidden).toBe(true);
      const none = { shown: [], left: 0, solution: undefined };
      expect(stateOf(name, snap({ hints: none })).hidden).toBe(true);
    }
    const hint = { label: "Hint", detail: "(1 left)", disabled: false };
    expect(stateOf("hint", snap({ hints }))).toEqual(hint);
    // None left: still there, as the reader's focus is on it.
    const none = snap({ hints: { ...hints, shown: ["a", "b"], left: 0 } });
    expect(stateOf("hint", none)).toEqual({ ...hint, detail: "(0 left)", disabled: true });
    expect(stateOf("solution", snap({ hints }))).toEqual({ label: "Solution", pressed: false });
    const { pg, calls } = fakePlayground({ snapshot: snap({ hints }) });
    await control(pg, "hint").press(PRESS);
    await control(pg, "solution").press(PRESS);
    expect(calls).toEqual([["next"], ["showSolution", true]]);
  });

  test("Check is there where the page has tests that the package answers, and runs only those (D193)", async () => {
    const declared = [
      { id: "run", triggers: ["run"] },
      { id: "check", triggers: ["run"], tests: true as const },
      { id: "style", triggers: ["run"], tests: true as const },
    ];
    const s = snap({ declared, tests: "x is 1" });
    expect(stateOf("check", s)).toEqual({
      label: "Check",
      detail: "(840 kB)",
      words: "Check: downloads Echo, 840 kB",
      disabled: false,
      busy: false,
      act: "run",
    });
    expect(stateOf("check", snap({ declared }))).toMatchObject({ hidden: true });
    expect(stateOf("check", snap({ tests: "x is 1" }))).toMatchObject({ hidden: true });
    // Until the package is loaded the button is there, and a press waits.
    const early = snap({ tests: "x is 1", state: { package: "loading" } });
    expect(stateOf("check", { ...early, language: undefined }).hidden).toBeUndefined();
    const running = snap({ declared, tests: "x is 1", state: { running: ["run"] } });
    expect(stateOf("check", running)).toMatchObject({ disabled: true, busy: true });
    const { pg, calls } = fakePlayground({ snapshot: s, tests: "x is 1", outputs: declared });
    await control(pg, "check").press(PRESS);
    expect(calls).toEqual([["run", ["check", "style"], { by: PRESS }]]);
    // Run fills the others.
    expect(runOutputs(declared).map((o) => o.id)).toEqual(["run"]);
  });

  test("a phrase marks its place in the code: a glimpse while it is pointed at, kept by a press until the next (D261)", async () => {
    const page = "total = 0\nfor x in xs:\n    total += x\n";
    const at = (code: string, markedAs?: string) =>
      snap({ original: page, code, markedAs, fixed: {} } as Partial<ControlSnapshot> as object);
    const link = vi.fn();
    const mark = vi.fn();
    const bound = (s: ControlSnapshot, markers = "{2-3}") => {
      const { pg } = fakePlayground({ snapshot: s, feature: async () => ({ link, mark }) });
      return control(pg, "mark", () => ({ markers }));
    };
    // Where a press goes, as the reader counts the lines; the prelude's too, once it is shown.
    const line2 = { label: "Go to line 2", description: "Go to line 2", pressed: false };
    expect(bound(at(page)).state(t)).toEqual(line2);
    expect(bound(at(`# a\n${page}`, "{2-3}")).state(t)).toMatchObject({ pressed: true });
    const fixed = { prelude: { text: "import a\nimport b", tokens: [] } };
    const shown = { ...at(page), fixed } as unknown as ControlSnapshot;
    expect(bound(shown).state(t).label).toBe("Go to line 4");
    // Nothing of it is left in the code: a press does nothing.
    const gone = bound(at("total = 0\n", "{2-3}"));
    expect(gone.state(t)).toEqual({ label: "{2-3}", disabled: true, pressed: false });
    await gone.press(PRESS);
    expect(stateOf("mark", at(page)).hidden).toBe(true);
    expect(mark).not.toHaveBeenCalled();

    // The focus is on one phrase while the pointer comes to another and leaves it.
    const { pg } = fakePlayground({ snapshot: at(page), feature: async () => ({ link, mark }) });
    const linked = (as?: string) => Object.assign(pg.snapshot, { linkedAs: as });
    link.mockImplementation((as) => linked(as ?? undefined));
    const [loop, sum] = ["{2-3}", '"total"'].map((m) =>
      control(pg, "mark", () => ({ markers: m })),
    );
    for (const [phrase, on] of [
      [loop, true],
      [sum, true],
      [sum, false],
      [loop, false],
    ] as const)
      await phrase?.point(on);
    expect(link.mock.calls).toEqual([["{2-3}"], ['"total"'], ["{2-3}"], [null]]);
    // What an output links meanwhile is not the phrase's to take away.
    await loop?.point(true);
    linked();
    await loop?.point(false);
    expect(link).toHaveBeenLastCalledWith("{2-3}");

    await bound(at(page)).press(PRESS);
    expect(mark).toHaveBeenLastCalledWith("{2-3}", { scroll: "always" });
    // Another phrase takes the place of the one that is kept; the same one goes, and what it points at.
    await bound(at(page, "{2-3}"), '"total"').press(PRESS);
    expect(mark).toHaveBeenLastCalledWith('"total"', { scroll: "always" });
    await bound(at(page, "{2-3}")).press(PRESS);
    expect(mark).toHaveBeenLastCalledWith(null, { scroll: "always" });
    expect(link).toHaveBeenLastCalledWith(null);
  });

  test("an output's own Run, which is Refresh where it is computed on demand, and Stop (D191)", () => {
    const declared = [
      { id: "a", triggers: ["run"] },
      { id: "b", triggers: ["demand"] },
      { id: "c", triggers: ["change"] },
    ];
    const of = (output: string, running: string[] = []) =>
      snap({ declared, output, state: { engine: "ready", running } });
    expect(stateOf("run", of("a"))).toMatchObject({ label: "Run" });
    expect(stateOf("run", of("c")).hidden).toBe(true);
    expect(stateOf("run", of("b"))).toMatchObject({ label: "Refresh", act: "run" });
    expect(stateOf("stop", of("a")).hidden).toBe(true);
    expect(stateOf("stop", of("a", ["a"])).label).toBe("Stop");
    expect(stateOf("stop", of("a", ["b"])).hidden).toBe(true);
    expect(stateOf("run", of("b", ["b"]))).toMatchObject({ disabled: true, busy: true });
    // No size beside an output's own Run.
    expect(stateOf("run", snap({ declared, output: "a" })).detail).toBeUndefined();
  });

  test("the keymap toggle is pressed with Vim's keys", () => {
    expect(stateOf("keymap", snap())).toEqual({ label: "Vim keys", pressed: false });
    expect(stateOf("keymap", snap({ keymap: "vim" })).pressed).toBe(true);
  });

  test("Wrap lines is pressed while they wrap, and absent on the rungs that always wrap (D191)", () => {
    expect(stateOf("wrap", snap())).toEqual({ label: "Wrap lines", pressed: false });
    expect(stateOf("wrap", snap({ wrap: true, editorRung: "basic" })).pressed).toBe(true);
    for (const editorRung of ["none", "plain"] as const)
      expect(stateOf("wrap", snap({ editorRung })).hidden).toBe(true);
  });

  test("a control that asks the server is absent without one, reserved until it answers, and refused read-only (D94)", () => {
    const asks = [
      ["format", "format"],
      ["rename", "rename"],
      ["code-actions", "codeActions"],
    ] as const;
    const ready = (capabilities: Partial<Capabilities>, readOnly = false) =>
      snap({
        readOnly,
        capabilities: { ...NO_CAPABILITIES, ...capabilities },
        state: { server: "ready" },
      });
    for (const [name, capability] of asks) {
      // The manifest names no server, or it failed: not drawn at all.
      expect(stateOf(name, snap({ state: { server: "none" } })).hidden).toBe(true);
      expect(stateOf(name, snap({ state: { server: "failed" } })).hidden).toBe(true);
      // Not answered yet: there from the first paint, so the toolbar keeps its line.
      expect(stateOf(name, snap({ state: { server: "starting" } }))).toMatchObject({
        disabled: true,
      });
      expect(stateOf(name, snap({ state: { server: "off" } })).hidden).toBeUndefined();
      // The engine runs: a press starts the server and waits for it (D178), not for the reader's consent.
      const off = { server: "off", engine: "ready" } as const;
      expect(stateOf(name, snap({ state: off }))).toMatchObject({ disabled: false });
      const remote = { name: "run", host: "run.example.org", status: "consent" } as const;
      expect(stateOf(name, snap({ state: { ...off, remote } }))).toMatchObject({ disabled: true });
      // Answered: the capability decides.
      expect(stateOf(name, ready({})).hidden).toBe(true);
      expect(stateOf(name, ready({ [capability]: true }))).toMatchObject({ disabled: false });
      expect(stateOf(name, ready({ [capability]: true }, true))).toMatchObject({ disabled: true });
      // `disable` names it: never drawn, even while the server has not answered.
      expect(stateOf(name, snap({ disable: [name], state: { server: "starting" } })).hidden).toBe(
        true,
      );
      expect(stateOf(name, { ...ready({ [capability]: true }), disable: [name] }).hidden).toBe(
        true,
      );
    }
  });

  test("the examples menu is there when there are examples", () => {
    expect(stateOf("examples", snap()).hidden).toBe(true);
    expect(stateOf("examples", snap({ examples: 0 })).hidden).toBe(true);
    expect(stateOf("examples", snap({ examples: 3 }))).toEqual({ label: "Examples" });
  });

  test("Edit is hidden while the code is editable", () => {
    expect(stateOf("edit", snap()).hidden).toBe(true);
    expect(stateOf("edit", snap({ readOnly: false })).hidden).toBe(true);
    expect(stateOf("edit", snap({ readOnly: true }))).toEqual({ label: "Edit" });
  });

  test("Pin stands for an output, is pressed while it is pinned, and presses toggle it", async () => {
    expect(stateOf("pin", snap({ declared: [] })).hidden).toBe(true);
    expect(stateOf("pin", snap({ output: "run" }))).toEqual({ label: "Pin", pressed: false });
    expect(stateOf("pin", snap({ output: "run", pinned: ["run"] })).pressed).toBe(true);
    const { pg, calls } = fakePlayground();
    await control(pg, "pin", () => ({ output: "run" })).press();
    expect(calls).toEqual([["pin", "run", true]]);
  });

  test("a control for a part or a group acts on the outputs it stands for, each once (D174)", async () => {
    const { pg, calls } = parted();
    const run = (output: string) => control(pg, "run", () => ({ output }));
    // Its name is read by a chunk: until then there is no Run, and the control hears when it is in.
    const heard = vi.fn();
    run("all").subscribe(heard);
    expect(run("all").state(t).hidden).toBe(true);
    await vi.waitFor(() => expect(heard).toHaveBeenCalled());
    for (const name of ["run.stderr", "run.stdout run.stderr", "all"])
      expect(run(name).state(t)).toMatchObject({ label: "Run", busy: true });
    expect(run("run.nope").state(t).hidden).toBe(true);
    // One button: Run where an output of the group runs, Refresh where none does.
    expect(run("trees").state(t).label).toBe("Refresh");
    expect(control(pg, "stop", () => ({ output: "check" })).state(t).hidden).toBe(true);
    await run("run.stdout run.stderr").press(PRESS);
    // Every output of the group, the one produced on demand too.
    await run("all").press(PRESS);
    await control(pg, "stop", () => ({ output: "run.stderr" })).press(PRESS);
    await control(pg, "pin", () => ({ output: "run.stderr" })).press(PRESS);
    expect(calls).toEqual([
      ["run", ["run"], { by: PRESS }],
      ["run", ["check", "run", "tree"], { by: PRESS }],
      ["stop", "run"],
      ["pin", "run", true],
    ]);
  });
});

/** Just enough of a playground to bind a control to. */
function fakePlayground(over: Record<string, unknown> = {}) {
  const calls: unknown[][] = [];
  const record =
    (name: string, result: unknown = undefined) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return result;
    };
  const listeners = new Set<() => void>();
  const pg = {
    run: record("run", Promise.resolve({})),
    stop: record("stop"),
    reset: record("reset", Promise.resolve()),
    undoReset: record("undoReset", Promise.resolve(true)),
    undo: record("undo", true),
    redo: record("redo", true),
    activate: record("activate", Promise.resolve()),
    update: record("update"),
    edit: record("edit"),
    // A feature's method is reached through `feature()`: the `diff` feature's `pin`.
    feature: async (name: string) =>
      name === "diff"
        ? { pin: record("pin") }
        : { next: record("next"), showSolution: record("showSolution") },
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    ...over,
    // A playground's snapshot also holds what the pinned outputs are.
    snapshot: { pinned: {}, ...((over["snapshot"] as object | undefined) ?? snap()) },
  } as unknown as Model;
  return { pg, calls, listeners };
}

/** A playground of a package with a part for each stream and two groups (D174). */
function parted() {
  const part = (stream: "stdout" | "stderr") => ({
    id: stream,
    title: stream,
    kinds: ["text/x-ansi"],
    stream,
  });
  const say = (stream: string, text: string) => ({ kind: "text/x-ansi", data: { stream, text } });
  const items = {
    run: [say("stdout", "a"), say("stderr", "b"), say("stdout", "c")],
    check: [{ kind: "text/plain", data: "fine" }],
  };
  const language = {
    name: "Echo",
    download: 0,
    foreign: false,
    outputs: [
      { id: "check", triggers: ["run"] },
      { id: "run", triggers: ["run"], parts: [part("stdout"), part("stderr")] },
      { id: "tree", triggers: ["demand"] },
      { id: "ast", triggers: ["demand"] },
    ],
    groups: [
      { id: "all", title: "All", shows: ["check", "run", "tree"] },
      { id: "trees", title: "Trees", shows: ["tree", "ast"] },
    ],
  };
  const outputs = Object.fromEntries(
    Object.entries(items).map(([id, its]) => [
      id,
      { snapshot: 1, output: id, language: "echo", status: "ok", items: its },
    ]),
  );
  return fakePlayground({
    snapshot: { ...snap({ state: { engine: "ready", running: ["run"] } }), language, outputs },
  });
}

describe("control(pg, name)", () => {
  test("states come from the playground's snapshot and what it declares", () => {
    const { pg } = fakePlayground();
    const snapshot = controlSnapshot(pg, { examples: 3 });
    expect(snapshot.language).toEqual({
      name: "Echo",
      download: 840_000,
      foreign: false,
      outputs: [{ id: "run", triggers: ["run"] }],
    });
    expect(snapshot.examples).toBe(3);
    expect(control(pg, "run").state(t).label).toBe("Run");
  });

  test("a model without the diff feature is pressed: Run's key press runs it", async () => {
    const model = createModel({ language: "echo", code: 'echo "bare"' });
    const run = vi.spyOn(model, "run").mockResolvedValue(undefined as never);
    const event = new Event("keydown");
    await pressControl(model, "run", event);
    expect(run).toHaveBeenCalledWith(undefined, { by: event });
  });

  test("the view's facts are read at every call", () => {
    const { pg } = fakePlayground();
    let readOnly = false;
    const bound = control(pg, "edit", () => ({ readOnly }));
    expect(bound.state(t).hidden).toBe(true);
    readOnly = true;
    expect(bound.state(t).label).toBe("Edit");
  });

  test("a press with no event is the site's own call, and a check-only Run activates", async () => {
    const { pg, calls } = fakePlayground({ snapshot: snap({ declared: [] }) });
    expect(control(pg, "run").state(t).act).toBe("activate");
    await control(pg, "run").press();
    expect(calls).toEqual([["activate", { by: "site" }]]);
  });

  test("presses do what the control does, as the reader's", async () => {
    const { pg, calls } = fakePlayground();
    const event = new Event("click");
    await control(pg, "run").press(event);
    await control(pg, "stop", () => ({ output: "a" })).press(event);
    await control(pg, "reset").press(event);
    await control(pg, "run", () => ({ output: "b" })).press(event);
    await control(pg, "edit").press(event);
    expect(calls).toEqual([
      ["run", undefined, { by: event }],
      ["stop", "a"],
      ["reset", { by: event }],
      ["run", "b", { by: event }],
      ["edit"],
    ]);
  });

  test("a press never rejects: a failed run is the output's status", async () => {
    const { pg } = fakePlayground({ run: () => Promise.reject(new Error("refused")) });
    await expect(control(pg, "run").press()).resolves.toBeUndefined();
  });

  test("a control with no press does nothing", async () => {
    const { pg, calls } = fakePlayground();
    await control(pg, "examples").press();
    expect(calls).toEqual([]);
  });

  test("subscribe follows the playground and stops", () => {
    const { pg, listeners } = fakePlayground();
    const listener = vi.fn();
    const off = control(pg, "run").subscribe(listener);
    expect(listeners.size).toBe(1);
    off();
    expect(listeners.size).toBe(0);
  });

  test("an unknown name is an error", () => {
    const { pg } = fakePlayground();
    expect(() => control(pg, "nope")).toThrow(/No control/);
  });
});

describe("defineControl", () => {
  test("a third party's control has a dot, is found by name and draws and presses", async () => {
    const press = vi.fn();
    defineControl({
      name: "acme.submit",
      state: (s) => ({ label: "Submit", disabled: s.state.running.length > 0 }),
      press,
    });
    expect(controlNames()).toContain("acme.submit");
    const { pg } = fakePlayground();
    const bound = control(pg, "acme.submit");
    expect(bound.state(t)).toEqual({ label: "Submit", disabled: false });
    const event = new Event("click");
    await bound.press(event);
    expect(press).toHaveBeenCalledWith(
      pg,
      event,
      expect.objectContaining({ language: expect.anything() }),
    );
  });

  test("loadControl waits for a site's name until the site defines it; any other unknown name is undefined", async () => {
    const later = loadControl("acme.later");
    expect(await loadControl("nonesuch")).toBeUndefined();
    defineControl({ name: "acme.later", state: () => ({ label: "Later" }) });
    expect((await later)?.name).toBe("acme.later");
  });

  const state = () => ({ label: "x" });
  const wrong = (over: Record<string, unknown>) => ({ name: "acme.wrong", state, ...over });
  test.each([
    ["no object", null, /plain object/],
    ["an instance of a class", new (class {})(), /plain object/],
    ["a name without a dot", wrong({ name: "submit" }), /^defineControl\(\): name: .*dot/],
    ["a built-in name", wrong({ name: "run" }), /name: /],
    ["a name that ends in a dot", wrong({ name: "acme.run." }), /name: /],
    ["no state", wrong({ state: undefined }), /state: missing/],
    ["a state that is no function", wrong({ state: { label: "x" } }), /state: expected a function/],
    ["a press that is no function", wrong({ press: "run" }), /press: expected a function/],
    ["a view that is no function", wrong({ view: {} }), /view: expected a function/],
    ["a key in another notation", wrong({ key: "Ctrl+Enter" }), /key: .*notation/],
    ["two strokes", wrong({ key: "Ctrl-x Ctrl-s" }), /key: .*notation/],
    ["an unknown modifier", wrong({ key: "Hyper-k" }), /key: .*notation/],
    ["a key's name in capitals", wrong({ key: "Mod-ENTER" }), /key: .*names no key/],
    ["a name no browser gives", wrong({ key: "Mod-Return" }), /key: .*names no key/],
    ["a function key past F24", wrong({ key: "F25" }), /key: .*names no key/],
    ["Run's key", wrong({ key: "Mod-Enter" }), /key: .*"run"/],
    ["Run's key on one platform", wrong({ key: "Ctrl-Enter" }), /key: .*"run"/],
    ["Run's key spelled otherwise", wrong({ key: "cmd-Enter" }), /key: .*"run"/],
    ["the reader's chord with Shift", wrong({ key: "Shift-Mod-Enter" }), /key: .*chord/],
    ["the reader's chord with Alt", wrong({ key: "Alt-Mod-Enter" }), /key: .*chord/],
    ["the reader's chord with Ctrl and Meta", wrong({ key: "Ctrl-Meta-Enter" }), /key: .*chord/],
    ["a letter", wrong({ key: "a" }), /key: .*types or moves/],
    ["a shifted letter", wrong({ key: "Shift-x" }), /key: .*types or moves/],
    ["Escape", wrong({ key: "Escape" }), /key: .*types or moves/],
    ["Tab", wrong({ key: "Tab" }), /key: .*types or moves/],
    ["a command that is not true", wrong({ command: "yes" }), /command: expected true/],
    ["a starts that is not true", wrong({ starts: false }), /starts: expected true/],
    ["messages that are no strings", wrong({ messages: [1] }), /messages\[0\]: /],
    ["needs that are no list", wrong({ needs: "editor" }), /needs: expected an array/],
    ["a member Control does not have", wrong({ label: "Go" }), /label: unexpected key/],
  ])("refuses %s with a TypeError that names it", (_, given, message) => {
    expect(() => defineControl(given as never)).toThrow(TypeError);
    expect(() => defineControl(given as never)).toThrow(message);
    expect(controlNamed("acme.wrong")).toBeUndefined();
  });

  test("keeps a frozen copy of a definition that fits, once", () => {
    const given = {
      name: "acme.full",
      key: "Shift-Alt-F9",
      command: true as const,
      starts: true as const,
      messages: [],
      needs: [],
      state,
      press: () => {},
      view: () => ({ update() {}, destroy() {} }),
    };
    defineControl(given);
    expect(controlNamed("acme.full")).toEqual(given);
    expect(controlNamed("acme.full")).not.toBe(given);
    expect(Object.isFrozen(controlNamed("acme.full"))).toBe(true);
    expect(() => defineControl({ name: "acme.full", state })).toThrow(/name: .*exists/);
  });

  test("keeps its own lists, and a name defined while they are read is taken", () => {
    const messages = ["run"];
    defineControl({ name: "acme.lists", state, messages: messages as never });
    messages.push("stop");
    expect(controlNamed("acme.lists")?.messages).toEqual(["run"]);
    expect(Object.isFrozen(controlNamed("acme.lists")?.messages)).toBe(true);
    // Reading the list defines the same name first: the check after it finds the name taken.
    let inner = false;
    const needs = new Proxy(["editor"], {
      get(target, key, receiver) {
        if (!inner && key === "0") {
          inner = true;
          defineControl({ name: "acme.twice", key: "Mod-Shift-9", state });
        }
        return Reflect.get(target, key, receiver);
      },
    });
    expect(() => defineControl({ name: "acme.twice", key: "Mod-Shift-9", state, needs })).toThrow(
      /name: .*exists/,
    );
    expect(keyed().filter((row) => row.name === "acme.twice")).toHaveLength(1);
  });

  test("a site's control never names the reader's act, whatever its state says; a built-in does", () => {
    defineControl({ name: "acme.go", state: () => ({ label: "Go", act: "run" }) });
    let reads = 0;
    defineControl({
      name: "acme.getter",
      // No act at the first read (which the type does not allow), Run's at the next.
      state: () => ({
        label: "Go",
        get act() {
          reads += 1;
          return (reads === 1 ? undefined : "run") as "run";
        },
      }),
    });
    defineControl({ name: "acme.plain", state: () => ({ label: "Go" }) });
    const { pg } = fakePlayground();
    expect(control(pg, "acme.go").state(t)).toEqual({ label: "Go" });
    expect(control(pg, "acme.getter").state(t).act).toBeUndefined();
    const run = control(pg, "run").state(t);
    expect(run.act).toBe("run");
    expect(Object.hasOwn(run, "act")).toBe(true);
    // Another script of the page put an act on every object.
    const polluted = Object.prototype as { act?: string };
    polluted.act = "run";
    try {
      expect(control(pg, "acme.plain").state(t).act).toBeUndefined();
      expect(control(pg, "stop").state(t).act).toBeUndefined();
    } finally {
      delete polluted.act;
    }
  });
});

describe("keys", () => {
  const state = () => ({ label: "x" });

  test("each row's key is in keyed(), Run's is Mod-Enter, and a site's control with a key joins them", () => {
    expect(keyOf("run")).toBe("Mod-Enter");
    expect(keyOf("stop")).toBeUndefined();
    expect(keyOf("nothing")).toBeUndefined();
    const before = keyed();
    for (const row of CONTROLS)
      if (row.key !== undefined)
        expect(before).toContainEqual(expect.objectContaining({ name: row.name, key: row.key }));
    // A row may say where its key presses it (`keyWhen`); `keyed()` carries it as `when`.
    expectTypeOf<LazyControl["keyWhen"]>().toEqualTypeOf<((pg: Model) => boolean) | undefined>();
    expectTypeOf<KeyedControl["when"]>().toEqualTypeOf<LazyControl["keyWhen"]>();
    const heard = vi.fn();
    const off = onKeyed(heard);
    defineControl({ name: "acme.keyless", state });
    expect(keyed()).toBe(before);
    defineControl({ name: "acme.keyed", key: "Mod-Shift-k", state });
    expect(heard).toHaveBeenCalledOnce();
    expect(keyed()).toEqual([...before, { name: "acme.keyed", key: "Mod-Shift-k" }]);
    expect(keyOf("acme.keyed")).toBe("Mod-Shift-k");
    // The same key in other words is taken too.
    expect(() => defineControl({ name: "acme.again", key: "shift-mod-k", state })).toThrow(
      /"acme.keyed"/,
    );
    off();
    defineControl({ name: "acme.unheard", key: "Mod-Shift-j", state });
    expect(heard).toHaveBeenCalledOnce();
  });

  test("a listener that throws is reported, and the others still hear", () => {
    const error = new Error("listener");
    vi.useFakeTimers();
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const heard = vi.fn();
    const offLoud = onKeyed(() => {
      throw error;
    });
    const off = onKeyed(heard);
    try {
      defineControl({ name: "acme.loud", key: "Mod-Shift-l", state });
      expect(keyOf("acme.loud")).toBe("Mod-Shift-l");
      expect(reported).toHaveBeenCalledWith(error);
      expect(heard).toHaveBeenCalledOnce();
    } finally {
      offLoud();
      off();
      vi.unstubAllGlobals();
    }
  });

  test("a key reads as one platform reads it, for a matcher of keyboard events", () => {
    expect(strokeOf("Shift-Mod-k", false)).toBe("Ctrl-Shift-k");
    expect(strokeOf("shift-mod-k", true)).toBe("Meta-Shift-k");
    expect(strokeOf("a-Space", false)).toBe("Alt- ");
    expect(strokeOf("Mod--", false)).toBe("Ctrl--");
    expect(strokeOf("Ctrl-x Ctrl-s", false)).toBeUndefined();
  });

  test("a lazy row's key is known before its chunk loads, and its definition takes it", async () => {
    vi.resetModules();
    vi.doMock("./builtin.ts", () => ({
      CONTROLS: [{ name: "later", key: "F9", load: async () => ({ name: "later", state }) }],
    }));
    const fresh = await import("./control.ts");
    expect(fresh.keyOf("later")).toBe("F9");
    expect(fresh.keyed()).toEqual([{ name: "later", key: "F9" }]);
    expect(fresh.controlNamed("later")).toBeUndefined();
    expect((await fresh.loadControl("later"))?.key).toBe("F9");
    vi.doUnmock("./builtin.ts");
  });
});

describe("the full window, which a playground's view offers (D173)", () => {
  test("Expand is there once a view offers it; a press reaches the view, and every control hears", async () => {
    expectTypeOf<ControlSnapshot["expanded"]>().toEqualTypeOf<Expansion["expanded"]>();
    const { pg } = fakePlayground();
    const expand = control(pg, "expand");
    expect(expand.state(t)).toMatchObject({ hidden: true });
    let expanded: boolean | undefined = false;
    const view: Expansion = {
      get expanded() {
        return expanded;
      },
      since: Number.NEGATIVE_INFINITY,
      async toggle() {
        expanded = !expanded;
        offerExpansion(pg, view);
      },
    };
    const heard = vi.fn();
    expand.subscribe(heard);
    const said = vi.fn();
    onAcknowledgement(pg, said);
    offerExpansion(pg, view);
    expect(expand.state(t)).toEqual({ label: "Expand" });
    // A script's click fills no window, and may leave it.
    await expand.press(new Event("click"));
    expect(expanded).toBe(false);
    await expand.press(PRESS);
    expect(expand.state(t)).toEqual({ label: "Leave full window" });
    expect(heard).toHaveBeenCalledTimes(2);
    expect(said).not.toHaveBeenCalled();
    await expand.press(new Event("click"));
    expect(expanded).toBe(false);
    // An output has none of its own; a view that cannot takes the offer back.
    expect(control(pg, "expand", () => ({ output: "run" })).state(t).hidden).toBe(true);
    expanded = undefined;
    expect(expand.state(t)).toMatchObject({ hidden: true });
  });
});

describe("Copy and Download, which load on demand", () => {
  test("a page that never loads them has their names only; loading registers them", async () => {
    expect(controlNamed("copy")).toBeUndefined();
    expect(isBuiltIn("copy")).toBe(true);
    defineControl({ name: "acme.first", state: () => ({ label: "First" }) });
    const copy = await loadControl("copy");
    const download = await loadControl("download");
    expect(controlNamed("copy")).toBe(copy);
    expect(Object.isFrozen(copy)).toBe(true);
    // Built-in names come first, also one loaded after a site's control was defined.
    const names = controlNames();
    expect(names.indexOf("copy")).toBeLessThan(names.indexOf("acme.first"));
    expect(await loadControl("nothing")).toBeUndefined();
    for (const c of [copy, download])
      for (const key of c?.messages ?? []) expect(english).toHaveProperty(key as MessageKey);
  });

  test("Copy is named for the code, or for an output, which it cannot copy while it has no text", async () => {
    const copy = await loadControl("copy");
    expect(copy?.state(snap(), t)).toEqual({ label: "Copy" });
    expect(copy?.state(snap({ output: "run" }), t)).toEqual({
      label: "Copy output",
      disabled: true,
    });
    const blank = { snapshot: 1, output: "run", language: "echo", status: "ok" } as const;
    const outputs = (data: string) => ({
      run: { ...blank, items: [{ kind: "text/plain" as const, data }] },
    });
    expect(copy?.state(snap({ output: "run", outputs: outputs("") }), t)?.disabled).toBe(true);
    expect(copy?.state(snap({ output: "run", outputs: outputs("hi") }), t)).toEqual({
      label: "Copy output",
    });
    // A long print whose start holds no text but escapes, one of them cut by the start.
    const printed = (text: string) => ({
      run: {
        ...blank,
        items: [{ kind: "text/x-ansi" as const, data: { stream: "stdout", text } }],
      },
    });
    const colours = "\u001b[31m".repeat(300);
    const long = (text: string) =>
      copy?.state(snap({ output: "run", outputs: printed(colours + text) }), t)?.disabled;
    expect(long("")).toBe(true);
    expect(long("hi")).toBeUndefined();
    expect(copy?.state(snap({ acknowledged: "copied" }), t)).toEqual({ label: "Copied" });
  });

  test("Copy asks whether an output has text without printing it, once for the same items", async () => {
    const copy = await loadControl("copy");
    const items = Array.from({ length: 20_000 }, (_, i) => ({
      kind: "text/x-ansi" as const,
      data: { text: `\u001b[31mline ${i}\u001b[0m\n` },
    }));
    const run = { snapshot: 1, output: "run", language: "echo", status: "running", items } as const;
    const s = snap({ output: "run", outputs: { run } });
    printed.length = 0;
    expect(copy?.state(s, t)).toEqual({ label: "Copy output" });
    expect(copy?.state(s, t)).toEqual({ label: "Copy output" });
    // One item printed, once: not the 20,000 lines at each notification.
    expect(printed).toEqual([1]);
    // A tree has a line whatever is in it: nobody looks (D244). So has a trace, whose steps may hold trees.
    const data = {
      label: "n",
      get children(): never {
        throw new Error("printed whole");
      },
    };
    const tree = { kind: "application/vnd.playground.tree+json", data };
    const trace = {
      kind: "application/vnd.playground.trace+json",
      data: { steps: [{ items: [tree] }] },
    };
    for (const item of [tree, trace])
      expect(
        copy?.state(snap({ output: "run", outputs: { run: { ...run, items: [item] } } }), t),
      ).toEqual({ label: "Copy output" });
  });

  test("Copy of an output writes its text form, plain text only, and says the key, not the text", async () => {
    const writeText = vi.fn(async () => {});
    const write = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText, write } });
    await loadControl("copy");
    const items = [
      { kind: "text/plain", data: "a<b>\n" },
      { kind: "text/html", data: "<b>bold</b>" },
      { kind: "text/markdown", data: "**strong**" },
    ];
    const outputs = {
      run: { snapshot: 1, output: "run", language: "echo", status: "ok", items },
    };
    const { pg } = fakePlayground({ code: "code", snapshot: snap({ outputs: outputs as never }) });
    const press = PRESS;
    await control(pg, "copy", () => ({ output: "run" })).press(press);
    expect(writeText).toHaveBeenCalledWith("a<b>\n");
    expect(write).not.toHaveBeenCalled();
    expect(acknowledgement(pg)).toEqual({ control: "copy", output: "run", said: "copied" });
    expect(control(pg, "copy", () => ({ output: "run" })).state(t).label).toBe("Copied");
    // The playground's own Copy did not say it: its label stays.
    expect(control(pg, "copy").state(t).label).toBe("Copy");
    await control(pg, "copy").press(press);
    expect(writeText).toHaveBeenLastCalledWith("code");
    vi.unstubAllGlobals();
  });

  test("Share gives the link that carries the code: copied, in the sheet of a phone, or not when it is too long (D191)", async () => {
    const share = await loadControl("share");
    expect(share?.state(snap(), t).hidden).toBe(true);
    expect(share?.state(snap({ share: true }), t)).toEqual({ label: "Share" });
    let link = "https://site.example/page#pg=x";
    const { pg } = fakePlayground({ snapshot: snap({ share: true }) });
    Object.assign(pg, { feature: async () => ({ shareLink: async () => link }) });
    const copied: string[] = [];
    vi.stubGlobal(
      "ClipboardItem",
      class {
        readonly items: Record<string, Promise<Blob>>;
        constructor(items: Record<string, Promise<Blob>>) {
          this.items = items;
        }
      },
    );
    const sheet = vi.fn(async (_: ShareData) => {});
    vi.stubGlobal("navigator", {
      share: sheet,
      clipboard: {
        // As a browser does: what the item stands for is awaited, and its error is the clipboard's own.
        write: async ([item]: { items: Record<string, Promise<Blob>> }[]) => {
          const blob = await item?.items["text/plain"]?.catch(() => undefined);
          if (!blob) throw new DOMException("no data", "NotAllowedError");
          copied.push(await blob.text());
        },
      },
    });
    let coarse = false;
    vi.stubGlobal("matchMedia", () => ({ matches: coarse }));
    vi.stubGlobal("document", { title: "The page" });
    const label = async (event?: Event) => {
      await control(pg, "share").press(event);
      return control(pg, "share").state(t).label;
    };
    expect(await label()).toBe("Share");
    expect(await label(new Event("click"))).toBe("Share");
    expect(copied).toEqual([]);
    expect(await label(PRESS)).toBe("Link copied");
    expect(copied).toEqual([link]);
    link += "x".repeat(8000);
    expect(await label(PRESS)).toBe("Link too long");
    expect(copied).toHaveLength(1);

    link = "https://site.example/page#pg=y";
    coarse = true;
    const phone = fakePlayground({ snapshot: snap({ share: true }) }).pg;
    Object.assign(phone, { feature: async () => ({ shareLink: async () => link }) });
    await control(phone, "share").press(PRESS);
    expect(sheet).toHaveBeenLastCalledWith({ title: "The page", url: link });
    // Closed by the reader: nothing is copied. Refused by the browser: the link is copied.
    for (const [name, count] of [
      ["AbortError", 1],
      ["NotAllowedError", 2],
    ] as const) {
      sheet.mockRejectedValueOnce(new DOMException("", name));
      await control(phone, "share").press(PRESS);
      expect(copied, name).toHaveLength(count);
    }
    vi.unstubAllGlobals();
  });

  test("Download is not there for a package from outside the site; of an output it takes what can be saved, and says who made a stranger's (D194)", async () => {
    const download = await loadControl("download");
    expect(download?.state(snap(), t)).toEqual({ label: "Download" });
    const own = snap();
    const language = { ...(own.language as object), foreign: true } as ControlSnapshot["language"];
    expect(download?.state({ ...own, language }, t)?.hidden).toBe(true);
    const of = (kind: string, more: object = {}) => {
      const items = [{ kind, data: "" }];
      const run = { snapshot: 1, output: "run", language: "echo", status: "ok", items, ...more };
      return snap({ output: "run", outputs: { run } as never });
    };
    expect(download?.state(of("text/plain"), t)).toEqual({ label: "Download", disabled: true });
    expect(download?.state(of("image/svg+xml"), t)).toEqual({ label: "Download" });
    expect(download?.state(of("image/svg+xml", { foreign: true }), t)).toEqual({
      label: "Download",
      words: "Download: A program from outside this site made this file.",
    });
    expect(download?.state({ ...of("image/svg+xml"), language }, t)?.hidden).toBe(true);
  });

  test("Copy of a part, of several or of a group writes the text of what it stands for (D174)", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await loadControl("copy");
    const { pg } = parted();
    const copy = (output: string) => control(pg, "copy", () => ({ output }));
    await vi.waitFor(() => expect(copy("all").state(t).disabled).toBeFalsy());
    for (const name of ["run.stdout", "run.stderr", "run.stderr run.stdout", "all"])
      await copy(name).press(PRESS);
    expect(writeText.mock.calls).toEqual([["ac"], ["b"], ["abc"], ["fine\nabc"]]);
    expect(copy("tree").state(t).disabled).toBe(true);
    vi.unstubAllGlobals();
  });

  test("Copy of an output writes a table as CSV (D194)", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await loadControl("copy");
    const data = { columns: ["a"], rows: [["x, y"], ["=1"]] };
    const items = [
      { kind: "text/plain", data: "t\tu\n" },
      { kind: "application/vnd.playground.table+json", data },
    ];
    const outputs = { run: { snapshot: 1, output: "run", language: "echo", status: "ok", items } };
    const { pg } = fakePlayground({ snapshot: snap({ outputs: outputs as never }) });
    await control(pg, "copy", () => ({ output: "run" })).press(PRESS);
    expect(writeText).toHaveBeenCalledWith('t\tu\na\n"x, y"\n\'=1\n');
    vi.unstubAllGlobals();
  });

  test("Copy of an output puts no terminal control on the clipboard", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await loadControl("copy");
    const items = [
      { kind: "text/plain", data: "a\u001b[201~b\r\nc\u0000\u009b" },
      { kind: "text/x-ansi", data: { stream: "stdout", text: "\u001b[201~x\rz\t\u200f" } },
    ];
    const outputs = {
      run: { snapshot: 1, output: "run", language: "echo", status: "ok", items },
    };
    const { pg } = fakePlayground({ snapshot: snap({ outputs: outputs as never }) });
    const press = PRESS;
    await control(pg, "copy", () => ({ output: "run" })).press(press);
    // CR and CRLF become a line break; C0 but tab and line break, DEL and C1 go; bidi marks stay. Of what a
    // program prints a whole escape sequence goes.
    expect(writeText).toHaveBeenCalledWith("a[201~b\ncx\nz\t\u200f");
    vi.unstubAllGlobals();
  });

  test("neither acts on a call that is not a trusted press", async () => {
    const write = vi.fn();
    vi.stubGlobal("navigator", { clipboard: { writeText: write } });
    const copy = await loadControl("copy");
    const pg = { code: "secret" } as unknown as Model;
    await copy?.press?.(pg, undefined, snap());
    await copy?.press?.(pg, new Event("click"), snap());
    const items = [{ kind: "text/plain" as const, data: "out" }];
    const outputs = {
      run: { snapshot: 1 as const, output: "run", language: "e", status: "ok" as const, items },
    };
    expect(
      await copy?.press?.(pg, new Event("click"), snap({ output: "run", outputs })),
    ).toBeUndefined();
    const bound = fakePlayground({ code: "secret" }).pg;
    await control(bound, "copy").press(new Event("click"));
    expect(write).not.toHaveBeenCalled();
    expect(acknowledgement(bound)).toBeUndefined();
    vi.unstubAllGlobals();
  });
});

describe("a press's acknowledgement (D143)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  /** A site's control whose press gives back what `said` returns. */
  let n = 0;
  const saying = (result: () => unknown) => {
    const name = `acme.says${++n}`;
    defineControl({
      name,
      says: ["copied", "copy"],
      state: (s, tr) => ({ label: s.acknowledged ? tr(s.acknowledged) : "Say" }),
      press: () => result() as never,
    });
    return name;
  };

  test("state reads it only for the same name and output; the end notifies once and clears it", async () => {
    vi.useFakeTimers();
    const { pg } = fakePlayground();
    const name = saying(() => ({ said: "copied" }));
    const forX = control(pg, name, () => ({ output: "x" }));
    const own = control(pg, name);
    const heard = vi.fn();
    onAcknowledgement(pg, heard);
    const viaBound = vi.fn();
    forX.subscribe(viaBound);
    await forX.press();
    expect(acknowledgement(pg)).toEqual({ control: name, output: "x", said: "copied" });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(viaBound).toHaveBeenCalledTimes(1);
    expect(forX.state(t).label).toBe("Copied");
    expect(own.state(t).label).toBe("Say");
    expect(control(pg, name, () => ({ output: "y" })).state(t).label).toBe("Say");
    vi.advanceTimersByTime(ACKNOWLEDGED_MS - 1);
    expect(acknowledgement(pg)).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(acknowledgement(pg)).toBeUndefined();
    expect(heard).toHaveBeenCalledTimes(2);
    expect(forX.state(t).label).toBe("Say");
    vi.advanceTimersByTime(ACKNOWLEDGED_MS * 2);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test("a second press within the time starts it again, with a new record", async () => {
    vi.useFakeTimers();
    const { pg } = fakePlayground();
    const bound = control(
      pg,
      saying(() => ({ said: "copied" })),
    );
    await bound.press();
    const first = acknowledgement(pg);
    vi.advanceTimersByTime(ACKNOWLEDGED_MS - 500);
    await bound.press();
    const second = acknowledgement(pg);
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    vi.advanceTimersByTime(ACKNOWLEDGED_MS - 1);
    expect(acknowledgement(pg)).toBe(second);
    vi.advanceTimersByTime(1);
    expect(acknowledgement(pg)).toBeUndefined();
  });

  test("another control's press replaces it", async () => {
    vi.useFakeTimers();
    const { pg } = fakePlayground();
    const one = control(
      pg,
      saying(() => ({ said: "copied" })),
    );
    const other = control(
      pg,
      saying(() => ({ said: "copy" })),
    );
    await one.press();
    await other.press();
    expect(acknowledgement(pg)).toMatchObject({ control: other.name, said: "copy" });
    expect(one.state(t).label).toBe("Say");
    expect(other.state(t).label).toBe("Copy");
  });

  test("a press that throws, or gives no key the translator has, says nothing", async () => {
    const { pg } = fakePlayground();
    const heard = vi.fn();
    onAcknowledgement(pg, heard);
    const results: (() => unknown)[] = [
      () => {
        throw new Error("no");
      },
      () => 42,
      () => "copied",
      () => ({ said: "acme.unknown" }),
      () => ({ said: "Copied!" }),
      () => ({ said: 1 }),
      () => Object.create({ said: "copied" }),
    ];
    for (const result of results) await control(pg, saying(result)).press();
    expect(acknowledgement(pg)).toBeUndefined();
    expect(heard).not.toHaveBeenCalled();
  });

  test("a key the control's says leaves out says nothing, with one warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { pg } = fakePlayground();
    const name = `acme.unlisted${++n}`;
    defineControl({
      name,
      says: ["copy"],
      state: () => ({ label: "Say" }),
      press: () => ({ said: "copied" }),
    });
    await control(pg, name).press();
    await control(pg, name).press();
    expect(acknowledgement(pg)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain(name);
    warn.mockRestore();
  });

  test("a listener that throws is reported, and the others still hear", async () => {
    vi.useFakeTimers();
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const { pg } = fakePlayground();
    const after = vi.fn();
    onAcknowledgement(pg, () => {
      throw new Error("listener");
    });
    onAcknowledgement(pg, after);
    await control(
      pg,
      saying(() => ({ said: "copied" })),
    ).press();
    expect(reported).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
  });
});
