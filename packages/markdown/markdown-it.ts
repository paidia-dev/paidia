/**
 * A markdown-it plugin (`@paidia/core/markdown-it`; docs/plan.md D86), for
 * VitePress, Eleventy and anything else on markdown-it: a fence whose info
 * string says `playground` becomes a `<paidia-playground>` for its language, in
 * the notation of docs/fences.md. The parsed document holds the HTML, so a plugin that wraps the
 * renderer's `fence` rule wraps code blocks only, whichever of the two is added first.
 *
 *   md.use(playgroundsPlugin, { dir, base: "/paidia/" })
 *
 * Typed structurally, so this package needs no `markdown-it`.
 */
import { Fences, type MarkdownOptions } from "./fences.ts";

interface Token {
  type: string;
  info: string;
  content: string;
}
/** A document in parsing. VitePress gives its file's path in `env.path`. */
interface State {
  tokens: Token[];
  env?: { path?: unknown };
}
interface MarkdownIt {
  core: { ruler: { push(name: string, rule: (state: State) => void): void } };
  utils: { unescapeAll(text: string): string };
}

export type { FenceDefaults, FenceTabs, MarkdownOptions } from "./fences.ts";

export function playgroundsPlugin(parser: unknown, options: MarkdownOptions): void {
  const md = parser as MarkdownIt;
  const fences = new Fences(options);
  const blockOf = (token: Token) => ({
    lang: md.utils.unescapeAll(token.info).trim(),
    // The text of a fence ends with a line feed that its code did not have.
    value: token.content.endsWith("\n") ? token.content.slice(0, -1) : token.content,
  });
  /** The fences that follow the token at `index` with nothing between them. */
  function* fencesAfter(tokens: readonly Token[], index: number) {
    for (const token of tokens.slice(index + 1)) {
      if (token.type !== "fence") return;
      yield blockOf(token);
    }
  }
  md.core.ruler.push("paidia", ({ tokens, env }) => {
    const document = fences.document();
    for (const [index, token] of tokens.entries()) {
      if (token.type !== "fence") continue;
      const html = document.convert(blockOf(token), {}, () => fencesAfter(tokens, index));
      if (html === undefined) continue;
      token.type = "html_block";
      token.content = html === "" ? "" : `${html}\n`;
    }
    document.end(typeof env?.path === "string" ? env.path : undefined);
  });
}

export default playgroundsPlugin;
