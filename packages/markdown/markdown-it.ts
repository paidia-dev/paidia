/**
 * A markdown-it plugin (`@paidia/core/markdown-it`; docs/plan.md D86), for
 * VitePress, Eleventy and anything else on markdown-it: a fence whose info
 * string says `playground` becomes a `<paidia-playground>` for its language, in
 * the notation of docs/fences.md.
 *
 *   md.use(playgroundsPlugin, { dir, base: "/paidia/" })
 *
 * Typed structurally, so this package needs no `markdown-it`.
 */
import { Fences, type MarkdownOptions } from "./fences.ts";

interface Token {
  info: string;
  content: string;
}
type Env = Record<PropertyKey, unknown>;
type Rule = (tokens: Token[], index: number, options: unknown, env: Env, self: unknown) => string;
interface MarkdownIt {
  core: { ruler: { push(name: string, rule: (state: { env: Env }) => void): void } };
  renderer: { rules: Record<string, Rule | undefined> };
  utils: { unescapeAll(text: string): string };
}

export type { FenceDefaults, MarkdownOptions } from "./fences.ts";

export function playgroundsPlugin(md: MarkdownIt, options: MarkdownOptions): void {
  const fences = new Fences(options);
  // One document's state per parse.
  const key = Symbol("paidia");
  md.core.ruler.push("code_playgrounds", (state) => {
    state.env[key] = fences.document();
  });
  const fallback = md.renderer.rules["fence"];
  md.renderer.rules["fence"] = (tokens, index, opts, env, self) => {
    const token = tokens[index] as Token;
    env[key] ??= fences.document();
    const document = env[key] as ReturnType<Fences["document"]>;
    // The text of a fence ends with a line feed that its code did not have.
    const value = token.content.endsWith("\n") ? token.content.slice(0, -1) : token.content;
    const html = document.convert({ lang: md.utils.unescapeAll(token.info).trim(), value });
    if (html !== undefined) return html === "" ? "" : `${html}\n`;
    return fallback
      ? fallback(tokens, index, opts, env, self)
      : `<pre><code>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}\n</code></pre>\n`;
  };
}

export default playgroundsPlugin;
