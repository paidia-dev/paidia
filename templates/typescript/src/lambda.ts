// SPDX-License-Identifier: 0BSD
/**
 * The untyped λ-calculus: parsing with positions, normal-order reduction,
 * de Bruijn form. Your language takes its place.
 *
 *   id = \x. x;
 *   two = \f. \x. f (f x);
 *   two id y
 *
 * A document is definitions (`name = term;`) and one term to evaluate.
 * `λ` and `\` both start an abstraction; `--` starts a comment.
 */

export interface Span {
  from: number;
  to: number;
}

export type Term =
  | { kind: "var"; name: string; span: Span }
  | { kind: "lam"; param: string; body: Term; span: Span }
  | { kind: "app"; fun: Term; arg: Term; span: Span };

export interface Program {
  definitions: { name: string; term: Term; span: Span }[];
  main?: Term;
}

export class ParseError extends Error {
  readonly span: Span;
  constructor(message: string, span: Span) {
    super(message);
    this.span = span;
  }
}

type Token = {
  kind: "lambda" | "dot" | "open" | "close" | "equals" | "semi" | "name";
  text: string;
  span: Span;
};

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i] as string;
    if (/\s/.test(c)) {
      i++;
    } else if (source.startsWith("--", i)) {
      while (i < source.length && source[i] !== "\n") i++;
    } else if (c === "\\" || c === "λ") {
      tokens.push({ kind: "lambda", text: c, span: { from: i, to: i + 1 } });
      i++;
    } else if (".()=;".includes(c)) {
      const kind = ({ ".": "dot", "(": "open", ")": "close", "=": "equals", ";": "semi" } as const)[
        c as "."
      ];
      tokens.push({ kind, text: c, span: { from: i, to: i + 1 } });
      i++;
    } else if (/[A-Za-z0-9_']/.test(c)) {
      const start = i;
      while (i < source.length && /[A-Za-z0-9_']/.test(source[i] as string)) i++;
      tokens.push({ kind: "name", text: source.slice(start, i), span: { from: start, to: i } });
    } else {
      const character = String.fromCodePoint(source.codePointAt(i) as number);
      throw new ParseError(`unexpected character ${JSON.stringify(character)}`, {
        from: i,
        to: i + character.length,
      });
    }
  }
  return tokens;
}

export function parse(source: string): Program {
  const tokens = tokenize(source);
  let at = 0;
  const end = { from: source.length, to: source.length };
  const peek = () => tokens[at];
  const expect = (kind: Token["kind"], what: string): Token => {
    const t = tokens[at];
    if (!t || t.kind !== kind) throw new ParseError(`expected ${what}`, t?.span ?? end);
    at++;
    return t;
  };

  // term := λ name . term | application ; application := atom atom* ; atom := name | ( term )
  const term = (): Term => {
    const t = peek();
    if (t?.kind === "lambda") {
      at++;
      const param = expect("name", "a parameter after λ");
      expect("dot", "a `.` after the parameter");
      const body = term();
      return {
        kind: "lam",
        param: param.text,
        body,
        span: { from: t.span.from, to: body.span.to },
      };
    }
    let left = atom();
    for (;;) {
      const next = peek();
      if (!next || !(next.kind === "name" || next.kind === "open" || next.kind === "lambda")) break;
      if (next.kind === "name" && tokens[at + 1]?.kind === "equals") break;
      const right = next.kind === "lambda" ? term() : atom();
      left = {
        kind: "app",
        fun: left,
        arg: right,
        span: { from: left.span.from, to: right.span.to },
      };
    }
    return left;
  };
  const atom = (): Term => {
    const t = peek();
    if (t?.kind === "name") {
      at++;
      return { kind: "var", name: t.text, span: t.span };
    }
    if (t?.kind === "open") {
      at++;
      const inner = term();
      const close = expect("close", "a `)`");
      return { ...inner, span: { from: t.span.from, to: close.span.to } };
    }
    throw new ParseError("expected a term", t?.span ?? end);
  };

  const program: Program = { definitions: [] };
  while (at < tokens.length) {
    const t = peek() as Token;
    if (t.kind === "name" && tokens[at + 1]?.kind === "equals") {
      at += 2;
      const body = term();
      const semi = expect("semi", "a `;` after the definition");
      program.definitions.push({
        name: t.text,
        term: body,
        span: { from: t.span.from, to: semi.span.to },
      });
    } else {
      if (program.main) throw new ParseError("only one term to evaluate", t.span);
      program.main = term();
    }
  }
  return program;
}

/** Variables not bound by an abstraction or a definition. */
export function unbound(program: Program): { name: string; span: Span }[] {
  const out: { name: string; span: Span }[] = [];
  const defined = new Set<string>();
  const walk = (t: Term, bound: Set<string>) => {
    if (t.kind === "var") {
      if (!bound.has(t.name) && !defined.has(t.name)) out.push({ name: t.name, span: t.span });
    } else if (t.kind === "lam") walk(t.body, new Set([...bound, t.param]));
    else {
      walk(t.fun, bound);
      walk(t.arg, bound);
    }
  };
  for (const d of program.definitions) {
    walk(d.term, new Set());
    defined.add(d.name);
  }
  if (program.main) walk(program.main, new Set());
  return out;
}

export function show(t: Term): string {
  if (t.kind === "var") return t.name;
  if (t.kind === "lam") return `λ${t.param}. ${show(t.body)}`;
  const fun = t.fun.kind === "lam" ? `(${show(t.fun)})` : show(t.fun);
  const arg = t.arg.kind === "var" ? show(t.arg) : `(${show(t.arg)})`;
  return `${fun} ${arg}`;
}

/** The de Bruijn form: bound variables as indices, free ones by name. */
export function deBruijn(t: Term, scope: string[] = []): string {
  if (t.kind === "var") {
    const i = scope.lastIndexOf(t.name);
    return i < 0 ? t.name : String(scope.length - 1 - i);
  }
  if (t.kind === "lam") return `λ ${deBruijn(t.body, [...scope, t.param])}`;
  const fun = t.fun.kind === "lam" ? `(${deBruijn(t.fun, scope)})` : deBruijn(t.fun, scope);
  const arg = t.arg.kind === "var" ? deBruijn(t.arg, scope) : `(${deBruijn(t.arg, scope)})`;
  return `${fun} ${arg}`;
}

const NOWHERE: Span = { from: 0, to: 0 };

function free(t: Term): Set<string> {
  if (t.kind === "var") return new Set([t.name]);
  if (t.kind === "lam") {
    const s = free(t.body);
    s.delete(t.param);
    return s;
  }
  return new Set([...free(t.fun), ...free(t.arg)]);
}

/** `t[x := s]`, renaming binders to avoid capture. */
function substitute(t: Term, x: string, s: Term): Term {
  if (t.kind === "var") return t.name === x ? s : t;
  if (t.kind === "app") return { ...t, fun: substitute(t.fun, x, s), arg: substitute(t.arg, x, s) };
  if (t.param === x) return t;
  const fs = free(s);
  if (!fs.has(t.param)) return { ...t, body: substitute(t.body, x, s) };
  let fresh = `${t.param}'`;
  while (fs.has(fresh) || free(t.body).has(fresh)) fresh += "'";
  const renamed = substitute(t.body, t.param, { kind: "var", name: fresh, span: NOWHERE });
  return { ...t, param: fresh, body: substitute(renamed, x, s) };
}

/** One normal-order step, or undefined at a normal form. */
export function step(t: Term): Term | undefined {
  if (t.kind === "app" && t.fun.kind === "lam") return substitute(t.fun.body, t.fun.param, t.arg);
  if (t.kind === "app") {
    const f = step(t.fun);
    if (f) return { ...t, fun: f };
    const a = step(t.arg);
    return a ? { ...t, arg: a } : undefined;
  }
  if (t.kind === "lam") {
    const b = step(t.body);
    return b ? { ...t, body: b } : undefined;
  }
  return undefined;
}

/** The main term with the definitions substituted in, last first. */
export function expand(program: Program): Term | undefined {
  if (!program.main) return undefined;
  let t = program.main;
  for (const d of [...program.definitions].reverse()) t = substitute(t, d.name, d.term);
  return t;
}
