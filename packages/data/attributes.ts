// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The elements' attributes as data (docs/plan.md D139): one row per attribute. Pure data: no DOM.
 * The fences (`data/fence.ts`), `upgrade()`, the static renderer and the Astro component's props
 * read their names from `content`; `editor`, `inputs`, `keymap`, `start` and `disable` their words
 * from `values`. The elements' shells read it (`element/shell.ts`, `element/specs.ts`): each
 * observes its table's names, reflects its properties, and hands a change, read by the row's type,
 * to its implementation's function for the row; `<paidia-playground>`'s model is made from what
 * its rows give (`element/playground.ts`).
 *
 * A row says how the attribute is read (`type`, `values`, `flag`), what a change of it is to do
 * (`live`), the property and the option it is (`property`, `option`), which notation of page
 * content may set it (`content`), what content may write in it (`values`, `takes`, `most`), and whether the
 * site may say it for every playground (`site`). A row with no `content` is the site's alone.
 */

import { own } from "../protocol/freeze.ts";
import { PRELOADS } from "./preload.ts";

/**
 * Which notation of page content may set an attribute, one fact each. Absent: that notation
 * never sets it. What a value may be is the row's too, and the same for every notation
 * (`contentValue` of `data/fence.ts`).
 */
export interface ContentNotations {
  /**
   * A Markdown fence, and a block's `data-pg-*` that the rehype plugin reads: `default` always,
   * `allow` only where the site's build names it in the Markdown plugins' `allow`.
   */
  readonly fence?: "default" | "allow";
  /** `upgrade()`'s `data-pg-*` of a `<pre>` or its `<code>`. */
  readonly upgrade?: true;
  /** The static renderer's `input` (`@paidia/core/static`), and so the Astro component's props. */
  readonly static?: true;
}

/**
 * Whether a site may say an attribute for every playground: `all`, in `configure({ defaults })` and in the
 * Markdown plugins' `defaults`; `page`, in `configure()` alone, since a page's own script says what a link
 * may carry and where a reader's edits are kept. The others have no default: `one` belongs to one
 * playground (its name, its text, the marks and the parts of its code), and `setting` names a place or an
 * engine, or has a setting of its own (`precompute` of the build, `setDefaultStyles()`).
 */
export type SiteDefault = "all" | "page" | "one" | "setting";

export interface AttributeRow {
  /** How the value is read: `readAttribute`. `words` are separated by white space. */
  readonly type: "string" | "boolean" | "number" | "words" | "duration-ms";
  /**
   * What a change does once the element runs: `update` changes the model in place (`update()`),
   * `view` changes what the element draws or does and keeps the model, `remake` makes a new model
   * with the code as it is.
   */
  readonly live: "update" | "view" | "remake";
  /** The element's property; default: the name in camel case. */
  readonly property?: string;
  /** The model's or the view's option; default: the property. */
  readonly option?: string;
  /** The words it takes; any other is left out, with a warning (`readAttribute`). */
  readonly values?: readonly string[];
  /**
   * A flag too: the attribute with no word says what all of `values` say together (`inputs`: every
   * field). Its property reads `true` then and `false` without the attribute, and takes `false` or
   * an empty text for none, as HTML's `hidden` does.
   */
  readonly flag?: true;
  /** Whether the site may say it for every playground (`data/defaults.ts`, D228). */
  readonly site?: SiteDefault;
  /** What the attribute alone says, and what `false` says, of a row with one word: JSX writes both. */
  readonly bare?: { readonly on: string; readonly off: string };
  /** Which notation of page content may set it; absent: none, only the site. */
  readonly content?: ContentNotations;
  /**
   * What content may write where the row has no `values`: the pattern of the whole text or of each
   * word (`type: "words"`), `text` for any text without its control characters, `marks` for lines and
   * words to mark, with no regular expression. A row with none of the three, and no flag, takes
   * nothing from content, whatever its `content` says.
   */
  readonly takes?: RegExp | "text" | "marks";
  /** What content may write, where that is less than `takes`, which the site's defaults keep. */
  readonly contentTakes?: RegExp;
  /** The words content may write, where they are fewer than `values`, which the site's defaults keep. */
  readonly contentValues?: readonly string[];
  /** The most words content may write. */
  readonly most?: number;
}

/** A row as far as content is concerned. */
export type ContentRow = Pick<
  AttributeRow,
  "type" | "values" | "flag" | "content" | "takes" | "contentTakes" | "contentValues" | "most"
>;

/**
 * A table whose rows hold their own keys alone, as the table does: what another script of the page
 * put on `Object.prototype` is no fact of a row, and names no row.
 */
const table = <T extends Readonly<Record<string, object>>>(rows: T): T =>
  own(
    Object.fromEntries(Object.entries(rows).map(([name, row]) => [name, Object.freeze(own(row))])),
  ) as T;

/** Every notation of content: what a fence, a block's `data-pg-*` or the static renderer gives. */
const EVERYWHERE = /* @__PURE__ */ own({ fence: "default", upgrade: true, static: true } as const);
/** A flag of a fence and of the static renderer, never of an upgraded `<pre>`. */
const FENCE_FLAG = /* @__PURE__ */ own({ fence: "default", static: true } as const);
/** What a fence may set only where the site's build allows it. */
const ALLOW = /* @__PURE__ */ own({ fence: "allow" } as const);

/** An `id`, and a word that names one: letters, digits, `-` and `_`, at most 64, starting with a letter. */
const NAME = /^[A-Za-z][\w-]{0,63}$/;
/** An output's `id`, and a word that names one. */
const OUTPUT = /^[a-z][a-z0-9-]{0,63}$/;
/** A tab: an output's or a group's `id`, or that of an output's part, `run.figures`. */
const TAB = /^[\w-]{1,64}(?:\.[a-z][a-z0-9-]{0,63})?$/;
/** A tab that content names: an output's part is the site's to name (D174). */
const CONTENT_TAB = /^[\w-]{1,64}$/;
/** A word of `toolbar`: a control, built-in or a site's own (`acme.submit`), or `-name`, which leaves it out. */
const CONTROL = /^-?[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$/;
/** A word of `toolbar` that content writes: a control's name. To leave one out is the site's (D228). */
const CONTENT_CONTROL = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$/;

/**
 * A session's name (docs/plan.md D98, D145): letters, digits, `.`, `_` and `-`, at most 64,
 * starting with a letter or digit. The model refuses another; the element drops it.
 */
export const SESSION_NAME: RegExp = /^[A-Za-z0-9][\w.-]{0,63}$/;

/**
 * The parts of a program that can stand fixed beside the reader's code (D197): the words of
 * `shown`, the text before the code that the page gives and the text after it.
 */
export const SHOWN_PARTS = ["prelude", "after"] as const;
export type ShownPart = (typeof SHOWN_PARTS)[number];

/**
 * The words of `disable` that content may write: the language server's requests and the toolbar's
 * buttons that ask for them. The words of the editor's own parts are the site's to say (D228).
 */
export const SERVER_AIDS = [
  "semantic-tokens",
  "signature-help",
  "inlay-hints",
  "completion",
  "hover",
  "definition",
  "format",
  "rename",
  "references",
  "highlight",
  "folding",
  "code-actions",
] as const;
/**
 * What `disable` may name: the language server's requests, the editor's own parts, and
 * `syntax-highlighting`, the code's colours on every rung. The one list: the model's `EditorAid`
 * and the element's property read it.
 */
export const EDITOR_AIDS = [
  ...SERVER_AIDS,
  "search",
  "closing-brackets",
  "active-line",
  "line-numbers",
  "problems",
  "syntax-highlighting",
] as const;
/** A word `disable` takes: something that the editor offers the reader. */
export type EditorAid = (typeof EDITOR_AIDS)[number];
/** The rungs `editor` names, from the code as text to the language server's help (D110). */
export const EDITORS = ["none", "plain", "basic", "full"] as const;
const LOAD = ["visible", "idle", "click", "eager"] as const;
/** When an element loads its code (D110). */
export type LoadWhen = (typeof LOAD)[number];
const CHROME = ["full", "none"] as const;

/**
 * The names of `<paidia-playground>`'s attributes, spelled out: the public type names no row
 * of the table (D150). `ATTRIBUTES` must have exactly these.
 */
export type PlaygroundAttribute =
  | "depends-on"
  | "argv"
  | "label"
  | "tabs"
  | "editor"
  | "inputs"
  | "readonly"
  | "autorun"
  | "wrap"
  | "diff"
  | "bands"
  | "shown"
  | "precompute"
  | "markers"
  | "toolbar"
  | "keymap"
  | "live"
  | "start"
  | "disable"
  | "session"
  | "notes"
  | "name"
  | "language"
  | "base"
  | "scope"
  | "remote"
  | "variant"
  | "preload"
  | "chrome"
  | "share"
  | "storage"
  | "storage-key"
  | "run-timeout"
  | "follow-delay"
  | "unstyled"
  | "load";

/**
 * `<paidia-playground>`'s attributes. In order: what content may set (the order the static view
 * writes them in), what a site's build may let a fence set, then the site's own.
 */
export const ATTRIBUTES = /* @__PURE__ */ table({
  "depends-on": { type: "words", live: "update", content: EVERYWHERE, takes: NAME, site: "one" },
  argv: { type: "string", live: "update", content: EVERYWHERE, takes: "text", site: "one" },
  label: { type: "string", live: "update", content: EVERYWHERE, takes: "text", site: "one" },
  tabs: {
    type: "words",
    live: "view",
    content: EVERYWHERE,
    takes: TAB,
    contentTakes: CONTENT_TAB,
    site: "all",
  },
  editor: {
    type: "string",
    live: "update",
    values: EDITORS,
    content: EVERYWHERE,
    site: "all",
  },
  inputs: {
    type: "words",
    live: "update",
    values: ["stdin", "argv", "options"],
    flag: true,
    content: EVERYWHERE,
    site: "all",
  },
  readonly: {
    type: "boolean",
    live: "update",
    property: "readOnly",
    content: EVERYWHERE,
    site: "all",
  },
  autorun: { type: "boolean", live: "remake", content: EVERYWHERE, site: "all" },
  // The layout of the block's own code (D170): it fetches nothing and runs nothing.
  wrap: { type: "boolean", live: "update", content: EVERYWHERE, site: "all" },
  diff: { type: "boolean", live: "remake", content: FENCE_FLAG, site: "one" },
  bands: { type: "boolean", live: "update", content: FENCE_FLAG, site: "one" },
  // Which hidden parts stand unfolded and read-only beside the code (D197). A site's attribute: the
  // page's content says it with the flag `data-shown` on the part's template, which only shows
  // text.
  shown: { type: "words", live: "update", values: SHOWN_PARTS, site: "one" },
  precompute: { type: "boolean", live: "view", content: FENCE_FLAG, site: "setting" },
  markers: { type: "string", live: "update", content: EVERYWHERE, takes: "marks", site: "one" },
  toolbar: {
    type: "words",
    live: "view",
    content: ALLOW,
    takes: CONTROL,
    contentTakes: CONTENT_CONTROL,
    most: 16,
    site: "all",
  },
  keymap: {
    type: "string",
    live: "update",
    values: ["default", "vim"],
    content: ALLOW,
    site: "all",
  },
  live: { type: "words", live: "update", content: ALLOW, takes: OUTPUT, most: 16, site: "all" },
  start: {
    type: "string",
    live: "update",
    values: ["run", "edit", "focus"],
    content: ALLOW,
    site: "all",
  },
  disable: {
    type: "words",
    live: "update",
    values: EDITOR_AIDS,
    contentValues: SERVER_AIDS,
    content: ALLOW,
    site: "all",
  },
  // A block that names the site's session joins its environment: only where the build allows it,
  // never from an upgraded `<pre>` (the author, 2026-12-16, D98).
  session: { type: "string", live: "update", content: ALLOW, takes: SESSION_NAME, site: "one" },
  // A block's notes may hide spans of what runs, add files beside it and text after it (D96): as
  // `session`, only where the build allows it, never from an upgraded `<pre>` or the static
  // renderer's input.
  notes: { type: "boolean", live: "update", content: ALLOW, site: "one" },
  name: { type: "string", live: "view", site: "one" },
  language: { type: "string", live: "remake", site: "one" },
  base: { type: "string", live: "remake", site: "setting" },
  scope: { type: "string", live: "remake", site: "setting" },
  remote: { type: "string", live: "remake", site: "setting" },
  // Which of the language's variants may run (`data/variant.ts`, D160): the site's choice alone.
  variant: { type: "string", live: "remake", site: "setting" },
  // What is made ready ahead of the reader (`data/preload.ts`, D175): it spends every visitor's
  // data and memory, so the site's choice alone. No `content`, whatever a build allows a fence.
  preload: {
    type: "string",
    live: "update",
    values: PRELOADS,
    bare: { on: "files", off: "none" },
    site: "all",
  },
  chrome: { type: "string", live: "view", values: CHROME, site: "all" },
  share: { type: "boolean", live: "update", site: "page" },
  storage: {
    type: "string",
    live: "update",
    values: ["none", "local", "session", "indexeddb"],
    site: "page",
  },
  "storage-key": { type: "string", live: "update", site: "one" },
  "run-timeout": { type: "duration-ms", live: "update", property: "runTimeoutMs", site: "all" },
  "follow-delay": { type: "number", live: "update", property: "followDelayMs", site: "all" },
  unstyled: { type: "boolean", live: "view", site: "setting" },
  load: { type: "string", live: "view", values: LOAD, site: "all" },
} as const satisfies Readonly<
  Record<PlaygroundAttribute, AttributeRow & { readonly site: SiteDefault }>
>);

/**
 * HTML's own attributes that content may also set on `<paidia-playground>`: not observed (a
 * change of `id` or `title` is read where it is used), so not rows; written first.
 */
export const GLOBAL_CONTENT = /* @__PURE__ */ table({
  id: { type: "string", content: EVERYWHERE, takes: NAME },
  title: { type: "string", content: EVERYWHERE, takes: "text" },
} as const satisfies Readonly<Record<string, ContentRow>>);

const FOR = { type: "string", live: "view", property: "htmlFor" } as const;

/** `<paidia-output>`'s attributes. */
export const OUTPUT_ATTRIBUTES = /* @__PURE__ */ table({
  for: FOR,
  output: { type: "string", live: "view" },
  compare: { type: "string", live: "view" },
  layout: { type: "string", live: "view", values: ["unified", "split"] },
  controls: { type: "boolean", live: "view" },
  chrome: { type: "string", live: "view", values: CHROME },
  // Of `items` the page gives, which name no package: whose renderers draw them, and from where.
  language: { type: "string", live: "view" },
  base: { type: "string", live: "view" },
  unstyled: { type: "boolean", live: "view" },
  load: { type: "string", live: "view", values: LOAD },
} as const satisfies Readonly<Record<string, AttributeRow>>);

/** `<paidia-control>`'s attributes. */
export const CONTROL_ATTRIBUTES = /* @__PURE__ */ table({
  for: FOR,
  name: { type: "string", live: "view" },
  output: { type: "string", live: "view" },
  unstyled: { type: "boolean", live: "view" },
  load: { type: "string", live: "view", values: LOAD },
} as const satisfies Readonly<Record<string, AttributeRow>>);

/** `<paidia-tabs>`'s attributes (D196). */
export const TABS_ATTRIBUTES = /* @__PURE__ */ table({
  label: { type: "string", live: "view" },
  sync: { type: "string", live: "view" },
  unstyled: { type: "boolean", live: "view" },
} as const satisfies Readonly<Record<string, AttributeRow>>);

/** An element's table: its attributes by name. */
export type AttributeTable = Readonly<Record<string, AttributeRow>>;

/** `storage-key` as `storageKey`. */
export type CamelCase<S extends string> = S extends `${infer A}-${infer B}`
  ? `${A}${Capitalize<CamelCase<B>>}`
  : S;

/** A row's property: its `property`, else its name in camel case. */
export type PropertyOf<T extends AttributeTable, K extends keyof T & string> = T[K] extends {
  readonly property: infer P extends string;
}
  ? P
  : CamelCase<K>;

/** A row's option: its `option`, else its property. */
export type OptionOf<T extends AttributeTable, K extends keyof T & string> = T[K] extends {
  readonly option: infer O extends string;
}
  ? O
  : PropertyOf<T, K>;

/** The property an attribute is: its `property`, else its name in camel case. */
export function propertyOf(name: string, row: AttributeRow): string {
  return row.property ?? name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** The option an attribute gives: its `option`, else its property. */
export function optionOf(name: string, row: AttributeRow): string {
  return row.option ?? propertyOf(name, row);
}

/** The words a row takes: its `values`, else any. */
type WordOf<R extends AttributeRow> = R extends { readonly values: readonly (infer W)[] }
  ? W
  : string;

/** An attribute's value as its row reads it: absent is `undefined`, but a boolean is `false`. */
export type AttributeValue<R extends AttributeRow> = R["type"] extends "boolean"
  ? boolean
  : R["type"] extends "words"
    ? readonly WordOf<R>[] | undefined
    : R["type"] extends "number" | "duration-ms"
      ? number | undefined
      : WordOf<R> | undefined;

/** What `readAttribute` makes of a text. */
export interface Reading {
  /** The value; undefined where the text says none, which then counts as absent. */
  readonly value?: boolean | number | string | readonly string[] | undefined;
  /** The text says that there is none, which is not the same as absent (`inputs="false"`). */
  readonly off?: true | undefined;
  /** What of the text the row does not take, and what it takes: in English, for the page's developer. */
  readonly wrong?: string | undefined;
}

const quoted = (words: readonly string[]): string =>
  words.map((word) => JSON.stringify(word.slice(0, 100))).join(", ");

/**
 * A text read against its row, the one way an attribute is read (D228). A boolean is on unless it is
 * `false`; words are separated by white space (`wordsOf`); a `number` is 0 or more, a `duration-ms`
 * above 0. What the row does not take is `wrong`, and is left out: a text of nothing else counts as
 * absent, as an empty one does. Each key is the reading's own: one it lacks is `undefined`, whatever
 * another script put on `Object.prototype`.
 */
export const readAttribute = (row: ReadRow, raw: string): Reading =>
  own({ value: undefined, off: undefined, wrong: undefined, ...read(row, raw) });

/** A row as far as reading a text is concerned. */
type ReadRow = Pick<AttributeRow, "type" | "values" | "flag" | "bare">;

function read(row: ReadRow, raw: string): Reading {
  const { type, values, flag, bare } = row;
  if (type === "boolean") return { value: raw !== "false" };
  const text = raw.trim();
  if (type === "number" || type === "duration-ms") {
    const n = Number(text);
    if (text === "") return {};
    if (Number.isFinite(n) && (type === "number" ? n >= 0 : n > 0)) return { value: n };
    return {
      wrong: `takes a number${type === "number" ? ", 0 or more" : " of milliseconds above 0"}`,
    };
  }
  // `true` and `false` are what JSX makes of `<Playground preload />` and `inputs={false}`.
  if (flag && text === "false") return { off: true };
  if (flag && (text === "" || text === "true")) return { value: [] };
  if (bare && text === "false") return { value: bare.off };
  if (bare && (text === "" || text === "true")) return { value: bare.on };
  if (!values) {
    if (type === "string") return { value: raw };
    return text === "" ? {} : { value: text.split(/\s+/) };
  }
  if (text === "") return {};
  const words = type === "words" ? wordsOf(row, text) : [text];
  const known = words.filter((word) => values.includes(word));
  const wrong = words.filter((word) => !values.includes(word));
  return {
    ...(known.length > 0 ? { value: type === "words" ? known : known[0] } : {}),
    ...(wrong.length > 0
      ? { wrong: `takes ${quoted(values)}, not ${quoted([...new Set(wrong)])}` }
      : {}),
  };
}

/**
 * The words of a list: separated by white space; those of a flag (`inputs=stdin,argv`, which a
 * fence writes without quotes) by commas too.
 */
export const wordsOf = (row: Pick<AttributeRow, "flag">, text: string): string[] =>
  text.split(row.flag ? /[\s,]+/ : /\s+/).filter(Boolean);

/**
 * The names content may set where `holds` says of a row's `content`, in the order they are
 * written: HTML's own (`id`, `title`) first, then `<paidia-playground>`'s rows in table order.
 */
export function contentNames(holds: (content: ContentNotations) => boolean): string[] {
  const rows: [string, ContentRow][] = [
    ...Object.entries(GLOBAL_CONTENT),
    ...Object.entries(ATTRIBUTES as AttributeTable),
  ];
  return rows.flatMap(([name, { content }]) => (content && holds(content) ? [name] : []));
}

/** The row of a name that content may write: HTML's own, else the table's. */
export function contentRow(name: string): ContentRow | undefined {
  const own = (table: Readonly<Record<string, ContentRow>>) =>
    Object.hasOwn(table, name) ? table[name] : undefined;
  return own(GLOBAL_CONTENT) ?? own(ATTRIBUTES);
}
