/** `text` with `\n` for each `\r\n` and `\r`: what the model makes of every text it is given (D38). */
export const lineFeeds = (text: string): string =>
  text.includes("\r") ? text.replace(/\r\n?/g, "\n") : text;

/**
 * Code as written inside an element, with `lineFeeds()`: its common indentation and blank
 * first and last lines removed. The element reads its code this way, and so
 * does the build step that runs it ahead of time (packages/build/precompute.ts).
 */
export function dedent(text: string): string {
  const code = lineFeeds(text).replace(/^\s*\n/, "");
  // Linear in the length, as a stranger's text goes through here too: `/\n\s*$/` is not.
  const end = code.indexOf("\n", code.trimEnd().length);
  const lines = (end < 0 ? code : code.slice(0, end)).split("\n");
  let common = Infinity;
  for (const line of lines) if (line.trim()) common = Math.min(common, line.search(/[^ \t]/));
  return common === 0 || common === Infinity
    ? lines.join("\n")
    : lines.map((l) => l.slice(common)).join("\n");
}
