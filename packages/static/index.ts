/**
 * `@paidia/core/static` (docs/plan.md D86): a playground as HTML, for a
 * server, a build or an edge runtime. Pure strings: no DOM, no window, no
 * files. The element upgrades what this writes, and the page reads well
 * before it does, and without it:
 *
 *   <paidia-playground language="python" id="area" markers="{2}">
 *     <pre class="pg-static"><code>…</code></pre>   (the code, then one line feed)
 *     <template data-outputs>[…]</template>
 *     <div slot="output-run" class="pg-static-output">…</div>
 *   </paidia-playground>
 *
 * The code is coloured by the tokens of a highlighter the caller passes
 * (`Highlighter.tokenize` of `@paidia/core/highlight`), marked as
 * `parseFence` and `resolveMarkers` say, in classes, never `style`
 * attributes. Precomputed outputs go in a template (JSON the HTML parser
 * reads as no markup, for the element to seed) and, as `itemsToHtml` draws
 * them, in a `<div>` a crawler reads.
 *
 * What may become an attribute of the element is the attribute table's `content.static` column
 * (`data/attributes.ts`, D139): its text values (cleaned as a fence's) and flags come from
 * `input`, which may carry text of a stranger (a Markdown fence); `options.attributes` is the
 * site's own and is written as given, its names checked.
 */
import {
  ATTRIBUTES,
  type AttributeRow,
  type AttributeTable,
  contentNames,
  type GLOBAL_CONTENT,
  type PlaygroundAttribute,
} from "../data/attributes.ts";
import { splitDiff } from "../data/diff-fence.ts";
import {
  type FenceRole,
  FENCE_ROLES,
  cleanFenceAttribute,
  type LineMark,
  type Marker,
  parseFence,
  printMarkers,
  resolveMarkers,
  type WordMark,
} from "../data/fence.ts";
import {
  type CodeToken,
  codeHtml,
  escapeAttribute,
  escapeText,
  type ItemsHtmlOptions,
  itemsToHtml,
} from "../data/items-html.ts";
import { type OutputSnapshot, validateSnapshot } from "../data/snapshot.ts";

export { itemsToHtml } from "../data/items-html.ts";

/** The rows of the attribute table of a type that the static renderer's input may set. */
type StaticRows<Type> = {
  [K in PlaygroundAttribute]: (typeof ATTRIBUTES)[K] extends {
    readonly type: Type;
    readonly content: { readonly static: true };
  }
    ? K
    : never;
}[PlaygroundAttribute];

/**
 * What `input.attributes` may hold: the attribute table's `content.static` (D139), with `id` and
 * `title`; text, cleaned as a fence's, and flags. `markers` is a field of its own.
 */
export type StaticAttributes = {
  readonly [K in
    | keyof typeof GLOBAL_CONTENT
    | Exclude<StaticRows<Exclude<AttributeRow["type"], "boolean">>, "markers">]?: string;
} & { readonly [K in StaticRows<"boolean">]?: boolean };

/** The names `input.attributes` may set, in the order they are written. */
const STATIC_NAMES = contentNames((c) => c.static === true).filter((name) => name !== "markers");

export interface StaticInput {
  /** The language package's id: the element's `language`. */
  language: string;
  /** The reader's code; with the attribute `diff`, its `+` and `-` lines (D90). */
  code: string;
  /** Marks: a Markdown fence's notation, or markers (`parseFence`'s). */
  markers?: string | readonly Marker[];
  /** Outputs computed in advance, shown to a reader with no script and seeded into the element. */
  outputs?: readonly unknown[];
  /** Text (cleaned as a fence's) and flags of the attribute table's `content.static`; nothing else. */
  attributes?: StaticAttributes;
  /** Code that goes before and around the reader's, as the element reads it (D49). */
  parts?: Partial<Record<FenceRole, string>>;
}

export interface StaticOptions extends ItemsHtmlOptions {
  /** The tokens of a language's grammar for `code`; none: the code stays plain text. */
  highlight?: (language: string, code: string) => readonly CodeToken[] | undefined;
  /** Where the packages are served from: the element's `base`. */
  base?: string;
  /** The site's own attributes of the element, written as given (names `[a-z][a-z0-9-]*`); one wins over the content's of the same name. */
  attributes?: Readonly<Record<string, string | boolean>>;
  /** A regular expression in a `markers` string is the page author's, never a Markdown fence's (default: refused). */
  regex?: boolean;
}

const NAME = /^[a-z][a-z0-9-]{0,63}$/;
const LANGUAGE = /^[A-Za-z0-9_+#.-]{1,64}$/;

/** JSON as the text of a `<template>`: nothing the HTML parser reads as markup. */
export const templateJson = (value: unknown): string =>
  JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");

const attribute = (name: string, value: string | boolean | undefined): string =>
  value === undefined || value === false
    ? ""
    : value === true
      ? ` ${name}`
      : ` ${name}="${escapeAttribute(value)}"`;

/** The tokens of a `diff` fence's text: the "after" and the "before" code coloured apart, put where their lines are. */
function diffTokens(
  code: string,
  language: string,
  highlight: NonNullable<StaticOptions["highlight"]>,
): CodeToken[] {
  const lines = code.split("\n");
  /** The text of the lines that are in `side`, and the offset in `code` of each of its lines' first character. */
  const side = (keep: (sign: string | undefined) => boolean) => {
    const text: string[] = [];
    const starts: number[] = [];
    let at = 0;
    for (const line of lines) {
      if (keep(line[0])) {
        text.push(/^[-+ ]/.test(line) ? line.slice(1) : line);
        starts.push(at + (/^[-+ ]/.test(line) ? 1 : 0));
      }
      at += line.length + 1;
    }
    return { text: text.join("\n"), starts };
  };
  const found = new Map<number, CodeToken>();
  // The kept lines are in both: the "after" colouring of them stands.
  for (const { text, starts } of [side((c) => c !== "-"), side((c) => c !== "+")]) {
    // Where each line of this text begins in it, to find the line a token is on.
    const begins = [0];
    for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) begins.push(i + 1);
    let line = 0;
    // Tokens come in order and never across a line feed.
    for (const t of highlight(language, text) ?? []) {
      while ((begins[line + 1] ?? Number.POSITIVE_INFINITY) <= t.from) line++;
      const from = (starts[line] as number) + (t.from - (begins[line] as number));
      if (!found.has(from))
        found.set(from, { from, to: from + (t.to - t.from), classes: t.classes });
    }
  }
  return [...found.values()].sort((a, b) => a.from - b.from);
}

/** The marks of a `diff` fence's text as it is shown: the page's markers by the lines of the "after" code, then each run of `+` and `-` lines. */
function diffMarks(
  code: string,
  markers: readonly Marker[],
): { lines: LineMark[]; words: WordMark[] } {
  const rows = code.split("\n");
  /** For each line of the "after" code: its line in the shown text (from 1), and the sign taken off it. */
  const shown: { line: number; sign: number }[] = [];
  rows.forEach((row, i) => {
    if (row[0] !== "-") shown.push({ line: i + 1, sign: /^[+ ]/.test(row) ? 1 : 0 });
  });
  const found = resolveMarkers(splitDiff(code).code, markers);
  const at = (n: number) => shown[Math.min(n, shown.length) - 1] ?? { line: n, sign: 0 };
  const lines: LineMark[] = found.lines.map((m) => ({
    ...m,
    from: at(m.from).line,
    to: at(m.to).line,
  }));
  const words: WordMark[] = found.words.map((w) => ({
    ...w,
    line: at(w.line).line,
    start: w.start + at(w.line).sign,
    end: w.end + at(w.line).sign,
  }));
  for (let i = 0; i < rows.length; i++) {
    const sign = rows[i]?.[0];
    if (sign !== "+" && sign !== "-") continue;
    let to = i;
    while (rows[to + 1]?.[0] === sign) to++;
    lines.push({ from: i + 1, to: to + 1, type: sign === "+" ? "ins" : "del" });
    i = to;
  }
  return { lines, words };
}

/**
 * The element for `input`, as HTML. Throws on a language that is not a
 * package's name; everything else it is given it cleans or drops.
 */
export function renderStatic(input: StaticInput, options: StaticOptions = {}): string {
  if (!LANGUAGE.test(input.language))
    throw new TypeError(`renderStatic: ${JSON.stringify(input.language)} is not a language id`);
  const markers =
    typeof input.markers === "string"
      ? parseFence(input.markers, { regex: options.regex === true }).markers
      : [...(input.markers ?? [])];
  // Read by name: a name outside the type is no key of it, and gives nothing.
  const given: Readonly<Record<string, string | boolean | undefined>> = input.attributes ?? {};
  // A `diff` fence shows its `+` and `-` lines with their signs; its marks follow the lines.
  const diff = given["diff"] === true;
  const marks = diff ? diffMarks(input.code, markers) : resolveMarkers(input.code, markers);
  const tokens = options.highlight
    ? diff
      ? diffTokens(input.code, input.language, options.highlight)
      : options.highlight(input.language, input.code)
    : undefined;
  // The site's own attributes: one of them wins over the content's of the same name.
  const site = Object.entries(options.attributes ?? {}).filter(
    ([name]) => NAME.test(name) && name !== "language",
  );
  const bySite = new Set(site.map(([name]) => name));
  let attrs = attribute("language", input.language);
  attrs += attribute("base", options.base);
  for (const name of STATIC_NAMES) {
    if (bySite.has(name)) continue;
    const raw = given[name];
    attrs +=
      (ATTRIBUTES as AttributeTable)[name]?.type === "boolean"
        ? attribute(name, raw === true)
        : attribute(name, typeof raw === "string" ? cleanFenceAttribute(name, raw) : undefined);
  }
  if (markers.length > 0 && !bySite.has("markers"))
    attrs += attribute("markers", printMarkers(markers));
  for (const [name, value] of site) attrs += attribute(name, value);

  const templates = FENCE_ROLES.map((role) => {
    const text = input.parts?.[role];
    return text === undefined ? "" : `<template data-${role}>${escapeText(text)}</template>`;
  }).join("");

  const snapshots: OutputSnapshot[] = [];
  for (const raw of input.outputs ?? []) {
    const checked = validateSnapshot(raw);
    if (checked.snapshot) snapshots.push(checked.snapshot);
  }
  const outputs =
    snapshots.length === 0
      ? ""
      : `<template data-outputs>${templateJson(snapshots)}</template>` +
        snapshots
          .map((s) => {
            const id = escapeAttribute(s.output.replace(/[^a-z0-9-]/g, ""));
            return `<div slot="output-${id}" class="pg-static-output">${itemsToHtml(s.items, options)}</div>`;
          })
          .join("");

  return (
    `<paidia-playground${attrs}>` +
    `<pre class="pg-static"><code>${codeHtml(`${input.code}\n`, { tokens, lines: marks.lines, words: marks.words })}</code></pre>` +
    templates +
    outputs +
    "</paidia-playground>"
  );
}
