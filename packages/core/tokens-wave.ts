/**
 * The tokens of a sound's wave (docs/plan.md D269). Kept apart from `tokens.ts` like those of marks: `view-wave.css`
 * defines them, which a page downloads with the first wave. `tokens-all.ts` has them in order with the rest.
 */
import { HUES, ink, type Token, use } from "./tokens.ts";

/**
 * The colours of tracks: hues of the page's theme, stronger than a text's, each of a lightness of its own in `light` and
 * in `dark` (OKLCH). So any two of them differ in every preset, for the colour-blind too (D269). No sixth would.
 */
const TRACKS = [
  { hue: "blue", light: 0.34, dark: 0.61 },
  { hue: "yellow", light: 0.6, dark: 0.85 },
  { hue: "orange", light: 0.38, dark: 0.67 },
  { hue: "purple", light: 0.64, dark: 0.79 },
  { hue: "cyan", light: 0.48, dark: 0.91 },
].map(({ hue, light, dark }, i): Token => {
  const plain = HUES.find((token) => token.name === hue) as Token;
  const at = (lightness: number) =>
    `oklch(from ${use(hue, `light-dark(${plain.light}, ${plain.dark})`)} ${lightness} calc(c * 1.3) h)`;
  return {
    name: `wave-track-${i + 1}`,
    light: at(light),
    dark: at(dark),
    doc: `Colour of the ${["first", "second", "third", "fourth", "fifth"][i]} track, from \`${hue}\`.`,
  };
});

const TOKENS: Token[] = [
  { name: "wave-height", light: "4.5rem", doc: "Height of a sound's wave." },
  {
    name: "wave-shape",
    light: "smooth",
    doc: "The wave's shape: `smooth` (a curve), `bars` or `steps`.",
  },
  { name: "wave-bar-width", light: "3px", doc: "Width of a bar, in `px`, with `bars`." },
  { name: "wave-bar-gap", light: "2px", doc: "Space between two bars, in `px`." },
  {
    name: "wave-fill",
    // Paler than the accent in each preset, so that what has been heard stands out by more than its hue.
    light: ink(50),
    doc: "Fill of what is still to be heard; `none` leaves the outline.",
  },
  {
    name: "wave-fill-heard",
    light: "#2e61a0",
    dark: "#8ebaf4",
    from: "accent",
    doc: "Fill of what has been heard.",
  },
  {
    name: "wave-stroke",
    light: ink(70),
    from: "muted",
    doc: "Outline of what is still to be heard.",
  },
  {
    name: "wave-stroke-heard",
    light: "#2e61a0",
    dark: "#8ebaf4",
    from: "accent",
    doc: "Outline of what has been heard.",
  },
  { name: "wave-stroke-width", light: "0", doc: "Width of the outline; `0` draws none." },
  {
    name: "wave-playhead",
    light: "currentColor",
    from: "fg",
    doc: "The line where the sound is.",
  },
  { name: "wave-playhead-width", light: "2px", doc: "Width of that line." },
  {
    name: "wave-zero",
    light: "none",
    doc: "The line of silence, through the middle: a colour, or `none`.",
  },
  {
    name: "wave-axis",
    light: "none",
    doc: "`block` shows times below the wave, `none` hides them.",
  },
  {
    name: "wave-tracks",
    light: "rows",
    doc: "The tracks of a sound that tells them: `rows`, `layers` in one wave, or `none` (the wave of all together).",
  },
  { name: "wave-track-height", light: "2.25rem", doc: "Height of a track's row." },
  { name: "wave-track-stroke-width", light: "1px", doc: "Width of a track's outline, in `px`." },
  {
    name: "wave-track-opacity",
    light: "0.25",
    doc: "Opacity of a track's fill where it is still to be heard; `0` leaves the outline.",
  },
  ...TRACKS,
];

export const WAVE_TOKENS: Token[] = TOKENS.map((token) => ({ ...token, lazy: "wave" }));
