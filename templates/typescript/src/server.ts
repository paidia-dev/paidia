// SPDX-License-Identifier: 0BSD
/**
 * The λ-calculus's server: LSP for the editor and six outputs, on
 * `packages/worker`'s `serve()`. Bundled into one classic worker script by
 * build.ts. A language of your own starts from a copy of this directory;
 * outside this repository it imports `@paidia/worker` and
 * `@paidia/protocol` (npm packages) in place of these paths.
 */
import type { Item, Range } from "../../../packages/protocol/index.ts";
import { serve, traceItem } from "../../../packages/worker/index.ts";
import {
  deBruijn,
  expand,
  type Program,
  parse,
  ParseError,
  type Span,
  show,
  step,
  type Term,
  unbound,
} from "./lambda.ts";

/** Steps `run` takes before it gives up, and steps `steps` shows. */
const LIMIT = 1000;
const SHOWN_STEPS = 50;

/** LSP positions (line, UTF-16 column) for offsets, and back. */
function lines(text: string) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return {
    position(offset: number) {
      let line = 0;
      while (line + 1 < starts.length && (starts[line + 1] as number) <= offset) line++;
      return { line, character: offset - (starts[line] as number) };
    },
    offset(p: { line: number; character: number }) {
      return (starts[p.line] ?? text.length) + p.character;
    },
  };
}

const rangeOf = (text: string, span: Span): Range => {
  const l = lines(text);
  return { start: l.position(span.from), end: l.position(span.to) };
};

function parsed(text: string): Program | ParseError {
  try {
    return parse(text);
  } catch (error) {
    if (error instanceof ParseError) return error;
    throw error;
  }
}

/** The smallest subterm containing `from..to`. */
function at(t: Term, from: number, to: number): Term | undefined {
  if (from < t.span.from || to > t.span.to) return undefined;
  const children = t.kind === "lam" ? [t.body] : t.kind === "app" ? [t.fun, t.arg] : [];
  for (const c of children) {
    const inner = at(c, from, to);
    if (inner) return inner;
  }
  return t;
}

/** The normal form of a program's term, or undefined if none comes within `LIMIT` steps. */
function normalForm(program: Program): Term | undefined {
  let t = expand(program);
  for (let i = 0; t && i < LIMIT; i++) {
    const next = step(t);
    if (!next) return t;
    t = next;
  }
  return undefined;
}

/**
 * One line of a page's tests, `two id = id`: whether both terms have the same normal form, with the
 * definitions of the reader's program.
 */
function verdict(line: string, { definitions }: Program) {
  const at = line.indexOf("=");
  const [left, right] = [line.slice(0, at), line.slice(at + 1)].map((side) => {
    const { main } = parse(side);
    return main && normalForm({ definitions, main });
  });
  const ok = left !== undefined && right !== undefined && deBruijn(left) === deBruijn(right);
  const message = left ? `gives ${show(left)}` : `has no normal form within ${LIMIT} steps`;
  return { name: line, ok, ...(ok ? {} : { message }) };
}

function tree(
  t: Term,
  text: string,
): { label: string; range: Range; children?: ReturnType<typeof tree>[] } {
  const range = rangeOf(text, t.span);
  if (t.kind === "var") return { label: t.name, range };
  if (t.kind === "lam") return { label: `λ${t.param}`, range, children: [tree(t.body, text)] };
  return { label: "apply", range, children: [tree(t.fun, text), tree(t.arg, text)] };
}

function graph(t: Term) {
  const nodes: { id: string; label: string; kind: string }[] = [];
  const edges: { from: string; to: string; label?: string }[] = [];
  const walk = (u: Term): string => {
    const id = `n${nodes.length}`;
    nodes.push({
      id,
      label: u.kind === "var" ? u.name : u.kind === "lam" ? `λ${u.param}` : "@",
      kind: u.kind,
    });
    if (u.kind === "lam") edges.push({ from: id, to: walk(u.body) });
    if (u.kind === "app") {
      edges.push({ from: id, to: walk(u.fun), label: "fun" });
      edges.push({ from: id, to: walk(u.arg), label: "arg" });
    }
    return id;
  };
  walk(t);
  return { nodes, edges, layout: "tree" as const };
}

const code = (text: string): Item => ({
  kind: "application/vnd.playground.code+json",
  data: { language: "lambda-template", text },
});

const failure = (text: string, error: ParseError): { status: "error"; items: Item[] } => ({
  status: "error",
  items: [
    {
      kind: "application/vnd.playground.diagnostics+json",
      data: [{ range: rangeOf(text, error.span), severity: 1, message: error.message }],
    },
  ],
});

serve({
  name: "lambda-template",
  version: "1.0.0",
  outputs: [
    {
      id: "run",
      title: "Normal form",
      triggers: ["run"],
      kinds: [
        "application/vnd.playground.code+json",
        "text/plain",
        "application/vnd.playground.diagnostics+json",
      ],
    },
    {
      id: "steps",
      title: "Steps",
      triggers: ["demand"],
      kinds: [
        "application/vnd.playground.code+json",
        "text/plain",
        "application/vnd.playground.diagnostics+json",
      ],
    },
    {
      id: "trace",
      title: "Reduction",
      triggers: ["demand"],
      kinds: [
        "application/vnd.playground.trace+json",
        "text/plain",
        "application/vnd.playground.diagnostics+json",
      ],
    },
    {
      id: "debruijn",
      title: "De Bruijn",
      triggers: ["change"],
      kinds: [
        "application/vnd.playground.code+json",
        "application/vnd.playground.diagnostics+json",
      ],
    },
    {
      id: "tree",
      title: "Syntax tree",
      triggers: ["demand"],
      needs: "selection",
      kinds: [
        "application/vnd.playground.tree+json",
        "text/plain",
        "application/vnd.playground.diagnostics+json",
      ],
    },
    {
      id: "graph",
      title: "Graph",
      triggers: ["demand"],
      kinds: [
        "application/vnd.playground.graph+json",
        "text/plain",
        "application/vnd.playground.diagnostics+json",
      ],
    },
    {
      // Check runs it, on a page with tests: an exercise (docs/protocol.md §5.1).
      id: "check",
      title: "Tests",
      triggers: ["run"],
      tests: true,
      kinds: [
        "application/vnd.playground.verdicts+json",
        "application/vnd.playground.diagnostics+json",
      ],
    },
  ],

  diagnose(document) {
    const program = parsed(document.text);
    if (program instanceof ParseError)
      return [
        {
          range: rangeOf(document.text, program.span),
          severity: 1,
          message: program.message,
          source: "lambda-template",
        },
      ];
    return unbound(program).map((u) => ({
      range: rangeOf(document.text, u.span),
      severity: 2,
      message: `${u.name} is free: it is not bound or defined`,
      source: "lambda-template",
    }));
  },

  hover(document, position) {
    const program = parsed(document.text);
    if (program instanceof ParseError) return null;
    const offset = lines(document.text).offset(position);
    for (const t of [
      ...program.definitions.map((d) => d.term),
      ...(program.main ? [program.main] : []),
    ]) {
      const sub = at(t, offset, offset);
      if (sub) return `\`${show(sub)}\`\n\nde Bruijn: \`${deBruijn(sub)}\``;
    }
    return null;
  },

  completion(document) {
    const program = parsed(document.text);
    const names = program instanceof ParseError ? [] : program.definitions.map((d) => d.name);
    return [
      ...names.map((label) => ({ label, kind: 6, detail: "definition" })),
      // A snippet: the variable is selected, and Tab goes on to the body.
      {
        label: "λ",
        kind: 14,
        detail: "abstraction",
        insertText: `λ\${1:x}. $0`,
        insertTextFormat: 2,
      },
    ];
  },

  produce: {
    run({ document }) {
      const program = parsed(document.text);
      if (program instanceof ParseError) return failure(document.text, program);
      if (!program.main)
        return { status: "ok", items: [{ kind: "text/plain", data: "No term to evaluate.\n" }] };
      const t = normalForm(program);
      if (t) return { status: "ok", items: [code(show(t))] };
      return {
        status: "error",
        items: [{ kind: "text/plain", data: `No normal form within ${LIMIT} steps.\n` }],
      };
    },

    async steps({ document, emit, signal }) {
      const program = parsed(document.text);
      if (program instanceof ParseError) return failure(document.text, program);
      let t = expand(program);
      if (!t) return "ok";
      emit([code(show(t))]);
      for (let i = 0; i < SHOWN_STEPS && !signal.aborted; i++) {
        const next = step(t);
        if (!next) return "ok";
        t = next;
        emit([code(`→ ${show(t)}`)]);
        await new Promise((r) => setTimeout(r, 0));
      }
      if (!step(t)) return "ok";
      return {
        status: "ok",
        items: [{ kind: "text/plain", data: `… (${SHOWN_STEPS} steps shown)\n` }],
      };
    },

    // The same reduction as `steps`, as one item: a slider goes through the terms, and the code's
    // term is marked while each is shown (docs/protocol.md §5.3, "A trace").
    trace({ document }) {
      const program = parsed(document.text);
      if (program instanceof ParseError) return failure(document.text, program);
      let t = expand(program);
      if (!t || !program.main) return "ok";
      const range = rangeOf(document.text, program.main.span);
      const steps = [{ title: "the term", range, items: [code(show(t))] }];
      // The item holds `LIMIT` steps; that the reduction goes on after them is said.
      for (let i = 0; steps.length < LIMIT; i++) {
        const next = step(t);
        if (!next) return { status: "ok", items: [traceItem(steps)] };
        t = next;
        steps.push({ title: `reduction ${i + 1}`, range, items: [code(show(t))] });
      }
      return { status: "ok", items: [traceItem(steps, Boolean(step(t)))] };
    },

    debruijn({ document }) {
      const program = parsed(document.text);
      if (program instanceof ParseError) return failure(document.text, program);
      const t = expand(program);
      return { status: "ok", items: t ? [code(deBruijn(t))] : [] };
    },

    tree({ document, range }) {
      const program = parsed(document.text);
      if (program instanceof ParseError) return failure(document.text, program);
      const l = lines(document.text);
      const from = range ? l.offset(range.start) : 0;
      const to = range ? l.offset(range.end) : 0;
      const terms = [
        ...program.definitions.map((d) => d.term),
        ...(program.main ? [program.main] : []),
      ];
      const sub = terms.map((t) => at(t, from, to)).find((t) => t !== undefined) ?? program.main;
      if (!sub) return { status: "ok", items: [{ kind: "text/plain", data: "No term here.\n" }] };
      return {
        status: "ok",
        items: [{ kind: "application/vnd.playground.tree+json", data: tree(sub, document.text) }],
      };
    },

    graph({ document }) {
      const program = parsed(document.text);
      if (program instanceof ParseError) return failure(document.text, program);
      const t = expand(program);
      if (!t) return { status: "ok", items: [{ kind: "text/plain", data: "No term to draw.\n" }] };
      return {
        status: "ok",
        items: [{ kind: "application/vnd.playground.graph+json", data: graph(t) }],
      };
    },

    check({ document, context }) {
      const program = parsed(document.text);
      if (program instanceof ParseError) return failure(document.text, program);
      const tests = context
        .filter((c) => c.role === "tests")
        .flatMap((c) => c.text.split("\n"))
        .filter((line) => line.trim() !== "" && !line.startsWith("--"));
      // No tests, no verdict: the page has no exercise.
      if (tests.length === 0) return "ok";
      return {
        status: "ok",
        items: [
          {
            kind: "application/vnd.playground.verdicts+json",
            data: tests.map((line) => verdict(line, program)),
          },
        ],
      };
    },
  },
});
