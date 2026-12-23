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
 * The element is a `raw` node: the serializer must let raw HTML through.
 * Typed structurally, so this package needs no `hast` or `unified`.
 */
import { FENCE_ATTRIBUTES } from "../data/fence.ts";
import { Fences, type MarkdownOptions } from "./fences.ts";

interface Node {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  data?: { meta?: unknown };
  value?: string;
  children?: Node[];
}

export type { FenceDefaults, MarkdownOptions } from "./fences.ts";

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

export function rehypePlaygrounds(options: MarkdownOptions) {
  const fences = new Fences(options);
  return (tree: Node, file?: { path?: string }): void => {
    const document = fences.document();
    const visit = (node: Node) => {
      node.children?.forEach((child, i) => {
        if (child.type === "element" && child.tagName === "paidia-playground") return;
        const code =
          child.type === "element" && child.tagName === "pre"
            ? child.children?.find((c) => c.type === "element" && c.tagName === "code")
            : undefined;
        const lang = code && (languageOf(code) ?? languageOf(child));
        if (code && lang && node.children) {
          const meta = text(code.data?.meta) ?? text(code.properties?.["dataMeta"]) ?? "";
          const attributes: Record<string, string> = {};
          for (const name of [...FENCE_ATTRIBUTES, ...fences.allowed]) {
            const value =
              text(code.properties?.[property(name)]) ?? text(child.properties?.[property(name)]);
            if (value !== undefined) attributes[name] = value;
          }
          const markers =
            text(code.properties?.["dataPgMarkers"]) ?? text(child.properties?.["dataPgMarkers"]);
          const wrap =
            text(code.properties?.["dataPgWrap"]) ?? text(child.properties?.["dataPgWrap"]);
          let value = textOf(code);
          // HTML ends a block's text with a line feed that the fence's code did not have.
          if (value.endsWith("\n")) value = value.slice(0, -1);
          const html = document.convert(
            { lang, meta, value },
            {
              attributes,
              ...(markers === undefined ? {} : { markers }),
              wrap: wrap !== undefined && wrap !== "false",
            },
          );
          if (html !== undefined) {
            node.children[i] = { type: "raw", value: html };
            return;
          }
        }
        visit(child);
      });
    };
    visit(tree);
    document.end(file?.path);
  };
}

export default rehypePlaygrounds;
