// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The areas of a picture (docs/protocol.md §5.3, docs/plan.md D268): which part of it shows what of the
 * document. A host that is older than them shows the picture alone.
 */
import { range } from "./range.ts";
import { array, type Infer, number, object, refine, string, tuple } from "./schema.ts";

/** The most areas of one picture, and the most ranges of one area. */
export const MAX_AREAS: number = 5000;

/** The most ranges of all its areas together: each move of the pointer asks them all. */
export const MAX_AREA_RANGES: number = 20_000;

const side = number({ minimum: 0 });

const area = refine(
  object({
    /**
     * Its left, top, width and height, in the units that the picture is drawn in: an SVG's `viewBox`, the pixels of
     * an image. A shape that a later version adds keeps the box around it here.
     */
    box: tuple([number(), number(), side, side]),
    /** The places in the document that it shows. A press goes to the first. */
    ranges: array(range, { maxItems: MAX_AREAS }),
    /** What is there, in a few words: the tooltip at the pointer, and the name that a screen reader reads. */
    label: string({ minLength: 1 }),
  }),
  ({ ranges }) => (ranges.length > 0 ? undefined : "an area has at least one range"),
);
/** A part of a picture that shows a part of the document. */
export type PictureArea = Infer<typeof area>;

export const areas = refine(array(area, { maxItems: MAX_AREAS }), (all) =>
  all.reduce((sum, { ranges }) => sum + ranges.length, 0) > MAX_AREA_RANGES
    ? `more than ${MAX_AREA_RANGES} ranges in all`
    : undefined,
);
