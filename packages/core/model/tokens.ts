/**
 * The grammar's tokens of the code (docs/plan.md D112, D137): `tokens()`, and the package's
 * highlighter, which the editor takes from here too. Its chunk and the grammar load at the first
 * ask of either.
 */

import type { Connection } from "../../kernel/index.ts";
import type { Highlighter, Token } from "../highlight.ts";
import type { Parts } from "./parts.ts";
import { touched } from "./state.ts";

/** A model's highlighter: the one being loaded, the one that is there. */
export class TokensState {
  /** The highlighter of the package being used, once its chunk, grammar and patterns are there (D112, D121). */
  highlighter: Highlighter | undefined;
  highlighting: Promise<Highlighter> | undefined;
  /** The package `highlighting` is for: a package's grammar source is one function for its entry. */
  highlightingFor: unknown;
}

export function tokens(me: Parts): Token[] {
  const l = me.session.conn?.package;
  if (!l) return [];
  if (!me.tokens.highlighter || me.tokens.highlightingFor !== l.grammarSource) {
    void loadHighlight(me, l).then(
      () => touched(me, true),
      () => {},
    );
    return [];
  }
  return me.tokens.highlighter
    .tokenize(l.grammar, me.model.code)
    .filter((t) => t.classes !== "" && t.to > t.from);
}

/** The package's highlighter: the chunk, then the grammar, which nothing fetched before this. */
export function loadHighlight(me: Parts, l: Connection["package"]): Promise<Highlighter> {
  if (!me.tokens.highlighting || me.tokens.highlightingFor !== l.grammarSource) {
    me.tokens.highlightingFor = l.grammarSource;
    me.tokens.highlighter = undefined;
    const making = import("../highlight.ts")
      .then((m) => m.highlighterOf(l))
      .then((highlighter) => {
        if (me.tokens.highlightingFor === l.grammarSource) me.tokens.highlighter = highlighter;
        return highlighter;
      });
    me.tokens.highlighting = making;
    // A failure is tried again at the next call, not remembered.
    making.catch(() => {
      if (me.tokens.highlighting === making) me.tokens.highlighting = undefined;
    });
  }
  return me.tokens.highlighting;
}
