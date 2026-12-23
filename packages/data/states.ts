// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The states of a proof as a build publishes them (docs/plan.md D199): for a language that checks
 * its document in steps (D95), what the outputs that follow the cursor show after each step. A page
 * holds `{ states, src, documentHash }` in a `<template data-states>`; the file `src` names holds
 * the states, and the page fetches it at the reader's first press. No DOM, no files: the build
 * writes it and `core/features/steps.ts` reads it.
 *
 *   { states: 1, language, documentHash, firstLine?, steps: [{ at, outputs? }, …] }
 *
 * `steps[0]` is the state before any step (`at` 0); each next one is a step's answer: `at` is the
 * offset in the reader's code where the checked text ends, and `outputs` the outputs whose items
 * differ from the step before. Where the items of an output did not change, it is left out, so a
 * proof whose sentences leave a goal alone does not repeat it. The items are checked as any
 * snapshot's are (`validateSnapshot`).
 */
import type { Item } from "../protocol/outputs.ts";
import {
  array,
  literal,
  number,
  object,
  optional,
  oneOf,
  string,
  unknown,
  validate,
} from "../protocol/schema.ts";
import {
  OUTPUT_STATUSES,
  type OutputSnapshot,
  type OutputStatus,
  validateSnapshot,
} from "./snapshot.ts";

/** The most steps a file holds. */
export const MAX_STATE_STEPS = 5000;

/** The most outputs a step names. */
export const MAX_STATE_OUTPUTS = 16;

/** The output ids and package ids a snapshot takes. */
const ID = /^[a-z][a-z0-9-]{0,63}$/;

/** One output's items at a step. */
export interface StateOutput {
  output: string;
  status: OutputStatus;
  items: Item[];
}

/** One step: where the checked text ends, and the outputs that changed. */
export interface StateStep {
  /** The offset in the reader's code where the checked text ends. */
  at: number;
  /** The outputs whose items differ from the step before; every output at the first. */
  outputs?: StateOutput[];
}

/** The file a build writes. */
export interface StatesFile {
  states: 1;
  /** The package's id. */
  language: string;
  /** The hash of the composed document the states were computed from (`documentHash`). */
  documentHash: string;
  /** Where the reader's code starts in the items' positions (default 0). */
  firstLine?: number;
  steps: StateStep[];
}

/** What a page holds of them, in `<template data-states>`. */
export interface StatesSource {
  states: 1;
  /** Where the file is, relative to the page. */
  src: string;
  /** The hash of the document the file was computed from: the states hold while the code is that. */
  documentHash: string;
}

const envelope = object({
  states: literal(1),
  language: string({ pattern: ID }),
  documentHash: string({ maxLength: 128 }),
  firstLine: optional(number({ integer: true, minimum: 0 })),
  steps: array(
    object({
      at: number({ integer: true, minimum: 0 }),
      outputs: optional(
        array(
          object({
            output: string({ pattern: ID }),
            status: oneOf(OUTPUT_STATUSES),
            items: array(unknown()),
          }),
          { maxItems: MAX_STATE_OUTPUTS },
        ),
      ),
    }),
    { maxItems: MAX_STATE_STEPS },
  ),
});

const source = object({
  states: literal(1),
  src: string({ maxLength: 2000 }),
  documentHash: string({ maxLength: 128 }),
});

/** A page's `<template data-states>`, checked; none for anything else. */
export function readSource(value: unknown): StatesSource | undefined {
  const result = validate(source, value);
  return result.ok ? result.value : undefined;
}

/**
 * A fetched file, checked: its envelope, each item as a host checks it, and that each step's `at`
 * is no earlier than the one before. Items that fail are dropped, as in a stored snapshot; what
 * is wrong with the envelope or the order gives none.
 */
export function validateStates(value: unknown): StatesFile | undefined {
  const result = validate(envelope, value);
  if (!result.ok) return undefined;
  const file = result.value;
  let last = 0;
  const steps: StateStep[] = [];
  for (const step of file.steps) {
    if (step.at < last) return undefined;
    last = step.at;
    const outputs = step.outputs?.map(({ output, status, items }) => {
      const checked = validateSnapshot({
        snapshot: 1,
        output,
        language: file.language,
        items,
        status,
      });
      return { output, status, items: checked.snapshot?.items ?? [] };
    });
    steps.push({ at: step.at, ...(outputs ? { outputs } : {}) });
  }
  if (steps.length === 0) return undefined;
  return {
    states: 1,
    language: file.language,
    documentHash: file.documentHash,
    ...(file.firstLine === undefined ? {} : { firstLine: file.firstLine }),
    steps,
  };
}

/**
 * The steps of a run with every output at each, as a file keeps them: an output whose items are
 * those of the step before is left out.
 */
export function packSteps(
  steps: readonly { at: number; outputs: readonly StateOutput[] }[],
): StateStep[] {
  const before = new Map<string, string>();
  return steps.map(({ at, outputs }) => {
    const changed = outputs.filter((o) => {
      const now = JSON.stringify([o.status, o.items]);
      if (before.get(o.output) === now) return false;
      before.set(o.output, now);
      return true;
    });
    return { at, ...(changed.length > 0 ? { outputs: changed } : {}) };
  });
}

/** The outputs as they stand at step `index`, as snapshots a model seeds. */
export function snapshotsAt(file: StatesFile, index: number): OutputSnapshot[] {
  const held = new Map<string, StateOutput>();
  for (const step of file.steps.slice(0, index + 1))
    for (const o of step.outputs ?? []) held.set(o.output, o);
  return [...held.values()].map(({ output, status, items }) => ({
    snapshot: 1 as const,
    output,
    language: file.language,
    items,
    status,
    documentHash: file.documentHash,
    ...(file.firstLine === undefined ? {} : { firstLine: file.firstLine }),
  }));
}

/**
 * The step a request for `to` lands on, as the worker would answer it (D95): the next step whose
 * place is past `from` (none where nothing is left), the last before
 * `from`, or the last at or before an offset of the reader's code. `from` is where the checked
 * text ends now, none while nobody steps. A step that changes nothing (its `at` is the same as the
 * one before) is no step.
 */
export function stepIndex(
  file: StatesFile,
  from: number | undefined,
  to: "next" | "previous" | number,
): number | undefined {
  const at = file.steps.map((s) => s.at);
  const now = from ?? 0;
  if (to === "next") {
    const i = at.findIndex((place) => place > now);
    return i < 0 ? undefined : i;
  }
  const limit = to === "previous" ? now - 1 : to;
  let found = 0;
  for (const [i, place] of at.entries()) if (place <= limit) found = i;
  return found;
}
