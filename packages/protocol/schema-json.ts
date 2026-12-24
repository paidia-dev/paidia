// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Prints a schema of `schema.ts` as JSON Schema (draft 2020-12), from what it was made of, for
 * implementers in other languages (`json-schemas.ts`, `schemas/`). No page uses it.
 */
import { isOptional, type JsonSchema, type Schema } from "./schema.ts";

type Args = readonly unknown[];
type Shape = Record<string, Schema<unknown>>;

/** The JSON Schema of each kind, from the schema's `args`. */
const PRINT: Record<string, (args: Args) => JsonSchema> = {
  string: ([options]) => {
    const { pattern, minLength, maxLength } = options as {
      pattern?: RegExp;
      minLength?: number;
      maxLength?: number;
    };
    return {
      type: "string",
      ...(pattern ? { pattern: pattern.source } : {}),
      ...(minLength !== undefined ? { minLength } : {}),
      ...(maxLength !== undefined ? { maxLength } : {}),
    };
  },
  number: ([options]) => {
    const { integer, minimum, maximum } = options as {
      integer?: boolean;
      minimum?: number;
      maximum?: number;
    };
    return {
      type: integer ? "integer" : "number",
      ...(minimum !== undefined ? { minimum } : {}),
      ...(maximum !== undefined ? { maximum } : {}),
    };
  },
  boolean: () => ({ type: "boolean" }),
  literal: ([expected]) => ({ const: expected }),
  enum: ([values]) => ({ enum: [...(values as readonly string[])] }),
  instance: ([name]) => ({ description: `a ${name} (not JSON: structured clone only)` }),
  unknown: () => ({}),
  array: ([item, options]) => {
    const { maxItems, unique } = options as { maxItems?: number; unique?: boolean };
    return {
      type: "array",
      items: json(item as Schema<unknown>),
      ...(maxItems !== undefined ? { maxItems } : {}),
      ...(unique ? { uniqueItems: true } : {}),
    };
  },
  tuple: ([items]) => {
    const all = items as readonly Schema<unknown>[];
    return {
      type: "array",
      prefixItems: all.map(json),
      minItems: all.length,
      maxItems: all.length,
    };
  },
  object: ([shape, options]) => {
    const entries = Object.entries(shape as Shape);
    return {
      type: "object",
      properties: Object.fromEntries(entries.map(([k, s]) => [k, json(s)])),
      required: entries.filter(([, s]) => !isOptional(s)).map(([k]) => k),
      ...((options as { strict?: boolean }).strict ? { additionalProperties: false } : {}),
    };
  },
  record: ([item]) => ({ type: "object", additionalProperties: json(item as Schema<unknown>) }),
  union: ([alternatives]) => ({ anyOf: (alternatives as readonly Schema<unknown>[]).map(json) }),
  lazy: ([name]) => ({ $ref: `#/$defs/${name}` }),
  /** A method's answer read later through `validate()`: anything, as far as the schema says. */
  deferred: () => ({}),
  /** A method's parameters when it has none. */
  none: () => ({ not: {} }),
};

/** `schema` as JSON Schema. */
export function json(schema: Schema<unknown>): JsonSchema {
  const print = Object.hasOwn(PRINT, schema.kind) ? PRINT[schema.kind] : undefined;
  if (!print) throw new Error(`no JSON Schema for a schema of kind ${schema.kind}`);
  return print(schema.args);
}

/**
 * A printed schema with every object closed to keys it does not name, for what an author writes
 * (`source.ts`): an editor marks a misspelt key, which a manifest's reader would ignore.
 */
export function closed(printed: JsonSchema): JsonSchema {
  const inside = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(inside);
    if (!value || typeof value !== "object") return value;
    return closed(value as JsonSchema);
  };
  const all = Object.fromEntries(Object.entries(printed).map(([key, v]) => [key, inside(v)]));
  return all["type"] === "object" && all["properties"]
    ? { ...all, additionalProperties: false }
    : all;
}

/** A complete JSON Schema document for `schema`, with the definitions `lazy` refers to. */
export function document(
  id: string,
  schema: Schema<unknown>,
  defs: Record<string, Schema<unknown>> = {},
): JsonSchema {
  const definitions = Object.entries(defs);
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: id,
    ...json(schema),
    ...(definitions.length > 0
      ? { $defs: Object.fromEntries(definitions.map(([k, s]) => [k, json(s)])) }
      : {}),
  };
}
