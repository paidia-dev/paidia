// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import {
  MAX_STATE_STEPS,
  packSteps,
  readSource,
  type StatesFile,
  snapshotsAt,
  stepIndex,
  validateStates,
} from "./states.ts";

const text = (data: string) => ({ kind: "text/plain" as const, data });
const file = (steps: StatesFile["steps"]): StatesFile => ({
  states: 1,
  language: "prover",
  documentHash: "h1",
  steps,
});

describe("the file of proof states (D199)", () => {
  it("keeps an output once, where its items do not change from step to step", () => {
    const goal = { output: "goals", status: "ok" as const, items: [text("a")] };
    const steps = packSteps([
      { at: 0, outputs: [goal] },
      { at: 5, outputs: [goal] },
      { at: 9, outputs: [{ ...goal, items: [text("b")] }] },
      { at: 12, outputs: [goal] },
    ]);
    expect(steps.map((s) => s.outputs?.length)).toEqual([1, undefined, 1, 1]);
    const states = file(steps);
    // Each step's snapshots are what was last said of each output.
    expect(snapshotsAt(states, 1)[0]?.items).toEqual([text("a")]);
    expect(snapshotsAt(states, 2)[0]?.items).toEqual([text("b")]);
    expect(snapshotsAt(states, 3)[0]).toMatchObject({ documentHash: "h1", language: "prover" });
  });

  it("answers a step as the worker does: next, previous, or the last sentence before a place", () => {
    const states = file([{ at: 0 }, { at: 8 }, { at: 17 }, { at: 24 }]);
    expect(stepIndex(states, undefined, "next")).toBe(1);
    expect(stepIndex(states, 8, "next")).toBe(2);
    expect(stepIndex(states, 24, "next")).toBeUndefined();
    expect(stepIndex(states, 17, "previous")).toBe(1);
    expect(stepIndex(states, 8, "previous")).toBe(0);
    expect(stepIndex(states, undefined, "previous")).toBe(0);
    expect(stepIndex(states, 0, 20)).toBe(2);
    expect(stepIndex(states, 0, 3)).toBe(0);
    expect(stepIndex(states, 0, 24)).toBe(3);
  });

  it("is checked as a snapshot is: an item that is wrong is dropped, a file that is wrong is none", () => {
    const wrong = { kind: "text/plain", data: 3 };
    const read = validateStates({
      ...file([{ at: 0, outputs: [{ output: "goals", status: "ok", items: [text("a"), wrong] }] }]),
    });
    expect(read?.steps[0]?.outputs?.[0]?.items).toEqual([text("a")]);
    expect(validateStates({ ...file([{ at: 4 }, { at: 2 }]) })).toBeUndefined();
    expect(validateStates({ ...file([]) })).toBeUndefined();
    expect(validateStates({ ...file([{ at: 0 }]), states: 2 })).toBeUndefined();
    expect(validateStates({ ...file([{ at: 0 }]), language: "Not An Id" })).toBeUndefined();
    expect(
      validateStates(file(Array.from({ length: MAX_STATE_STEPS + 1 }, (_, i) => ({ at: i })))),
    ).toBeUndefined();
    expect(validateStates("steps")).toBeUndefined();
  });

  it("names its file in the page by an address and the hash of the document", () => {
    expect(readSource({ states: 1, src: "../x.json", documentHash: "h" })).toEqual({
      states: 1,
      src: "../x.json",
      documentHash: "h",
    });
    expect(readSource({ states: 1, src: 4, documentHash: "h" })).toBeUndefined();
    expect(readSource(null)).toBeUndefined();
  });
});
