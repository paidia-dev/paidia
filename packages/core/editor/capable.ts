/**
 * What only some servers offer (docs/plan.md D94, D130): document highlights and folding by the
 * server's ranges. A chunk of its own: the `lsp` feature loads it with the `full` editor when the
 * server's capabilities include one of them, and a server that offers neither never downloads
 * it. `disable` still turns each off.
 */
import type { Extension } from "@codemirror/state";
import type { EditorFeature } from "../../data/attributes.ts";
import type { Capabilities } from "../queries/capabilities.ts";
import { foldingExtension } from "./folding.ts";
import { highlightExtension } from "./highlights.ts";

/** The extensions for the capabilities the server has, but those `disable` names. */
export const capable = (caps: Capabilities, disable: ReadonlySet<EditorFeature>): Extension => [
  caps.highlight && !disable.has("highlight") ? highlightExtension : [],
  caps.folding && !disable.has("folding") ? foldingExtension : [],
];
