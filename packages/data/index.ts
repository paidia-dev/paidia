// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/core/data`, and `@paidia/data` for a program that needs no more of the framework
 * (docs/plan.md D132, D135): pure data over the protocol, with no DOM and no engine:
 * the fence notation, the snapshot of an output, items as Markdown and as HTML, the document
 * composed of hidden parts and of earlier cells, the message catalogue, and the elements'
 * attributes with what page content may set of them (D139). Imports only
 * `packages/protocol`.
 *
 * The names are listed one by one (D150): a name a user has no use for stays in its module, and
 * every name here is in a document of `docs/` (a test holds that). Code of this repository imports
 * the module it needs, not this file. `encoding.ts` and
 * `svg.ts` are the framework's own and are not published here. The attribute table is exported as
 * a projection (`ATTRIBUTES`: `type`, `values`, `content`); the element shells read the whole table
 * from `attributes.ts`, which is not exported, so `live`, `property` and `option`, their
 * implementation, are not frozen with the API (D150).
 */
import {
  ATTRIBUTES as TABLE,
  type AttributeRow,
  type ContentNotations,
  type PlaygroundAttribute,
} from "./attributes.ts";

export type { ContentNotations, PlaygroundAttribute };
export type { ShownPart } from "./attributes.ts";
export type { ImageKind } from "./images.ts";
export type { Texts } from "./messages-base.ts";

export { type ChainDocument, type ChainPart, composeChain } from "./chain.ts";
export { type RemovedLine, type SplitDiff, splitDiff } from "./diff-fence.ts";
export {
  ALLOWABLE_FENCE_ATTRIBUTES,
  type AllowableFenceAttribute,
  FENCE_ATTRIBUTES,
  type Fence,
  type FenceAttribute,
  type FenceRole,
  fenceAttributes,
  fenceInfo,
  type LineMark,
  type Marker,
  type MarkType,
  parseFence,
  printFence,
  printMarkers,
  type ResolvedMarkers,
  resolveMarkers,
  type WordMark,
} from "./fence.ts";
export {
  type CodeToken,
  type ItemsHtmlOptions,
  type ItemWords,
  type ItemImage,
  itemsToHtml,
  type Tokenizer,
} from "./items-html.ts";
export { itemsToMarkdown } from "./markdown.ts";
export {
  type Catalogue,
  catalogueWarnings,
  checkCatalogue,
  english,
  type MessageKey,
  type MessageOverrides,
  type Messages,
  type PluralKey,
  pluralCategories,
  type Translation,
} from "./messages.ts";
export {
  type Notation,
  type Note,
  type NoteKind,
  type NoteRequest,
  parseNotation,
  type SiblingFile,
} from "./notes.ts";
export {
  type ComposedText,
  composeDocument,
  type DocumentParts,
  type DocumentRules,
  documentHash,
  type MadeFile,
} from "./prefix.ts";
export {
  type CodeRange,
  type Fallback,
  type HiddenPart,
  type Checks,
  type ItemsDetail,
  type OutputSnapshot,
  type OutputStatus,
  type RangeInput,
  type RunInfo,
  type RunResult,
  type SkippedVariant,
  type SnapshotCheck,
  toStorable,
  validateSnapshot,
} from "./snapshot.ts";

/**
 * What a user of an attribute relies on: how its value is read (`type`), the words it takes
 * (`values`), and which notation of page content may set it (`content`; absent: only the site).
 */
export interface AttributeColumns {
  readonly type: "string" | "boolean" | "number" | "words" | "duration-ms";
  readonly values?: readonly string[];
  readonly content?: ContentNotations;
}

/** The attributes by name, with the columns a user relies on. */
export type Attributes = { readonly [K in PlaygroundAttribute]: AttributeColumns };

/** `<paidia-playground>`'s attributes by name, with the columns a user relies on. */
export const ATTRIBUTES: Attributes = Object.freeze(
  // Each row is a copy with the three columns, frozen: a site cannot widen what a fence may set.
  Object.fromEntries(
    Object.entries<AttributeRow>(TABLE).map(([name, { type, values, content }]) => [
      name,
      Object.freeze({
        type,
        ...(values && { values: Object.freeze([...values]) }),
        ...(content && { content: Object.freeze({ ...content }) }),
      }),
    ]),
  ) as Attributes,
);
