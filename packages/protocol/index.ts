// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The protocol between a host and a language package (docs/plan.md D2–D4):
 * the manifest, JSON-RPC, and the `playground/*` output methods, as
 * TypeScript types and as validators of untrusted data. `docs/protocol.md`
 * is the same in prose, for implementers in other languages, and
 * `schemas/` the same as JSON Schema.
 *
 * Every name of the layer, for the repository's own code. `@paidia/protocol` is `public.ts`: the
 * names a language package, a site or a worker reads, listed by hand; the framework's own
 * packages import this file as `@paidia/protocol/internal`, which is outside the semver
 * guarantee (D150).
 */
export * from "./ansi.ts";
export * from "./abbreviations.ts";
export * from "./areas.ts";
export * from "./blobs.ts";
export * from "./canvas.ts";
export * from "./compiled-grammar.ts";
export * from "./directory.ts";
export * from "./error.ts";
export * from "./features.ts";
export * from "./framing.ts";
export * from "./goals.ts";
export * from "./items.ts";
export * from "./items-text.ts";
export * from "./jsonrpc.ts";
export * from "./l10n.ts";
export * from "./lines.ts";
export * from "./manifest.ts";
export {
  type Admits,
  type Deferred,
  type KernelMethod,
  type Limits,
  METHOD,
  type Method,
  type PageNotification,
  type PageRequest,
  type Published,
  type WorkerMethod,
} from "./methods.ts";
export * from "./outputs.ts";
export * from "./sound.ts";
export * from "./state.ts";
export * from "./part-views.ts";
export * from "./parts.ts";
export * from "./remote.ts";
export * from "./roles.ts";
export * from "./steps.ts";
export * from "./table-cell.ts";
export * from "./text.ts";
export * from "./uris.ts";
export * from "./wav.ts";
export {
  formatIssues,
  type Infer,
  type Issue,
  is,
  type JsonSchema,
  map,
  type Reader,
  type Result,
  type Schema,
  validate,
} from "./schema.ts";
