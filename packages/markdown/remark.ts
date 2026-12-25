/**
 * A remark plugin (`@paidia/core/remark`; docs/plan.md D86): a fenced
 * code block whose meta says `playground` becomes a `<paidia-playground>` for
 * its language, in the notation of docs/fences.md. For unified, MDX and
 * Astro's unified processor (Sätteri's is `packages/astro/satteri.ts`):
 *
 *   unified().use(remarkParse).use(remarkPlaygrounds, { dir, base: "/paidia/" })
 *     .use(remarkRehype, { allowDangerousHtml: true })
 *     .use(rehypeStringify, { allowDangerousHtml: true })
 *
 *   compile(text, { remarkPlugins: [[remarkPlaygrounds, { dir, base: "/paidia/" }]] })   // @mdx-js/mdx
 *
 * The element is an `html` node: the processor must let raw HTML through. In what
 * `@mdx-js/mdx` compiles, `.md` files too, it is a tree of elements (./mdx.ts).
 * Typed structurally, so this package needs no `mdast` or `unified`.
 */
import { Fences, type MarkdownOptions } from "./fences.ts";
import { compilesJsx, mdxNodes } from "./mdx.ts";

interface Node {
  type: string;
  lang?: string | null;
  meta?: string | null;
  value?: string;
  children?: Node[];
}

export type { FenceDefaults, FenceTabs, MarkdownOptions } from "./fences.ts";

/** The code blocks that follow the node at `i` with nothing between them. */
function* codeAfter(siblings: readonly Node[], i: number): Generator<Node> {
  for (const node of siblings.slice(i + 1)) {
    if (node.type !== "code") return;
    yield node;
  }
}

export function remarkPlaygrounds(
  this: unknown,
  options: MarkdownOptions,
): (tree: unknown, file?: { path?: string }) => void {
  const fences = new Fences(options);
  return (tree, file) => {
    const document = fences.document();
    const jsx = compilesJsx(this);
    const visit = (node: Node) => {
      const siblings = node.children;
      if (!siblings) return;
      node.children = siblings.flatMap((child, i): Node[] => {
        const html =
          child.type === "code"
            ? document.convert(child, {}, () => codeAfter(siblings, i))
            : undefined;
        if (html !== undefined) return jsx ? mdxNodes(html) : [{ type: "html", value: html }];
        visit(child);
        return [child];
      });
    };
    visit(tree as Node);
    document.end(file?.path);
  };
}

export default remarkPlaygrounds;
