/**
 * `paidia/core` (docs/plan.md D69): the framework-free model and what it
 * stands on, for a page or a framework that draws its own interface.
 *
 *   const pg = createPlayground({ language: "ocaml", code });
 *   await pg.run();
 *
 * The model needs a DOM only to show an editor (`attach()`); `catalog` reads
 * packages without starting an engine. Engines stay in the kernel (D111): a
 * model reaches one through its connection.
 */
export {
  type Catalog,
  type CatalogEntry,
  catalog,
  configure,
  defaultBase,
  diagnoseSandbox,
  type RemoteConfig,
} from "../kernel/index.ts";
export type {
  EditorAdapter,
  EditorFactory,
  EditorFeature,
  EditorOptions,
  Keymap,
} from "./editor.ts";
export type { Token } from "./highlight.ts";
export {
  createPlayground,
  type Diagnostic,
  type EditorRung,
  type Hover,
  type InlayHint,
  type LanguageInfo,
  type Live,
  type LoadMode,
  type Phase,
  PlaygroundError,
  type Playground,
  type PlaygroundEventMap,
  type PlaygroundOptions,
  type PlaygroundSnapshot,
  type PlaygroundState,
  type RemoteState,
  type Run,
  type RunOptions,
  type Selection,
  type StorageOption,
} from "./facade.ts";
export type {
  CodeChange,
  Disposer,
  DocumentContribution,
  DocumentPart,
  Feature,
  FeatureHost,
  Link,
  Slice,
} from "./model/feature.ts";
export { type CellsApi, cells as cellsFeature } from "./features/cells.ts";
export {
  type Example,
  type ExamplesApi,
  examples as examplesFeature,
} from "./features/examples.ts";
export { splitArgv } from "./argv.ts";
export { type InputApi, input as inputFeature } from "./features/input.ts";
export { type LspApi, lsp as lspFeature } from "./features/lsp.ts";
export { type MarksApi, marks as marksFeature } from "./features/marks.ts";
export { type RemoteApi, remote as remoteFeature } from "./features/remote.ts";
export { type ShareApi, share as shareFeature } from "./features/share.ts";
export { type StorageApi, storage as storageFeature } from "./features/stored.ts";
export { createModel, type Model } from "./model/model.ts";
export { addStyleSheet, setDefaultStyles } from "./styles.ts";
export {
  browserStorage,
  decodeProgram,
  encodeProgram,
  httpStorage,
  noStorage,
  type Program,
  type Storage,
  webStorage,
} from "./storage.ts";
