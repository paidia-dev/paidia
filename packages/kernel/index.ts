/**
 * The kernel's browser entry (docs/plan.md D111): the only file of `packages/kernel` that code
 * outside it imports (a lint rule holds it). It hands out the page's settings as frozen
 * snapshots, the package index, connections to engines, the renderer frame, the one HTML sink and
 * the errors. No port, frame, launcher or writable setting leaves it: `configure` is the one
 * way to set anything, and the engine stays behind a `Connection`.
 *
 * Under Node, `node.ts` adds the engine with an injected launcher, for the conformance kit
 * and `@paidia/core/testing/node`; no browser chunk holds it.
 */
export {
  type AutorunToken,
  type By,
  isAutorun,
  isShown,
  type Provenance,
  type ReaderToken,
  type Why,
  type WhyDocument,
} from "./admit.ts";
export {
  type PackageEntry,
  type PackageIndex,
  packageFile,
  packageIndex,
  type Grammar,
} from "./package-index.ts";
export type { FrameSource } from "./frames.ts";
export type {
  AutorunOption,
  CanvasOption,
  MarkupOption,
  NetworkOption,
  RenderersOption,
  SwitchOptions,
  ThreadsOption,
} from "../sandbox/rules.ts";
export {
  type ConfigureOptions,
  configure,
  type Defaults,
  defaultBase,
  type EditorExtensionsSource,
  type FeatureDeclarations,
  type FrameDocument,
  type FrameKind,
  type FramesOption,
  type Consent,
  onConfigure,
  type Placement,
  type RemoteConfig,
  type SandboxOptions,
  type SiteFeatureOptions,
  type SiteFeatureWhen,
  settings,
  siteSettings,
  type Source,
} from "./config.ts";
export {
  type CallOptions,
  type RunBehind,
  type Calls,
  type Connection,
  type DocumentSync,
  open,
  type RemoteFacts,
} from "./connection.ts";
export type { VariantOption } from "../data/variant.ts";
export type { AutorunFacts, GivenCanvas } from "../sandbox/switch.ts";
export { diagnoseSandbox } from "./diagnosis.ts";
export type { EngineState } from "./engine.ts";
export type { Prepared } from "./engine/handle.ts";
export { prepareEngine } from "./engine/load.ts";
export type { GrammarSource } from "./grammar.ts";
export { hearPresses, isReaderPress, PRESS_MS, pressBegan, startReader, wentOn } from "./reader.ts";
export { canvasAllowed, markupText } from "./switches.ts";
export { type CanvasLook, drawCanvas } from "./canvas-host.ts";
export { type Drawing, drawInFrame } from "./render-host.ts";
export {
  type Disposer,
  type MethodHandler,
  type HandlerContext,
  RpcError,
  SUPERSEDED,
  serve,
} from "./engine/rows.ts";
export { htmlSink } from "./sink.ts";
export { PlaygroundError } from "../protocol/error.ts";
