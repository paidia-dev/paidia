/**
 * Server edits as changes of the reader's code (docs/plan.md D85, D213). The document may hold text
 * around the code that the reader cannot change: the setup and the prelude before it, a text after it.
 * Servers answer with the smallest edits or with the whole document written anew, so an answer that
 * reaches such a text counts by what it makes of the document, not by its ranges. The caller says what
 * the text around the code may be afterwards:
 *
 * - `"kept"`, for a rename, a fix or what a completion adds: as it was. Half of such an answer would
 *   break the program.
 * - `"respaced"`, for a formatted document: all it held, in its order, with other spaces and line
 *   breaks. The code is then what stands between, and the new spacing around it is left out. Where a
 *   formatter changes more there (a semicolon, sorted imports), nobody can say where the code ends:
 *   a guess would lose a line of the reader's, or take one of the prelude's for theirs.
 *
 * Anything else refuses the whole answer. What is taken is cut to the lines, and within them the
 * places, that differ: the cursor and the marks beside them stay where they are.
 */
import { offsetAt } from "../../protocol/text.ts";
import { applyTextChanges, checkChanges, diffText, type TextChange } from "../changes.ts";
import { lineFeeds } from "../dedent.ts";
import { type DiffLine, diffLines } from "../diff.ts";
import type { TextEdit } from "./shape.ts";

/** What an answer may make of the text around the code (the module's header). */
export type Around = "kept" | "respaced";

/**
 * `edits` of `document` as changes of the reader's code, which stands at `code` in it, in the code's own
 * offsets. Null if the answer is refused, or its edits overlap.
 */
export function codeChanges(
  document: string,
  code: { readonly from: number; readonly to: number },
  edits: readonly TextEdit[],
  around: Around,
): TextChange[] | null {
  const changes = edits
    .map((e) => ({
      from: offsetAt(document, e.range.start),
      to: offsetAt(document, e.range.end),
      insert: lineFeeds(e.newText),
    }))
    .map((c) => (c.from <= c.to ? c : { ...c, from: c.to, to: c.from }))
    // Stable: inserts at one place keep the server's order.
    .sort((a, b) => a.from - b.from || a.to - b.to);
  try {
    checkChanges(changes, document.length);
  } catch {
    return null;
  }
  const own = document.slice(code.from, code.to);
  let made: TextChange[];
  // An insertion at either end is the code's.
  if (changes.every((c) => c.from >= code.from && c.to <= code.to))
    made = changes.map((c) => ({ ...c, from: c.from - code.from, to: c.to - code.from }));
  else {
    const after = applyTextChanges(document, changes);
    const [above, below] = [document.slice(0, code.from), document.slice(code.to)];
    const insert =
      around === "kept" ? between(above, below, after) : respaced(above, own, below, after);
    if (insert === undefined) return null;
    made = [{ from: 0, to: own.length, insert }];
  }
  return made.flatMap((c) => reduced(own.slice(c.from, c.to), c));
}

/** What stands in `after` between `above` and `below` as they were; undefined if they are not there. */
function between(above: string, below: string, after: string): string | undefined {
  return after.length >= above.length + below.length &&
    after.startsWith(above) &&
    after.endsWith(below)
    ? after.slice(above.length, after.length - below.length)
    : undefined;
}

/**
 * The code in `after`, a formatter's document: the lines between those that hold what `above` holds
 * and those that hold what `below` holds, spaces and line breaks aside. Then every word of the texts
 * around the code is outside these lines, and nothing else is. Undefined if no whole lines hold just
 * that.
 */
function respaced(above: string, own: string, below: string, after: string): string | undefined {
  const lines = after.split("\n");
  const start = wholeLines(lines, above, 1);
  const end = wholeLines(lines, below, -1);
  if (start === undefined || end === undefined || start + end > lines.length) return undefined;
  const now = lines.slice(start, lines.length - end);
  // Beside a text around it the code keeps the blank lines it had, or the fewer that are left. The others
  // are that text's own or the formatter's between the two, and a second format would add them again.
  const mine = own.split("\n");
  if (above !== "") now.splice(0, Math.max(0, blanks(now, 1) - blanks(mine, 1)));
  if (below !== "") now.splice(now.length - Math.max(0, blanks(now, -1) - blanks(mine, -1)));
  return now.join("\n");
}

/** How many blank lines `lines` starts with (`step` 1) or ends with (-1). */
function blanks(lines: readonly string[], step: 1 | -1): number {
  let n = 0;
  while (n < lines.length && !lines.at(step === 1 ? n : -1 - n)?.trim()) n++;
  return n;
}

/**
 * How many of `lines`, from the first on (`step` 1) or from the last back (-1), hold what `text` holds
 * and no more, spaces and line breaks aside: the fewest. Undefined if `text` ends inside a line, or
 * the lines hold something else.
 */
function wholeLines(lines: readonly string[], text: string, step: 1 | -1): number | undefined {
  const solid = (of: string) => of.replace(/\s+/g, "");
  const whole = solid(text);
  /** How much of it is still to be met. */
  let left = whole.length;
  let n = 0;
  for (; left > 0; n++) {
    const line = lines.at(step === 1 ? n : -1 - n);
    if (line === undefined) return undefined;
    const met = solid(line);
    if (!(step === 1 ? whole.startsWith(met, whole.length - left) : whole.endsWith(met, left)))
      return undefined;
    left -= met.length;
  }
  return n;
}

/** `change`, which replaces `before`, as the changes of what differs, line by line. */
function reduced(before: string, change: TextChange): TextChange[] {
  const { lines } = diffLines(before.split("\n"), change.insert.split("\n"));
  const made: TextChange[] = [];
  /** Where the next line of `before` starts. */
  let at = 0;
  for (let i = 0; i < lines.length; ) {
    if (lines[i]?.kind === "same") {
      at += (lines[i++] as DiffLine).text.length + 1;
      continue;
    }
    const start = i;
    while (i < lines.length && lines[i]?.kind !== "same") i++;
    const [gone, come] = (["del", "ins"] as const).map((kind) =>
      lines.slice(start, i).flatMap((l) => (l.kind === kind ? [l.text] : [])),
    ) as [string[], string[]];
    const put = (from: number, old: string, insert: string) =>
      made.push(
        ...diffText(old, insert).map((c) => ({
          from: change.from + from + c.from,
          to: change.from + from + c.to,
          insert: c.insert,
        })),
      );
    if (gone.length === come.length)
      for (const [n, line] of gone.entries()) {
        put(at, line, come[n] as string);
        at += line.length + 1;
      }
    else if (gone.length > 0 && come.length > 0) {
      const old = gone.join("\n");
      put(at, old, come.join("\n"));
      at += old.length + 1;
    } else {
      // Whole lines come or go with a line break: the one after them, at the text's end the one before.
      const text = [...gone, ...come].join("\n");
      const last = at + (gone.length > 0 ? text.length : -1) >= before.length;
      const whole = last ? `\n${text}` : `${text}\n`;
      const from = last ? at - 1 : at;
      made.push({
        from: change.from + from,
        to: change.from + from + (gone.length > 0 ? whole.length : 0),
        insert: gone.length > 0 ? "" : whole,
      });
      if (gone.length > 0) at += text.length + 1;
    }
  }
  return made;
}
