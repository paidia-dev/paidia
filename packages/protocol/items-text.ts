// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The text form of an output's items (docs/protocol.md §5.3, "How items print"): what the
 * conformance kit compares with an example's `expected`, and Copy of an output puts on the
 * clipboard. A module of its own: a page that never prints items as text does not load it.
 */
import { parseAnsi } from "./ansi.ts";
import type { Goals } from "./goals.ts";
import { applyItems } from "./items.ts";
import type { Diagnostic, Item, KindData, Tree } from "./outputs.ts";
import { tableCell } from "./table-cell.ts";

const SEVERITY = ["", "error", "warning", "info", "hint"] as const;

/** A line of text, ended by a line break. */
const line = (text: string) => (text.endsWith("\n") ? text : `${text}\n`);

/** Why a verdict is bad: why it was skipped, its message, and what was expected and what came. */
export function reasons({
  skipped,
  message,
  expected,
  got,
}: KindData<"application/vnd.playground.verdicts+json">[number]): string[] {
  const values = [
    ...(expected === undefined ? [] : [`expected ${expected}`]),
    ...(got === undefined ? [] : [`got ${got}`]),
  ];
  return [skipped, message, values.join(", ")].filter(
    (why) => why !== undefined && why !== "",
  ) as string[];
}

/** A verdict as a line: how it went, its name and why. */
function verdictLine(v: KindData<"application/vnd.playground.verdicts+json">[number]): string {
  if (v.ok) return `ok ${v.name}\n`;
  return `${v.skipped === undefined ? "FAIL" : "SKIP"} ${[v.name, ...reasons(v)].join(": ")}\n`;
}

/** One item as text (docs/protocol.md §5.3, "How items print"). */
function printed(item: Item): string {
  switch (item.kind) {
    case "text/plain":
      return String(item.data);
    case "text/x-ansi":
      return parseAnsi((item.data as KindData<"text/x-ansi">).text)
        .map((run) => run.text)
        .join("");
    case "application/vnd.playground.code+json":
      return line((item.data as KindData<"application/vnd.playground.code+json">).text);
    case "application/mathml+xml":
      return line((item.data as KindData<"application/mathml+xml">).alt);
    case "application/vnd.playground.table+json": {
      const table = item.data as KindData<"application/vnd.playground.table+json">;
      const rows = table.rows.map((row) => row.map((cell) => tableCell(cell, table.null)));
      return [table.columns, ...rows].map((row) => `${row.join("\t")}\n`).join("");
    }
    case "application/vnd.playground.tree+json": {
      const walk = (node: Tree, depth: number): string =>
        `${"  ".repeat(depth)}${node.label}\n${(node.children ?? []).map((c) => walk(c, depth + 1)).join("")}`;
      return walk(item.data as Tree, 0);
    }
    case "application/vnd.playground.graph+json": {
      const { nodes, edges } = item.data as KindData<"application/vnd.playground.graph+json">;
      // A label of several lines is named by its first, and printed whole below.
      const first = (label: string) => label.split(/\r?\n/)[0] as string;
      const label = new Map(nodes.map((n) => [n.id, first(n.label)]));
      const named = (id: string) => label.get(id) ?? id;
      const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
      return [
        ...edges.map(
          (e) =>
            `${named(e.from)} -> ${named(e.to)}${e.label ? ` ${e.label.split(/\r?\n/).join(" ")}` : ""}\n`,
        ),
        ...nodes
          .filter((n) => !linked.has(n.id) || n.label.includes("\n"))
          .map((n) => line(n.label)),
      ].join("");
    }
    case "application/vnd.playground.goals+json":
      // The name, a line per hypothesis, a rule, the conclusion; a blank line between goals. Tags
      // print as nothing.
      return (item.data as Goals).goals
        .map((g) =>
          [
            ...(g.name === undefined ? [] : [line(g.name)]),
            ...g.hypotheses.map((h) => line(`${h.names.join(" ")} : ${h.type.text}`)),
            "====\n",
            line(g.conclusion.text),
          ].join(""),
        )
        .join("\n");
    case "application/vnd.playground.trace+json": {
      // A line for each step, then its items.
      const { steps, more } = item.data as KindData<"application/vnd.playground.trace+json">;
      const title = (t: string | undefined) => (t === undefined ? "" : `: ${t}`);
      return `${steps
        .map(
          (step, i) =>
            `${line(`Step ${i + 1} of ${steps.length}${title(step.title)}`)}${itemsToText(step.items as Item[])}`,
        )
        .join("")}${more === undefined ? "" : line("The run has more steps than these.")}`;
    }
    case "application/vnd.playground.diagnostics+json":
      return (item.data as Diagnostic[])
        .map(
          (d) =>
            `${d.range.start.line + 1}:${d.range.start.character + 1} ${SEVERITY[d.severity ?? 1]}: ${d.message}\n`,
        )
        .join("");
    case "application/vnd.playground.verdicts+json":
      return (item.data as KindData<"application/vnd.playground.verdicts+json">)
        .map(verdictLine)
        .join("");
    default:
      // An image, a file, HTML, a package's own kind or one of a later version: its `text`, if any.
      return item.text ? line(item.text) : "";
  }
}

/**
 * The text form of an output's items, with their ops applied: the form the
 * conformance kit compares with an example's `expected`, and a server may keep
 * for search or logs. Text and ANSI (escapes removed) print as given; every
 * other kind prints whole lines (docs/protocol.md §5.3).
 */
export function itemsToText(items: readonly Item[]): string {
  return applyItems([], items).map(printed).join("");
}
