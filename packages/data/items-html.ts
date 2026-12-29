// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * HTML for a page with no script (docs/plan.md D86): an output's items, and
 * code with its marks. Pure strings, no DOM.
 *
 * Only text and ANSI (as classes), code, tables, diagnostics, verdicts, states and
 * trees are drawn: kinds whose HTML is made of escaped text and fixed tags.
 * `text/html` and SVG need a renderer frame (D13), so they, and a package's
 * own kinds, draw the item's `text` (D211), or nothing without one; a graph and goals draw as the text `itemsToText` gives (a goal's
 * tags as nothing). An image of pixels (D168) is an `<img>` of the file the caller wrote for it
 * (`imageUrl`), with the item's `text` beside it for a screen reader (D185), and its `alt` as text without one:
 * the address is the caller's, never the item's.
 * A file (D194) is its name: the page that draws the item saves it. A sound (D258) is its words. A formula is MathML written from
 * the tree that `formula.ts` reads, or its words.
 * Item data is never put in markup: every string is escaped, and the classes
 * and attribute values the data would reach are cut to `[A-Za-z0-9_-]`.
 * The result is for an element's light DOM, and for a `<div>` of a page.
 */
import { parseAnsi } from "../protocol/ansi.ts";
import { applyItems } from "../protocol/items.ts";
import { itemsToText } from "../protocol/items-text.ts";
import { tableCell } from "../protocol/table-cell.ts";
import {
  checkItem,
  type Diagnostic,
  type Item,
  type KindData,
  tallyOf,
  type Tree,
} from "../protocol/outputs.ts";
import type { PartView } from "../protocol/part-views.ts";
import { type Sound, transcriptOf } from "../protocol/sound.ts";
import type { State, StateCell } from "../protocol/state.ts";
import type { LineMark, WordMark } from "./fence.ts";
import { fileName } from "./file-name.ts";
import { type FormulaNode, planFormulas } from "./formula.ts";
import { type ImageKind, type ImagePlan, planImages } from "./images.ts";
import { PAGE_ROWS } from "./long-table.ts";
import { type DrawnCell, drawCells } from "./state-cells.ts";
import { stateGroupClass } from "./state-class.ts";
import { TREE_LEVELS } from "./tree-levels.ts";
import { linesBeside, oneLine } from "./one-line.ts";
import { severityWord } from "./severity.ts";
import { svgSize, svgTitle } from "./svg-title.ts";
import { tableClasses } from "./table-columns.ts";
import { turnsHtml } from "./turns.ts";

/** `&`, `<` and `>` as entities: for text between tags. */
export const escapeText = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Also quotes: for an attribute's value, always written in double quotes. */
export const escapeAttribute = (text: string): string =>
  escapeText(text).replaceAll('"', "&quot;").replaceAll("'", "&#39;");

/** A class name's safe part: letters, digits, `_` and `-`; the rest is cut. */
export const classToken = (text: string): string =>
  text.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);

/** A token of highlighted code: offsets into the text and the classes (`pg-t-keyword`) it takes. */
export interface CodeToken {
  from: number;
  to: number;
  classes: string;
}

/** What a highlighter gives: tokens that do not overlap, in order, none across a line feed. */
export type Tokenizer = (language: string, code: string) => readonly CodeToken[] | undefined;

/**
 * A piece of code as HTML. A character that turns the letters after it stands in a `<bdi>` of its own,
 * which ends its effect, and the sheets draw its number there (docs/plan.md D242): the text is the code's.
 */
const codeText = (code: string): string => turnsHtml(escapeText(code));

/** The classes of a token: names of letters, digits, `_`, `-`, separated by spaces. */
const safeClasses = (classes: string): string =>
  classes.split(/\s+/).map(classToken).filter(Boolean).join(" ");

const LINE_TAG = { mark: "mark", ins: "ins", del: "del" } as const;

/**
 * `code` as HTML for a `<code>`: text escaped, tokens as `<span class>`s,
 * a marked line wrapped in `<mark class="pg-line-mark">` (`<ins
 * class="pg-line-ins">`, `<del class="pg-line-del">`) with its line feed
 * inside, a marked word in `<mark class="pg-word-mark">` (`-ins`, `-del`)
 * inside the line. The first line of a range ends with its label, an empty
 * `<span data-pg-label>`, and so does a line that `labels` names (an author's note, D206), last. A
 * line of `hidden` (from 1; a notes' hidden span, D96)
 * is wrapped outermost in `<span class="pg-line-cut">`, its line feed inside.
 * The text of the result is `code`, unchanged.
 */
export function codeHtml(
  code: string,
  options: {
    tokens?: readonly CodeToken[] | undefined;
    lines?: readonly LineMark[];
    words?: readonly WordMark[];
    hidden?: readonly number[];
    /** What stands at the end of a line, by its number from 1. */
    labels?: ReadonlyMap<number, string>;
  } = {},
): string {
  const tokens = options.tokens ?? [];
  const hidden = new Set(options.hidden);
  const lines = options.lines ?? [];
  const words = options.words ?? [];
  let html = "";
  let tokenAt = 0;
  let start = 0;
  // Offsets are into `code`; a line is `[start, end)` and its feed is at `end`.
  for (let n = 1; start <= code.length; n++) {
    const feed = code.indexOf("\n", start);
    const end = feed < 0 ? code.length : feed;
    const last = feed < 0;
    // The text after a final line feed is not a line.
    if (last && start === code.length && n > 1) break;
    const marks = lines.filter((m) => m.from <= n && n <= m.to);
    const cut = hidden.has(n);
    if (cut) html += '<span class="pg-line-cut">';
    for (const m of marks) html += `<${LINE_TAG[m.type]} class="pg-line-${m.type}">`;
    // This line's word marks that do not overlap one before, by start.
    const here: WordMark[] = [];
    for (const w of words.filter((w) => w.line === n).sort((a, b) => a.start - b.start)) {
      const previous = here[here.length - 1];
      if (!previous || w.start >= previous.end) here.push(w);
    }
    // The cuts: tokens' and words' edges inside this line.
    while (tokenAt < tokens.length && (tokens[tokenAt] as CodeToken).to <= start) tokenAt++;
    const cuts = new Set<number>([start, end]);
    for (let t = tokenAt; t < tokens.length && (tokens[t] as CodeToken).from < end; t++) {
      const token = tokens[t] as CodeToken;
      cuts.add(Math.max(start, token.from));
      cuts.add(Math.min(end, token.to));
    }
    for (const w of here) {
      cuts.add(start + w.start);
      cuts.add(start + w.end);
    }
    const points = [...cuts].sort((a, b) => a - b);
    let open: WordMark | undefined;
    let tokenIn = tokenAt;
    for (let p = 0; p + 1 < points.length; p++) {
      const a = points[p] as number;
      const b = points[p + 1] as number;
      if (a === b) continue;
      const word = here.find((w) => start + w.start <= a && b <= start + w.end);
      if (open && open !== word) {
        html += "</mark>";
        open = undefined;
      }
      if (word && !open) {
        html += `<mark class="pg-word-${word.type}">`;
        open = word;
      }
      while (tokenIn < tokens.length && (tokens[tokenIn] as CodeToken).to <= a) tokenIn++;
      const candidate = tokens[tokenIn];
      const token = candidate && candidate.from <= a && b <= candidate.to ? candidate : undefined;
      const classes = token ? safeClasses(token.classes) : "";
      const text = codeText(code.slice(a, b));
      html += classes ? `<span class="${classes}">${text}</span>` : text;
    }
    if (open) html += "</mark>";
    // Before the line feed: drawn after it, a label would take a row of its own.
    for (const label of [
      ...marks.map((m) => (m.from === n ? m.label : undefined)),
      options.labels?.get(n),
    ])
      if (label !== undefined) html += `<span data-pg-label="${escapeAttribute(label)}"></span>`;
    if (!last) html += "\n";
    for (let m = marks.length - 1; m >= 0; m--)
      html += `</${LINE_TAG[(marks[m] as LineMark).type]}>`;
    if (cut) html += "</span>";
    if (last) break;
    start = end + 1;
  }
  return html;
}

/** The words of a copy, in the page's language. */
export interface ItemWords {
  /** Said before a verdict's name (screen readers); English by default. */
  passed: string;
  failed: string;
  /** Before the name of a test that was skipped, for every reader; English by default. */
  skipped: string;
  /** Above three or more tests: `{passed}` of `{total}`; English by default. */
  testsPassed: string;
  /** Before the value a test expected, and the one it got; English by default. */
  expected: string;
  got: string;
  /** Before a problem's message: how grave it is; English by default. */
  error: string;
  warning: string;
  information: string;
  hint: string;
  /** Said before what a program wrote to its error stream (screen readers); English by default. */
  errorStream: string;
  /** Under the `alt` of an image with too many pixels; none by default. */
  imageTooLarge: string;
  /** Above the first 100 rows of a longer table: `{from}`, `{to}` and `{total}` are numbers; English by default. */
  tableRows: string;
  /**
   * The buttons that the page draws beside those rows and beside a file: the copy keeps their room and shows none of
   * them. English by default.
   */
  tablePrevious: string;
  tableNext: string;
  download: string;
  /** Before each step of a trace: `{n}` is its place, `{total}` how many steps there are; English by default. */
  traceStep: string;
  /** After the last step of a trace of a run that has more steps than it holds; English by default. */
  traceMore: string;
  /** Under the steps a static copy lists, when it lists the first ones only: `{count}` of `{total}`; English by default. */
  traceShown: string;
  /** The name of the steps of a run, on the row that opens their list; English by default. */
  traceLabel: string;
  /** Under a tree of more levels than a page draws: `{count}` is how many it shows; English by default. */
  treeShown: string;
  /** Beside a group of a state drawn as cells: it has `{count}` more that the program does not use; English by default. */
  stateUnused: string;
}

/** The file of an image of pixels (D168). */
export interface ItemImage {
  /** The item's kind, the file's media type. */
  kind: ImageKind;
  /** The file, in base64. */
  base64: string;
}

export interface ItemsHtmlOptions {
  /** Colours for a code item, from its language's grammar; none: plain text. */
  tokens?: Tokenizer;
  /** The copy's words, in the page's language. */
  words?: Partial<ItemWords>;
  /**
   * Where the page finds an image of pixels: the caller keeps `image.base64` as a file and gives its
   * URL. None, or `undefined` for an image: its `alt` as text. It is not asked for an image that the
   * page's view does not give the browser (`images.ts`).
   */
  imageUrl?: (image: ItemImage) => string | undefined;
  /** The `view` of the part that shows these items, if it has one (D269): the copy keeps the room of that. */
  view?: PartView | undefined;
}

/**
 * The content of a `<pre>`. The HTML parser drops a line feed right after `<pre>`, so text that
 * starts with one gets one more: the item is as tall as the one the pane draws (D80).
 */
const preText = (html: string): string => (html.startsWith("\n") ? `\n${html}` : html);

/** The room of a word that the page's script draws there, or of a button that says it: neither seen nor read out. */
export const roomOf = (word: string, look = ""): string =>
  `<span class="pg-room${look}" data-pg-room="${escapeAttribute(word)}"></span>`;
/** The look of a button's room. */
const BUTTON = " pg-room-button";

/** How many steps of a trace the static copy lists: a page holds the same data as JSON, so it need not hold it twice (D198). */
const TRACE_STEPS = 100;

const SEVERITY = ["", "error", "warning", "info", "hint"] as const;
const SAID = ["error", "error", "warning", "information", "hint"] as const;
/** The words without the page's: those of the English catalogue. */
const ENGLISH: ItemWords = {
  passed: "passed",
  failed: "failed",
  skipped: "Skipped:",
  testsPassed: "Tests passed: {passed} of {total}.",
  expected: "Expected:",
  got: "Got:",
  error: "Error:",
  warning: "Warning:",
  information: "Information:",
  hint: "Hint:",
  errorStream: "Error output:",
  imageTooLarge: "",
  tableRows: "Rows {from}–{to} of {total}",
  tablePrevious: "Previous rows",
  tableNext: "Next rows",
  download: "Download",
  traceStep: "Step {n} of {total}",
  traceMore: "The run has more steps than these.",
  traceShown: "Showing the first {count} of {total} steps.",
  traceLabel: "Steps",
  treeShown: "Showing the first {count} levels of the tree.",
  stateUnused: "{count} more, not used",
};

/** A tree's node, at a level from 1; `cut` is told of each whose children are too deep to draw. */
function treeHtml(node: Tree, level: number, cut: () => void): string {
  const kind = node.kind ? classToken(node.kind) : "";
  const cls = kind ? ` class="pg-kind-${kind}"` : "";
  const label = escapeText(node.label);
  if (!node.children?.length) return `<li${cls}><bdi class="pg-tree-leaf">${label}</bdi></li>`;
  if (level >= TREE_LEVELS) {
    cut();
    return `<li${cls}><bdi class="pg-tree-leaf">${label}</bdi> …</li>`;
  }
  return `<li${cls}><details open><summary><bdi>${label}</bdi></summary><ul>${node.children
    .map((c) => treeHtml(c, level + 1, cut))
    .join("")}</ul></details></li>`;
}

/** What a test expected and what it got, each after its word. */
function verdictValues(
  v: KindData<"application/vnd.playground.verdicts+json">[number],
  words: ItemWords,
  lang: string,
): string {
  const rows = (["expected", "got"] as const).flatMap((key) =>
    v[key] === undefined
      ? []
      : [`<dt>${escapeText(words[key])}</dt><dd${lang}>${escapeText(v[key])}</dd>`],
  );
  return rows.length === 0 ? "" : `<dl class="pg-verdict-values">${rows.join("")}</dl>`;
}

/** A formula from its tree (D194): its names and attributes are the lists' own, the rest is escaped. */
const formulaHtml = ({ name, attributes, children }: FormulaNode, words = ""): string =>
  `<${name}${attributes.map(([key, value]) => ` ${key}="${escapeAttribute(value)}"`).join("")}${
    words && ` aria-label="${escapeAttribute(words)}"`
  }>${children
    .map((child) => (typeof child === "string" ? escapeText(child) : formulaHtml(child)))
    .join("")}</${name}>`;

/** A state as cells: its elements as the pane makes them (`view-cells.ts`). */
const drawnHtml = ({ tag, look, isSilent, isItems, children }: DrawnCell, lang: string): string =>
  `<${tag}${look && ` class="${look}"`}${isItems ? lang : ""}${isSilent ? ' aria-hidden="true"' : ""}>${children
    .map((child) => (typeof child === "string" ? escapeText(child) : drawnHtml(child, lang)))
    .join("")}</${tag}>`;

/** A value of a program's state, as the pane draws it (`view-state.ts`). */
const stateHtml = ({ name, value, was, note }: StateCell): string => {
  const [tag, changed] = was === undefined ? ["span", ""] : ["strong", " pg-state-changed"];
  return `<li class="pg-state-cell${changed}">${[
    name && `<span class="pg-state-name">${escapeText(name)}</span>`,
    `<${tag} class="pg-state-value">${escapeText(value)}</${tag}>`,
    note && `<span class="pg-state-note">${escapeText(note)}</span>`,
    was && `<del class="pg-state-was">${escapeText(was)}</del>`,
  ]
    .filter(Boolean)
    .join(" ")}</li>`;
};

/** One checked item as HTML ("" for a kind not drawn). */
function itemHtml(
  item: Item,
  options: ItemsHtmlOptions,
  plan: ImagePlan | undefined,
  formula: FormulaNode | string | undefined,
): string {
  const words = { ...ENGLISH, ...options.words };
  /** On what holds the item's own words alone, as in the pane: the page's stay in the page's language (D266). */
  const lang = item.lang === undefined ? "" : ` lang="${escapeAttribute(item.lang)}"`;
  switch (item.kind) {
    case "text/plain":
      return textItem(String(item.data), lang);
    case "text/x-ansi": {
      const { stream, text } = item.data as KindData<"text/x-ansi">;
      const runs = parseAnsi(text)
        .map((r) =>
          r.classes
            ? `<span class="${safeClasses(r.classes)}">${escapeText(r.text)}</span>`
            : escapeText(r.text),
        )
        .join("");
      if (stream !== "stderr")
        return `<pre class="pg-item pg-item-ansi pg-stdout"${lang}>${preText(runs)}</pre>`;
      // The word is outside the program's own text, as in the pane (D185).
      return `<span class="pg-sr">${escapeText(words.errorStream)}</span><pre class="pg-item pg-item-ansi pg-stderr"${lang}>${preText(runs)}</pre>`;
    }
    case "application/vnd.playground.code+json": {
      const { language, text, mappings } =
        item.data as KindData<"application/vnd.playground.code+json">;
      const tokens = options.tokens?.(language, text);
      const name = classToken(language);
      return `<pre class="pg-item pg-item-code${mappings?.length ? " pg-mapped" : ""}"${lang}><code${name ? ` class="language-${name}"` : ""}>${codeHtml(text, { tokens })}</code></pre>`;
    }
    case "application/vnd.playground.table+json": {
      const table = item.data as KindData<"application/vnd.playground.table+json">;
      const { columns, rows } = table;
      const classes = tableClasses(table);
      const attribute = (name: string | undefined) => (name ? ` class="${name}"` : "");
      const cell = (c: (typeof rows)[number][number], i: number) => {
        const said = tableCell(c, table.null);
        return `<td${attribute(classes.cell(i, said))}>${
          said && `<bdi${attribute(c === null ? "pg-null" : undefined)}>${escapeText(said)}</bdi>`
        }</td>`;
      };
      // The first page of a long one, as the pane draws it, and how many rows there are (D194).
      const shown = rows.slice(0, PAGE_ROWS);
      const [from, to, total] = [1, shown.length, rows.length].map(String) as [
        string,
        string,
        string,
      ];
      const pages =
        shown.length < rows.length
          ? `<p class="pg-table-bar">${escapeText(
              words.tableRows.replace("{from}", from).replace("{to}", to).replace("{total}", total),
            )}${roomOf(words.tablePrevious, BUTTON)}${roomOf(words.tableNext, BUTTON)}</p>`
          : "";
      return `${pages}<table class="pg-item pg-item-table"${lang}><thead><tr>${columns
        .map(
          (c, i) =>
            `<th scope="col"${attribute(classes.head(i))}>${c && `<bdi>${escapeText(c)}</bdi>`}</th>`,
        )
        .join("")}</tr></thead><tbody>${shown
        .map((r) => `<tr>${r.map(cell).join("")}</tr>`)
        .join("")}</tbody></table>`;
    }
    case "application/vnd.playground.diagnostics+json":
      return `<ul class="pg-item pg-item-diagnostics">${(item.data as Diagnostic[])
        .map((d) => {
          // The page's view makes a link of a code that a page describes; here it is text (D169).
          const code = String(d.code ?? "");
          const word = severityWord(words[SAID[d.severity ?? 1] ?? "error"], d.message);
          return `<li class="pg-severity-${SEVERITY[d.severity ?? 1]}"><span class="pg-place">${d.range.start.line + 1}:${d.range.start.character + 1}</span> ${word && `<span class="pg-severity">${escapeText(word)}</span> `}<bdi class="pg-message"${lang}>${escapeText(d.message)}</bdi>${code && ` <bdi class="pg-diagnostic-code">${escapeText(code)}</bdi>`}</li>`;
        })
        .join("")}</ul>`;
    case "application/vnd.playground.verdicts+json": {
      const verdicts = item.data as KindData<"application/vnd.playground.verdicts+json">;
      const { passed, total } = tallyOf(verdicts);
      // From three on, as the pane counts them (`view-verdicts.ts`).
      const count =
        total < 3
          ? ""
          : `<p class="pg-note-line">${escapeText(
              words.testsPassed
                .replace("{passed}", String(passed))
                .replace("{total}", String(total)),
            )}</p>`;
      const said = (word: "passed" | "failed") =>
        `<span class="pg-sr">${escapeText(words[word])}</span>`;
      return `${count}<ul class="pg-item pg-item-verdicts">${verdicts
        .map((v) => {
          const [look, mark, word] =
            v.skipped !== undefined
              ? ["pg-skip", "–", ` <span>${escapeText(words.skipped)}</span>`]
              : v.ok
                ? ["pg-ok", "✓", said("passed")]
                : ["pg-fail", "✗", said("failed")];
          const why = [v.skipped, v.message]
            .map(
              (text) =>
                text &&
                `<pre class="pg-verdict-message"><bdi${lang}>${escapeText(text)}</bdi></pre>`,
            )
            .join("");
          return `<li class="${look}"><span class="pg-verdict" aria-hidden="true">${mark}</span>${word} <bdi${lang}>${escapeText(v.name)}</bdi>${why}${verdictValues(v, words, lang)}</li>`;
        })
        .join("")}</ul>`;
    }
    case "application/vnd.playground.tree+json": {
      let more = false;
      const nodes = treeHtml(item.data as Tree, 1, () => {
        more = true;
      });
      const cut = more
        ? `<p class="pg-note-line">${escapeText(words.treeShown.replace("{count}", String(TREE_LEVELS)))}</p>`
        : "";
      return `<ul class="pg-item pg-item-tree"${lang}>${nodes}</ul>${cut}`;
    }
    case "application/vnd.playground.graph+json":
    case "application/vnd.playground.goals+json":
      return textItem(itemsToText([item]), lang);
    case "image/png":
    case "image/jpeg":
    case "image/webp": {
      const { base64, alt, width, height } = item.data as KindData<ImageKind>;
      const text =
        alt === "" ? "" : `<p class="pg-item pg-item-image"${lang}>${escapeText(alt)}</p>`;
      if (!plan?.fits)
        return plan?.size && words.imageTooLarge
          ? `${text}<p class="pg-note-line">${escapeText(words.imageTooLarge)}</p>`
          : text;
      const src = options.imageUrl?.({ kind: item.kind, base64 });
      if (src === undefined) return text;
      // The box the page's view gives it: the item's, else the file's.
      const box = width === undefined || height === undefined ? plan.size : { width, height };
      const img = (its: string) =>
        `<img class="${its}pg-item-image" src="${escapeAttribute(src)}" alt="${escapeAttribute(alt)}" width="${box.width}" height="${box.height}"${lang}>`;
      const beside = linesBeside(alt, item.text).map((line) => `<p>${escapeText(line)}</p>`);
      return beside.length === 0
        ? img("pg-item ")
        : `<div class="pg-item">${img("")}<div class="pg-sr"${lang}>${beside.join("")}</div></div>`;
    }
    case "application/mathml+xml": {
      const { alt } = item.data as KindData<"application/mathml+xml">;
      return `<div class="pg-item pg-item-formula"${lang}>${
        typeof formula === "object" ? formulaHtml(formula, oneLine(alt)) : escapeText(alt)
      }</div>`;
    }
    case "application/vnd.playground.state+json":
      if (options.view === "cells") {
        const unused = (count: number) => words.stateUnused.replace("{count}", String(count));
        return `<div class="pg-item pg-item-cells">${drawnHtml(drawCells(item.data as State, unused), lang)}</div>`;
      }
      return `<div class="pg-item pg-item-state"${lang}>${(item.data as State).groups
        .map(
          (group) =>
            `<div class="${stateGroupClass(group)}">${
              group.title
                ? `<p class="pg-state-title"><bdi>${escapeText(group.title)}</bdi></p>`
                : ""
            }<ul class="pg-state-cells">${group.cells.map(stateHtml).join("")}</ul></div>`,
        )
        .join("")}</div>`;
    case "application/vnd.playground.trace+json": {
      // As the pane draws it: the bar's row, the step it opens at, where the steps end. The row is a
      // `<details>` that holds the steps (the first of them, up to `TRACE_STEPS`), so that they read
      // with no script and add no height to the page until the reader opens them (D80, D198).
      const {
        steps,
        more,
        start = 0,
      } = item.data as KindData<"application/vnd.playground.trace+json">;
      const place = (i: number) =>
        escapeText(
          words.traceStep.replace("{n}", String(i + 1)).replace("{total}", String(steps.length)),
        );
      const title = (step: (typeof steps)[number]) =>
        step.title === undefined
          ? ""
          : ` <bdi class="pg-step-title"${lang}>${escapeText(step.title)}</bdi>`;
      const body = (step: (typeof steps)[number]) =>
        step.items.map((it) => itemHtml(it as Item, options, undefined, undefined)).join("");
      const shown = steps.slice(0, TRACE_STEPS);
      const list = shown
        .map(
          (step, i) =>
            `<li><p class="pg-step-head"><span class="pg-step-place">${place(i)}</span>${title(step)}</p>${body(step)}</li>`,
        )
        .join("");
      const cut =
        shown.length < steps.length
          ? `<p class="pg-note-line">${escapeText(
              words.traceShown
                .replace("{count}", String(shown.length))
                .replace("{total}", String(steps.length)),
            )}</p>`
          : "";
      const first = steps[start] as (typeof steps)[number];
      return (
        `<div class="pg-item pg-item-trace"><details class="pg-trace-all"><summary>${escapeText(words.traceLabel)}</summary><ol>${list}</ol>${cut}</details>` +
        `<p class="pg-trace-place"><span class="pg-step-place">${place(start)}</span>${title(first)}</p>${body(first)}` +
        `${more === undefined ? "" : `<p class="pg-note-line">${escapeText(words.traceMore)}</p>`}</div>`
      );
    }
    case "audio/wav": {
      // The row of its bar is kept by the sheet (D80): no page without scripts plays it.
      const sound = item.data as Sound;
      // In a part with the view of its wave the words are what is there without scripts, in the room of the wave.
      const wave = options.view === "wave";
      const said = wave ? "" : escapeText(transcriptOf(sound));
      const names = ((wave && sound.tracks) || [])
        // One without a name keeps its row.
        .map(({ title }) =>
          title ? `<li dir="auto">${escapeText(title)}</li>` : '<li aria-hidden="true"></li>',
        )
        .join("");
      return `<div class="pg-item pg-item-sound${wave ? " pg-item-wave" : ""}"${lang}><p class="pg-sound-alt" dir="auto">${escapeText(sound.alt)}</p>${
        said.trim() && `<p class="pg-sound-text" dir="auto">${said}</p>`
      }${names && `<ul class="pg-wave-names">${names}</ul>`}</div>`;
    }
    case "application/vnd.playground.file+json": {
      const { name } = item.data as KindData<"application/vnd.playground.file+json">;
      // Its size is told as wide as most are.
      return `<p class="pg-item pg-item-file"><bdi>${escapeText(fileName(name))}</bdi>${roomOf("000 kB")}${roomOf(words.download, BUTTON)}</p>`;
    }
    case "application/vnd.playground.canvas+json": {
      const { alt } = item.data as KindData<"application/vnd.playground.canvas+json">;
      return `<p class="pg-item pg-item-canvas">${escapeText(alt)}</p>`;
    }
    case "image/svg+xml": {
      // In the page's colours, which only the view knows (D39): here is its place, and the words for it.
      const svg = String(item.data);
      const size = svgSize(svg);
      const said = item.text || svgTitle(svg);
      if (!size) return said ? textItem(said, lang) : "";
      const width = size.width === undefined ? "" : ` width="${size.width}"`;
      const place = `<svg class="pg-item-svg pg-picture-place" aria-hidden="true"${width} viewBox="0 0 ${size.box.join(" ")}"></svg>`;
      const words = said ? `<span class="pg-picture-words"${lang}>${escapeText(said)}</span>` : "";
      return `<div class="pg-item">${place}${words}</div>`;
    }
    default:
      // HTML, a package's own kind or one of a later version: a frame draws it, or nothing.
      return item.text ? textItem(item.text, lang) : "";
  }
}

const textItem = (text: string, lang: string): string =>
  `<pre class="pg-item pg-item-text"${lang}>${preText(escapeText(text))}</pre>`;

/**
 * An output's items as HTML, ops applied (`applyItems`), each item checked
 * first (`checkItem`; an invalid one draws nothing). The classes are the
 * ones the element's output pane uses (`pg-item pg-item-text`, …), so one
 * stylesheet serves both.
 */
export function itemsToHtml(items: readonly unknown[], options: ItemsHtmlOptions = {}): string {
  const checked: Item[] = [];
  for (const raw of items) {
    let item: Item | string;
    try {
      item = checkItem(raw);
    } catch {
      continue;
    }
    if (typeof item !== "string") checked.push(item);
  }
  const shown = applyItems([], checked);
  const images = planImages(shown);
  const formulas = planFormulas(shown);
  return shown
    .map((item) => itemHtml(item, options, images.get(item), formulas.get(item)))
    .join("");
}
