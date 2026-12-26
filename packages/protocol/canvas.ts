// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A canvas that a running program draws on (docs/protocol.md §5.2.2, docs/plan.md D203): what its
 * worker asks for, what it says of its pictures, and what the page tells it of its reader. The
 * pixels are in no message: the page hands the worker an `OffscreenCanvas` beside its answer. Sizes
 * and places are in the canvas's own units, CSS pixels where it is shown at its full width.
 */
import { canvasAlt, canvasSide, MAX_CANVAS_SIDE } from "./canvas-item.ts";
import { requestId } from "./jsonrpc.ts";
import {
  array,
  boolean,
  type Infer,
  literal,
  number,
  object,
  oneOf,
  optional,
  string,
  union,
} from "./schema.ts";

export * from "./canvas-item.ts";

/** The most pixels a page has a canvas drawn with, whatever the screen: iOS shows no larger one. */
export const MAX_CANVAS_PIXELS: number = 16_777_216;

/** The most events in one message. The page sends one for each picture of its own, or several at once after a wait for the focus. */
export const MAX_CANVAS_EVENTS: number = 64;

export const canvasParams = object({
  request: requestId,
  width: canvasSide,
  height: canvasSide,
  alt: canvasAlt,
  /** The program reads keys, and the pointer: only then may the canvas have the focus. */
  keys: optional(boolean()),
  pointer: optional(boolean()),
});

export type CanvasParams = Infer<typeof canvasParams>;

/** How the canvas is shown: said with the answer, and again (`view`) whenever it changes. */
const view = {
  /** Pixels of the screen for each unit: the canvas is `width × ratio` pixels wide. */
  ratio: number({ minimum: 0.01, maximum: 16 }),
  /** The colour scheme of the page around it. */
  scheme: oneOf(["light", "dark"] as const),
  /** No picture is wanted: the reader paused it, or does not see it. The program's time stands still. */
  held: boolean(),
};
export const canvasResult = object(view);
export type CanvasView = Infer<typeof canvasResult>;

export const canvasStateParams = object({
  request: requestId,
  alt: canvasAlt,
  /** It stands still, as the page asked: the run's limit does too, until it says that it does not. */
  held: boolean(),
});

/** A key, only while the canvas has the focus. Never Tab or Escape, which leave it, nor a composition. */
const key = {
  type: literal("key"),
  /** As `KeyboardEvent` has them: what the key means, and which one it is. */
  key: string({ maxLength: 32 }),
  code: string({ maxLength: 32 }),
  down: boolean(),
  repeat: boolean(),
  shift: boolean(),
  ctrl: boolean(),
  alt: boolean(),
  meta: boolean(),
};

/** Where the pointer is and which buttons it holds, only while the canvas has the focus. */
const pointer = {
  type: literal("pointer"),
  x: number({ minimum: 0, maximum: MAX_CANVAS_SIDE }),
  y: number({ minimum: 0, maximum: MAX_CANVAS_SIDE }),
  /** As `PointerEvent.buttons`: 1 the first, 2 the second, 4 the middle one, added up. */
  buttons: number({ integer: true, minimum: 0, maximum: 31 }),
};

/** What the reader does on the canvas, as the page reads it from its own frame: nothing else in it. */
export const canvasInput = union([
  object(key, { strict: true }),
  object(pointer, { strict: true }),
]);
export type CanvasInput = Infer<typeof canvasInput>;

export const canvasEvent = union([
  object(key),
  object(pointer),
  object({ type: literal("view"), ...view }),
]);
export type CanvasEvent = Infer<typeof canvasEvent>;

export const canvasEventsParams = object({
  request: requestId,
  events: array(canvasEvent, { maxItems: MAX_CANVAS_EVENTS }),
});
