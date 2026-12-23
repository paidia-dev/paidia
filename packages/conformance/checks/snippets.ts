/**
 * The snippets in a server's completions, in the conformance kit (docs/plan.md D207, docs/protocol.md
 * §4.1.1): a place that never closes goes into the reader's code as it is written, which is a mistake.
 * One in an item that says it is plain text does too, but may be meant: a shell's `${x:-y}`. That is a
 * warning.
 */
import type { CompletionItem } from "../../core/queries/shape.ts";
import { readSnippet } from "../../core/queries/snippet.ts";

/** A tab stop's braces, by the number in them: rarer in a program than `$1`, which a shell has. */
const PLACE = /\$\{\d+(?:[:|][^}]*)?\}/;

/** The first item with a mistake, or with what is likely one; `ok` for the second. */
export function snippetFinding(
  items: readonly CompletionItem[],
): { ok: boolean; message: string } | undefined {
  let doubt: string | undefined;
  for (const { label, raw } of items) {
    const item = raw as {
      insertTextFormat?: unknown;
      insertText?: unknown;
      textEdit?: { newText?: unknown } | null;
    };
    const text = item.textEdit?.newText ?? item.insertText ?? label;
    if (typeof text !== "string") continue;
    if (item.insertTextFormat === 2) {
      const { unclosed } = readSnippet(text);
      if (unclosed !== undefined)
        return {
          ok: false,
          message: `the snippet of ${JSON.stringify(label)} never closes its ${JSON.stringify(unclosed)}`,
        };
    } else {
      const [place] = PLACE.exec(text) ?? [];
      if (place)
        doubt ??= `warning: ${JSON.stringify(label)} puts in ${JSON.stringify(place)} as it is written: a snippet says insertTextFormat 2`;
    }
  }
  return doubt === undefined ? undefined : { ok: true, message: doubt };
}
