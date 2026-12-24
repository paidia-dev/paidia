// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a site says for every playground (docs/plan.md D228): the keys and the values of
 * `configure({ defaults })` and of the Markdown plugins' `defaults`, both read from `ATTRIBUTES` (`site`). A
 * key is the element's property, a value is what the attribute says: `true` or `false` for a flag, a
 * number, else the attribute's text. A playground's own attribute wins over the site's, and the site's
 * over the built-in value.
 */
import {
  ATTRIBUTES,
  type AttributeRow,
  type AttributeTable,
  propertyOf,
  readAttribute,
  type SiteDefault,
  wordsOf,
} from "./attributes.ts";
import type { Preload } from "./preload.ts";

/**
 * What the Markdown plugins' `defaults` take: what each playground they write is given, where its fence does
 * not say. Each member is the attribute of its name (`docs/elements.md`), spelled out as the public type names
 * no row of the table (D150); a test holds the two to be one.
 */
export interface FenceDefaults {
  /** The outputs that get a tab: `"all"`, `"none"` or their names. */
  tabs?: string | undefined;
  /** How much editor; `"full"` where unset. */
  editor?: "none" | "plain" | "basic" | "full" | undefined;
  /** The input fields: all of them, or some of `stdin`, `argv` and `options`. */
  inputs?: boolean | string | undefined;
  readOnly?: boolean | undefined;
  /** Run when it comes near (D123): the page's own text only, refused by `sandbox.autorun: "off"`. */
  autorun?: boolean | undefined;
  /** Break long lines. */
  wrap?: boolean | undefined;
  /** The toolbar's controls: `"default copy"`, `"default -reset"`, `"none"`, or a list of names. */
  toolbar?: string | undefined;
  keymap?: "default" | "vim" | undefined;
  /** The outputs that run again as the reader types. */
  live?: string | undefined;
  /** What starts the language: Run, the first edit, or the focus. */
  start?: "run" | "edit" | "focus" | undefined;
  /** The parts of the editor to leave out. */
  disable?: string | undefined;
  /**
   * Make the language ready behind the page (D175): `"files"` downloads it, `"engine"` also starts one,
   * waiting (refused by `sandbox.autorun: "off"`). `"none"` where unset: every visitor pays for it, also one
   * who never runs anything.
   */
  preload?: Preload | undefined;
  chrome?: "full" | "none" | undefined;
  /** The longest a run may take, in ms. */
  runTimeoutMs?: number | undefined;
  /** How long an output that follows the cursor waits, in ms. */
  followDelayMs?: number | undefined;
  /** When a playground loads its code; `"visible"`, when it comes near, where unset. */
  load?: "visible" | "idle" | "click" | "eager" | undefined;
}

/**
 * What `configure({ defaults })` takes: what an element does when its own attributes do not say. `share` and
 * `storage` hold for a playground with an `id` of its own, which names its link and what is kept.
 */
export interface Defaults extends FenceDefaults {
  /** A link can carry the code. */
  share?: boolean | undefined;
  /** Where the reader's edits are kept. */
  storage?: "none" | "local" | "session" | "indexeddb" | undefined;
}

/** A row as far as the site's own word for it is concerned. */
export type SiteRow = Pick<AttributeRow, "type" | "values" | "flag" | "takes" | "most">;

/** The rows whose `site` is one of `sites`, by property: each with its attribute's name. */
function keysOf(sites: readonly SiteDefault[]): ReadonlyMap<string, [string, AttributeRow]> {
  return new Map(
    Object.entries(ATTRIBUTES as AttributeTable).flatMap(([name, row]) =>
      row.site && sites.includes(row.site) ? [[propertyOf(name, row), [name, row]]] : [],
    ),
  );
}

/** The keys of `configure({ defaults })`. */
export const PAGE_DEFAULTS = /* @__PURE__ */ keysOf(["all", "page"]);
/** The keys of the plugins' `defaults`. */
export const FENCE_DEFAULTS = /* @__PURE__ */ keysOf(["all"]);

/**
 * A default as its attribute's text: a flag's `true` is the attribute alone, a list's words stand
 * apart by one space, as the static view's styles read them, and a word has no space around it.
 */
export function defaultText(row: SiteRow, value: unknown): string {
  if (value === true) return "";
  const text = String(value).trim();
  return row.type === "words" ? wordsOf(row, text).join(" ") : text;
}

const either = (words: readonly string[]): string => {
  const quoted = words.map((word) => JSON.stringify(word));
  return `${quoted.slice(0, -1).join(", ")} or ${quoted.at(-1)}`;
};

/** What `value` must be to be the default of the attribute `name`, or undefined where it is. */
function mustBe(name: string, row: SiteRow, value: unknown): string | undefined {
  const { type, values, flag, takes, most = Number.POSITIVE_INFINITY } = row;
  if (type === "boolean") return typeof value === "boolean" ? undefined : "true or false";
  if (type === "number" || type === "duration-ms") {
    if (typeof value === "number" && readAttribute(row, String(value)).wrong === undefined) return;
    return type === "number" ? "a number, 0 or more" : "a number of milliseconds above 0";
  }
  if (flag && typeof value === "boolean") return undefined;
  const text = typeof value === "string" ? value.trim() : "";
  const words = type === "words" ? wordsOf(row, text) : [text];
  const fits = (word: string) =>
    word !== "" && (values?.includes(word) ?? (takes instanceof RegExp ? takes.test(word) : true));
  const strange = words.find((word) => !fits(word));
  if (words.length > 0 && words.length <= most && strange === undefined) return undefined;
  if (type !== "words")
    return values
      ? either(values)
      : takes instanceof RegExp
        ? `a text that fits ${takes}`
        : "a text";
  const list = `${flag ? "true, false or " : ""}a text of ${values ? `words of ${either(values)}` : `the words that the attribute \`${name}\` takes`}`;
  if (strange !== undefined) return `${list}, not ${JSON.stringify(strange)}`;
  return words.length > most ? `${list}, at most ${most}` : list;
}

/**
 * What is wrong with what a site says, for all (`defaults`) or in its own markup for one (the props of
 * Astro's `<Playground>`), whose keys may be those of `keys`; undefined for nothing.
 */
export function wrongDefaults(
  given: Readonly<Record<string, unknown>>,
  keys: ReadonlyMap<string, readonly [string, SiteRow]>,
): string | undefined {
  for (const [key, value] of Object.entries(given)) {
    const [name, row] = keys.get(key) ?? [];
    if (name === undefined || !row)
      return `unknown key ${JSON.stringify(key)}: the keys are ${[...keys.keys()].join(", ")}`;
    const must = value === undefined ? undefined : mustBe(name, row, value);
    if (must !== undefined) return `${key} ${JSON.stringify(value)} must be ${must}`;
  }
  return undefined;
}
