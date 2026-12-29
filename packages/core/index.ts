/**
 * `@paidia/core` (docs/plan.md D69): the framework-free model and what it
 * stands on, for a page or a framework that draws its own interface.
 *
 *   const pg = createPlayground({ language: "ocaml", code });
 *   await pg.run();
 *
 * The model needs a DOM only to show an editor (`attach()`); `packageIndex` reads
 * packages without starting an engine. Engines stay in the kernel (D111): a
 * model reaches one through its connection, a feature through its host's
 * `engine`, with the rows of `METHOD` (D137).
 */
export {
  type By,
  type PackageEntry,
  packageIndex,
  configure,
  type ConfigureOptions,
  type Defaults,
  diagnoseSandbox,
  type EditorExtensionsSource,
  type FeatureDeclarations,
  type FrameDocument,
  type FrameKind,
  type FramesOption,
  type MethodHandler,
  type Consent,
  type FrameSource,
  type GrammarSource,
  type HandlerContext,
  type AutorunOption,
  type AutorunToken,
  type CanvasOption,
  type GivenCanvas,
  type PackageIndex,
  type MarkupOption,
  type NetworkOption,
  type ReaderToken,
  type RenderersOption,
  type SwitchOptions,
  type ThreadsOption,
  type Placement,
  type RemoteConfig,
  type SandboxOptions,
  type SiteFeatureOptions,
  type SiteFeatureWhen,
  type Source,
} from "../kernel/index.ts";
export type { Catalogue } from "../data/messages.ts";
export type { Prefix } from "../data/prefix.ts";
export type { Preload, PreloadStage } from "../data/preload.ts";
export type { ShownPart } from "../data/attributes.ts";
export type { L10nFile, Position, Renderers } from "../protocol/index.ts";
export type { RangeInput } from "../data/snapshot.ts";
export type { StatesSource } from "../data/states.ts";
export type {
  EditorAdapter,
  EditorFactory,
  EditorAid,
  EditorOptions,
  HistoryNote,
  Keymap,
} from "./editor.ts";
export type { ReadersCode } from "./editor/code.ts";
export type { ExtensionSlot } from "./editor/extend.ts";
export type { Token } from "./highlight.ts";
export type { Deferred } from "../protocol/index.ts";
// The protocol package's own root: the rows as published (D159), not the layer's literal table.
export { METHOD, type Published } from "../protocol/public.ts";
export type {
  PlaygroundEventMap,
  PlaygroundEvents,
} from "./model/events.ts";
export {
  type CodeRange,
  createPlayground,
  type Diagnostic,
  type EditorRung,
  type Hover,
  type InlayHint,
  type LanguageInfo,
  type Live,
  type RunProgress,
  type LoadMode,
  PlaygroundError,
  type PlaygroundModel,
  type Model,
  type ModelSnapshot,
  type PlaygroundOptions,
  type PlaygroundSnapshot,
  type PlaygroundState,
  type PlaygroundUpdate,
  type RemoteState,
  type Run,
  type RunOptions,
  type ActOptions,
  type Selected,
  type StorageOption,
} from "./facade.ts";
export type {
  AfterPart,
  CodeChange,
  CodeLines,
  ComposedDocument,
  Contribution,
  Disposer,
  DocumentContribution,
  DocumentPart,
  EditorContext,
  EditorPart,
  EngineCallOptions,
  Feature,
  FeatureApis,
  FeatureHost,
  FeatureParams,
  FeatureSlices,
  FilePart,
  LinesContext,
  PackageInfo,
  ChangedOptions,
  ResetUndo,
  RunInputs,
  RunRequest,
  RunServeContext,
  Slice,
  StartQuestion,
  Trigger,
} from "./model/feature.ts";
export {
  type AbbreviationsApi,
  abbreviations as abbreviationsFeature,
} from "./features/abbreviations.ts";
export { type ArgvApi, argv as argvFeature } from "./features/argv.ts";
export { type AutorunApi, autorun as autorunFeature } from "./features/autorun.ts";
export { type CanvasApi, canvas as canvasFeature, type TakenCanvas } from "./features/canvas.ts";
export { type CellsApi, cells as cellsFeature } from "./features/cells.ts";
export { type ChecksApi, checks as checksFeature } from "./features/checks.ts";
export {
  type DegradationsApi,
  degradations as degradationsFeature,
} from "./features/degradations.ts";
export { type DiffApi, diff as diffFeature } from "./features/diff.ts";
export {
  type Example,
  type ExamplesApi,
  type OfferedExample,
  examples as examplesFeature,
} from "./features/examples.ts";
export { type FollowApi, follow as followFeature } from "./features/follow.ts";
export { type HintsApi, hints as hintsFeature } from "./features/hints.ts";
export { type InputApi, input as inputFeature } from "./features/input.ts";
export {
  type AskDetail,
  type InputLiveApi,
  inputLive as inputLiveFeature,
} from "./features/input-live.ts";
export type {
  Asking,
  AskingKeys,
  NotesKeys,
  Band,
  CellsKeys,
  ChecksKeys,
  CodeAction,
  CodeLocation,
  CompletionItem,
  CompletionPlace,
  DegradationsKeys,
  DiffKeys,
  DocumentHighlight,
  FixedPart,
  FixedParts,
  FoldingRange,
  HintsKeys,
  HintsState,
  InputKeys,
  InputKind,
  InputValues,
  CoreKeys,
  LspKeys,
  MarksKeys,
  SessionKeys,
  SessionLost,
  SessionState,
  SignatureHelp,
  StaticLines,
  StepsKeys,
  VariantOption,
  VariantState,
} from "./model/types.ts";
export type { Capabilities } from "./queries/capabilities.ts";
export type { Cell, Cells, Use } from "./cells.ts";
export type { TextChange } from "./changes.ts";
export type { DiffKind, DiffLine, LineDiff } from "./diff.ts";
export {
  type LinkedFilesApi,
  linkedFiles as linkedFilesFeature,
} from "./features/linked-files.ts";
export { type LspApi, lsp as lspFeature } from "./features/lsp.ts";
export {
  type MarkOptions,
  type MarkPlaces,
  type MarksApi,
  marks as marksFeature,
} from "./features/marks.ts";
export { type NotesApi, notes as notesFeature } from "./features/notes.ts";
export { type PreloadApi, preload as preloadFeature } from "./features/preload.ts";
export { type RemoteApi, remote as remoteFeature } from "./features/remote.ts";
export { type SessionApi, session as sessionFeature } from "./features/session.ts";
export { type ShareApi, share as shareFeature } from "./features/share.ts";
export {
  type Inspected,
  type StepsApi,
  type StepTo,
  steps as stepsFeature,
} from "./features/steps.ts";
export { type StorageApi, storage as storageFeature } from "./features/stored.ts";
export { createModel } from "./model/model.ts";
export { addStyleSheet, setDefaultStyles } from "./styles.ts";
export {
  browserStorage,
  Conflict,
  httpStorage,
  type Program,
  type ProgramInput,
  type Provenance,
  type ProgramStorage,
  type StorageEntry,
  type WebStorageOptions,
  type WebStore,
  webStorage,
} from "./storage.ts";
