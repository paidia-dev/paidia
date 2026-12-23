/**
 * The fences in a page that a generator with no plugin wrote (docs/plan.md D195): the step `fences` of
 * `paidia pages` (`pages.ts`). Such a generator makes a code block of every fence, a `solution` too,
 * and keeps the fence's words somewhere in its HTML: mdBook in the class of the `<code>`, Hugo where a
 * render hook writes them, as `data-meta` (docs/sites.md, "Docs generators"). Each block whose words
 * ask for it becomes what the Markdown plugins write, by their own transform
 * (`packages/markdown/fences.ts`): a playground coloured and marked, with the part fences before it as
 * templates. What a fence may set is the same there and here. A block that names no such word stays.
 */
import { parseFence } from "../data/fence.ts";
import { blockExtra, type Fences } from "../markdown/fences.ts";
import type { Hears } from "./packages.ts";
import { codeBlocksOf } from "./page.ts";

/** A page that loads the elements by a tag of its own. */
const SCRIPT = /<script\b[^>]*\/element\/(?:define|sandbox)\.js\b/i;

/** The page with its fences converted, and how many became playgrounds. */
export function convertFences(
  html: string,
  fences: Fences,
  hears: Pick<Hears, "fail" | "leave" | "warn">,
): { html: string; made: number } {
  const document = fences.document(SCRIPT.test(html) ? { script: false } : {});
  let out = "";
  let at = 0;
  let made = 0;
  const blocks = codeBlocksOf(html).map((block) => ({
    ...block,
    lang: block.language,
    value: block.text,
  }));
  /** The blocks after the one at `i` with nothing but white space between them, for a group (D196). */
  function* blocksAfter(i: number) {
    for (let n = i + 1; n < blocks.length; n++) {
      const [before, block] = [blocks[n - 1], blocks[n]];
      if (!before || !block || html.slice(before.to, block.from).trim() !== "") return;
      yield block;
    }
  }
  for (const [i, block] of blocks.entries()) {
    const { language, meta, unknown, from, to } = block;
    const name = `code block #${i + 1} (${language})`;
    const extra = blockExtra(
      (attribute) => block.attribute(`data-pg-${attribute}`),
      fences.allowed,
    );
    let converted: string | undefined;
    try {
      converted = document.convert(block, extra, () => blocksAfter(i));
    } catch (error) {
      hears.fail(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    const { playground } = parseFence(meta);
    if (converted === undefined) {
      if (playground) hears.leave(name, `the playgrounds have no package for ${language}`);
      continue;
    }
    if (unknown !== undefined)
      hears.fail(`${name}: it has ${unknown}, a character reference the build does not read`);
    if (playground) made++;
    out += html.slice(at, from) + converted;
    at = to;
  }
  for (const message of document.left()) hears.warn(message);
  return { html: out + html.slice(at), made };
}
