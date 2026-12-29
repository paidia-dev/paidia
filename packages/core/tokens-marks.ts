/**
 * The tokens of marks, bands and the compare pane (docs/plan.md D90): tints of the hues, so a
 * preset moves them. Kept apart from `tokens.ts` because only what draws a mark needs their plain
 * values: the default look defines them in `marks.css`, which a page downloads when it first
 * uses one. `tokens-all.ts` has them in order with the rest.
 */
import { percent, TINT_SHARE, type Token, use, YELLOW } from "./tokens.ts";

const HUE_PLAIN = {
  red: "light-dark(#97423e, #eea099)",
  orange: "light-dark(#914b0e, #e7a77c)",
  green: "light-dark(#23723b, #8bc997)",
  cyan: "light-dark(#036e77, #65c9d4)",
  blue: "light-dark(#2e61a0, #8ebaf4)",
  purple: "light-dark(#704d94, #c5a8e9)",
} as const;
const hue = (name: keyof typeof HUE_PLAIN) => use(name, HUE_PLAIN[name]);
/** A hue as a tint over the ground: a mark or a band that leaves the text readable. */
const tint = (colour: string) =>
  `color-mix(in oklab, ${colour} ${percent(TINT_SHARE)}%, transparent)`;
/** The band colours, in the order the bands take them: far apart in hue before near ones. */
const BAND_COLOURS = [
  hue("blue"),
  hue("orange"),
  hue("green"),
  hue("purple"),
  YELLOW,
  hue("cyan"),
  hue("red"),
  `color-mix(in oklab, ${hue("red")} 50%, ${hue("purple")})`,
];

export const MARK_TOKENS: Token[] = [
  {
    name: "mark",
    // A hue, as the current line's tint is one of the text's colour (D227).
    light: tint(YELLOW),
    lazy: "marks",
    doc: "Lines and words the page marks in the code (`markers`).",
  },
  {
    name: "ins",
    lazy: "marks",
    light: tint(hue("green")),
    doc: "Inserted lines and words (`ins`, a `diff` fence).",
  },
  {
    name: "del",
    lazy: "marks",
    light: tint(hue("red")),
    doc: "Deleted lines and words (`del`, a `diff` fence).",
  },
  ...BAND_COLOURS.map(
    (colour, i): Token => ({
      name: `band-${i + 1}`,
      lazy: "marks",
      light: tint(colour),
      doc: `Band ${i + 1}: a source range that parts of an output map to (\`bands\`).`,
    }),
  ),
];
