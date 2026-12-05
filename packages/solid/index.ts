/**
 * The Solid front end (docs/plan.md D10, D69): shipped as source, with
 * `solid-js` a peer dependency, so a Solid site uses its own Solid. The model
 * is `paidia/core`'s, tracked: `createPlayground()` returns it. Import
 * `playground.css` once, or write your own on the same classes.
 */
export {
  createPlayground,
  trackPlayground,
  untracked,
} from "./create-playground.ts";
export type {
  Diagnostic,
  Hover,
  InlayHint,
  LanguageInfo,
  Live,
  Playground as PlaygroundModel,
  PlaygroundEventMap,
  PlaygroundOptions,
  PlaygroundState,
  RunOptions,
  StorageOption,
} from "../core/playground.ts";
export * from "./items.tsx";
export { addStyleSheet, setDefaultStyles } from "../core/styles.ts";
export { linkerFor } from "./linker.ts";
export { PlaygroundItems, type PlaygroundItemsProps } from "./PlaygroundItems.tsx";
export {
  type ExampleEntry,
  Playground,
  type PlaygroundProps,
  type ToolbarItem,
} from "./Playground.tsx";
export { PlaygroundOutput, type PlaygroundOutputProps } from "./PlaygroundOutput.tsx";
export { createMessages, MessagesContext, useMessages } from "./messages.ts";
export {
  createTranslator,
  type Catalogue,
  type MessageKey,
  type MessageOverrides,
  type Messages,
  registerLocale,
  type Translator,
} from "../core/i18n.ts";
export { failureText, formatBytes, formatSeconds, playgroundStatus } from "./status.ts";
export { Registry, registry, configure } from "../kernel/registry.ts";
export type { TextChange } from "../core/changes.ts";
export { PlaygroundError } from "../protocol/index.ts";
export type {
  CodeRange,
  ItemsDetail,
  OutputSnapshot,
  RangeInput,
  RunInfo,
  RunResult,
} from "../protocol/index.ts";
