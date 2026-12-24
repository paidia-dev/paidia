// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * JSON-RPC 2.0 as LSP uses it, the one connection between the page and a
 * language package's workers (docs/plan.md D3): one message per
 * `postMessage`, as a JSON string, in both directions.
 *
 * `parseMessage` is what the page runs on every string a frame relays: a
 * package's worker can say anything, so nothing reaches the editor or the
 * output panes before it has the shape of a JSON-RPC message.
 */
import {
  is,
  literal,
  number,
  object,
  optional,
  type Schema,
  string,
  union,
  unknown,
} from "./schema.ts";

export type Id = number | string;

export interface RequestMessage {
  jsonrpc: "2.0";
  id: Id;
  method: string;
  params?: unknown;
}

export interface NotificationMessage {
  jsonrpc: "2.0";
  method: string;
  params?: unknown;
}

export interface ResponseError {
  code: number;
  message: string;
  data?: unknown;
}

export interface ResponseMessage {
  jsonrpc: "2.0";
  id: Id | null;
  result?: unknown;
  error?: ResponseError;
}

export type Message = RequestMessage | NotificationMessage | ResponseMessage;

/** JSON-RPC's and LSP's error codes, the ones this framework uses. */
export const ErrorCodes = Object.freeze({
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
  /** The run printed more than one may (docs/protocol.md §4.5), and its worker ended it. */
  OutputTooLong: -32010,
  /** LSP: the server has not been initialised. */
  ServerNotInitialized: -32002,
  /** LSP: the request was cancelled by `$/cancelRequest`. */
  RequestCancelled: -32800,
  /** LSP: the result no longer matters (the document changed). */
  ContentModified: -32801,
  /** LSP 3.17: the request failed, but it was correct. */
  RequestFailed: -32803,
} as const);

/** A request's id: a safe integer or a string. An id beyond 2^53 would be answered under a rounded number. */
export const requestId = union([
  number({ integer: true, minimum: -Number.MAX_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER }),
  string({ maxLength: 256 }),
]);
const method = string({ minLength: 1, maxLength: 256 });

const requestSchema: Schema<RequestMessage> = object({
  jsonrpc: literal("2.0"),
  id: requestId,
  method,
  params: optional(unknown()),
});

const notificationSchema = object({
  jsonrpc: literal("2.0"),
  method,
  params: optional(unknown()),
}) as Schema<NotificationMessage>;

const errorSchema = object({
  code: number({ integer: true }),
  message: string(),
  data: optional(unknown()),
});

const responseSchema = object({
  jsonrpc: literal("2.0"),
  id: union([requestId, literal(null)]),
  result: optional(unknown()),
  error: optional(errorSchema),
}) as Schema<ResponseMessage>;

export const isRequest = (m: unknown): m is RequestMessage =>
  is(requestSchema, m) && Object.hasOwn(m, "id");

export const isNotification = (m: unknown): m is NotificationMessage =>
  is(notificationSchema, m) && !Object.hasOwn(m as object, "id");

export const isResponse = (m: unknown): m is ResponseMessage =>
  is(responseSchema, m) &&
  !Object.hasOwn(m as object, "method") &&
  // Exactly one of result and error (JSON-RPC 2.0 §5).
  Object.hasOwn(m as object, "result") !== Object.hasOwn(m as object, "error");

/** The longest message accepted: 16,777,216 UTF-16 code units of JSON, far above any real one. */
export const MAX_MESSAGE_LENGTH: number = 16 * 1024 * 1024;

/**
 * A message from its JSON text, or the reason it is none. Batches (arrays)
 * are refused: LSP never sends them.
 */
export function parseMessage(text: unknown): Message | Error {
  if (typeof text !== "string") return new Error("a message must be a JSON string");
  if (text.length > MAX_MESSAGE_LENGTH) return new Error("message too long");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return new Error("message is not JSON");
  }
  if (isRequest(data) || isNotification(data) || isResponse(data)) return data;
  return new Error("message is not a JSON-RPC 2.0 request, notification or response");
}

export const request = (id: Id, method: string, params?: unknown): RequestMessage =>
  params === undefined ? { jsonrpc: "2.0", id, method } : { jsonrpc: "2.0", id, method, params };

export const notification = (method: string, params?: unknown): NotificationMessage =>
  params === undefined ? { jsonrpc: "2.0", method } : { jsonrpc: "2.0", method, params };

export const success = (id: Id, result: unknown): ResponseMessage => ({
  jsonrpc: "2.0",
  id,
  result: result === undefined ? null : result,
});

/** An error answer; `data`, when given, is JSON-RPC's `error.data`. */
export const failure = (
  id: Id | null,
  code: number,
  message: string,
  data?: unknown,
): ResponseMessage => ({
  jsonrpc: "2.0",
  id,
  error: { code, message, ...(data === undefined ? {} : { data }) },
});
