// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The notation of a fenced code block's info string, one for every
 * Markdown pipeline and for the element's `markers` attribute
 * (docs/fences.md, docs/plan.md D86):
 *
 *     ```python playground id=area title="Area" {2} ins={3} "math" precompute
 *
 * `fenceInfo` splits the info string into the language and the meta,
 * `parseFence` reads the meta, `printFence` writes it back, and
 * `resolveMarkers` turns the markers into line numbers and columns of a
 * given text. All pure: no DOM, no I/O, bounded work on any input.
 *
 * A `/regex/` marker is the page author's own: `parseFence` drops it unless
 * it is told `regex: true`, which no Markdown pipeline does (the fence's
 * author may be a stranger; a regular expression cannot be time-limited).
 *
 * Which attributes a fence may set at all is the attribute table's `content` column
 * (`data/attributes.ts`, D139); the checks of their values are here.
 */
import { ATTRIBUTES, type AttributeTable, contentNames } from "./attributes.ts";

/** What a marker looks like: `mark` is the default. */
export const MARK_TYPES = ["mark", "ins", "del"] as const;
export type MarkType = (typeof MARK_TYPES)[number];

/**
 * A line range, or a word. Lines count the reader's code from 1, ends
 * included. `type` is absent for `mark`.
 */
export type Marker =
  | { lines: [number, number]; type?: "ins" | "del"; label?: string }
  | { text: string | RegExp; type?: "ins" | "del" };

/**
 * The roles of a fence that is not a playground itself: its text goes to the next one of its
 * language. The first five are parts of the program or its input (D49, D152; `after` is the text
 * after the code, which a fence gives only with `shown`, D197); `hint` and `solution`
 * are the page's words to the reader, never part of the program (D172); `expected` is what the
 * program shows, which the site's build holds it to and takes out of the page (D195).
 */
export const FENCE_ROLES = [
  "prelude",
  "setup",
  "after",
  "tests",
  "stdin",
  "hint",
  "solution",
  "expected",
] as const;
export type FenceRole = (typeof FENCE_ROLES)[number];

/** A fence's meta, read. */
export interface Fence {
  /** The word `playground` is there. */
  playground: boolean;
  readonly: boolean;
  /** The word `autorun`: the playground runs by itself when it comes near (D123). */
  autorun: boolean;
  /** The word `wrap`: long lines wrap instead of scrolling (D170). */
  wrap: boolean;
  /** The word `diff`: the code has `+` and `-` lines; the "after" text runs (D90). */
  diff: boolean;
  /** The word `bands`: the playground colours the source ranges its outputs map to (D90). */
  bands: boolean;
  precompute: boolean;
  /**
   * The word `notes`: the code carries notes in the language's line comment (D96); a pipeline
   * reads them only where the site's build allows it (`allow`).
   */
  notes: boolean;
  /** The first word of `FENCE_ROLES` named. */
  role?: FenceRole;
  /** Every `name=value` that is not a marker (`id`, `title`, `lang`, …): names as written, last one wins. */
  attributes: Record<string, string>;
  markers: Marker[];
  /** Other bare words, in order, once each: `fails`, `untested` and `states` are the build's (D195, D199). */
  flags: string[];
}

/** The most meta text, markers, flags and attribute length read; the rest is ignored. */
export const FENCE_LIMITS = {
  meta: 4000,
  markers: 100,
  flags: 32,
  attributes: 32,
  value: 1000,
  regex: 200,
  lineNumber: 1_000_000,
} as const;

const WORD = /^[A-Za-z][\w-]{0,63}$/;
const FLAGS = /^[gimsuy]*$/;

/** Splits an info string into its language (up to the first white space) and its meta. */
export function fenceInfo(info: string): { lang: string; meta: string } {
  const text = info.trim();
  const end = text.search(/\s/);
  return end < 0
    ? { lang: text, meta: "" }
    : { lang: text.slice(0, end), meta: text.slice(end).trim() };
}

/** The index after the closing `quote` of a string opened at `from`, with `\` escapes; -1 if it never closes. */
function endOfQuoted(text: string, from: number): number {
  const quote = text[from];
  for (let i = from + 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === quote) return i + 1;
  }
  return -1;
}

/** A quoted string's text: `\"`, `\'` and `\\` unescaped (a backslash before anything else stays). */
function unquote(raw: string): string {
  const inner = raw.slice(1, -1);
  return inner.replace(/\\(["'\\])/g, "$1");
}

interface Group {
  end: number;
  markers: Marker[];
  /** Whether a part of it is no range: a line 0. */
  refused?: boolean;
}

/** The line ranges of a `{…}` group opened at `from`: `3`, `5-7`, `"label":6-10`, separated by commas. */
function readGroup(text: string, from: number, type: "ins" | "del" | undefined): Group | undefined {
  const markers: Marker[] = [];
  let refused = false;
  let i = from + 1;
  const space = () => {
    while (i < text.length && /\s/.test(text[i] as string)) i++;
  };
  for (;;) {
    space();
    let label: string | undefined;
    if (text[i] === '"' || text[i] === "'") {
      const end = endOfQuoted(text, i);
      if (end < 0) return undefined;
      label = unquote(text.slice(i, end));
      i = end;
      space();
      if (text[i] !== ":") return undefined;
      i++;
      space();
    }
    const range = /^(\d{1,7})(?:\s*-\s*(\d{1,7}))?/.exec(text.slice(i, i + 20));
    if (!range) return undefined;
    i += range[0].length;
    const a = Number(range[1]);
    const b = range[2] === undefined ? a : Number(range[2]);
    if (a >= 1 && b >= 1 && a <= FENCE_LIMITS.lineNumber && b <= FENCE_LIMITS.lineNumber) {
      const lines: [number, number] = a <= b ? [a, b] : [b, a];
      markers.push({
        lines,
        ...(type ? { type } : {}),
        ...(label === undefined || label === "" ? {} : { label: label.slice(0, 100) }),
      });
    } else refused = true;
    space();
    if (text[i] === ",") {
      i++;
      continue;
    }
    if (text[i] === "}") return { end: i + 1, markers, refused };
    return undefined;
  }
}

/** The `/pattern/flags` opened at `from`: its end and the expression, or undefined when not a usable one. */
function readRegex(
  text: string,
  from: number,
): { end: number; regex: RegExp | undefined } | undefined {
  const close = endOfQuoted(text, from);
  if (close < 0) return undefined;
  let end = close;
  while (end < text.length && /[a-z]/i.test(text[end] as string)) end++;
  const source = text.slice(from + 1, close - 1);
  const flags = text.slice(close, end);
  let regex: RegExp | undefined;
  if (source !== "" && source.length <= FENCE_LIMITS.regex && FLAGS.test(flags)) {
    try {
      regex = new RegExp(source, [...new Set(flags)].sort().join(""));
    } catch {
      regex = undefined;
    }
  }
  return { end, regex };
}

/** A `[type=]{…} | "text" | /re/` marker value opened at `from`. */
function readMarker(
  text: string,
  from: number,
  type: "ins" | "del" | undefined,
  regex: boolean,
): Group | undefined {
  const c = text[from];
  if (c === "{") return readGroup(text, from, type);
  if (c === '"' || c === "'") {
    const end = endOfQuoted(text, from);
    if (end < 0) return undefined;
    const word = unquote(text.slice(from, end)).slice(0, FENCE_LIMITS.value);
    return { end, markers: word === "" ? [] : [{ text: word, ...(type ? { type } : {}) }] };
  }
  if (c === "/") {
    const found = readRegex(text, from);
    if (!found) return undefined;
    return {
      end: found.end,
      markers: regex && found.regex ? [{ text: found.regex, ...(type ? { type } : {}) }] : [],
    };
  }
  return undefined;
}

/** The end of the run of non-space characters at `from`. */
function endOfWord(text: string, from: number): number {
  let i = from;
  while (i < text.length && !/\s/.test(text[i] as string)) i++;
  return i;
}

/**
 * Reads a fence's meta (what follows the language in the info string).
 * Words it does not understand are skipped; a marker or a value that does
 * not close is skipped to the next white space. `regex: true` keeps
 * `/regex/` markers (the page author's own; never from Markdown).
 */
export function parseFence(meta: string, options: { regex?: boolean } = {}): Fence {
  return readFence(meta, options);
}

/** `parseFence`, telling `skipped` each piece of the meta that it does not take, as written. */
export function readFence(
  meta: string,
  options: { regex?: boolean },
  skipped: (piece: string) => void = () => {},
): Fence {
  const text = meta.slice(0, FENCE_LIMITS.meta);
  const regex = options.regex === true;
  const fence: Fence = {
    playground: false,
    readonly: false,
    autorun: false,
    wrap: false,
    diff: false,
    bands: false,
    precompute: false,
    notes: false,
    attributes: {},
    markers: [],
    flags: [],
  };
  let i = 0;
  while (i < text.length) {
    if (/\s/.test(text[i] as string)) {
      i++;
      continue;
    }
    // A marker, with or without its type.
    const typed = /^(mark|ins|del)=/.exec(text.slice(i, i + 5));
    const typeWord = typed?.[1];
    const type = typeWord === "ins" || typeWord === "del" ? typeWord : undefined;
    const valueAt = i + (typed ? typed[0].length : 0);
    const marker = readMarker(text, valueAt, type, regex);
    if (marker) {
      if (marker.markers.length === 0 || marker.refused) skipped(text.slice(i, marker.end));
      for (const m of marker.markers)
        if (fence.markers.length < FENCE_LIMITS.markers) fence.markers.push(m);
      i = marker.end;
      continue;
    }
    // `name=value`, the value bare or quoted.
    const named = /^([A-Za-z][\w-]{0,63})=/.exec(text.slice(i, i + 66));
    if (named && !typed) {
      const name = named[1] as string;
      const at = i + named[0].length;
      const quote = text[at];
      let end: number;
      let value: string;
      if (quote === '"' || quote === "'") {
        end = endOfQuoted(text, at);
        if (end < 0) {
          const next = endOfWord(text, i);
          skipped(text.slice(i, next));
          i = next;
          continue;
        }
        value = unquote(text.slice(at, end));
      } else {
        end = endOfWord(text, at);
        value = text.slice(at, end);
      }
      if (Object.hasOwn(fence.attributes, name)) skipped(`${name}=${fence.attributes[name]}`);
      if (
        Object.keys(fence.attributes).length < FENCE_LIMITS.attributes ||
        Object.hasOwn(fence.attributes, name)
      )
        fence.attributes[name] = value.slice(0, FENCE_LIMITS.value);
      i = end;
      continue;
    }
    const end = endOfWord(text, i);
    const word = text.slice(i, end);
    i = end;
    if (typed || !WORD.test(word)) {
      skipped(word);
      continue;
    }
    if (word === "playground") fence.playground = true;
    else if (word === "readonly") fence.readonly = true;
    else if (word === "autorun") fence.autorun = true;
    else if (word === "wrap") fence.wrap = true;
    else if (word === "diff") fence.diff = true;
    else if (word === "bands") fence.bands = true;
    else if (word === "precompute") fence.precompute = true;
    else if (word === "notes") fence.notes = true;
    else if (word === "inputs") fence.attributes["inputs"] ??= "";
    else if ((FENCE_ROLES as readonly string[]).includes(word)) {
      if (fence.role !== undefined && fence.role !== word) skipped(word);
      fence.role ??= word as FenceRole;
    } else if (!fence.flags.includes(word) && fence.flags.length < FENCE_LIMITS.flags)
      fence.flags.push(word);
  }
  return fence;
}

const quoted = (text: string) => `"${text.replace(/[\\"]/g, "\\$&")}"`;

/** One marker as meta text. */
export function printMarker(marker: Marker): string {
  const prefix = marker.type ? `${marker.type}=` : "";
  if ("lines" in marker) {
    const [from, to] = marker.lines;
    const range = from === to ? `${from}` : `${from}-${to}`;
    return `${prefix}{${marker.label === undefined ? "" : `${quoted(marker.label)}:`}${range}}`;
  }
  return typeof marker.text === "string"
    ? `${prefix}${quoted(marker.text)}`
    : `${prefix}/${marker.text.source.replace(/\\.|\//g, (m) => (m === "/" ? "\\/" : m))}/${marker.text.flags}`;
}

/** The markers as meta text: what `parseFence({regex: true})` reads back as the same markers. */
export const printMarkers = (markers: readonly Marker[]): string =>
  markers.map(printMarker).join(" ");

/** A fence as meta text: `parseFence(printFence(f), { regex: true })` equals `f`. */
export function printFence(fence: Fence): string {
  const words: string[] = [];
  if (fence.playground) words.push("playground");
  if (fence.readonly) words.push("readonly");
  if (fence.autorun) words.push("autorun");
  if (fence.wrap) words.push("wrap");
  if (fence.diff) words.push("diff");
  if (fence.bands) words.push("bands");
  if (fence.precompute) words.push("precompute");
  if (fence.notes) words.push("notes");
  if (fence.role) words.push(fence.role);
  words.push(...fence.flags);
  for (const [name, value] of Object.entries(fence.attributes))
    words.push(`${name}=${quoted(value)}`);
  words.push(...fence.markers.map(printMarker));
  return words.join(" ");
}

/** One marked range of lines of a text: both ends included, counted from 1, inside the text. */
export interface LineMark {
  from: number;
  to: number;
  type: MarkType;
  label?: string;
}

/** One marked word: columns `[start, end)` of a line (UTF-16 code units), never empty, inside the line. */
export interface WordMark {
  line: number;
  start: number;
  end: number;
  type: MarkType;
}

export interface ResolvedMarkers {
  lines: LineMark[];
  words: WordMark[];
}

/** The most word marks resolved, and the longest text a regular expression is run over. */
export const RESOLVE_LIMITS = { words: 2000, regexText: 1_048_576 } as const;

/** The lines of a text: split at line feeds, with no empty last line after a final one. */
export function textLines(text: string): string[] {
  const lines = text.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * The markers as places in `text`: line ranges clipped to its lines
 * (dropped when wholly outside), and every occurrence of a word or match of
 * a regular expression, line by line (no word spans a line break). A
 * regular expression is not run on a text over 1 MiB. Pure and bounded.
 */
export function resolveMarkers(text: string, markers: readonly Marker[]): ResolvedMarkers {
  const lines = textLines(text);
  const out: ResolvedMarkers = { lines: [], words: [] };
  for (const marker of markers) {
    const type = marker.type ?? "mark";
    if ("lines" in marker) {
      const from = Math.max(1, marker.lines[0]);
      const to = Math.min(lines.length, marker.lines[1]);
      if (from <= to)
        out.lines.push({
          from,
          to,
          type,
          ...(marker.label === undefined ? {} : { label: marker.label }),
        });
      continue;
    }
    const word = marker.text;
    if (typeof word !== "string" && text.length > RESOLVE_LIMITS.regexText) continue;
    if (word === "") continue;
    const pattern =
      typeof word === "string"
        ? undefined
        : new RegExp(word.source, `${word.flags.replace(/[gy]/g, "")}g`);
    for (let n = 0; n < lines.length && out.words.length < RESOLVE_LIMITS.words; n++) {
      const line = lines[n] as string;
      if (typeof word === "string") {
        for (let at = line.indexOf(word); at >= 0; at = line.indexOf(word, at + word.length)) {
          if (out.words.length >= RESOLVE_LIMITS.words) break;
          out.words.push({ line: n + 1, start: at, end: at + word.length, type });
        }
      } else if (pattern) {
        pattern.lastIndex = 0;
        for (let m = pattern.exec(line); m; m = pattern.exec(line)) {
          if (out.words.length >= RESOLVE_LIMITS.words) break;
          if (m[0] === "") pattern.lastIndex++;
          else out.words.push({ line: n + 1, start: m.index, end: m.index + m[0].length, type });
        }
      }
    }
  }
  return out;
}

/**
 * What a fence may give the element as `name=value`, from Markdown or a block's `data-pg-*`: the
 * attribute table's rows a fence sets by default (D139), but the flags (bare words) and `markers`
 * (a notation of its own). Spelled out: a test holds it to the table.
 */
export type FenceAttribute =
  | "id"
  | "title"
  | "depends-on"
  | "argv"
  | "label"
  | "tabs"
  | "editor"
  | "inputs";

/**
 * Options a fence may give only where the site's build names them (`allow` of the Markdown
 * plugins, docs/fences.md): the rows whose `content.fence` is `allow`, written `name=value` but
 * `notes`, a flag. Each is a closed vocabulary, none a setting, a `base`, a `remote`, a `scope` or a
 * place to keep or send code. `start` and `live` change when the reader's browser downloads an
 * engine and runs the code, `session` joins the environment of the site's own cells of that name
 * (D98), and `notes` hides spans of the code a run evaluates and adds text after it and files
 * beside it (D96), so they stay out unless named. Spelled out: a test holds it to the table.
 */
export type AllowableFenceAttribute =
  | "toolbar"
  | "keymap"
  | "live"
  | "start"
  | "disable"
  | "session"
  | "notes";

/** The rows a fence sets at `level`, written `name=value`: not a flag, not `markers`. */
const fenceNames = (level: "default" | "allow"): readonly string[] =>
  contentNames((c) => c.fence === level).filter(
    (name) => name !== "markers" && (ATTRIBUTES as AttributeTable)[name]?.type !== "boolean",
  );

/**
 * The names of `FenceAttribute`, in the order the static view writes them. Marked pure, as is the
 * next list: a page that only reads marks loads no attribute table.
 */
export const FENCE_ATTRIBUTES = /* @__PURE__ */ fenceNames("default") as readonly FenceAttribute[];

/** The names of `AllowableFenceAttribute`, in table order: its flags too. */
export const ALLOWABLE_FENCE_ATTRIBUTES = /* @__PURE__ */ contentNames(
  (c) => c.fence === "allow",
) as readonly AllowableFenceAttribute[];

/** The words a row of the table takes (`values`). */
const valuesOf = (name: string): readonly string[] =>
  (ATTRIBUTES as AttributeTable)[name]?.values ?? [];

const NAME = /^[A-Za-z][\w-]{0,63}$/;
/** A session's name as the `session` option takes it (D98): the colon is the model's. */
const SESSION = /^[A-Za-z0-9][\w.-]{0,63}$/;

/**
 * The names of a `toolbar` that content gives, or undefined when it is refused: the built-in ones and
 * a site's own controls (`acme.submit`), at most 16. An unknown name draws nothing.
 */
export function cleanToolbar(value: string): string | undefined {
  const names = value.trim().split(/\s+/);
  return names.length <= 16 && names.every((n) => /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/.test(n))
    ? names.join(" ")
    : undefined;
}

/**
 * The value an allowlisted attribute may take from Markdown, or undefined
 * when it is refused: `id` and `depends-on` are names (`depends-on` a list
 * of them), `tabs` a list of names, `editor`, `keymap` and `start` one of their row's `values`,
 * `inputs` empty or a list of its row's `values`, `disable` a list of its row's `values`,
 * `session` a session's name, the rest text without control characters. Never `remote`, `base`, `scope`,
 * `storage`, `storage-key`, `share`, `load`, or anything not in the list.
 */
export function cleanFenceAttribute(name: string, raw: string): string | undefined {
  const value = raw.slice(0, FENCE_LIMITS.value);
  switch (name) {
    case "id":
      return NAME.test(value) ? value : undefined;
    case "depends-on": {
      const ids = value.trim().split(/\s+/);
      return ids.every((id) => NAME.test(id)) ? ids.join(" ") : undefined;
    }
    case "tabs": {
      const ids = value.trim().split(/\s+/);
      return ids.every((id) => /^[\w-]{1,64}$/.test(id)) ? ids.join(" ") : undefined;
    }
    case "editor":
    case "keymap":
    case "start":
      return valuesOf(name).includes(value) ? value : undefined;
    case "inputs": {
      // Empty: every field the output declares; else a list of the kinds, those it knows.
      if (value.trim() === "") return "";
      const kinds = value.split(/[\s,]+/).filter((k) => valuesOf(name).includes(k));
      return kinds.length > 0 ? [...new Set(kinds)].join(" ") : undefined;
    }
    case "toolbar":
      return cleanToolbar(value);
    case "live": {
      const ids = value.trim().split(/\s+/);
      return value.trim() !== "" &&
        ids.length <= 16 &&
        ids.every((id) => /^[a-z][a-z0-9-]{0,63}$/.test(id))
        ? ids.join(" ")
        : undefined;
    }
    case "disable": {
      const names = value.trim().split(/\s+/);
      return value.trim() !== "" && names.every((n) => valuesOf(name).includes(n))
        ? names.join(" ")
        : undefined;
    }
    case "session":
      return SESSION.test(value) ? value : undefined;
    case "argv":
    case "title":
    case "label":
      // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes.
      return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim() || undefined;
    default:
      return undefined;
  }
}

/**
 * The allowlisted attributes of a fence, cleaned; the names of the list only, in its order, and
 * the `allow`ed ones of `ALLOWABLE_FENCE_ATTRIBUTES` after them.
 */
export function fenceAttributes(
  fence: Fence,
  allow: readonly AllowableFenceAttribute[] = [],
): Partial<Record<FenceAttribute | AllowableFenceAttribute, string>> {
  const out: Partial<Record<FenceAttribute | AllowableFenceAttribute, string>> = {};
  for (const name of [...FENCE_ATTRIBUTES, ...allow]) {
    const raw = fence.attributes[name];
    const value = raw === undefined ? undefined : cleanFenceAttribute(name, raw);
    if (value !== undefined) out[name] = value;
  }
  return out;
}
