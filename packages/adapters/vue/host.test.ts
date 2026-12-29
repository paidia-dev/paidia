// SPDX-License-Identifier: MIT OR Apache-2.0
// What the wrappers of a framework whose state is a proxy read of a prop: Vue's state stands for Svelte's and Solid's,
// whose proxies answer the same questions.
import { effect, reactive } from "vue";
import { expect, test } from "vitest";
import { type Wiring, whole } from "./generated/host.ts";

const spec: Wiring = {
  tag: "paidia-playground",
  attributes: {},
  booleans: [],
  flags: {},
  properties: ["args"],
  objects: [],
  events: {},
};

test("a change within a property is read, and what was read before stays as it was (D252)", () => {
  const show = () => {};
  const args = reactive<Record<string, unknown>>({ run: { seed: 1 }, more: [show] });
  const read: unknown[] = [];
  effect(() => read.push(whole(spec, { args })["args"]));
  (args["run"] as { seed: number }).seed = 2;
  expect(read).toEqual([
    { run: { seed: 1 }, more: [show] },
    { run: { seed: 2 }, more: [show] },
  ]);
});
