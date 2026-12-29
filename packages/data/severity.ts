// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The page's word for a problem's severity, "Warning:" say, as it stands before the message (docs/plan.md D185).
 * It is empty where the message begins with that word itself, as some compilers' do ("Warning 8: …"): the reader
 * would meet it twice. The word counts in the page's language, whatever its case, and only as a whole one.
 */
export function severityWord(word: string, message: string): string {
  const bare = word.replace(/[^\p{L}\p{M}]+$/u, "");
  const begins = message.slice(0, bare.length).toLowerCase() === bare.toLowerCase();
  return begins && !/^[\p{L}\p{M}]/u.test(message.slice(bare.length)) ? "" : word;
}
