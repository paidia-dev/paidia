/**
 * `paidia/core` (docs/plan.md D69): the framework-free model and what it
 * stands on, for a page or a framework that draws its own interface.
 *
 *   const pg = createPlayground({ language: "ocaml", code });
 *   await pg.run();
 *
 * The model needs a DOM only to show an editor (`attach()`); `catalog` reads
 * packages without starting an engine, `registry` adds engines per scope.
 */
export { type Catalog, type CatalogEntry, catalog } from "./catalog.ts";
export { configure, defaultBase, type RemoteConfig } from "./config.ts";
export type { EditorFeature, Keymap } from "./editor.ts";
export { escapeHtml, type Grammar, Highlighter, type Token } from "./highlight.ts";
export {
  createPlayground,
  type Diagnostic,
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
} from "./playground.ts";
export { type Language, Registry, registry } from "./registry.ts";
export { diagnoseSandbox, type Launcher } from "./sandbox.ts";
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
