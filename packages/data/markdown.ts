// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * An output's items as Markdown (docs/plan.md D65): a readable copy for a
 * host that keeps a document of its own (a chat's message, a note), the same
 * in every host. One way only: Markdown loses what items carry (graphs'
 * layout, buttons, refs, links to the code), so a host stores the items
 * themselves as JSON, which `seed` and `<paidia-output>` take back.
 *
 * It is Markdown, not MDX: there a text's braces and a line's `import` are code, which the host's
 * generator would run. And a reader that links bare addresses, as GitHub's does, links one in a text.
 *
 *   text, ANSI        a fenced block (ANSI's escapes removed)
 *   code              a fenced block in its language
 *   table             a GFM table
 *   tree              a nested list
 *   graph             a list of its edges (and of nodes with none, or with a label of several lines)
 *   diagnostics       a list: place, severity, message
 *   verdicts          a list: ✓, ✗ or "– Skipped:", name, message, what was expected and what came
 *   PNG, JPEG, WebP   a line with its text alternative (never the image: it has no address)
 *   sound             a line with what is heard, then what is said as a fenced block (D258)
 *   file              a line with its name (never its content)
 *   formula           its words
 *   state             each group's title in bold, then a list of its values (D256)
 *   trace             each step as a bold line (its place and title), then its items as blocks (D198)
 *   SVG, HTML, others the item's `text` as a fenced block, else a line naming the kind (no markup is copied)
 */
import type { Diagnostic, Item, KindData, Tree } from "../protocol/outputs.ts";
import { applyItems } from "../protocol/items.ts";
import { itemsToText, reasons, treeRows } from "../protocol/items-text.ts";
import { type Sound, transcriptOf } from "../protocol/sound.ts";
import { type State, stateLine } from "../protocol/state.ts";
import { tableCell } from "../protocol/table-cell.ts";
import { fileName } from "./file-name.ts";
import type { ImageKind } from "./images.ts";

/** A fence longer than any run of backticks in `text`. */
function fenced(text: string, language = ""): string {
  let longest = 0;
  for (const [run] of text.matchAll(/`+/g)) longest = Math.max(longest, run.length);
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}${language}\n${text.replace(/\n$/, "")}\n${fence}`;
}

/** What is markup wherever it stands: an entity's `&` too, and `|`, which makes a table of two lines. */
const MARKUP = /[\\`*_~[<|]|&(?=#?\w{1,32};)/g;

/**
 * What begins a block at the start of a line, or of an item of a list: a heading, a quote, an item
 * (`-`, `+`, `1.`, `1)`), a rule or the line under a heading (`---`, `===`).
 */
const BLOCK = /^(?:[#>]|[-+](?=\s|$)|-(?=[-\s]+$)|=(?==*$)|\d{1,9}(?=[.)](?:\s|$)))/;

/**
 * Text as it reads in one line of Markdown, wherever that line puts it: its markup is escaped, a line
 * break is a blank, and the blanks around it go, which could make it a block of code.
 */
function inline(text: string): string {
  return text
    .replace(/\r\n?|\n/g, " ")
    .trim()
    .replace(MARKUP, "\\$&")
    .replace(BLOCK, (start) => (/\d/.test(start) ? `${start}\\` : `\\${start}`));
}

const tree = (root: Tree): string[] =>
  treeRows(root).map(({ node, indent }) => `${indent}- ${inline(node.label)}`);

const SEVERITY = ["", "error", "warning", "info", "hint"] as const;

function diagnostic(d: Diagnostic): string {
  const at = `${d.range.start.line + 1}:${d.range.start.character + 1}`;
  return `- ${at} ${SEVERITY[d.severity ?? 1]}: ${inline(d.message)}`;
}

function one(item: Item): string {
  switch (item.kind) {
    case "text/plain":
      return fenced(itemsToText([item]), "text");
    case "text/x-ansi":
      return fenced(itemsToText([item]), "text");
    case "application/vnd.playground.code+json": {
      const { language } = item.data as KindData<"application/vnd.playground.code+json">;
      return fenced(itemsToText([item]), /^[\w+-]+$/.test(language) ? language : "");
    }
    case "application/vnd.playground.table+json": {
      const table = item.data as KindData<"application/vnd.playground.table+json">;
      const { columns } = table;
      const rows = table.rows.map((row) => row.map((cell) => tableCell(cell, table.null)));
      const width = rows.reduce((most, row) => Math.max(most, row.length), columns.length || 1);
      const head = Array.from({ length: width }, (_, i) => inline(columns[i] ?? ""));
      return [
        `| ${head.join(" | ")} |`,
        `|${" --- |".repeat(width)}`,
        ...rows.map(
          (r) => `| ${Array.from({ length: width }, (_, i) => inline(r[i] ?? "")).join(" | ")} |`,
        ),
      ].join("\n");
    }
    case "application/vnd.playground.tree+json":
      return tree(item.data as Tree).join("\n");
    case "application/vnd.playground.graph+json": {
      const graph = item.data as KindData<"application/vnd.playground.graph+json">;
      const { nodes, edges } = graph;
      const joined = graph.directed === false ? "—" : "→";
      const label = new Map(nodes.map((n) => [n.id, n.label.split(/\r?\n/)[0]]));
      const named = (id: string) => inline(label.get(id) ?? id);
      const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
      return [
        ...edges.map(
          (e) =>
            `- ${named(e.from)} ${joined} ${named(e.to)}${e.label ? ` (${inline(e.label)})` : ""}`,
        ),
        ...nodes
          .filter((n) => !linked.has(n.id) || n.label.includes("\n"))
          .map((n) => `- ${inline(n.label)}`),
      ].join("\n");
    }
    case "application/vnd.playground.diagnostics+json":
      return (item.data as Diagnostic[]).map(diagnostic).join("\n");
    case "application/vnd.playground.verdicts+json":
      return (item.data as KindData<"application/vnd.playground.verdicts+json">)
        .map(
          (v) =>
            `- ${v.ok ? "✓" : v.skipped === undefined ? "✗" : "– Skipped:"} ${[v.name, ...reasons(v)].map(inline).join(": ")}`,
        )
        .join("\n");
    case "image/svg+xml":
      return item.text ? fenced(item.text, "text") : "*(an image)*";
    case "image/png":
    case "image/jpeg":
    case "image/webp": {
      const { alt } = item.data as KindData<ImageKind>;
      return alt.trim() === "" ? "*(an image)*" : `*(an image: ${inline(alt)})*`;
    }
    case "application/mathml+xml":
      return inline((item.data as KindData<"application/mathml+xml">).alt);
    case "application/vnd.playground.state+json":
      return (item.data as State).groups
        .flatMap(({ title, cells }) => [
          ...(title ? [`**${inline(title)}**`] : []),
          ...(cells.length > 0 ? [cells.map((c) => `- ${inline(stateLine(c))}`).join("\n")] : []),
        ])
        .join("\n\n");
    case "application/vnd.playground.trace+json": {
      const { steps, more } = item.data as KindData<"application/vnd.playground.trace+json">;
      return [
        ...steps.map((step, i) =>
          [
            `**Step ${i + 1} of ${steps.length}${step.title === undefined ? "" : `: ${inline(step.title)}`}**`,
            itemsToMarkdown(step.items as Item[]),
          ]
            .filter((block) => block !== "")
            .join("\n\n"),
        ),
        ...(more === undefined ? [] : ["*(The run has more steps than these.)*"]),
      ].join("\n\n");
    }
    case "audio/wav": {
      const sound = item.data as Sound;
      const said = transcriptOf(sound);
      return `*(a sound: ${inline(sound.alt)})*${said.trim() === "" ? "" : `\n\n${fenced(said, "text")}`}`;
    }
    case "application/vnd.playground.file+json": {
      const { name } = item.data as KindData<"application/vnd.playground.file+json">;
      return `*(a file: ${inline(fileName(name))})*`;
    }
    case "application/vnd.playground.canvas+json":
      return `*(a canvas: ${inline((item.data as KindData<"application/vnd.playground.canvas+json">).alt)})*`;
    default:
      return item.text ? fenced(item.text, "text") : `*(an output of kind ${inline(item.kind)})*`;
  }
}

/** The items an output shows (their ops applied), as Markdown blocks separated by blank lines. */
export function itemsToMarkdown(items: readonly Item[]): string {
  return applyItems([], items)
    .map(one)
    .filter((block) => block !== "")
    .join("\n\n");
}
