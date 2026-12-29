// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The protocol's JSON Schema documents, written to `schemas/` by
 * `write-schemas.ts`; a unit test holds the committed files equal to these.
 * For implementers in other languages, and for editors that check a package's
 * `source.json` as it is written. A method's schemas are its row's (`METHOD`, docs/plan.md D133):
 * `playground/produce`, `playground/action`, `playground/items` and `playground/progress` have a
 * file each, and `methods.v1.json` holds every other.
 */
import { abbreviationsFile } from "./abbreviations.ts";
import { compiledGrammarSchema } from "./compiled-grammar.ts";
import { l10nFile } from "./l10n.ts";
import { manifestSchema } from "./manifest.ts";
import { METHOD, type Method } from "./methods.ts";
import {
  clientCapability,
  DEFS,
  item,
  progressParams,
  KINDS,
  serverCapability,
} from "./outputs.ts";
import { beforeSchema, helloSchema, infoSchema, remoteSpecSchema } from "./remote.ts";
import { type JsonSchema, object } from "./schema.ts";
import { closed, document } from "./schema-json.ts";
import { sourceSchema } from "./source.ts";

/**
 * The base of every schema's `$id`, and of each `$ref` that names another file (D104): the site
 * serves `schemas/<file>` under it, so an editor that follows an `$id` finds the schema.
 */
export const BASE = "https://paidia-dev.github.io/schemas/";

/** The methods with a file of their own. */
const OWN_FILE: ReadonlySet<Method> = new Set<Method>([
  METHOD.produce,
  METHOD.action,
  METHOD.items,
  METHOD.progress,
]);

/** A method's `params`, and a request's `result`. */
const ofMethod = (row: Method) =>
  object({ params: row.params, ...(row.result ? { result: row.result } : {}) });

export function jsonSchemas(): Record<string, JsonSchema> {
  return {
    "manifest.v1.json": document(`${BASE}manifest.v1.json`, manifestSchema, DEFS),
    "source.v1.json": closed(document(`${BASE}source.v1.json`, sourceSchema)),
    "compiled-grammar.v1.json": document(`${BASE}compiled-grammar.v1.json`, compiledGrammarSchema),
    "abbreviations.v1.json": document(`${BASE}abbreviations.v1.json`, abbreviationsFile),
    "l10n.v1.json": document(`${BASE}l10n.v1.json`, l10nFile),
    "item.v1.json": document(`${BASE}item.v1.json`, item, DEFS),
    "kinds.v1.json": document(`${BASE}kinds.v1.json`, object(KINDS), DEFS),
    "produce.v1.json": document(`${BASE}produce.v1.json`, ofMethod(METHOD.produce), DEFS),
    "items.v1.json": document(`${BASE}items.v1.json`, METHOD.items.params, DEFS),
    // The protocol's limit of 200 characters; the host cuts a longer step rather than refuse it,
    // so the row takes any string.
    "progress.v1.json": document(`${BASE}progress.v1.json`, progressParams, DEFS),
    "action.v1.json": document(`${BASE}action.v1.json`, METHOD.action.params, DEFS),
    "methods.v1.json": document(
      `${BASE}methods.v1.json`,
      object(
        Object.fromEntries(
          Object.values<Method>(METHOD)
            .filter((row) => !OWN_FILE.has(row))
            .map((row) => [row.name, ofMethod(row)]),
        ),
      ),
      DEFS,
    ),
    "remote.v1.json": document(
      `${BASE}remote.v1.json`,
      object({
        hello: helloSchema,
        before: beforeSchema,
        info: infoSchema,
        spec: remoteSpecSchema,
      }),
    ),
    "capabilities.v1.json": document(
      `${BASE}capabilities.v1.json`,
      object({ client: clientCapability, server: serverCapability }),
      DEFS,
    ),
  };
}

export const serialise = (schema: JsonSchema): string => `${JSON.stringify(schema, null, 2)}\n`;
