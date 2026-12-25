// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * An output's items as Markdown (docs/plan.md D65): a readable copy for a
 * host that keeps a document of its own (a chat's message, a note), the same
 * in every host. One way only: Markdown loses what items carry (graphs'
 * layout, buttons, refs, links to the code), so a host stores the items
 * themselves as JSON, which `seed` and `<paidia-output>` take back.
 *
 *   text, ANSI        a fenced block (ANSI's escapes removed)
 *   code              a fenced block in its language
 *   table             a GFM table
 *   tree              a nested list
 *   graph             a list of its edges (and of nodes with none, or with a label of several lines)
 *   diagnostics       a list: place, severity, message
 *   verdicts          a list: ✓, ✗ or "– Skipped:", name, message, what was expected and what came
 *   PNG, JPEG, WebP   a line with its text alternative (never the image: it has no address)
 *   file              a line with its name (never its content)
 *   formula           its words
 *   trace             each step as a bold line (its place and title), then its items as blocks (D198)
 *   SVG, HTML, others the item's `text` as a fenced block, else a line naming the kind (no markup is copied)
 */
import type { Diagnostic, Item, KindData, Tree } from "../protocol/outputs.ts";
import { applyItems } from "../protocol/items.ts";
import { itemsToText, reasons } from "../protocol/items-text.ts";
import { tableCell } from "../protocol/table-cell.ts";
import { fileName } from "./file-name.ts";
import type { ImageKind } from "./images.ts";

/** A fence longer than any run of backticks in `text`. */
function fenced(text: string, language = ""): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}${language}\n${text.replace(/\n$/, "")}\n${fence}`;
}

/** Text as it reads in a Markdown paragraph or table cell: its markup escaped. */
function inline(text: string): string {
  return text.replace(/[\\`*_[\]<>|#]/g, (c) => `\\${c}`).replace(/\r?\n/g, " ");
}

function tree(node: Tree, depth = 0): string[] {
  return [
    `${"  ".repeat(depth)}- ${inline(node.label)}`,
    ...(node.children ?? []).flatMap((child) => tree(child, depth + 1)),
  ];
}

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
      const width = Math.max(columns.length, ...rows.map((r) => r.length), 1);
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
      const { nodes, edges } = item.data as KindData<"application/vnd.playground.graph+json">;
      const label = new Map(nodes.map((n) => [n.id, n.label.split(/\r?\n/)[0]]));
      const named = (id: string) => inline(label.get(id) ?? id);
      const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
      return [
        ...edges.map(
          (e) => `- ${named(e.from)} → ${named(e.to)}${e.label ? ` (${inline(e.label)})` : ""}`,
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
