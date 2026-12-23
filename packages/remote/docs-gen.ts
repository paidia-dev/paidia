// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Prints the tables of docs/remote.md between their markers: the settings (./settings.ts), the
 * limits (./limits.ts) and the commands (./commands.ts).
 *
 *   node packages/remote/docs-gen.ts          check them
 *   node packages/remote/docs-gen.ts --write  rewrite them
 */
import { readFile, writeFile } from "node:fs/promises";
import { type Command, usageOf } from "../build/cli-table.ts";
import { COMMANDS, PROGRAM } from "./commands.ts";
import { JAIL_LIMITS, LIMITS } from "./limits.ts";
import { SETTINGS, type Setting } from "./settings.ts";

/** A table's cell: a bar would end it. */
const cell = (text: string) => text.replaceAll("|", "\\|");
const table = (head: string[], rows: string[][]) =>
  [head, head.map(() => "---"), ...rows.map((row) => row.map(cell))]
    .map((row) => (row[0] === "---" ? `|${row.join("|")}|` : `| ${row.join(" | ")} |`))
    .join("\n");

const settings = () =>
  table(
    ["Setting", "Option", "Default", "What it is"],
    [
      ...Object.entries(SETTINGS as Record<string, Setting>).map(([name, row]) => [
        `\`${name}\``,
        row.option === undefined
          ? "the command's words"
          : `\`--${row.option}\`${row.list ? ", repeated" : ""}`,
        row.default,
        row.description,
      ]),
      ["`limits`", "", "below", "How much one reader, one jail and the whole machine may use."],
    ],
  );

const limits = () =>
  table(
    ["Limit", "Default", "What it is"],
    Object.entries(LIMITS).map(([name, row]) => [
      `\`${name}\``,
      String(row.default),
      row.description,
    ]),
  );

const jailLimits = () =>
  table(
    ["Limit", "`defaults`", "`caps`", "What it is"],
    Object.entries(JAIL_LIMITS).map(([name, row]) => [
      `\`${name}\``,
      String(row.default),
      String(row.cap),
      row.description,
    ]),
  );

/** The commands that talk to a remote; the program's own options are the settings. */
const commands = () =>
  (COMMANDS as readonly Command[])
    .filter((row) => row.name !== "")
    .map((row) =>
      [
        `### \`paidia-remote ${row.name}\``,
        `\`\`\`text\n${usageOf(row, PROGRAM.name)}\n\`\`\``,
        row.summary,
        row.details,
        table(
          ["Option", "What it does"],
          Object.entries(row.options).map(([name, option]) => [
            `\`--${name}${option.value === undefined ? "" : ` ${option.value}`}\``,
            option.description,
          ]),
        ),
      ].join("\n\n"),
    )
    .join("\n\n");

const PARTS = {
  settings: [settings, "settings"],
  limits: [limits, "limits"],
  "jail-limits": [jailLimits, "limits"],
  commands: [commands, "commands"],
} as const;

/** `text` with each part between its markers. */
export function printed(text: string): string {
  let result = text;
  for (const [name, [body, file]] of Object.entries(PARTS)) {
    const begin = `<!-- ${name}:begin (printed by packages/remote/docs-gen.ts from packages/remote/${file}.ts) -->`;
    const end = `<!-- ${name}:end -->`;
    const from = result.indexOf(begin);
    const to = result.indexOf(end);
    if (from < 0 || to < from) throw new Error(`docs/remote.md: no markers ${begin} … ${end}`);
    result = `${result.slice(0, from)}${begin}\n\n${body()}\n\n${result.slice(to)}`;
  }
  return result;
}

if (import.meta.main) {
  const file = new URL("../../docs/remote.md", import.meta.url);
  const text = await readFile(file, "utf8");
  const next = printed(text);
  if (process.argv[2] === "--write") await writeFile(file, next);
  else if (next !== text) {
    console.error("docs/remote.md: run node packages/remote/docs-gen.ts --write");
    process.exitCode = 1;
  }
}
