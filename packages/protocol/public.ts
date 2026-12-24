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
export type { CompiledGrammar } from "./compiled-grammar.ts";
export {
  type DirectoryIndex,
  type IndexPackage,
  validateIndex,
} from "./directory.ts";
export {
  PlaygroundError,
  type PlaygroundErrorCode,
  type PlaygroundErrorDetails,
} from "./error.ts";
export {
  HOST_FEATURES,
  type HostFeature,
  MAX_FEATURES,
  WORKER_FEATURES,
  type WorkerFeature,
} from "./features.ts";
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
  type Tag,
  type TaggedText,
} from "./goals.ts";
export { type ItemIssue, type ItemsCheck, validateItems } from "./items.ts";
export { itemsToText } from "./items-text.ts";
export {
  ErrorCodes,
  failure,
  type Id,
  isNotification,
  isRequest,
  isResponse,
  MAX_MESSAGE_LENGTH,
  type Message,
  type NotificationMessage,
  notification,
  parseMessage,
  type RequestMessage,
  request,
  type ResponseError,
  type ResponseMessage,
  success,
} from "./jsonrpc.ts";
export { MAX_VENDOR_KIND_LENGTH } from "./kinds.ts";
export type { L10nFile } from "./l10n.ts";
export {
  downloadSize,
  type Encoding,
  type FileEntry,
  type Manifest,
  MAX_LICENSE_LENGTH,
  manifestSchema,
  type OutputGroup,
  type PartEntry,
  type Policy,
  type Probe,
  type ProjectDecl,
  type RemoteDecl,
  type Requirement,
  type Variant,
  type WorkerDecl,
} from "./manifest.ts";
export type {
  Admits,
  Deferred,
  KernelMethod,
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
  CHECKER_FAILED,
  type ClientCapability,
  checkItem,
  type Diagnostic,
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
  type OutputOption,
  type OutputPart,
  PROTOCOL_VERSION,
  type ProduceParams,
  type ProduceResult,
  type ProgressParams,
  type Range,
  type ServerCapability,
  type Takes,
  TRACE_KIND,
  type Tree,
  type Trigger,
} from "./outputs.ts";
export { partItems } from "./parts.ts";
export {
  CloseCodes,
  type CloseWord,
  checkRemoteSpec,
  closeReason,
  type Before,
  type Hello,
  type Info,
  isRemoteCloseCode,
  type LimitsDecl,
  type PageLimits,
  parseCloseReason,
  type Queued,
  REMOTE_PROTOCOL,
  REMOTE_PROTOCOL_2,
  REMOTE_SUBPROTOCOL,
  REMOTE_SUBPROTOCOL_2,
  REMOTE_SUBPROTOCOLS,
  type RemoteSpec,
  type RemoteWorker,
  remoteVersion,
  signRemoteTicket,
  type TicketClaims,
  type TicketResult,
  verifyRemoteTicket,
  type Welcome,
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
  is,
  type Reader,
  type Result,
  type Schema,
  validate,
} from "./schema.ts";
