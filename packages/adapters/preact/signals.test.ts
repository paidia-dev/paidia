// SPDX-License-Identifier: MIT OR Apache-2.0
// `playgroundSignal` listens to the model only while something watches it (D127).
import { effect, signal } from "@preact/signals-core";
import { expect, test } from "vitest";
import type { PlaygroundModel } from "@paidia/core/element";
import type { Selectable } from "./generated/host.ts";
import { playgroundSignal } from "./signals.ts";

/** A model with the engine's state, counting its subscriptions. */
function fake() {
  const state = { engine: "idle", text: "a" };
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
  const part = signal<"engine" | "text">("engine");
  const slice = playgroundSignal(
    m.model as unknown as Selectable<{ engine: string; text: string }>,
    (s) => s[part.value],
  );
  expect(m.selects()).toBe(0);
  const seen: unknown[] = [];
  const stop = effect(() => void seen.push(slice.value));
  expect(m.listeners()).toBe(1);
  m.set({ engine: "running" });
  expect(seen).toEqual(["idle", "running"]);
  // What the pick reads of the page's own signals is followed as well.
  part.value = "text";
  expect(seen).toEqual(["idle", "running", "a"]);
  stop();
  expect(m.listeners()).toBe(0);
});
