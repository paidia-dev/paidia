import { describe, expect, test, vi } from "vitest";
import { createTranslator, type MessageKey } from "../i18n.ts";
import type { Playground } from "../facade.ts";
import { english } from "../../protocol/messages.ts";
import {
  BUILT_IN,
  type ControlSnapshot,
  control,
  controlNamed,
  controlNames,
  controlSnapshot,
  defineControl,
  loadControl,
} from "./index.ts";

const t = createTranslator("en");
type State = ControlSnapshot["state"];

/** A snapshot by hand: a package that runs, loaded and idle, unless the test says otherwise. */
function snap(
  over: Omit<Partial<ControlSnapshot>, "state"> & {
    state?: Partial<State>;
    /** The package's outputs, a shorthand for `language.outputs`. */
    declared?: { id: string; triggers: string[] }[];
  } = {},
): ControlSnapshot {
  const { state, declared = [{ id: "run", triggers: ["run"] }], ...rest } = over;
  return {
    phase: "mounted",
    outputs: {},
    progress: {},
    usesError: undefined,
    readOnly: false,
    keymap: undefined,
    examples: 0,
    language: { name: "Echo", download: 840_000, foreign: false, outputs: declared },
    state: {
      package: "loaded",
      editor: "ready",
      engine: "idle",
      server: "none",
      running: [],
      stale: [],
      ...state,
    },
    ...rest,
  };
}
const stateOf = (name: string, s: ControlSnapshot) => {
  const definition = controlNamed(name);
  if (!definition) throw new Error(name);
  return definition.state(s, t);
};

describe("the built-in definitions", () => {
  test("names never contain a dot and every message key exists", () => {
    expect(BUILT_IN.map((c) => c.name)).toEqual([
      "run",
      "stop",
      "reset",
      "activate",
      "refresh",
      "keymap",
      "examples",
      "edit",
    ]);
    for (const c of BUILT_IN) {
      expect(c.name).not.toContain(".");
      for (const key of c.messages ?? []) expect(english).toHaveProperty(key as MessageKey);
    }
  });

  test("state is pure: the same input, the same answer", () => {
    const s = snap();
    for (const c of BUILT_IN) expect(c.state(s, t)).toEqual(c.state(s, t));
  });

  test("Run shows its label and the download until the engine has loaded", () => {
    const idle = stateOf("run", snap());
    expect(idle).toMatchObject({ label: "Run", disabled: false, busy: false });
    expect(idle.detail).toBe("(840 kB)");
    expect(idle.words).toBe("Run: downloads Echo, 840 kB");
    const ready = stateOf("run", snap({ state: { engine: "ready" } }));
    expect(ready).toEqual({ label: "Run", disabled: false, busy: false, act: "run" });
  });

  test("Run names the site's remote until the reader agrees, when the view draws it that way", () => {
    const remote = { name: "run", host: "run.example.org" };
    const asking = snap({ notice: true, state: { remote: { ...remote, status: "consent" } } });
    expect(stateOf("run", asking).label).toBe("Run on run.example.org");
    expect(stateOf("run", { ...asking, notice: false }).label).toBe("Run");
    const agreed = snap({ notice: true, state: { remote: { ...remote, status: "connected" } } });
    expect(stateOf("run", agreed).label).toBe("Run");
    expect(stateOf("run", { ...asking, output: "run" }).label).toBe("Run");
  });

  test("Run is disabled and busy while the engine loads, starts and runs", () => {
    for (const engine of ["loading", "starting"] as const)
      expect(stateOf("run", snap({ state: { engine } }))).toMatchObject({
        disabled: true,
        busy: true,
      });
    expect(stateOf("run", snap({ state: { engine: "ready", running: ["run"] } }))).toMatchObject({
      label: "Run",
      disabled: true,
      busy: true,
    });
  });

  test("a package with nothing to run has Activate until its server runs", () => {
    const check = snap({ declared: [{ id: "check", triggers: ["change"] }] });
    expect(stateOf("run", check).label).toBe("Activate");
    expect(stateOf("activate", check).label).toBe("Activate");
    const served = snap({
      declared: [{ id: "check", triggers: ["change"] }],
      state: { server: "ready", engine: "ready" },
    });
    expect(stateOf("run", served).hidden).toBe(true);
    expect(stateOf("activate", served).hidden).toBe(true);
    expect(stateOf("activate", snap()).hidden).toBe(true);
  });

  test("until the package's outputs are known Run says Run and runs, and Activate is not there (D106)", async () => {
    const loading = snap({ declared: [], state: { package: "loading" } });
    expect(stateOf("run", loading).label).toBe("Run");
    expect(stateOf("run", loading).act).toBe("run");
    expect(stateOf("activate", loading).hidden).toBe(true);
    const { pg, calls } = fakePlayground();
    const event = new Event("click");
    await controlNamed("run")?.press?.(pg, event, loading);
    expect(calls).toEqual([["run", undefined, { by: event }]]);
  });

  test("Stop is there only while a run is in progress", () => {
    expect(stateOf("stop", snap()).hidden).toBe(true);
    expect(stateOf("stop", snap({ state: { running: ["run"] } }))).toEqual({ label: "Stop" });
  });

  test("Reset is always there", () => {
    expect(stateOf("reset", snap())).toEqual({ label: "Reset" });
  });

  test("an output's own Run, Refresh and Stop", () => {
    const declared = [
      { id: "a", triggers: ["run"] },
      { id: "b", triggers: ["demand"] },
      { id: "c", triggers: ["change"] },
    ];
    const of = (output: string, running: string[] = []) =>
      snap({ declared, output, state: { engine: "ready", running } });
    expect(stateOf("run", of("a"))).toMatchObject({ label: "Run" });
    expect(stateOf("run", of("b")).hidden).toBe(true);
    expect(stateOf("run", of("c")).hidden).toBe(true);
    expect(stateOf("refresh", of("b")).label).toBe("Refresh");
    expect(stateOf("refresh", of("a")).hidden).toBe(true);
    expect(stateOf("stop", of("a")).hidden).toBe(true);
    expect(stateOf("stop", of("a", ["a"])).label).toBe("Stop");
    expect(stateOf("stop", of("a", ["b"])).hidden).toBe(true);
    expect(stateOf("refresh", of("b", ["b"]))).toMatchObject({ disabled: true, busy: true });
    // No size beside an output's own Run.
    expect(stateOf("run", snap({ declared, output: "a" })).detail).toBeUndefined();
  });

  test("the keymap toggle is pressed with Vim's keys", () => {
    expect(stateOf("keymap", snap())).toEqual({ label: "Vim keys", pressed: false });
    expect(stateOf("keymap", snap({ keymap: "vim" })).pressed).toBe(true);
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

  test("the toolbar's default items never include Edit", async () => {
    const source = await import("node:fs").then((fs) =>
      fs.readFileSync(new URL("../../view/playground.ts", import.meta.url), "utf8"),
    );
    expect(source).toContain('["run", "stop", "reset"]');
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
    snapshot: snap(),
    run: record("run", Promise.resolve({})),
    cancel: record("cancel"),
    reset: record("reset", Promise.resolve()),
    activate: record("activate", Promise.resolve()),
    update: record("update"),
    edit: record("edit"),
    setKeymap: record("setKeymap"),
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    ...over,
  } as unknown as Playground;
  return { pg, calls, listeners };
}

describe("control(pg, name)", () => {
  test("states come from the playground's snapshot and what it declares", () => {
    const { pg } = fakePlayground();
    const snapshot = controlSnapshot(pg, { keymap: "vim" });
    expect(snapshot.language).toEqual({
      name: "Echo",
      download: 840_000,
      foreign: false,
      outputs: [{ id: "run", triggers: ["run"] }],
    });
    expect(snapshot.keymap).toBe("vim");
    expect(control(pg, "run").state(t).label).toBe("Run");
  });

  test("the view's facts are read at every call", () => {
    const { pg } = fakePlayground();
    let keymap: "vim" | "default" = "default";
    const bound = control(pg, "keymap", () => ({ keymap }));
    expect(bound.state(t).pressed).toBe(false);
    keymap = "vim";
    expect(bound.state(t).pressed).toBe(true);
  });

  test("a press with no event is the site's own call, and a check-only Run activates", async () => {
    const { pg, calls } = fakePlayground({ snapshot: snap({ declared: [] }) });
    expect(control(pg, "run").state(t).act).toBe("activate");
    await control(pg, "run").press();
    await control(pg, "activate").press();
    expect(calls).toEqual([
      ["activate", { by: "host" }],
      ["activate", { by: "host" }],
    ]);
  });

  test("each control that starts work names its act, as the press rule reads it", () => {
    const { pg } = fakePlayground();
    expect(control(pg, "run").state(t).act).toBe("run");
    expect(control(pg, "refresh", () => ({ output: "b" })).state(t).act).toBeUndefined();
  });

  test("presses do what the control does, as the reader's", async () => {
    const { pg, calls } = fakePlayground();
    const event = new Event("click");
    await control(pg, "run").press(event);
    await control(pg, "stop", () => ({ output: "a" })).press(event);
    await control(pg, "reset").press(event);
    await control(pg, "activate").press(event);
    await control(pg, "refresh", () => ({ output: "b" })).press(event);
    await control(pg, "keymap", () => ({ keymap: "default" })).press(event);
    await control(pg, "keymap", () => ({ keymap: "vim" })).press(event);
    await control(pg, "edit").press(event);
    expect(calls).toEqual([
      ["run", undefined, { by: event }],
      ["cancel", "a"],
      ["reset"],
      ["activate", { by: event }],
      ["run", "b", { by: event }],
      ["setKeymap", "vim"],
      ["setKeymap", "default"],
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

  test("a name without a dot, a built-in's and a second definition are refused", () => {
    const state = () => ({ label: "x" });
    expect(() => defineControl({ name: "submit", state })).toThrow(/dot/);
    expect(() => defineControl({ name: "run", state })).toThrow(/dot|exists/);
    expect(() => defineControl({ name: "acme.run.", state })).toThrow(/dot/);
    defineControl({ name: "acme.once", state });
    expect(() => defineControl({ name: "acme.once", state })).toThrow(/exists/);
  });
});

describe("Copy and Download, which load on demand", () => {
  test("a page that never loads them has their names only; loading registers them", async () => {
    expect(controlNamed("copy")).toBeUndefined();
    const copy = await loadControl("copy");
    const download = await loadControl("download");
    expect(controlNamed("copy")).toBe(copy);
    expect(await loadControl("nothing")).toBeUndefined();
    for (const c of [copy, download])
      for (const key of c?.messages ?? []) expect(english).toHaveProperty(key as MessageKey);
  });

  test("Copy names the output's text and waits for there to be some", async () => {
    const copy = await loadControl("copy");
    const done = { snapshot: 1, output: "run", language: "echo", status: "ok", items: [] };
    expect(copy?.state(snap(), t)).toEqual({ label: "Copy" });
    expect(copy?.state(snap({ output: "run", outputs: { run: done as never } }), t)).toEqual({
      label: "Copy output",
      disabled: true,
    });
    const text = { ...done, items: [{ id: "a", kind: "text/plain", data: "hi" }] };
    expect(copy?.state(snap({ output: "run", outputs: { run: text as never } }), t)?.disabled).toBe(
      false,
    );
  });

  test("Download is not there for a package from outside the site, nor for one output", async () => {
    const download = await loadControl("download");
    expect(download?.state(snap(), t)).toEqual({ label: "Download" });
    const own = snap();
    const language = { ...(own.language as object), foreign: true } as ControlSnapshot["language"];
    expect(download?.state({ ...own, language }, t)?.hidden).toBe(true);
    expect(download?.state(snap({ output: "run" }), t)?.hidden).toBe(true);
  });

  test("neither acts on a call that is not a trusted press", async () => {
    const write = vi.fn();
    vi.stubGlobal("navigator", { clipboard: { writeText: write } });
    const copy = await loadControl("copy");
    const pg = { code: "secret" } as unknown as Playground;
    await copy?.press?.(pg, undefined, snap());
    await copy?.press?.(pg, new Event("click"), snap());
    expect(write).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
