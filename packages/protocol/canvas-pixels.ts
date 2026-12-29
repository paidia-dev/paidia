// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * How large a canvas may be drawn (docs/plan.md D203), apart from its messages (`canvas.ts`): the sandbox frame
 * reads it too, and holds no schema of the page's (D6).
 */

/** The most pixels a page has a canvas drawn with, whatever the screen: iOS shows no larger one. */
export const MAX_CANVAS_PIXELS: number = 16_777_216;
