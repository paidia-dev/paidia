/**
 * Every token, in the order of the reference: the hues, then the rest, with the tokens of marks
 * (`tokens-marks.ts`) after `marked`, and last those of a sound's wave (`tokens-wave.ts`). For tools and tests; the
 * editor reads `tokens.ts` alone.
 */
import { HUES, TOKENS } from "./tokens.ts";
import { MARK_TOKENS } from "./tokens-marks.ts";
import { WAVE_TOKENS } from "./tokens-wave.ts";

const at = TOKENS.findIndex((t) => t.name === "marked") + 1;
export const ALL = [
  ...HUES,
  ...TOKENS.slice(0, at),
  ...MARK_TOKENS,
  ...TOKENS.slice(at),
  ...WAVE_TOKENS,
];
