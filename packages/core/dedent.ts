/** `text` with `\n` for each `\r\n` and `\r`: what the model makes of every text it is given (D38). */
export const lineFeeds = (text: string): string =>
  text.includes("\r") ? text.replace(/\r\n?/g, "\n") : text;

/**
 * Code as written inside an element, with `lineFeeds()`: its common indentation and blank
 * first and last lines removed. The element reads its code this way, and so
 * does the build step that runs it ahead of time (packages/build/precompute.ts).
 */
export function dedent(text: string): string {
  const lines = lineFeeds(text)
    .replace(/^\s*\n/, "")
    .replace(/\n\s*$/, "")
    .split("\n");
  const indents = lines.filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)?.[0].length ?? 0);
  const common = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(common)).join("\n");
}
