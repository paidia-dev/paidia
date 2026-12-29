/**
 * What the reader gave a playground's fields (docs/plan.md D91), kept beside its model: the `input` feature says it, and
 * the next model of the same element begins with it, as with the code (`element/playground.ts`). The feature may load long
 * after the model is made, or not at all in a language without fields; the record stays for the model after that one.
 */
import type { ParamValue } from "../protocol/index.ts";

/** What the reader typed and chose, by the input and not by the output: outputs that take it alike share it. */
export type Held = ReadonlyMap<string, ParamValue>;

const records = new WeakMap<object, Held>();

/** What the fields of `model` hold of the reader's. */
export const fieldsOf = (model: object): Held => records.get(model) ?? new Map();

/** Says what the fields of `model` hold; for a model whose `input` feature is not there yet, what they begin with. */
export const keepFields = (model: object, held: Held): void => void records.set(model, held);
