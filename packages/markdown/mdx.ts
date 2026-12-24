/**
 * What a fence becomes in MDX (docs/plan.md D214). MDX has no raw HTML: it compiles a tree to
 * JSX, and refuses an `html` or `raw` node. So the HTML that `Document.convert` gives is written as
 * the tree of JSX elements it says, the same in mdast and hast: the remark and rehype plugins and
 * Sätteri's (`packages/astro/satteri.ts`) put it in the fence's place.
 *
 * - The elements are marked as written in the document (`_mdxExplicitJsx`), so the page's `components`
 *   (`pre`, `code`) do not stand in for them, and no highlighter takes them for a code block.
 * - A text is an expression, `{"…"}`: MDX takes the spaces at the ends of a text's lines away.
 * - A class is `className`, as MDX itself writes it for React's JSX and Astro's.
 */
import { type ElementNode, isElement, parsePiece } from "../build/html.ts";

/** An expression of the tree: its source, and the same parsed (ESTree), which unified's MDX reads. */
interface Expression {
  value: string;
  data: { estree: object };
}

/** A node of the tree, as `mdast-util-mdx` has them. */
export type MdxNode =
  | ({ type: "mdxFlowExpression" } & Expression)
  | {
      type: "mdxJsxFlowElement";
      name: string;
      attributes: {
        type: "mdxJsxAttribute";
        name: string;
        value: string | ({ type: "mdxJsxAttributeValueExpression" } & Expression);
      }[];
      children: MdxNode[];
      data: { _mdxExplicitJsx: true };
    };

const expression = (value: string, parsed: object): Expression => ({
  value,
  data: {
    estree: {
      type: "Program",
      sourceType: "module",
      comments: [],
      body: [{ type: "ExpressionStatement", expression: parsed }],
    },
  },
});

/** Sätteri takes the mark of an element with no attribute for none: such an element has this one, which is not written. */
const NO_ATTRIBUTE = {
  type: "mdxJsxAttribute" as const,
  name: "className",
  value: {
    type: "mdxJsxAttributeValueExpression" as const,
    ...expression("undefined", { type: "Identifier", name: "undefined" }),
  },
};

const nodeOf = (node: ElementNode["children"][number]): MdxNode => {
  if (!isElement(node))
    return {
      type: "mdxFlowExpression",
      ...expression(JSON.stringify(node.text), { type: "Literal", value: node.text }),
    };
  const attributes = [...node.attributes].map(([name, { text }]) => ({
    type: "mdxJsxAttribute" as const,
    name: name === "class" ? "className" : name,
    value: text,
  }));
  return {
    type: "mdxJsxFlowElement",
    name: node.tag,
    attributes: attributes.length > 0 ? attributes : [NO_ATTRIBUTE],
    children: node.children.map(nodeOf),
    data: { _mdxExplicitJsx: true },
  };
};

/** The HTML of a fence as MDX nodes: none for a fence that leaves nothing on the page. */
export const mdxNodes = (html: string): MdxNode[] =>
  parsePiece(html)
    .children.filter((node) => isElement(node) || node.text.trim() !== "")
    .map(nodeOf);

/**
 * Whether a unified processor compiles to JSX, which has no raw HTML: `@mdx-js/mdx`, for an `.mdx` file
 * and for a `.md` one, where it drops a raw node without a word. `processor` is a plugin's `this`, read
 * once all plugins are in place, so in the transform. The sign is the serializer's handlers for JSX,
 * which `recma-jsx` gives every processor that `@mdx-js/mdx` makes (3.1 and later).
 *
 * That the parser reads no raw HTML (micromark's `disable`) is no sign: `remark-mdx` does that, and so
 * does a site whose pages strangers write, whose processor takes HTML and would print a JSX node's parts
 * as text.
 */
export function compilesJsx(processor: unknown): boolean {
  const { data } = (processor ?? {}) as { data?: (key: string) => unknown };
  if (typeof data !== "function") return false;
  const settings = data.call(processor, "settings") as { handlers?: object } | undefined;
  return "JSXElement" in (settings?.handlers ?? {});
}
