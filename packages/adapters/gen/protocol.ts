/**
 * Prints the tables of methods in `docs/protocol.md` from the protocol's table (`METHOD`,
 * docs/plan.md D133), each between its markers: the connection's and the language server's
 * methods in §4 (`lsp-methods`), the outputs' in §5.2 (`output-methods`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { METHOD, type Method } from "../../protocol/index.ts";

const file = join(import.meta.dirname, "..", "..", "..", "docs", "protocol.md");

/** One table: who sends each method, a request or a notification, its worker and its feature. */
export function methodsTable(rows: readonly Method[]): string {
  const line = ({ name, from, kind, role, feature }: Method) =>
    `| \`${name}\` | ${from} | ${kind} | ${role === "every" ? "every worker" : `\`${role}\``} | ${
      feature ? `\`${feature.name}\`, named by the ${feature.side}` : "none"
    } |`;
  return [
    "| Method | Sent by | Kind | Worker | Feature |",
    "|---|---|---|---|---|",
    ...rows.map(line),
  ].join("\n");
}

/** The tables, by the name of their markers, and the methods each holds: every method once. */
const TABLES: readonly [string, (row: Method) => boolean][] = [
  ["lsp-methods", (row) => row.role !== "outputs"],
  ["output-methods", (row) => row.role === "outputs"],
];

/** `docs/protocol.md` with each table between its markers. */
export function protocolMarkdown(md = readFileSync(file, "utf8")): string {
  let out = md;
  for (const [name, holds] of TABLES) {
    const begin = `<!-- ${name}:begin -->`;
    const end = `<!-- ${name}:end -->`;
    const from = out.indexOf(begin);
    const to = out.indexOf(end);
    if (from < 0 || to < from) throw new Error(`docs/protocol.md: no ${name} markers`);
    const rows = Object.values<Method>(METHOD).filter(holds);
    out = `${out.slice(0, from)}${begin}\n${methodsTable(rows)}\n${out.slice(to)}`;
  }
  return out;
}
