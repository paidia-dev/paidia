/**
 * Theme presets as CSS (docs/plan.md D83). A theme sets `--pgt-<name>` (the theme's value of
 * a token) on the playground elements, or on any ancestor, and never `--pg-<name>`: the
 * built-in defaults read the theme's value first (`packages/core/tokens-gen.ts`), and a
 * page's own `--pg-*` beats both. The CSS is in the layer `paidia.themes`, below a
 * page's unlayered rules.
 *
 * What a theme sets is `THEMED`: the hues, the ground and text colours, the colours that
 * depend on them, the radius and the code font. The rest of `tokens.ts` stays derived or
 * built in. A preset's colours are moved toward its text colour until every text colour
 * reaches the preset's contrast on the editor's ground (`core/contrast.ts`).
 *
 * Pure: Node's generator, the tests and the builder page share it.
 */
import { hex, luminance, over, type Rgb, ratio, toHex } from "../core/contrast.ts";
import { ALL } from "../core/tokens-all.ts";
import { CHECKED_SHARE, LINKED_SHARE, type Token } from "../core/tokens.ts";
import { PRESETS, type Preset, type Scheme } from "./presets.ts";
import { refusal } from "./values.ts";

export { PRESETS, type Preset, type Scheme };

const HUE_NAMES = ["red", "orange", "yellow", "green", "cyan", "blue", "purple"] as const;
/** The ANSI colours 1 to 6 are hues, 9 to 14 their bright forms (index into the hues). */
const ANSI_HUE = [0, 3, 2, 5, 6, 4];

/** The tokens every preset sets, in the order they are written. */
export const THEMED: readonly string[] = [
  ...HUE_NAMES,
  "bg",
  "fg",
  "surface",
  "accent-fg",
  "muted",
  "gutter",
  "token-comment",
  "ansi-0",
  "ansi-7",
  "ansi-8",
  ...[9, 10, 11, 12, 13, 14, 15].map((i) => `ansi-${i}`),
  "radius",
  "font-mono",
];

/** A token's value in the light and the dark scheme. */
export interface Pair {
  light: string;
  dark: string;
}
export type Values = Record<string, Pair>;

const token = (name: string): Token => {
  const t = ALL.find((x) => x.name === name);
  if (!t) throw new Error(`no token ${name}`);
  return t;
};

/** The value of a token in the default look. */
export function builtin(name: string): Pair {
  const t = token(name);
  return { light: t.light, dark: t.dark ?? t.light };
}

/** `fg` at a share over `bg`, as `#rrggbb`. */
const mix = (fg: Rgb, bg: Rgb, share: number): Rgb => over(fg, bg, share);

/** `c` moved toward `fg` in small steps until it reaches `target` on every ground. */
function nudge(c: Rgb, fg: Rgb, grounds: Rgb[], target: number): Rgb {
  for (let step = 0; step <= 50; step++) {
    const x = hex(toHex(mix(fg, c, step / 50))); // as written: the hex rounds
    if (grounds.every((g) => ratio(x, g) >= target)) return x;
  }
  return fg;
}

/** The editor's ground and its current line on a page of `bg` and `fg`. */
export function grounds(bg: Rgb, fg: Rgb): [Rgb, Rgb] {
  const ground = over(fg, bg, 0.04);
  return [ground, over(fg, ground, 0.05)];
}

function schemeValues(s: Scheme, preset: Preset): Record<string, string> {
  const { target, radius } = preset;
  const bg = hex(s.bg);
  // A text colour too weak for the target (Solarized's) is moved toward black or white.
  const extreme: Rgb = luminance(bg) > 0.5 ? [0, 0, 0] : [255, 255, 255];
  const fg = s.exact
    ? hex(s.fg)
    : nudge(hex(s.fg), extreme, [grounds(bg, hex(s.fg))[1]], target + 0.1);
  // The editor's grounds: its own, the current line's, the checked code's (D95), a tint of the
  // green, and the linked code's (D90), a tint of the yellow; the two hues read on all four, found
  // again until they hold still.
  const [ground, line] = grounds(bg, fg);
  const given = { green: hex(s.hues[3] as string), yellow: hex(s.hues[2] as string) };
  const onTints = (green: Rgb, yellow: Rgb) => [
    ground,
    line,
    over(green, ground, CHECKED_SHARE),
    over(yellow, ground, LINKED_SHARE),
  ];
  let { green, yellow } = given;
  for (let i = 0; i < 8 && !s.exact; i++) {
    const next = {
      green: nudge(given.green, fg, onTints(green, yellow), target),
      yellow: nudge(given.yellow, fg, onTints(green, yellow), target),
    };
    if (toHex(next.green) === toHex(green) && toHex(next.yellow) === toHex(yellow)) break;
    ({ green, yellow } = next);
  }
  const on = onTints(green, yellow);
  const out: Record<string, string> = { bg: s.bg, fg: toHex(fg), radius };
  const hues = s.hues.map((h) => (s.exact ? hex(h) : nudge(hex(h), fg, on, target)));
  HUE_NAMES.forEach((name, i) => {
    out[name] = toHex(hues[i] as Rgb);
  });
  ANSI_HUE.forEach((h, i) => {
    out[`ansi-${i + 9}`] = toHex(nudge(mix(fg, hues[h] as Rgb, 0.2), fg, on, target));
  });
  for (const [i, share] of [
    [0, 0.88],
    [7, 0.66],
    [8, 0.72],
    [15, 0.8],
  ] as const)
    out[`ansi-${i}`] = toHex(nudge(mix(fg, bg, share), fg, on, target));
  out["surface"] = toHex(over(fg, bg, 0.06));
  const blue = hues[5] as Rgb;
  const choices = [bg, fg, [255, 255, 255], [0, 0, 0]] as Rgb[];
  out["accent-fg"] = toHex(
    choices.reduce((best, c) => (ratio(c, blue) > ratio(best, blue) ? c : best)),
  );
  // Muted text, line numbers and comments are the text colour at a share: the least that reads.
  for (const [name, from] of [
    ["muted", 70],
    ["gutter", 66],
    ["token-comment", 66],
  ] as const) {
    let percent = from;
    while (percent < 100 && !on.every((g) => ratio(over(fg, g, percent / 100), g) >= target))
      percent += 2;
    out[name] = `color-mix(in oklab, currentColor ${percent}%, transparent)`;
  }
  out["font-mono"] = preset.fontMono ?? builtin("font-mono").light;
  return out;
}

/** What a preset sets, in both schemes. `native` is the default look written out. */
export function presetValues(preset: Preset): Values {
  if (!preset.light || !preset.dark) {
    return Object.fromEntries(THEMED.map((name) => [name, builtin(name)]));
  }
  const light = schemeValues(preset.light, preset);
  const dark = schemeValues(preset.dark, preset);
  return Object.fromEntries(
    THEMED.map((name) => [name, { light: light[name] as string, dark: dark[name] as string }]),
  );
}

/** The CSS value of a pair. */
export const cssValue = (p: Pair): string =>
  p.light === p.dark ? p.light : `light-dark(${p.light}, ${p.dark})`;

/**
 * The value of every token under a preset in one scheme: what the preset sets, else what the
 * token derives from, else the default look. `native` leaves the colours to the page.
 */
export function resolveAll(values: Values, scheme: "light" | "dark"): Record<string, string> {
  const out: Record<string, string> = {};
  const get = (t: Token): string => {
    const known = out[t.name];
    if (known !== undefined) return known;
    const set = values[t.name]?.[scheme];
    const value =
      set ??
      (t.from ? get(token(t.from)) : scheme === "dark" && t.dark !== undefined ? t.dark : t.light);
    out[t.name] = value;
    return value;
  };
  for (const t of ALL) get(t);
  return out;
}

const HOSTS = ["paidia-playground", "paidia-output", "paidia-items"];
const SCOPED = [".pg", ".pg-code", ".pg-static"];
/** The page's own `<pre>` an `attach`ed element reads: its frame until the element mounts (D80). */
const ATTACHED = "pre:has(+ paidia-playground[attach])";

function block(selector: string, values: Values, names: readonly string[]): string {
  const lines = names.map((n) => `    --pgt-${n}: ${cssValue(values[n] as Pair)};`);
  return `@layer paidia.themes {\n  ${selector} {\n${lines.join("\n")}\n  }\n}\n`;
}

/** Every token a set of values holds: the themed ones first, then the rest in `tokens.ts`'s order. */
const namesOf = (values: Values): string[] => [
  ...THEMED.filter((n) => values[n]),
  ...ALL.map((t) => t.name).filter((n) => values[n] && !THEMED.includes(n)),
];

/**
 * A preset for a whole page: the elements, what they hold and an attached block, and the subtree
 * `.pg-theme-<name>`.
 */
export function themeCss(name: string | undefined, values: Values): string {
  const selectors = [...HOSTS, ...SCOPED, ATTACHED, ...(name ? [`.pg-theme-${name}`] : [])].join(
    ", ",
  );
  return block(`:where(${selectors})`, values, namesOf(values));
}

/** A preset behind `[data-pg-theme="<name>"]` (or `.pg-theme-<name>`), for a page that switches. */
export function scopedCss(name: string, values: Values): string {
  return block(`[data-pg-theme="${name}"], .pg-theme-${name}`, values, namesOf(values));
}

const BANNER = (what: string) =>
  `/* Paidia theme ${what}. Generated by packages/themes/generate.ts from\n * packages/core/tokens.ts; do not edit. Sets --pgt-* (never --pg-*): a page's own\n * --pg-* tokens win. See docs/styling.md. */\n`;

export const presetFile = (p: Preset): string => BANNER(p.name) + themeCss(p.name, presetValues(p));

export const allFile = (): string =>
  BANNER("presets") + PRESETS.map((p) => scopedCss(p.name, presetValues(p))).join("\n");

/** Applies `name=value` settings to a base preset's values; throws on a value a theme may not set. */
export function customValues(base: string, set: Record<string, string>): Values {
  const preset = PRESETS.find((p) => p.name === base);
  if (!preset)
    throw new Error(`no preset ${base}; presets: ${PRESETS.map((p) => p.name).join(", ")}`);
  const values = presetValues(preset);
  for (const [name, value] of Object.entries(set)) {
    if (!ALL.some((t) => t.name === name)) throw new Error(`no token --pg-${name}`);
    const why = refusal(name, value);
    if (why) throw new Error(why);
    values[name] = { light: value.trim(), dark: value.trim() };
  }
  return values;
}

/** Every value of every preset passes the same check as a custom one. */
export function refused(values: Values): string[] {
  return Object.entries(values).flatMap(([name, p]) =>
    [p.light, p.dark].map((v) => refusal(name, v)).filter((x): x is string => x !== undefined),
  );
}
