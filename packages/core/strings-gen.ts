/**
 * Writes the table of strings in `docs/styling.md` (docs/plan.md D81): every key
 * of the English catalogue with its text and the note for translators, the
 * comment above the key in `packages/protocol/messages.ts`.
 *
 *   node packages/core/strings-gen.ts          check it
 *   node packages/core/strings-gen.ts --write  rewrite it
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { english, messageKeys } from "../protocol/messages.ts";
import { parseNotes } from "./locales-gen.ts";

const root = join(import.meta.dirname, "..", "..");

/** The note above each key of `Messages`, without its `@max N`. */
export function notes(source?: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(parseNotes(source)).map(([key, entry]) => [key, entry.note]),
  );
}

/** The table: key, English text, note. */
export function stringsTable(): string {
  const note = notes();
  const cell = (text: string) => `\`${text.replaceAll("|", "\\|")}\``;
  const rows = messageKeys.map(
    (key) => `| \`${key}\` | ${cell(english[key])} | ${note[key] ?? ""} |`,
  );
  return `| Key | English | Where and for whom |\n|---|---|---|\n${rows.join("\n")}`;
}

const BEGIN = "<!-- strings:begin -->";
const END = "<!-- strings:end -->";

/** `styling.md` with the generated table between the markers. */
export function withStrings(md: string): string {
  const from = md.indexOf(BEGIN);
  const to = md.indexOf(END);
  if (from < 0 || to < from) throw new Error("styling.md: no strings markers");
  return `${md.slice(0, from)}${BEGIN}\n${stringsTable()}\n${md.slice(to)}`;
}

if (import.meta.main) {
  const { writeFileSync } = await import("node:fs");
  const path = join(root, "docs/styling.md");
  const md = readFileSync(path, "utf8");
  const next = withStrings(md);
  if (process.argv.includes("--write")) writeFileSync(path, next);
  else if (next !== md) {
    console.error("docs/styling.md is not what strings-gen.ts generates: run it with --write");
    process.exitCode = 1;
  }
}
