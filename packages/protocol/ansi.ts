// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Text with ANSI SGR escapes (`text/x-ansi`) as runs of text and classes,
 * never inline styles: `pg-ansi-fg-1` (red) … `pg-ansi-fg-15`, `pg-ansi-bg-*`,
 * `pg-ansi-bold`, `pg-ansi-dim`, `pg-ansi-italic`, `pg-ansi-underline`,
 * `pg-ansi-inverse`. 256-colour and true-colour codes are dropped (no class
 * can carry them without a style); other escape sequences, in the forms of ECMA-48, are removed.
 */
export interface Run {
  text: string;
  classes: string;
}

interface Style {
  fg?: number;
  bg?: number;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
  inverse?: boolean;
}

function classes(s: Style): string {
  const out: string[] = [];
  if (s.fg !== undefined) out.push(`pg-ansi-fg-${s.fg}`);
  if (s.bg !== undefined) out.push(`pg-ansi-bg-${s.bg}`);
  if (s.bold) out.push("pg-ansi-bold");
  if (s.dim) out.push("pg-ansi-dim");
  if (s.italic) out.push("pg-ansi-italic");
  if (s.underline) out.push("pg-ansi-underline");
  if (s.inverse) out.push("pg-ansi-inverse");
  return out.join(" ");
}

function apply(style: Style, params: number[]): Style {
  const s = { ...style };
  for (let i = 0; i < params.length; i++) {
    const p = params[i] ?? 0;
    if (p === 0) for (const k of Object.keys(s)) delete s[k as keyof Style];
    else if (p === 1) s.bold = true;
    else if (p === 2) s.dim = true;
    else if (p === 3) s.italic = true;
    else if (p === 4) s.underline = true;
    else if (p === 7) s.inverse = true;
    else if (p === 22) {
      delete s.bold;
      delete s.dim;
    } else if (p === 23) delete s.italic;
    else if (p === 24) delete s.underline;
    else if (p === 27) delete s.inverse;
    else if (p >= 30 && p <= 37) s.fg = p - 30;
    else if (p >= 90 && p <= 97) s.fg = p - 90 + 8;
    else if (p === 39) delete s.fg;
    else if (p >= 40 && p <= 47) s.bg = p - 40;
    else if (p >= 100 && p <= 107) s.bg = p - 100 + 8;
    else if (p === 49) delete s.bg;
    else if (p === 38 || p === 48 || p === 58) {
      // 38;5;n or 38;2;r;g;b, and 58 for the colour of the underline: skipped.
      i += params[i + 1] === 5 ? 2 : params[i + 1] === 2 ? 4 : 0;
    }
  }
  return s;
}

// Built from strings, so that the escape and bell characters are written as escapes.
const ESC = "\u001b";
const BEL = "\u0007";
/**
 * The most characters between a sequence's start and its end: what goes on for longer is text, or one
 * that never ends would hold back all that follows. The longest honest one is a link (OSC 8), whose
 * address terminals bound at about 2000.
 */
const LONGEST = 4096;
/** After the ESC, without its last character: a CSI, which has parameters and then intermediate characters. */
const CSI = `\\[(?![ -?]{${LONGEST + 1}})[0-?]*[ -/]*`;
const OSC = `\\][^${BEL}${ESC}]{0,${LONGEST}}`;
/** The strings that only `ESC \` ends: DCS, SOS, PM and APC. */
const STRING = `[PX^_][^${ESC}]{0,${LONGEST}}`;
/** The start of any other sequence of more than one character (`ESC ( B`). */
const OTHER = `[ -/]{1,${LONGEST}}`;
/** A sequence; the group has the parameters of an SGR escape, the one kind that is a style. */
const ESCAPE = /* @__PURE__ */ new RegExp(
  `${ESC}(?:\\[([0-9:;]{0,${LONGEST}})m|${CSI}[@-~]|${OSC}(?:${BEL}|${ESC}\\\\)|${STRING}${ESC}\\\\|${OTHER}[0-~]|[0-OQ-WYZ\\\\\`-~])`,
  "g",
);

/**
 * An SGR escape's parameters as numbers, an empty one as 0. One with a colon is whole in itself: `4:0`
 * ends the underline as 24 does, `4:3` is a kind of it, and any other (`38:5:1`) has no class.
 */
const numbers = (params: string): number[] =>
  params.split(";").map((param) => {
    const [code, form] = param.split(":");
    if (form === undefined) return Number(code);
    return Number(code) !== 4 ? Number.NaN : form === "0" ? 24 : 4;
  });

/**
 * The SGR escape that sets, from the default, the style `parseAnsi` has at the end of `text`; ""
 * for the default. A text cut in two reads the same with it before the second part.
 */
export function sgrAt(text: string): string {
  let s: Style = {};
  for (const [, sgr] of text.matchAll(ESCAPE)) if (sgr !== undefined) s = apply(s, numbers(sgr));
  const codes = [
    ...(s.bold ? [1] : []),
    ...(s.dim ? [2] : []),
    ...(s.italic ? [3] : []),
    ...(s.underline ? [4] : []),
    ...(s.inverse ? [7] : []),
    ...(s.fg === undefined ? [] : [s.fg < 8 ? 30 + s.fg : 82 + s.fg]),
    ...(s.bg === undefined ? [] : [s.bg < 8 ? 40 + s.bg : 92 + s.bg]),
  ];
  return codes.length === 0 ? "" : `${ESC}[${codes.join(";")}m`;
}

/**
 * An escape sequence `ESCAPE` would read, begun but not ended: an ESC alone or with what goes before the
 * last character, or a string, which may have the first half of its `ESC \\`.
 */
const OPEN = /* @__PURE__ */ new RegExp(`${ESC}(?:${CSI}|${OTHER}|(?:${OSC}|${STRING})${ESC}?)?$`);

/**
 * Where `text` ends inside an escape sequence: the index of its ESC, or -1. Cut there, neither part
 * holds half a sequence.
 */
export function openEscapeAt(text: string): number {
  return text.search(OPEN);
}

export function parseAnsi(text: string): Run[] {
  const runs: Run[] = [];
  let style: Style = {};
  let at = 0;
  const push = (chunk: string) => {
    if (!chunk) return;
    const cls = classes(style);
    const last = runs.at(-1);
    if (last && last.classes === cls) last.text += chunk;
    else runs.push({ text: chunk, classes: cls });
  };
  for (const match of text.matchAll(ESCAPE)) {
    push(text.slice(at, match.index));
    at = match.index + match[0].length;
    if (match[1] !== undefined) style = apply(style, numbers(match[1]));
  }
  push(text.slice(at));
  return runs;
}
