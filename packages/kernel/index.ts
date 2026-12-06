/**
 * The kernel's browser entry (docs/plan.md D111): the only file of `packages/kernel` that code
 * outside it imports (a lint rule holds it). It hands out the page's settings as frozen
 * snapshots, the catalogue, connections to engines, the renderer frame, the one HTML sink and
 * the errors. No port, frame, launcher or writable setting leaves it: `configure` is the one
 * way to set anything, and the engine stays behind a `Connection`.
 *
 * Under Node, `node.ts` adds the engine with an injected launcher, for the conformance kit
 * and `paidia/testing`; no browser chunk holds it.
 */
export type { AutorunToken, By, Provenance, ReaderToken, Why, WhyDocument } from "./admit.ts";
export {
  type Catalog,
  type CatalogEntry,
  type CatalogView,
  catalog,
  type Grammar,
  type IndexEntry,
} from "./catalog.ts";
export {
  configure,
  defaultBase,
  type Defaults,
  type FramesOption,
  type RemoteConfig,
  type Sandbox,
  type SandboxOptions,
  type Settings,
  type SiteFeatureOptions,
  type Source,
  settings,
} from "./config.ts";
export {
  type Connection,
  type DocumentSync,
  type OpenOptions,
  open,
  QUERIES,
  QUERY_NOTIFICATIONS,
  type Query,
  type QueryLink,
  type QueryMethod,
  type QueryNotification,
} from "./connection.ts";
export type { Autorun, AutorunEntry, AutorunFacts } from "../sandbox/switch.ts";
export { siteItemGate } from "./config.ts";
export { diagnoseSandbox } from "./diagnose.ts";
export { defineItemKind } from "./item-kinds.ts";
export {
  type EditorExtensionsSource,
  type FeatureDeclarations,
  type SiteFeature,
  siteEditorExtensions,
  siteFeatures,
} from "./seams.ts";
export type { EngineState, RunLimits } from "./engine.ts";
export type { GrammarSource } from "./grammar.ts";
export { htmlOf, toNodes } from "./html.ts";
export { HOST_FEATURES_NAMED } from "./negotiation.ts";
export { type Drawing, drawInFrame } from "./render-host.ts";
export { RpcError } from "./rpc.ts";
export { PlaygroundError } from "../protocol/error.ts";
