/**
 * A rehype plugin (`@paidia/core/rehype`; docs/plan.md D86): a
 * `<pre><code class="language-x">` becomes a `<paidia-playground>` when its
 * meta says `playground`. For HTML a generator already wrote, and for the
 * unified pipeline after `remark-rehype`, which keeps a fence's meta in the
 * `code` element's `data.meta`. HTML with no meta can say it in
 * `data-meta="playground id=area"`, and give the allowlisted attributes and
 * markers as `data-pg-id`, `data-pg-depends-on`, `data-pg-argv`,
 * `data-pg-inputs`, `data-pg-title`, `data-pg-label`, `data-pg-tabs`, `data-pg-editor`,
 * `data-pg-markers`, the flag `data-pg-wrap` (off when `false`, as for `upgrade()`; the other
 * flags only in the meta), and the names of `allow` where the site's build gives it (docs/fences.md);
 * nothing else of the block reaches the element.
 *
 *   unified().use(remarkParse).use(remarkRehype, { allowDangerousHtml: true })
 *     .use(rehypePlaygrounds, { dir, base: "/paidia/" })
 *     .use(rehypeStringify, { allowDangerousHtml: true })
 *
 * The element is a `raw` node: the serializer must let raw HTML through. In what
 * `@mdx-js/mdx` compiles, `.md` files too, it is a tree of elements (./mdx.ts).
 * Typed structurally, so this package needs no `hast` or `unified`.
 */
import { blockExtra, Fences, type MarkdownOptions } from "./fences.ts";
import { compilesJsx, mdxNodes } from "./mdx.ts";

interface Node {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  data?: { meta?: unknown; [name: string]: unknown };
  value?: string;
  children?: Node[];
}

export type { FenceDefaults, FenceTabs, MarkdownOptions } from "./fences.ts";

const textOf = (node: Node): string =>
  node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(textOf).join("");

/** `language-x` from a class list. */
function languageOf(node: Node): string | undefined {
  const classes = node.properties?.["className"];
  const list = Array.isArray(classes)
    ? classes
    : typeof classes === "string"
      ? classes.split(/\s+/)
      : [];
  for (const c of list) if (typeof c === "string" && c.startsWith("language-")) return c.slice(9);
  return undefined;
}

/** hast's camel-cased `dataPgDependsOn` for `data-pg-depends-on`. */
const property = (name: string) =>
  `dataPg${name.replace(/(^|-)([a-z])/g, (_, __, c: string) => c.toUpperCase())}`;

const text = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/** The code of a `<pre><code>` with a language, and what it carries as `data-pg-*` (`blockExtra`). */
function blockOf(pre: Node, allowed: readonly string[]) {
  if (pre.type !== "element" || pre.tagName !== "pre") return undefined;
  const code = pre.children?.find((c) => c.type === "element" && c.tagName === "code");
  const lang = code && (languageOf(code) ?? languageOf(pre));
  if (!code || !lang) return undefined;
  const given = (name: string) =>
    text(code.properties?.[property(name)]) ?? text(pre.properties?.[property(name)]);
  let value = textOf(code);
  // HTML ends a block's text with a line feed that the fence's code did not have.
  if (value.endsWith("\n")) value = value.slice(0, -1);
  return {
    block: {
      lang,
      meta: text(code.data?.meta) ?? text(code.properties?.["dataMeta"]) ?? "",
      value,
    },
    extra: blockExtra(given, allowed),
  };
}

/** The code blocks that follow the node at `i` with nothing but white space between them. */
function* blocksAfter(siblings: readonly Node[], i: number, allowed: readonly string[]) {
  for (const node of siblings.slice(i + 1)) {
    if (node.type === "text" && node.value?.trim() === "") continue;
    const found = blockOf(node, allowed);
    if (!found) return;
    yield found.block;
  }
}

export function rehypePlaygrounds(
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
        if (child.type === "element" && child.tagName === "paidia-playground") return [child];
        const found = blockOf(child, fences.allowed);
        const html =
          found &&
          document.convert(found.block, found.extra, () =>
            blocksAfter(siblings, i, fences.allowed),
          );
        if (html !== undefined) return jsx ? mdxNodes(html) : [{ type: "raw", value: html }];
        visit(child);
        return [child];
      });
    };
    visit(tree as Node);
    document.end(file?.path);
  };
}

export default rehypePlaygrounds;
