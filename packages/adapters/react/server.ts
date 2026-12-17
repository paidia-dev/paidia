// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/react/server` (docs/plan.md D87, D127): the static view as a
 * server component. Pass it as the children of `<Playground>`: the code reaches
 * the page as HTML, and from a React Server Component none of it as JavaScript (a component
 * that hydrates also ships it in its bundle).
 *
 *   <Playground language="python"><StaticCode language="python" code={src} tokens={tokens} /></Playground>
 *
 * `tokens` are the highlighter's for `code` (`highlightRanges` or `Highlighter.tokenize` of
 * `@paidia/core/highlight`): the component draws them as `<span class>`s with React's own elements,
 * so no markup is parsed. The element reads the text of the `<code>`, so the plain `code` stays
 * the program either way.
 */
import { createElement, type ReactElement, type ReactNode } from "react";

/** A token of highlighted code: offsets into `code` and the classes (`pg-t-keyword`) it takes. */
export interface StaticToken {
  from: number;
  to: number;
  classes: string;
}

export interface StaticCodeProps {
  /** The language package's name; it becomes the `language-x` class the element reads. */
  language: string;
  /** The program. */
  code: string;
  /** The program's tokens, in order and not overlapping; none: plain text. */
  tokens?: readonly StaticToken[];
  className?: string;
}

/** The code as text and spans: the text between tokens, a `<span class>` for a token with classes. */
function runs(code: string, tokens: readonly StaticToken[]): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const token of tokens) {
    const from = Math.max(at, Math.min(token.from, code.length));
    const to = Math.max(from, Math.min(token.to, code.length));
    if (from > at) parts.push(code.slice(at, from));
    if (to > from)
      parts.push(
        token.classes
          ? createElement("span", { key: from, className: token.classes }, code.slice(from, to))
          : code.slice(from, to),
      );
    at = to;
  }
  if (at < code.length) parts.push(code.slice(at));
  return parts;
}

export function StaticCode(props: StaticCodeProps): ReactElement {
  return createElement(
    "pre",
    props.className ? { className: props.className } : null,
    createElement(
      "code",
      { className: `language-${props.language}` },
      ...runs(props.code, props.tokens ?? []),
      "\n",
    ),
  );
}
