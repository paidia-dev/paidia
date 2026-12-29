/**
 * The tokens of a sound's wave (docs/plan.md D269). Kept apart from `tokens.ts` like those of marks: `view-wave.css`
 * defines them, which a page downloads with the first wave. `tokens-all.ts` has them in order with the rest.
 */
import { ink, type Token } from "./tokens.ts";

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
];

export const WAVE_TOKENS: Token[] = TOKENS.map((token) => ({ ...token, lazy: "wave" }));
