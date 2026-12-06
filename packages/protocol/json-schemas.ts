// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The protocol's JSON Schema documents, written to `schemas/` by
 * `write-schemas.ts`; a unit test holds the committed files equal to these.
 * For implementers in other languages, and for editors that validate a
 * manifest as it is written.
 */
import { compiledGrammarSchema } from "./compiled-grammar.ts";
import { l10nFile, manifestSchema } from "./manifest.ts";
import {
  actionParams,
  clientCapability,
  DEFS,
  item,
  itemsParams,
  progressParams,
  KINDS,
  produceParams,
  produceResult,
  serverCapability,
} from "./outputs.ts";
import { beforeSchema, helloSchema, infoSchema, remoteSpecSchema } from "./remote.ts";
import { document, type JsonSchema, object } from "./schema.ts";

const BASE = "https://paidia.invalid/schemas/";

export function jsonSchemas(): Record<string, JsonSchema> {
  return {
    "manifest.v1.json": document(`${BASE}manifest.v1.json`, manifestSchema, DEFS),
    "compiled-grammar.v1.json": document(`${BASE}compiled-grammar.v1.json`, compiledGrammarSchema),
    "l10n.v1.json": document(`${BASE}l10n.v1.json`, l10nFile),
    "item.v1.json": document(`${BASE}item.v1.json`, item, DEFS),
    "kinds.v1.json": document(`${BASE}kinds.v1.json`, object(KINDS), DEFS),
    "produce.v1.json": document(
      `${BASE}produce.v1.json`,
      object({ params: produceParams, result: produceResult }),
      DEFS,
    ),
    "items.v1.json": document(`${BASE}items.v1.json`, itemsParams, DEFS),
    "progress.v1.json": document(`${BASE}progress.v1.json`, progressParams, DEFS),
    "action.v1.json": document(`${BASE}action.v1.json`, actionParams, DEFS),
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
