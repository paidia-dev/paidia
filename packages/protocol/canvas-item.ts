// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The item that stands for a canvas (docs/plan.md D203), apart from the messages about one
 * (`canvas.ts`): every page has the schemas of the items (`outputs.ts`).
 */
import { type Infer, number, object, string } from "./schema.ts";

/** The kind of the item that stands for a canvas: the page makes it. */
export const CANVAS_KIND = "application/vnd.playground.canvas+json";

/** The longest side of a canvas, in its units: as high as a page shows a frame. */
export const MAX_CANVAS_SIDE: number = 4000;

/** The longest text that stands for a canvas, in UTF-16 code units. */
export const MAX_CANVAS_ALT_LENGTH: number = 1000;

export const canvasSide = number({ integer: true, minimum: 1, maximum: MAX_CANVAS_SIDE });
/** What a canvas shows, for a reader who does not see it: never empty. */
export const canvasAlt = string({ minLength: 1, maxLength: MAX_CANVAS_ALT_LENGTH });

/** The item's data: its size, and the words that stand for it where no program draws on it. */
export const canvasData = object({ width: canvasSide, height: canvasSide, alt: canvasAlt });
export type CanvasData = Infer<typeof canvasData>;
