/**
 * Prints parts of `docs/protocol.md` from the protocol's table (`METHOD`, docs/plan.md D133), each
 * between its markers: the connection's and the language server's methods in §4 (`lsp-methods`), the
 * outputs' in §5.2 (`output-methods`), and there the members of a run (`produce-params`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { METHOD, type Method, type ProduceParams } from "../../protocol/index.ts";
import type { JsonSchema } from "../../protocol/schema.ts";
import { json } from "../../protocol/schema-json.ts";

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

type Notes<T> = { readonly [K in keyof Required<T>]: string };

/** What each member of a run is: one that the schema gains has no line here until it is written. */
const PRODUCE: Notes<ProduceParams> = {
  output: "a declared id",
  textDocument: "the open document, and the text to run where that is another",
  trigger: "what asks for it (§5.1)",
  range: "when the output needs one",
  tests: "the page's tests for its exercise",
  args: "the page's parameters for this run (a seed, a count)",
  stdin: "the reader's input text, at most 1 MiB; the output `takes` it",
  argv: "the program's arguments, at most 64 of 4 KiB each; the output `takes` it",
  options: "option id → value id, each option that the output declares",
  session: "the session the run continues; the output declares `session`",
};
const DOCUMENT: Notes<ProduceParams["textDocument"]> = {
  uri: "",
  text: "the text to run, where it is not the open document's",
  firstLine: "with `text`: its line (from 0) where the reader's code starts",
};

/** A schema as the type a reader of the page knows. */
function typeOf(schema: JsonSchema): string {
  if (Array.isArray(schema["enum"]))
    return schema["enum"].map((v) => JSON.stringify(v)).join(" | ");
  if (schema["type"] === "integer") return "number";
  if (schema["type"] === "array") return `${typeOf(schema["items"] as JsonSchema)}[]`;
  if (schema["type"] !== "object") return String(schema["type"] ?? "unknown");
  const { properties, additionalProperties } = schema;
  if (additionalProperties)
    return `{ [id: string]: ${typeOf(additionalProperties as JsonSchema)} }`;
  if (Object.keys(properties as object).join() === "start,end") return "Range";
  throw new Error("no type for an object with members of its own");
}

/** The members of an object schema, a line each, with their notes. */
function members(schema: JsonSchema, notes: Readonly<Record<string, string>>, depth = 1): string[] {
  const required = schema["required"] as readonly string[];
  const pad = "  ".repeat(depth);
  return Object.entries(schema["properties"] as Record<string, JsonSchema>).flatMap(
    ([name, of]) => {
      const key = `${pad}${name}${required.includes(name) ? "" : "?"}: `;
      const note = notes[name] ? `// ${notes[name]}` : "";
      if (name !== "textDocument")
        return [`${`${key}${typeOf(of)};`.padEnd(40)} ${note}`.trimEnd()];
      return [`${`${key}{`.padEnd(40)} ${note}`, ...members(of, DOCUMENT, depth + 1), `${pad}};`];
    },
  );
}

/** What a run carries, as `docs/protocol.md` §5.2 shows it. */
export const produceBlock = (): string =>
  [
    "```ts",
    "params: {",
    ...members(json(METHOD.produce.params), PRODUCE),
    "}",
    'result: { status: "ok" | "error"; items?: Item[] }',
    "```",
  ].join("\n");

const tableOf = (holds: (row: Method) => boolean) => () =>
  methodsTable(Object.values<Method>(METHOD).filter(holds));

/** What is printed, by the name of its markers. The tables hold every method once. */
const PRINTED: readonly [string, () => string][] = [
  ["lsp-methods", tableOf((row) => row.role !== "outputs")],
  ["output-methods", tableOf((row) => row.role === "outputs")],
  ["produce-params", produceBlock],
];

/** `docs/protocol.md` with each printed part between its markers. */
export function protocolMarkdown(md = readFileSync(file, "utf8")): string {
  let out = md;
  for (const [name, print] of PRINTED) {
    const begin = `<!-- ${name}:begin -->`;
    const end = `<!-- ${name}:end -->`;
    const from = out.indexOf(begin);
    const to = out.indexOf(end);
    if (from < 0 || to < from) throw new Error(`docs/protocol.md: no ${name} markers`);
    out = `${out.slice(0, from)}${begin}\n${print()}\n${out.slice(to)}`;
  }
  return out;
}
