// SPDX-License-Identifier: MIT OR Apache-2.0
// `playgroundSignal` listens to the model only while something watches it (D127).
import { effect } from "@preact/signals-core";
import { expect, test } from "vitest";
import type { PlaygroundModel } from "../../element/generated/elements.ts";
import { playgroundSignal } from "./signals.ts";

/** A model with a phase, counting its subscriptions. */
function fake() {
  const state = { phase: "idle", text: "a" };
  const listeners = new Set<() => void>();
  let selects = 0;
  const model = {
    select<T>(pick: (s: typeof state) => T) {
      selects++;
      return {
        get: () => pick(state),
        subscribe: (fn: () => void) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      };
    },
  } as unknown as PlaygroundModel;
  const set = (patch: Partial<typeof state>) => {
    Object.assign(state, patch);
    for (const fn of listeners) fn();
  };
  return { model, set, listeners: () => listeners.size, selects: () => selects };
}

test("a signal subscribes to the model while watched, and not before or after", () => {
  const m = fake();
  const phase = playgroundSignal(m.model, (s) => (s as unknown as { phase: string }).phase);
  expect(m.selects()).toBe(0);
  const seen: unknown[] = [];
  const stop = effect(() => void seen.push(phase.value));
  expect(m.listeners()).toBe(1);
  m.set({ phase: "running" });
  expect(seen).toEqual(["idle", "running"]);
  stop();
  expect(m.listeners()).toBe(0);
});
