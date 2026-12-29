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
 * attributes. A setup, and a prelude that is not shown, are there twice: in their templates for the element, and
 * folded in one `<details>` for a reader without scripts, or with a Run before the playground is drawn (D230, D242). Precomputed outputs go in a template (JSON the HTML parser
 * reads as no markup, for the element to seed) and, as `itemsToHtml` draws
 * them, in a `<div>` a crawler reads. For a package that shows a group first (D174), the site's
 * `options.declared` says so, and the group's `<div>` stands for its outputs'.
 *
 * What may become an attribute of the element is the attribute table's `content.static` column
 * (`data/attributes.ts`, D139): its text values (cleaned as a fence's) and flags come from
 * `input`, which may carry text of a stranger (a Markdown fence); `options.attributes` is the
 * site's own and is written as given, its names checked. An attribute that is the site's to give is an
 * error in `input`: the fence transforms take a stranger's away before they call.
 *
 * Notes (D96, docs/fences.md "Notes") are the site's option, never the input's: with
 * `options.notes`, the code's notation is read in the language's line comment and left out of the
 * code. The element gets the attribute `notes`, the code a reader sees (a hidden span kept in it,
 * each of its lines in `<span class="pg-line-cut">`, which the sheet hides, so that the element's
 * code is the whole code and the notes' places line up), the setup a cut
 * hides with the input's, and `<template data-after>`, `<template data-file="<path>">` and
 * `<template data-notes>` (the notes' places, `Note`s, answered later by `paidia pages`);
 * a highlight is a word mark. An author's note (D206) is its number at the end of its line, an empty
 * `<span data-pg-label="[1]">`, and its text in an `<ol class="pg-note-list">` below the code, which
 * the sheet hides on a screen with scripts: the element draws the notes itself.
 */
import {
  ATTRIBUTES,
  type AttributeTable,
  contentNames,
  readAttribute,
  SHOWN_PARTS,
  type ShownPart,
} from "../data/attributes.ts";
import { splitDiff } from "../data/diff-fence.ts";
import {
  type FenceRole,
  FENCE_ROLES,
  contentValue,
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
  type ItemWords,
} from "../data/items-html.ts";
import { type NoteOrder, type NotePiece, notePieces, numbered } from "../data/note-text.ts";
import {
  NOTES_LIMITS,
  NotationError,
  type Notation,
  type Note,
  type NoteRequest,
  parseNotation,
  type SiblingFile,
  takeNotes,
} from "../data/notes.ts";
import { templateJson } from "./template-json.ts";
import { type OutputSnapshot, validateSnapshot } from "../data/snapshot.ts";
import { type DeclaredOutputs, outputCopies, tabsRoom } from "../data/static-outputs.ts";

export type { DeclaredOutputs } from "../data/static-outputs.ts";
export type { ShownPart } from "../data/attributes.ts";
export { itemsToHtml } from "../data/items-html.ts";
export type { L10nFile } from "../protocol/l10n.ts";

/**
 * What `input.attributes` may hold: the attribute table's `content.static` (D139), with `id` and
 * `title`; text, cleaned as a fence's, and flags. `markers` is a field of its own. Spelled out, so
 * that the type names no row of the table; a test holds it to the table.
 */
export type StaticAttributes = {
  readonly id?: string;
  readonly title?: string;
  readonly "depends-on"?: string;
  readonly argv?: string;
  readonly label?: string;
  readonly tabs?: string;
  readonly editor?: string;
  readonly inputs?: string;
  readonly readonly?: boolean;
  readonly autorun?: boolean;
  readonly wrap?: boolean;
  readonly diff?: boolean;
  readonly bands?: boolean;
  readonly precompute?: boolean;
};

/** The names `input.attributes` may set, in the order they are written. */
const STATIC_NAMES = contentNames((c) => c.static === true).filter((name) => name !== "markers");

/**
 * The names that only the site may give, in `options.attributes`: the table's others. `markers` is a field
 * of the input and `notes` an option.
 */
const SITE_NAMES: readonly string[] = Object.keys(ATTRIBUTES).filter(
  (name) => !STATIC_NAMES.includes(name) && name !== "markers" && name !== "notes",
);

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
  parts?: Partial<Record<Exclude<FenceRole, "hint" | "solution">, string>>;
  /**
   * The parts that stand fixed beside the code (D197): drawn in the page, unfolded, before and
   * after the reader's code, and flagged `data-shown` for the element. A part with no text is none.
   */
  shown?: readonly ShownPart[];
  /**
   * An exercise's hints, in order (D172): Markdown, drawn once the reader opens one. In the
   * page's source, and never on the page before. A blank one is none.
   */
  hints?: readonly string[];
  /** An exercise's solution (D172): the code, a text of the page's own; on the page as `hints` are. */
  solution?: string;
}

/** A file beside the code; `text` may be left out where `from` names the playground that makes it. */
export type PageFile = Omit<SiblingFile, "text"> & Partial<Pick<SiblingFile, "text">>;

/** The words the page has before the element's script, in the page's language: a copy's, and these. */
export interface StaticWords extends ItemWords {
  /** The name of the folded prelude, which a reader without scripts opens. */
  prelude: string;
  /** The same where a setup is in it: that hidden code runs first (D242). */
  setup: string;
  /** Run's label (`runButton`). */
  run: string;
}

export interface StaticOptions extends Omit<ItemsHtmlOptions, "words" | "view"> {
  /** The words before the element's script is there; English by default. */
  words?: Partial<StaticWords>;
  /**
   * Draw a Run in the bar, whose press the element keeps while it loads (D230). Default: with
   * `attributes: { load: "click" }`, which leaves the bar empty until then. Not with a `toolbar` that names no
   * `run`, or with `chrome="none"`.
   */
  runButton?: boolean;
  /** The tokens of a language's grammar for `code`; none: the code stays plain text. */
  highlight?: (language: string, code: string) => readonly CodeToken[] | undefined;
  /** Where the packages are served from: the element's `base`. */
  base?: string;
  /**
   * The site's own attributes of the element, written as given (names `[a-z][a-z0-9-]*`). One wins over the
   * content's of the same name, and stands in its place; the others follow in the order given.
   */
  attributes?: Readonly<Record<string, string | boolean>>;
  /**
   * What each run of an output is told (docs/playgrounds.md), as the element's property `args`: the values of its
   * parameters and options by the output's id. The site's own, never content's (D264).
   */
  args?: Readonly<Record<string, unknown>>;
  /**
   * Files beside the code (docs/playgrounds.md), as the element's property `files`: each a text, or with `from`
   * what another playground of the page makes. The site's own, never content's (D264).
   */
  files?: readonly PageFile[];
  /**
   * What a language's package declares of its outputs (its manifest), so that the copy of `outputs`
   * is the one the element shows first: a group's, or a part's that `tabs` names (D174), and so that there
   * is room for the tabs from the start, also where they take two rows on a phone (D80). Titles in
   * the page's language are the caller's to give (`data/titles.ts`, D205).
   */
  declared?: (language: string) => DeclaredOutputs | undefined;
  /**
   * The manifest's `document.terminator`, which the editor draws after a prelude that is shown
   * (D197).
   */
  terminator?: string;
  /** A regular expression in a `markers` string is the page author's, never a Markdown fence's (default: refused). */
  regex?: boolean;
  /**
   * Read the code's notes (D96), written in `comment`, the language's line comment (its manifest's
   * `editor.comments.line`). A directive the notation cannot follow is a `TypeError` naming its
   * line of the block. A part that is `shown` has its author's notes read too (D206). Not with the
   * attribute `diff`.
   */
  notes?: { readonly comment: string };
}

const NAME = /^[a-z][a-z0-9-]{0,63}$/;
const LANGUAGE = /^[A-Za-z0-9_+#.-]{1,64}$/;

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
 * The element for `input`, as HTML. Throws on a language that is not a package's name, and on an attribute
 * of the element's in `input.attributes` that is the site's to give (`chrome`): a script that writes it
 * there meant `options.attributes`. Everything else it is given it cleans or drops. A pipeline passes
 * no such name on, whatever a fence says: `fenceAttributes` leaves it out.
 */
export function renderStatic(input: StaticInput, options: StaticOptions = {}): string {
  if (!LANGUAGE.test(input.language))
    throw new TypeError(`renderStatic: ${JSON.stringify(input.language)} is not a language id`);
  const given: Readonly<Record<string, string | boolean | undefined>> = input.attributes ?? {};
  const misplaced = SITE_NAMES.filter(
    (name) => Object.hasOwn(given, name) && given[name] !== undefined,
  );
  if (misplaced.length > 0)
    throw new TypeError(
      `renderStatic: ${misplaced.join(", ")}: the site's own attributes go into the second argument, renderStatic(input, { attributes: { … } })`,
    );
  // A `diff` fence shows its `+` and `-` lines with their signs; its marks follow the lines.
  const diff = given["diff"] === true;
  if (diff && options.notes)
    throw new TypeError("renderStatic: a diff fence's code cannot carry notes");
  const notation = options.notes ? readNotation(input.code, options.notes.comment) : undefined;
  const code = notation ? notation.code : input.code;
  const parsed =
    typeof input.markers === "string"
      ? parseFence(input.markers, { regex: options.regex === true }).markers
      : [...(input.markers ?? [])];
  // Marked lines count the code a reader sees; the element's code has the hidden spans in it.
  // A hidden span's lines stay in the code (the element's code is the whole code), in `pg-line-cut`.
  const hidden = notation ? hiddenLines(code, notation.spans) : new Set<number>();
  const cutLines = [...hidden];
  const markers = notation ? shownMarkers(parsed, hidden, code) : parsed;
  // Read by name: a name outside the type is no key of it, and gives nothing.
  const marks = diff ? diffMarks(code, markers) : resolveMarkers(code, markers);
  for (const note of notation?.notes ?? [])
    if (note.kind === "highlight")
      marks.words.push({
        line: note.line + 1,
        start: note.character,
        end: note.character + (note.length ?? 0),
        type: "mark",
      });
  // The site's own attributes: one of them wins over the content's of the same name.
  const site = Object.entries(options.attributes ?? {}).filter(
    ([name]) => NAME.test(name) && name !== "language",
  );
  const bySite = new Set(site.map(([name]) => name));
  const says = (name: string) => (bySite.has(name) ? options.attributes?.[name] : given[name]);
  const tabs = says("tabs");
  // Read as the element reads it, so the page has colours exactly where the playground will.
  const off = readAttribute(ATTRIBUTES.disable, String(says("disable") ?? "")).value;
  const colours = !(Array.isArray(off) && off.includes("syntax-highlighting"));
  const highlight = colours ? options.highlight : undefined;
  const tokens =
    highlight && diff
      ? diffTokens(code, input.language, highlight)
      : highlight?.(input.language, code);
  // The editor alone: no output beside it, and nothing around it.
  const bare = options.attributes?.["chrome"] === "none";
  let attrs = attribute("language", input.language);
  attrs += attribute("base", options.base);
  for (const name of STATIC_NAMES) {
    const raw = given[name];
    // The site's word stands in the place of content's, so both write one element.
    attrs += bySite.has(name)
      ? attribute(name, options.attributes?.[name])
      : (ATTRIBUTES as AttributeTable)[name]?.type === "boolean"
        ? attribute(name, raw === true)
        : attribute(name, typeof raw === "string" ? contentValue(name, raw) : undefined);
  }
  if (markers.length > 0 && !bySite.has("markers"))
    attrs += attribute("markers", printMarkers(markers));
  const files: readonly PageFile[] = [...(notation?.files ?? []), ...(options.files ?? [])];
  // The element reads the files of a page that has the attribute.
  if ((notation || files.length > 0) && !bySite.has("notes")) attrs += attribute("notes", true);
  for (const [name, value] of site)
    if (!STATIC_NAMES.includes(name)) attrs += attribute(name, value);

  const parts: NonNullable<StaticInput["parts"]> = { ...input.parts };
  if (notation?.setup !== undefined)
    parts.setup = parts.setup === undefined ? notation.setup : `${parts.setup}\n${notation.setup}`;
  /** The authors' notes of the parts the page shows, taken out of their text (D206). */
  const partNotes: NoteRequest[] = [];
  for (const part of SHOWN_PARTS) {
    const text = parts[part];
    if (!options.notes || text === undefined || !input.shown?.includes(part)) continue;
    const taken = reading(`the ${part}`, () => takeNotes(text, options.notes?.comment ?? ""));
    parts[part] = taken.text;
    partNotes.push(...taken.notes.map((n) => ({ ...n, part })));
  }
  if (notation?.after !== undefined) parts.after = notation.after;
  // Hidden code of blanks alone is none: the static view would keep a place for the line that unfolds it.
  for (const part of ["setup", "prelude"] as const)
    if (parts[part]?.trim() === "") delete parts[part];
  // The parts the page shows (D197): each one that has a text.
  const fixed = new Set<ShownPart>(
    SHOWN_PARTS.filter((part) => input.shown?.includes(part) && (parts[part] ?? "").trim() !== ""),
  );
  const notes = notation
    ? [
        ...partNotes.filter((n) => n.part !== "after" || notation.after === undefined),
        ...notation.notes,
      ]
    : [];
  if (notes.length > NOTES_LIMITS.notes)
    throw new TypeError(`renderStatic: notes: more than ${NOTES_LIMITS.notes} notes`);
  if (notes.some((n) => n.part && !fixed.has(n.part)))
    throw new TypeError("renderStatic: notes: a note in text after the code that is not shown");
  /** The authors' notes with their numbers, which run on through the parts and the code. */
  const said = numbered(notes.filter((n) => n.kind === "note"));
  /** The numbers at the ends of the lines of a part, or of the code. */
  const labels = (part?: ShownPart) =>
    new Map(said.flatMap(({ note, n }) => (note.part === part ? [[note.line + 1, `[${n}]`]] : [])));
  /** A fixed part as the page draws it: the code's own box, before the element's code arrives. */
  const fixedBlock = (part: ShownPart): string => {
    if (!fixed.has(part)) return "";
    const own = (parts[part] ?? "").replace(/\n$/, "");
    // The prelude as the package sees it, its terminator on a line of its own: what the editor
    // draws.
    const text = part === "prelude" && options.terminator ? `${own}\n${options.terminator}` : own;
    const tokens = highlight?.(input.language, text);
    return `<pre class="pg-static pg-fixed" data-part="${part}"><code>${codeHtml(`${text}\n`, { tokens, labels: labels(part) })}</code></pre>`;
  };
  /**
   * The setup, and a prelude the page does not show, stand folded above the code for a reader without
   * scripts, and for one who can press Run before the playground is drawn; else the sheet hides them (D230, D242).
   */
  const folded = (): string => {
    const [setup, prelude] = [parts.setup, fixed.has("prelude") ? undefined : parts.prelude].map(
      (part) => part?.replace(/\n$/, ""),
    );
    if (setup === undefined && prelude === undefined) return "";
    const text = [setup, prelude].filter((part) => part !== undefined).join("\n");
    const name =
      setup === undefined
        ? (options.words?.prelude ?? "Prelude")
        : (options.words?.setup ?? "Hidden code runs first");
    const tokens = options.highlight?.(input.language, text);
    return `<details class="pg-static-prelude"><summary>${escapeText(name)}</summary><pre data-part="prelude"><code>${codeHtml(`${text}\n`, { tokens })}</code></pre></details>`;
  };
  /**
   * The text of each of a role's templates. A blank hint or solution gets none: the static view would
   * keep a place for its button (D172).
   */
  const textsOf = (role: FenceRole): readonly string[] => {
    if (role !== "hint" && role !== "solution")
      return parts[role] === undefined ? [] : [parts[role]];
    const texts = role === "hint" ? input.hints : [input.solution ?? ""];
    return (texts ?? []).filter((text) => text.trim() !== "");
  };
  const templates =
    FENCE_ROLES.flatMap((role) =>
      textsOf(role).map(
        (text) =>
          `<template data-${role}${fixed.has(role as ShownPart) ? " data-shown" : ""}>${escapeText(text)}</template>`,
      ),
    ).join("") +
    files
      .map(
        ({ name, text = "", from, output }) =>
          `<template${attribute("data-file", name)}${attribute("data-from", from)}${attribute("data-output", output)}>${escapeText(text)}</template>`,
      )
      .join("") +
    (notation ? `<template data-notes>${templateJson(notesOf(notation, notes))}</template>` : "") +
    (options.args ? `<template data-args>${templateJson(options.args)}</template>` : "");

  const snapshots: OutputSnapshot[] = [];
  for (const raw of input.outputs ?? []) {
    const checked = validateSnapshot(raw);
    if (checked.snapshot) snapshots.push(checked.snapshot);
  }
  const declared = options.declared?.(input.language);
  const wanted = tabs === undefined ? undefined : String(tabs);
  const outputs =
    snapshots.length === 0
      ? ""
      : `<template data-outputs>${templateJson(snapshots)}</template>` +
        (bare ? "" : outputCopies(snapshots, { ...options, declared, tabs: wanted }));

  const toolbar = String(options.attributes?.["toolbar"] ?? "run");
  const run =
    (options.runButton ?? options.attributes?.["load"] === "click") &&
    !bare &&
    /(^|\s)run(\s|$)/.test(toolbar || "run")
      ? `<button type="button" class="pg-static-run" data-pg-act="run">${escapeText(options.words?.run ?? "Run")}</button>`
      : "";
  return (
    `<paidia-playground${attrs}>${run}` +
    folded() +
    fixedBlock("prelude") +
    `<pre class="pg-static"><code>${codeHtml(`${code}\n`, { tokens, lines: marks.lines, words: marks.words, hidden: cutLines, labels: labels() })}</code></pre>` +
    fixedBlock("after") +
    noteList(said) +
    templates +
    (bare || !declared ? "" : tabsRoom(declared, wanted, parts.tests !== undefined)) +
    outputs +
    "</paidia-playground>"
  );
}

/** What `read` gives; a refusal of the notation names the line of `where`. */
function reading<T>(where: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof NotationError)
      throw new TypeError(`renderStatic: notes: line ${error.line} of ${where}: ${error.message}`);
    throw error;
  }
}

/** The notation of a block's code, read in `comment`; a refusal names the line of the block. */
function readNotation(code: string, comment: string): Notation {
  if (comment === "")
    throw new TypeError("renderStatic: notes need the language's line comment, and it has none");
  return reading("the block", () => parseNotation(code, comment));
}

/** A piece of a note as HTML; a link names its host, as in the opened note (D115). */
function pieceHtml(
  { text, code, strong, em, link }: NotePiece,
  i: number,
  all: readonly NotePiece[],
) {
  let html = escapeText(text);
  if (code) html = `<code>${html}</code>`;
  if (em) html = `<em>${html}</em>`;
  if (strong) html = `<strong>${html}</strong>`;
  if (!link) return html;
  html = `<a href="${escapeAttribute(link.href)}" target="_blank" rel="noopener noreferrer">${html}</a>`;
  return all[i + 1]?.link === link ? html : `${html} <bdi>(${escapeText(link.host)})</bdi>`;
}

/** The texts of the authors' notes in the order of their numbers, for a page with no script and for paper. */
function noteList(notes: readonly NoteOrder<NoteRequest>[]): string {
  if (notes.length === 0) return "";
  const items = notes.map(({ note }) => {
    const paragraphs = notePieces(note.text ?? "").map((pieces) => pieces.map(pieceHtml).join(""));
    return `<li>${paragraphs.join("<br><br>")}</li>`;
  });
  return `<ol class="pg-note-list">${items.join("")}</ol>`;
}

/** The lines (from 1) of `code` that the spans hide: each line a span covers. */
function hiddenLines(code: string, spans: readonly { from: number; to: number }[]): Set<number> {
  const hidden = new Set<number>();
  for (const span of spans) {
    const first = positionIn(code, span.from).line + 1;
    const count =
      code.slice(span.from, span.to).split("\n").length - (code[span.to - 1] === "\n" ? 1 : 0);
    for (let n = 0; n < count; n++) hidden.add(first + n);
  }
  return hidden;
}

/**
 * The markers with their line ranges moved from the lines a reader sees to the lines of the code.
 * A range whose ends are not whole numbers from 1 is left out: it marks no line.
 */
function shownMarkers(
  markers: readonly Marker[],
  hidden: ReadonlySet<number>,
  code: string,
): Marker[] {
  if (hidden.size === 0) return [...markers];
  const seen = code.split("\n").flatMap((_, i) => (hidden.has(i + 1) ? [] : [i + 1]));
  // Past the end no line is hidden.
  const full = (line: number) => seen[line - 1] ?? line + hidden.size;
  const line = (n: number) => Number.isSafeInteger(n) && n >= 1;
  return markers.flatMap((m): Marker[] =>
    !("lines" in m)
      ? [m]
      : line(m.lines[0]) && line(m.lines[1])
        ? [{ ...m, lines: [full(m.lines[0]), full(m.lines[1])] as [number, number] }]
        : [],
  );
}

/** Where `offset` is in `code`: a line (from 0) and a column. */
function positionIn(code: string, offset: number): { line: number; character: number } {
  const before = code.slice(0, offset);
  const line = before.split("\n").length - 1;
  return { line, character: offset - (before.lastIndexOf("\n") + 1) };
}

/** The notes as the page carries them: their places, answered later by the build (`paidia pages`). */
function notesOf(notation: Notation, asked: readonly NoteRequest[]): Note[] {
  const notes: Note[] = asked.map((note) => ({
    kind: note.kind,
    range: {
      start: { line: note.line, character: note.character },
      end: { line: note.line, character: note.character + (note.length ?? 0) },
    },
    ...(note.text === undefined ? {} : { text: note.text }),
    ...(note.part === undefined ? {} : { part: note.part }),
  }));
  for (const span of notation.spans)
    notes.push({
      kind: "hidden",
      range: {
        start: positionIn(notation.code, span.from),
        end: positionIn(notation.code, span.to),
      },
    });
  const zero = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
  // `@noErrors` allows any error, so it wins over `@errors`.
  if (notation.noErrors) notes.push({ kind: "expect", range: zero });
  else if (notation.errors) notes.push({ kind: "expect", range: zero, items: notation.errors });
  return notes;
}
