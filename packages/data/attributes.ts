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
 * (`live`), the property and the option it is (`property`, `option`), and which notation of page
 * content may set it (`content`). A row with no `content` is the site's alone.
 */

import { PRELOADS } from "./preload.ts";

/**
 * Which notation of page content may set an attribute, one fact each. Absent: that notation
 * never sets it. Each notation keeps its own checks of the value (`data/fence.ts`,
 * `element/upgrade.ts`): a row gives the name and the type, a check may be narrower.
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

export interface AttributeRow {
  /** How the value is read: `parseAttribute`. `words` are separated by white space. */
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
  /** The words it takes; any other is the default, or dropped. */
  readonly values?: readonly string[];
  /**
   * A flag too: the attribute with no word says what all of `values` say together (`inputs`: every
   * field). Its property reads `true` then and `false` without the attribute, and takes `false` or
   * an empty text for none, as HTML's `hidden` does.
   */
  readonly flag?: true;
  /** Which notation of page content may set it; absent: none, only the site. */
  readonly content?: ContentNotations;
}

/** Every notation of content: what a fence, a block's `data-pg-*` or the static renderer gives. */
const EVERYWHERE = { fence: "default", upgrade: true, static: true } as const;
/** A flag of a fence and of the static renderer, never of an upgraded `<pre>`. */
const FENCE_FLAG = { fence: "default", static: true } as const;
/** What a fence may set only where the site's build allows it. */
const ALLOW = { fence: "allow" } as const;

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
 * What `disable` may name: the editor's features, the language server's requests and the
 * toolbar's buttons that ask for them. The one list: the model's `EditorAid` and the
 * element's property read it.
 */
export const EDITOR_AIDS = [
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
/** A word `disable` takes: something that the editor offers the reader. */
export type EditorAid = (typeof EDITOR_AIDS)[number];
/** The rungs `editor` names, from the code as text to the language server's help (D110). */
export const EDITORS = ["none", "plain", "basic", "full"] as const;
const LOAD = ["visible", "idle", "click", "eager"] as const;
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
export const ATTRIBUTES = {
  "depends-on": { type: "words", live: "update", content: EVERYWHERE },
  argv: { type: "string", live: "update", content: EVERYWHERE },
  label: { type: "string", live: "update", content: EVERYWHERE },
  tabs: { type: "words", live: "view", content: EVERYWHERE },
  editor: {
    type: "string",
    live: "update",
    values: EDITORS,
    content: EVERYWHERE,
  },
  inputs: {
    type: "words",
    live: "update",
    values: ["stdin", "argv", "options"],
    flag: true,
    content: EVERYWHERE,
  },
  readonly: { type: "boolean", live: "update", property: "readOnly", content: EVERYWHERE },
  autorun: { type: "boolean", live: "remake", content: EVERYWHERE },
  // The layout of the block's own code (D170): it fetches nothing and runs nothing.
  wrap: { type: "boolean", live: "update", content: EVERYWHERE },
  diff: { type: "boolean", live: "remake", content: FENCE_FLAG },
  bands: { type: "boolean", live: "update", content: FENCE_FLAG },
  // Which hidden parts stand unfolded and read-only beside the code (D197). A site's attribute: the
  // page's content says it with the flag `data-shown` on the part's template, which only shows
  // text.
  shown: { type: "words", live: "update", values: SHOWN_PARTS },
  precompute: { type: "boolean", live: "view", content: FENCE_FLAG },
  markers: { type: "string", live: "update", content: EVERYWHERE },
  toolbar: { type: "words", live: "view", content: ALLOW },
  keymap: { type: "string", live: "update", values: ["default", "vim"], content: ALLOW },
  live: { type: "words", live: "update", content: ALLOW },
  start: { type: "string", live: "update", values: ["run", "edit", "focus"], content: ALLOW },
  disable: { type: "words", live: "update", values: EDITOR_AIDS, content: ALLOW },
  // A block that names the site's session joins its environment: only where the build allows it,
  // never from an upgraded `<pre>` (the author, 2026-12-16, D98).
  session: { type: "string", live: "update", content: ALLOW },
  // A block's notes may hide spans of what runs, add files beside it and text after it (D96): as
  // `session`, only where the build allows it, never from an upgraded `<pre>` or the static
  // renderer's input.
  notes: { type: "boolean", live: "update", content: ALLOW },
  name: { type: "string", live: "view" },
  language: { type: "string", live: "remake" },
  base: { type: "string", live: "remake" },
  scope: { type: "string", live: "remake" },
  remote: { type: "string", live: "remake" },
  // Which of the language's variants may run (`data/variant.ts`, D160): the site's choice alone.
  variant: { type: "string", live: "remake" },
  // What is made ready ahead of the reader (`data/preload.ts`, D175): it spends every visitor's
  // data and memory, so the site's choice alone. No `content`, whatever a build allows a fence.
  preload: { type: "string", live: "update", values: PRELOADS },
  chrome: { type: "string", live: "view", values: CHROME },
  share: { type: "boolean", live: "update" },
  storage: {
    type: "string",
    live: "update",
    values: ["none", "local", "session", "indexeddb"],
  },
  "storage-key": { type: "string", live: "update" },
  "run-timeout": { type: "duration-ms", live: "update", property: "runTimeoutMs" },
  "follow-delay": { type: "number", live: "update", property: "followDelayMs" },
  unstyled: { type: "boolean", live: "view" },
  load: { type: "string", live: "view", values: LOAD },
} as const satisfies Readonly<Record<PlaygroundAttribute, AttributeRow>>;

/**
 * HTML's own attributes that content may also set on `<paidia-playground>`: not observed (a
 * change of `id` or `title` is read where it is used), so not rows; written first.
 */
export const GLOBAL_CONTENT = {
  id: EVERYWHERE,
  title: EVERYWHERE,
} as const satisfies Readonly<Record<string, ContentNotations>>;

const FOR = { type: "string", live: "view", property: "htmlFor" } as const;

/** `<paidia-output>`'s attributes. */
export const OUTPUT_ATTRIBUTES = {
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
} as const satisfies Readonly<Record<string, AttributeRow>>;

/** `<paidia-control>`'s attributes. */
export const CONTROL_ATTRIBUTES = {
  for: FOR,
  name: { type: "string", live: "view" },
  output: { type: "string", live: "view" },
  unstyled: { type: "boolean", live: "view" },
  load: { type: "string", live: "view", values: LOAD },
} as const satisfies Readonly<Record<string, AttributeRow>>;

/** `<paidia-tabs>`'s attributes (D196). */
export const TABS_ATTRIBUTES = {
  label: { type: "string", live: "view" },
  sync: { type: "string", live: "view" },
  unstyled: { type: "boolean", live: "view" },
} as const satisfies Readonly<Record<string, AttributeRow>>;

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

/** An attribute's value read by its type: absent is `undefined`, but a boolean is `false`. */
export type AttributeValue<T extends AttributeRow["type"]> = T extends "boolean"
  ? boolean
  : T extends "words"
    ? readonly string[] | undefined
    : T extends "number" | "duration-ms"
      ? number | undefined
      : string | undefined;

/**
 * An attribute's value by its type: a boolean is whether it is there; `words` are split at white
 * space; a `number` is finite, a `duration-ms` also above zero, else `undefined`.
 */
export function parseAttribute<T extends AttributeRow["type"]>(
  type: T,
  raw: string | null,
): AttributeValue<T> {
  return read(type, raw) as AttributeValue<T>;
}

function read(type: AttributeRow["type"], raw: string | null): AttributeValue<typeof type> {
  if (type === "boolean") return raw !== null;
  if (raw === null) return undefined;
  if (type === "words") return raw.split(/\s+/).filter(Boolean);
  if (type === "string") return raw;
  // An empty or blank value is absent, not `Number("")`'s 0.
  if (raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && (type === "number" || n > 0) ? n : undefined;
}

/**
 * The names content may set where `holds` says of a row's `content`, in the order they are
 * written: HTML's own (`id`, `title`) first, then `<paidia-playground>`'s rows in table order.
 */
export function contentNames(holds: (content: ContentNotations) => boolean): string[] {
  const rows: [string, ContentNotations | undefined][] = [
    ...Object.entries(GLOBAL_CONTENT),
    ...Object.entries(ATTRIBUTES as AttributeTable).map(
      ([name, row]): [string, ContentNotations | undefined] => [name, row.content],
    ),
  ];
  return rows.flatMap(([name, content]) => (content && holds(content) ? [name] : []));
}
