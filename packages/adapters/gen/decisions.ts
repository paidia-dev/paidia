/**
 * Prints `docs/plan.md`, the index of the decisions, from the first line of each
 * `docs/decisions/D<n>.md` (docs/plan.md D144).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const directory = join(import.meta.dirname, "..", "..", "..", "docs", "decisions");

/** A decision's number and its heading after the number; throws when the two names disagree. */
export function readHeading(file: string, text: string): { number: number; title: string } {
  const number = /^D([1-9]\d*)\.md$/.exec(file)?.[1];
  const [line = ""] = text.split("\n", 1);
  const start = `# D${number}. `;
  if (number === undefined || !line.startsWith(start))
    throw new Error(`docs/decisions/${file}: a file D<n>.md opens with "# D<n>. ", its own number`);
  return { number: Number(number), title: line.slice(start.length) };
}

export function decisionsIndex(): string {
  const decisions = readdirSync(directory)
    .filter((file) => file.startsWith("D"))
    .map((file) => readHeading(file, readFileSync(join(directory, file), "utf8")))
    .sort((a, b) => a.number - b.number);
  return [
    "# The decisions",
    "",
    "Every decision of this project, printed from the first lines of the files in",
    "`docs/decisions/` (do not edit it by hand: `node packages/adapters/gen/write.ts --write`).",
    "",
    "A decision is one file, `docs/decisions/D<n>.md`: what holds, with its reason and its date. A new",
    "one takes the next free number; a number is never reused. A decision that changes an earlier one",
    "adds a paragraph that starts with **Amended** to the earlier file (D144).",
    "",
    "Texts cite `docs/plan.md` with a decision's number, a section's or a source's. Each is at:",
    "",
    "| Cited | Found in |",
    "|---|---|",
    "| D1, D2, … | `docs/decisions/D<n>.md`, linked below |",
    "| §1, §2, §4 to §10 | [`docs/decisions/background.md`](decisions/background.md), under the same numbers |",
    "| §3 | the list below |",
    "| [P1], [G2], … | the same file as the sections, under [Sources](decisions/background.md#sources) |",
    "",
    "## The list",
    "",
    ...decisions.map(({ number, title }) => `- [D${number}](decisions/D${number}.md). ${title}`),
    "",
  ].join("\n");
}
