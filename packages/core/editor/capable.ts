/**
 * What only some servers offer (docs/plan.md D94, D130): document highlights and folding by the
 * server's ranges. A chunk of its own: the `lsp` feature loads it with the `full` editor when the
 * server's capabilities include one of them, and a server that offers neither never downloads
 * it. `disable` still turns each off.
 */
import type { codeFolding, foldKeymap, foldService } from "@codemirror/language";
import type { Extension, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import type { Decoration, EditorView, keymap, ViewPlugin } from "@codemirror/view";
import type { Capabilities } from "../queries/capabilities.ts";
import { foldingExtension } from "./folding.ts";
import { highlightExtension } from "./highlights.ts";
import type { linkOf, offsetOf, positionOf, sessionSetup } from "./link.ts";

/** The CodeMirror these extensions use, handed in by the editor's chunks. */
export interface Cm {
  Decoration: typeof Decoration;
  EditorView: typeof EditorView;
  RangeSetBuilder: typeof RangeSetBuilder;
  StateEffect: typeof StateEffect;
  StateField: typeof StateField;
  ViewPlugin: typeof ViewPlugin;
  codeFolding: typeof codeFolding;
  foldKeymap: typeof foldKeymap;
  foldService: typeof foldService;
  keymap: typeof keymap;
}

/** The session's modules these extensions use. */
export interface LinkApi {
  linkOf: typeof linkOf;
  offsetOf: typeof offsetOf;
  positionOf: typeof positionOf;
  sessionSetup: typeof sessionSetup;
}

/**
 * What this chunk is handed: it imports no CodeMirror and none of the session's modules, so that
 * the build splits no chunk off that the editor's chunks and this one would share.
 */
export interface Deps {
  cm: Cm;
  link: LinkApi;
}

/** The extensions for the capabilities the server has, but those `disable` names. */
export const capable = (
  caps: Capabilities,
  disable: ReadonlySet<string>,
  deps: Deps,
): Extension => [
  caps.highlight && !disable.has("highlight") ? highlightExtension(deps) : [],
  caps.folding && !disable.has("folding") ? foldingExtension(deps) : [],
];
