/**
 * The same transform as `packages/markdown/remark.ts`, as a plugin for
 * Sätteri, Astro's default Markdown processor from Astro 7, which runs no
 * remark plugins. The integration adds it to the site's processor
 * (./index.ts).
 *
 * Shaped as `satteri`'s `defineMdastPlugin` takes it, typed structurally so
 * this package needs no `satteri`: a factory, called once per document, that
 * returns a visitor for `code` blocks.
 */
import { fileURLToPath } from "node:url";
import { Fences, type MarkdownOptions } from "@paidia/core/fences";

interface Code {
  lang?: string | null;
  meta?: string | null;
  value: string;
}
interface Context {
  fileURL?: URL | undefined;
  replaceNode(node: Code, replacement: { type: "html"; value: string }): void;
}

export function satteriPlaygrounds(options: MarkdownOptions) {
  const fences = new Fences(options);
  return () => {
    const document = fences.document();
    return {
      name: "paidia",
      code(node: Code, ctx: Context) {
        const html = document.convert(node);
        if (html !== undefined) ctx.replaceNode(node, { type: "html", value: html });
      },
      after(_root: unknown, { fileURL }: Context) {
        document.end(fileURL && fileURLToPath(fileURL));
      },
    };
  };
}
