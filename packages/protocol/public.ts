// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The protocol between a host and a language package (docs/plan.md D2–D4):
 * the manifest, JSON-RPC, and the `playground/*` output methods, as
 * TypeScript types and as validators of untrusted data. `docs/protocol.md`
 * is the same in prose, for implementers in other languages, and
 * `schemas/` the same as JSON Schema.
 *
 * This file is the package's root (`@paidia/protocol`), its names listed by hand (D150): what
 * crosses the wire, the validators of it, the framing and the tickets. The schemas as values, the
 * combinator library, byte accounting and the limits' arithmetic are in `index.ts`, which the
 * framework's own packages import as `@paidia/protocol/internal`, outside the semver guarantee.
 * A type that a public signature names is listed here, whichever module declares it.
 */
export { parseAnsi, type Run } from "./ansi.ts";
export { MAX_AREA_RANGES, MAX_AREAS, type PictureArea } from "./areas.ts";
export {
  CANVAS_KIND,
  type CanvasData,
  type CanvasEvent,
  type CanvasInput,
  type CanvasView,
  MAX_CANVAS_ALT_LENGTH,
  MAX_CANVAS_EVENTS,
  MAX_CANVAS_PIXELS,
  MAX_CANVAS_SIDE,
} from "./canvas.ts";
export { type DirectoryIndex, type IndexPackage, validateIndex } from "./directory.ts";
export { PlaygroundError, type PlaygroundErrorCode, type PlaygroundErrorDetails } from "./error.ts";
export { MAX_FEATURES } from "./features.ts";
export { encodeFrame, FrameDecoder, FramingError } from "./framing.ts";
export {
  GOALS_KIND,
  type Goal,
  type Goals,
  MAX_GOAL_NAME_LENGTH,
  MAX_GOALS,
  MAX_HYPOTHESES,
  MAX_HYPOTHESIS_NAMES,
  MAX_HYPOTHESIS_NAME_LENGTH,
  MAX_TAG_ID_LENGTH,
  MAX_TAGS,
} from "./goals.ts";
export { type ItemIssue, type ItemsCheck, validateItems } from "./items.ts";
export { itemsToText } from "./items-text.ts";
export { ErrorCodes, MAX_MESSAGE_LENGTH } from "./jsonrpc.ts";
export { MAX_VENDOR_KIND_LENGTH } from "./kinds.ts";
export type { L10nFile } from "./l10n.ts";
export {
  downloadSize,
  type Manifest,
  MAX_LICENSE_LENGTH,
  manifestSchema,
  type OutputGroup,
  type Policy,
  type Probe,
  type Variant,
} from "./manifest.ts";
export type {
  Admits,
  Deferred,
  Limits,
  Method,
  PageNotification,
  PageRequest,
  Published,
  WorkerMethod,
} from "./methods.ts";
export { METHOD } from "./published.ts";
export type { CompletionItem } from "./queries.ts";
export {
  type ActionParams,
  checkItem,
  type Diagnostic,
  type ServerDiagnostic,
  type DocumentContextParams,
  type InputResult,
  type Item,
  type ItemsParams,
  KINDS,
  type KindData,
  type KnownKind,
  MAX_IMAGE_BOX_SIDE,
  MAX_FILE_DATA_LENGTH,
  MAX_FORMULA_LENGTH,
  MAX_IMAGE_DATA_LENGTH,
  MAX_INPUT_PROMPT_LENGTH,
  MAX_INPUT_TEXT_LENGTH,
  MAX_STEP_ITEMS,
  MAX_STEP_TITLE_LENGTH,
  MAX_TRACE_LENGTH,
  MAX_TRACE_STEPS,
  type OutputDecl,
  type OutputParam,
  type OutputPart,
  type ParamValue,
  PROTOCOL_VERSION,
  type ProduceParams,
  type ProduceResult,
  type ProgressParams,
  type Range,
  type StepItem,
  TRACE_KIND,
  type Trace,
  type Tree,
  type Trigger,
} from "./outputs.ts";
export type { PartView } from "./part-views.ts";
export { partItems } from "./parts.ts";
export {
  MAX_CUE_TEXT_LENGTH,
  MAX_SOUND_CUES,
  MAX_SOUND_DATA_LENGTH,
  type Sound,
  SOUND_KIND,
  type SoundCue,
  type SoundTrack,
} from "./sound.ts";
export {
  MAX_STATE_CELLS,
  MAX_STATE_GROUPS,
  MAX_STATE_NAME_LENGTH,
  MAX_STATE_VALUE_LENGTH,
  STATE_KIND,
  type State,
  type StateCell,
  type StateGroup,
} from "./state.ts";
export {
  type CloseWord,
  type PageLimits,
  type RemoteWorker,
  signRemoteTicket,
  type TicketClaims,
  type TicketResult,
  verifyRemoteTicket,
} from "./remote.ts";
export {
  type CheckingParams,
  type InspectParams,
  type InspectResult,
  MAX_CHECKING_RANGES,
  MAX_INSPECT_CONTENTS_LENGTH,
  type StepParams,
  type StepResult,
  type ViewRangeParams,
} from "./steps.ts";
export { applyChanges, offsetAt, type Position, positionAt, type TextUnit } from "./text.ts";
export { renameUris } from "./uris.ts";
export {
  formatIssues,
  type Infer,
  type Issue,
  type Reader,
  type Result,
  type Schema,
  validate,
} from "./schema.ts";
