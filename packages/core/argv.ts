/**
 * The arguments of a command line (docs/plan.md D91), in a module of its own: a run that only
 * has the page's `argv` fetches this and nothing of the `input` feature.
 */

/**
 * Splits a command line, as a shell without expansion reads them: words split at
 * spaces, `'…'` literal, `"…"` with `\"` and `\\`, a backslash outside quotes takes the next
 * character. The worker gets the list; it never parses a line (docs/protocol.md §5.2).
 */
export function splitArgv(line: string): string[] {
  const out: string[] = [];
  let word = "";
  // A word is begun by any character or a pair of quotes, so `""` is an empty argument.
  let begun = false;
  let quote: string | undefined;
  const end = () => {
    if (begun) out.push(word);
    word = "";
    begun = false;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line.charAt(i);
    if (quote === "'") {
      if (c === "'") quote = undefined;
      else word += c;
    } else if (quote === '"') {
      const next = line.charAt(i + 1);
      if (c === '"') quote = undefined;
      else if (c === "\\" && (next === '"' || next === "\\")) word += line.charAt(++i);
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      begun = true;
    } else if (c === "\\" && i + 1 < line.length) {
      word += line.charAt(++i);
      begun = true;
    } else if (/\s/.test(c)) end();
    else {
      word += c;
      begun = true;
    }
  }
  end();
  return out;
}

/** The command line that `splitArgv` splits into `words`. */
export const joinArgv = (words: readonly string[]): string =>
  words
    .map((word) => (/^[^\s'"\\]+$/.test(word) ? word : `"${word.replace(/["\\]/g, "\\$&")}"`))
    .join(" ");
