/**
 * What a theme may set (docs/plan.md D83): the values a preset, `paidia theme` and the
 * builder page write into CSS. Only a colour, a length, a number or a font-family list passes;
 * nothing else can end a declaration, open a rule, or fetch (`url()`, `var()`, `@import`).
 * Pure: it runs in Node and in the builder page.
 */

export type Kind = "colour" | "length" | "number" | "font";

/** The tokens a theme sets, by what their value is. Others (borders, shorthands, `flex`) are the page's. */
export function kindOf(name: string): Kind | undefined {
  if (/^(font|font-mono|font-math|tooltip-font)$/.test(name)) return "font";
  if (/^(line-height|indicator-width|wave-track-opacity)$/.test(name)) return "number";
  if (
    /^(editor-border|editor-padding-.*|editor-gutters|tooltip-border|indicator-duration|wave-shape|wave-axis|wave-tracks)$/.test(
      name,
    )
  )
    return undefined;
  if (
    /^(space-\d|pad|gap|border-width|radius.*|control-height|tab-height|indicator-size|font-size-.*|editor-radius|tooltip-radius|wave-(track-)?height|wave-.*-width|wave-bar-gap)$/.test(
      name,
    )
  )
    return "length";
  return "colour";
}

/** The functions a colour may use. */
const COLOUR_FUNCTIONS = new Set([
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "color",
  "color-mix",
  "light-dark",
]);
/** CSS-wide keywords: they would hand the value back to the cascade. */
const WIDE = new Set(["initial", "unset", "revert", "revert-layer", "inherit"]);

export function isColour(value: string): boolean {
  if (value.length > 200) return false;
  if (/^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value)) return true;
  // Characters of a colour only: no quote, backslash, semicolon, brace, at-sign or comment.
  if (!/^[A-Za-z0-9#.%\s,/+()-]+$/.test(value)) return false;
  let depth = 0;
  for (const ch of value) {
    if (ch === "(") depth++;
    else if (ch === ")" && --depth < 0) return false;
  }
  if (depth !== 0) return false;
  for (const m of value.matchAll(/([A-Za-z][A-Za-z0-9-]*)(\()?/g)) {
    const word = (m[1] as string).toLowerCase();
    if (m[2] ? !COLOUR_FUNCTIONS.has(word) : WIDE.has(word)) return false;
  }
  if (/\(\s*\)/.test(value)) return false;
  // One colour name, or one function over its arguments.
  return /^[A-Za-z]+$/.test(value) || /^[A-Za-z][A-Za-z0-9-]*\(.*\)$/.test(value);
}

export function isLength(value: string): boolean {
  return /^(?:0|-?(?:\d+|\d*\.\d+)(?:px|rem|em|ch|ex|%|pt|cm|mm|in|vh|vw|vmin|vmax|cqw|cqi))$/.test(
    value,
  );
}

export function isNumber(value: string): boolean {
  return /^-?(?:\d+|\d*\.\d+)$/.test(value);
}

const NAME = String.raw`(?:"[^"\\;{}<>]{1,80}"|'[^'\\;{}<>]{1,80}'|-?[A-Za-z][A-Za-z0-9_ -]{0,60})`;
const FONT_LIST = new RegExp(`^\\s*${NAME}\\s*(?:,\\s*${NAME}\\s*){0,11}$`);

/** A font-family list: quoted names and plain words; `inherit` is the one keyword. */
export function isFont(value: string): boolean {
  const word = value.trim().toLowerCase();
  return word === "inherit" || (FONT_LIST.test(value) && !WIDE.has(word));
}

/** Why a value is refused for a token, or undefined when it is allowed. */
export function refusal(name: string, value: string): string | undefined {
  const kind = kindOf(name);
  if (!kind)
    return `--pg-${name} is not set by a theme: it is not a colour, a length, a number or a font`;
  const text = value.trim();
  const ok =
    kind === "colour"
      ? isColour(text)
      : kind === "length"
        ? isLength(text)
        : kind === "number"
          ? isNumber(text) || isLength(text)
          : isFont(text);
  return ok ? undefined : `${JSON.stringify(value)} is not a valid ${kind} for --pg-${name}`;
}
