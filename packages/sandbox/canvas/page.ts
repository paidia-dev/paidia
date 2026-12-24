// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The canvas switch's page side (docs/plan.md D203), loaded through the loader's guard the first time
 * a program of a page whose value is `"on"` asks for a canvas: the module that the frame of the canvas
 * runs, and the check of what that frame says. The page takes the canvas, what the reader does on it,
 * and that they left it; anything else is dropped. A default page loads none of this.
 */
import { canvasInput, MAX_CANVAS_EVENTS } from "../../protocol/canvas.ts";
import {
  array,
  instance,
  literal,
  object,
  type Schema,
  union,
  validate,
} from "../../protocol/schema.ts";
import type { CanvasSaid, PageHooks } from "../switch.ts";
import { CANVAS_RENDERER } from "./frame.ts";

const input = object(
  { type: literal("input"), events: array(canvasInput, { maxItems: MAX_CANVAS_EVENTS }) },
  { strict: true },
);
const leave = object({ type: literal("leave") }, { strict: true });
/** Made when it is asked: a browser without the class has no canvas to hand over. */
const said = (): Schema<CanvasSaid> =>
  union([
    object(
      {
        type: literal("canvas"),
        canvas: instance(OffscreenCanvas, "OffscreenCanvas"),
        last: instance(MessagePort, "MessagePort"),
      },
      { strict: true },
    ),
    input,
    leave,
  ]);

export const page = (): PageHooks => {
  const schema = said();
  return {
    canvas: {
      source: () => CANVAS_RENDERER,
      read: (given) => {
        const read = validate(schema, given);
        return read.ok ? read.value : undefined;
      },
    },
  };
};
