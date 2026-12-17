/**
 * A remark plugin (`@paidia/core/remark`; docs/plan.md D86): a fenced
 * code block whose meta says `playground` becomes a `<paidia-playground>` for
 * its language, in the notation of docs/fences.md. For unified, MDX,
 * Docusaurus, Starlight and Astro's unified processor (Sätteri's is
 * `packages/astro/satteri.ts`):
 *
 *   unified().use(remarkParse).use(remarkPlaygrounds, { dir, base: "/paidia/" })
 *     .use(remarkRehype, { allowDangerousHtml: true })
 *     .use(rehypeStringify, { allowDangerousHtml: true })
 *
 * The element is an `html` node: the processor must let raw HTML through.
 * Typed structurally, so this package needs no `mdast` or `unified`.
 */
import { Fences, type MarkdownOptions } from "./fences.ts";

interface Node {
  type: string;
  lang?: string | null;
  meta?: string | null;
  value?: string;
  children?: Node[];
}

export type { Languages, MarkdownOptions } from "./fences.ts";
export { Fences, fencesFor, load, normaliseBase } from "./fences.ts";

export function remarkPlaygrounds(options: MarkdownOptions) {
  const fences = new Fences(options);
  return (tree: Node): void => {
    const document = fences.document();
    const visit = (node: Node) => {
      node.children?.forEach((child, i) => {
        const html = child.type === "code" ? document.convert(child) : undefined;
        if (html !== undefined && node.children) node.children[i] = { type: "html", value: html };
        else visit(child);
      });
    };
    visit(tree);
  };
}

export default remarkPlaygrounds;
