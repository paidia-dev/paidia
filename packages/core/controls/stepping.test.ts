/**
 * The controls of stepping (docs/plan.md D95): their state, their press through the `steps`
 * feature, and their keys. The browser spec (`tests/steps.spec.ts`) presses them on each rung.
 */
import { describe, expect, it, vi } from "vitest";
import type { CodeRange } from "../../data/snapshot.ts";
import { controlOf, keyPresser } from "../editor/keys.ts";
import type { Model } from "../facade.ts";
import { NO_CAPABILITIES } from "../queries/capabilities.ts";
import { keyOf, loadControl } from "./control.ts";
import type { ControlSnapshot } from "./control.ts";
import { step, stepBack, stepTo } from "./stepping.ts";

const t = Object.assign((key: string) => `<${key}>`, { lang: "en" }) as never;

const snap = (state: Partial<ControlSnapshot["state"]> = {}, steps = true) =>
  ({
    outputs: {},
    progress: {},
    usesError: undefined,
    readOnly: false,
    keymap: undefined,
    examples: 0,
    capabilities: NO_CAPABILITIES,
    steps,
    language: { name: "Steps", download: 0, foreign: false, outputs: [] },
    state: {
      package: "loaded",
      editorReady: true,
      engine: "idle",
      server: "none",
      running: [],
      stale: [],
      ...state,
    },
  }) as unknown as ControlSnapshot;

/** A playground whose `steps` feature records each step; none when `stepping` is false. */
function playground(stepping = true) {
  const steps: unknown[][] = [];
  const feature = vi.fn(async () => ({
    step: async (...args: unknown[]) => {
      steps.push(args);
      if (args[0] === "previous") throw new Error("refused");
    },
  }));
  const pg = {
    // As once the package is loaded, before the feature's keys are in.
    snapshot: { language: { steps: stepping } },
    selection: { from: 3, to: 7 } as CodeRange,
    feature,
  } as unknown as Model;
  return { pg, steps, feature };
}

describe("the step controls", () => {
  it("say their texts, name the act activate, and wait for the package and the engine", () => {
    expect(step.state(snap(), t)).toEqual({ label: "<step>", disabled: false, act: "activate" });
    expect(stepBack.state(snap({ engine: "ready" }), t).label).toBe("<stepBack>");
    expect(stepTo.state(snap(), t).label).toBe("<stepTo>");
    for (const state of [
      { package: "loading" },
      { engine: "loading", awaitsEngine: true },
      { engine: "starting", awaitsEngine: true },
    ] as const)
      expect(step.state(snap(state), t).disabled).toBe(true);
  });

  it("are not there once the package is loaded and does not step, as Format without a server", () => {
    const none = snap({}, false);
    for (const control of [step, stepBack, stepTo])
      expect(control.state(none, t)).toEqual({ label: "", hidden: true });
    // While the package loads it may still step: each is there and cannot be pressed.
    expect(step.state(snap({ package: "loading" }, false), t).disabled).toBe(true);
    expect(step.state(snap(), t).hidden).toBeUndefined();
  });

  it("step on, back and to the cursor with the press's event, and never reject", async () => {
    const { pg, steps } = playground();
    const event = new Event("click");
    await step.press?.(pg, event, snap());
    await stepBack.press?.(pg, undefined, snap());
    await stepTo.press?.(pg, event, snap());
    expect(steps).toEqual([
      ["next", { by: event }],
      ["previous", { by: "site" }],
      [7, { by: event }],
    ]);
  });

  it("keep a press made while the feature loads: it steps once the feature is in", async () => {
    const { pg, steps, feature } = playground();
    let arrive = () => {};
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    const api = await feature();
    feature.mockImplementation(async () => {
      await arrived;
      return api;
    });
    const pressed = step.press?.(pg, undefined, snap());
    await Promise.resolve();
    expect(steps).toEqual([]);
    arrive();
    await pressed;
    expect(steps).toEqual([["next", { by: "site" }]]);
  });

  it("do nothing on a playground whose package does not step: no feature, no engine", async () => {
    const { pg, feature } = playground(false);
    for (const steps of [false, undefined]) await step.press?.(pg, undefined, { ...snap(), steps });
    expect(feature).not.toHaveBeenCalled();
  });

  const keydown = (key: string, keyCode: number) =>
    ({
      type: "keydown",
      key,
      keyCode,
      altKey: true,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      isComposing: false,
    }) as KeyboardEvent;

  it("leave their keys to the editor in a playground whose package does not step", () => {
    const { pg, feature } = playground(false);
    for (const [key, code] of [
      ["n", 78],
      ["p", 80],
      ["Enter", 13],
    ] as const)
      expect(keyPresser(pg)(keydown(key, code))).toBe(false);
    expect(feature).not.toHaveBeenCalled();
  });

  it("are pressed by Alt+N, Alt+P and Alt+Enter, known before their chunk", async () => {
    expect(controlOf(keydown("n", 78), "Linux")).toBe("step");
    expect(controlOf(keydown("p", 80), "Linux")).toBe("step-back");
    expect(controlOf(keydown("Enter", 13), "Linux")).toBe("step-to");
    // A Mac types a character on Alt and a letter: only Alt+Enter steps there.
    expect(controlOf(keydown("˜", 78), "MacIntel")).toBeUndefined();
    expect(controlOf(keydown("Enter", 13), "MacIntel")).toBe("step-to");
    await loadControl("step");
    expect(keyOf("step")).toBe("Alt-n");
  });
});
