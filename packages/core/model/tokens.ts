/**
 * The grammar's tokens of the code (docs/plan.md D112, D137): `tokens()`, and the package's
 * highlighter, which the editor takes from here too. Its chunk and the grammar load at the first
 * ask of either.
 */

import type { Connection } from "../../kernel/index.ts";
import type { Highlighter, Token } from "../highlight.ts";
import type { Parts } from "./parts.ts";
import { touched } from "./state.ts";
import type { FixedParts } from "./types.ts";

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
  /** What `fixedParts()` gave last, and the texts and highlighter it was made of. */
  fixed: { readonly key: unknown[]; readonly value: FixedParts } | undefined;
}

/**
 * The tokens of the code as it is now: the array of the last call unless the code or the
 * highlighter, which is one package's with its grammar, changed since. The first call loads the
 * highlighter, and until it is there the array is empty.
 */
export function tokens(me: Parts): readonly Token[] {
  const own = me.tokens;
  const { l, highlighter } = highlighterOf(me);
  if (!l || !highlighter) {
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

/**
 * The package and its highlighter, which is `undefined` until it is loaded, and with the colours
 * off, which load none. The first ask starts the load; the listeners hear once when it is there (told at most once a microtask). The one place
 * that asks, for the code and for the fixed parts.
 */
function highlighterOf(me: Parts): {
  l: Connection["package"] | undefined;
  highlighter: Highlighter | undefined;
} {
  const own = me.tokens;
  const l = me.session.conn?.package;
  if (!isColoured(me)) return { l, highlighter: undefined };
  const highlighter = l && own.highlightingFor === l.grammarSource ? own.highlighter : undefined;
  if (l && !highlighter)
    void loadHighlight(me, l).then(
      () => touched(me, true),
      () => {},
    );
  return { l, highlighter };
}

/** Whether the code has its colours: not where `disable` names `syntax-highlighting`. */
export const isColoured = (me: Parts): boolean =>
  !me.options.disable?.includes("syntax-highlighting");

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

const NO_FIXED: FixedParts = Object.freeze({});

/**
 * The parts that stand fixed beside the code (D197), with their colouring: the prelude with the
 * manifest's terminator on a line of its own, as the package sees it, and the text after the code,
 * each without the last line break. The same object while the texts and the highlighter are the
 * same; uncoloured until the highlighter is there.
 */
export function fixedParts(me: Parts): FixedParts {
  const shown = me.options.shown ?? [];
  const trim = (text: string | undefined) => text?.replace(/\n$/, "");
  const prelude = shown.includes("prelude") ? trim(me.options.prelude) : undefined;
  const after = shown.includes("after") ? trim(me.options.afterCode) : undefined;
  // Nothing shown, nothing asked of the highlighter: a page with no fixed part never loads it here.
  if (!prelude && !after) return NO_FIXED;
  const { l, highlighter } = highlighterOf(me);
  const terminator = l?.manifest.document?.terminator;
  const texts = [prelude && terminator ? `${prelude}\n${terminator}` : prelude, after];
  const key = [highlighter, ...texts];
  const kept = me.tokens.fixed;
  if (kept && key.length === kept.key.length && key.every((k, i) => k === kept.key[i]))
    return kept.value;
  const part = (text: string | undefined) =>
    text
      ? {
          text,
          tokens:
            highlighter && l
              ? highlighter
                  .tokenize(l.grammar, text)
                  .filter((t) => t.classes !== "" && t.to > t.from)
              : [],
        }
      : undefined;
  const [first, second] = texts.map(part);
  const value: FixedParts = {
    ...(first ? { prelude: first } : {}),
    ...(second ? { after: second } : {}),
  };
  me.tokens.fixed = { key, value };
  return value;
}
