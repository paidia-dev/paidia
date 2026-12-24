/**
 * The same transform as `packages/markdown/remark.ts`, as a plugin for
 * Sätteri, Astro's default Markdown processor from Astro 7, which runs no
 * remark plugins, for its `.md` and its `.mdx` pages. The integration adds it to
 * the site's processor (./index.ts).
 *
 * Shaped as `satteri`'s `defineMdastPlugin` takes it, typed structurally so
 * this package needs no `satteri`: a factory, called once per document, that
 * returns a visitor for `code` blocks.
 */
import { fileURLToPath } from "node:url";
import { Fences, type MarkdownOptions, type MdxNode, mdxNodes } from "@paidia/core/fences";

interface Code {
  lang?: string | null;
  meta?: string | null;
  value: string;
}
interface Context {
  fileURL?: URL | undefined;
  sourceFormat?: "markdown" | "mdx";
  parent(node: Code): { children: readonly { type: string }[] } | undefined;
  indexOf(node: Code): number | undefined;
  replaceNode(node: Code, replacement: { type: "html"; value: string } | MdxNode[]): void;
}

/** The code blocks that follow `node` with nothing between them. */
function* codeAfter(node: Code, ctx: Context): Generator<Code> {
  const siblings = ctx.parent(node)?.children ?? [];
  for (const next of siblings.slice((ctx.indexOf(node) ?? siblings.length) + 1)) {
    if (next.type !== "code") return;
    yield next as unknown as Code;
  }
}

export function satteriPlaygrounds(options: MarkdownOptions) {
  const fences = new Fences(options);
  return () => {
    const document = fences.document();
    return {
      name: "paidia",
      code(node: Code, ctx: Context) {
        const html = document.convert(node, {}, () => codeAfter(node, ctx));
        if (html === undefined) return;
        const mdx = ctx.sourceFormat === "mdx";
        ctx.replaceNode(node, mdx ? mdxNodes(html) : { type: "html", value: html });
      },
      after(_root: unknown, { fileURL }: Context) {
        document.end(fileURL && fileURLToPath(fileURL));
      },
    };
  };
}
