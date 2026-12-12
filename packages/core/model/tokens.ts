/**
 * The grammar's tokens of the code (docs/plan.md D112, D137): `tokens()`, and the package's
 * highlighter, which the editor takes from here too. Its chunk and the grammar load at the first
 * ask of either.
 */

import type { Connection } from "../../kernel/index.ts";
import type { Highlighter, Token } from "../highlight.ts";
import type { Parts } from "./parts.ts";
import { touched } from "./state.ts";

/** A model's tokens, made when they are read, and the highlighter that makes them. */
export class TokensState {
  /** What `tokens()` gave last; the same array until what it was made of changes. */
  list: readonly Token[] = [];
  /** What `list` was made of; nothing while there is no highlighter. */
  of: { readonly highlighter: Highlighter; readonly code: string } | undefined;
  /** The highlighter of the package being used, once its chunk, grammar and patterns are there (D112, D121). */
  highlighter: Highlighter | undefined;
  highlighting: Promise<Highlighter> | undefined;
  /** The package `highlighting` is for: a package's grammar source is one function for its entry. */
  highlightingFor: unknown;
}

/**
 * The tokens of the code as it is now: the array of the last call unless the code or the
 * highlighter, which is one package's with its grammar, changed since. The first call loads the
 * highlighter, and until it is there the array is empty.
 */
export function tokens(me: Parts): readonly Token[] {
  const own = me.tokens;
  const l = me.session.conn?.package;
  const highlighter = l && own.highlightingFor === l.grammarSource ? own.highlighter : undefined;
  if (!l || !highlighter) {
    // The listeners hear once when it is there: they are told at most once a microtask.
    if (l)
      void loadHighlight(me, l).then(
        () => touched(me, true),
        () => {},
      );
    if (own.of) own.list = [];
    own.of = undefined;
    return own.list;
  }
  const { code } = me.model;
  if (own.of?.highlighter !== highlighter || own.of.code !== code) {
    own.of = { highlighter, code };
    own.list = highlighter
      .tokenize(l.grammar, code)
      .filter((t) => t.classes !== "" && t.to > t.from);
  }
  return own.list;
}

/** The highlighter's chunk (`highlighter`): loaded with an editor above `plain`, or for tokens. */
export const HIGHLIGHTER = { load: () => import("../highlight.ts").then((m) => m.highlighterOf) };

/** The package's highlighter: the chunk, then the grammar, which nothing fetched before this. */
export function loadHighlight(me: Parts, l: Connection["package"]): Promise<Highlighter> {
  if (!me.tokens.highlighting || me.tokens.highlightingFor !== l.grammarSource) {
    me.tokens.highlightingFor = l.grammarSource;
    me.tokens.highlighter = undefined;
    const making = HIGHLIGHTER.load()
      .then((of) => of(l))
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
