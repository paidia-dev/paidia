/**
 * The problems of the document in the editor (docs/plan.md D85, D169), on both CodeMirror rungs:
 * what the language server says (`link.ts`) and what a run's diagnostics items say (the `marks`
 * feature's part). A problem two of them give is one. Each is underlined, and its text is a tooltip
 * under the pointer: the message, its code (a link where the server names a page for it) and its
 * source. Code that a problem's tags call unnecessary is faint, and deprecated code is struck out (D227).
 *
 * - **F8** goes to the next problem of the reader's code and **Shift+F8** to the one before, round
 *   the end: it is selected, its tooltip opens, and a screen reader hears it.
 * - **Ctrl/⌘+Shift+M** opens the list of them, a chunk of its own (`problem-list.ts`).
 *
 * `@codemirror/lint` is not used: its underline is a `data:` image, which `img-src 'self'` refuses
 * (D11), and its list stops at the first problem that ends where the document does.
 */
import {
  type ChangeDesc,
  type EditorState,
  type Extension,
  MapMode,
  StateEffect,
  StateField,
  type Text,
  type Transaction,
} from "@codemirror/state";
import {
  activateHover,
  Decoration,
  type DecorationSet,
  EditorView,
  hoverTooltip,
  keymap,
  WidgetType,
} from "@codemirror/view";
import { severityWord } from "../../data/severity.ts";
import type { Diagnostic } from "../../protocol/index.ts";
import { readersCode } from "./code.ts";

/** Another place that a problem names (D267), as it is now. */
export interface OtherPlace {
  /** Its line and column, or its file and line, and what the server says of it. */
  readonly words: string;
  /** Goes there; undefined where the editor shows no such place. */
  readonly go: (() => void) | undefined;
  /** Its offsets, where it is code that the reader sees. */
  readonly from?: number;
  readonly to?: number;
}

/** The other places of a problem, which a chunk of its own says (`other-places.ts`). */
export interface OtherPlaces {
  readonly count: number;
  /** Loads what says them. */
  readonly load: () => Promise<void>;
  /** None until it is loaded. */
  readonly list: (view: EditorView) => readonly OtherPlace[];
  /** The lines of a tooltip, filled once it is loaded. */
  readonly draw: (view: EditorView) => HTMLElement;
}

/** A diagnostic at its place in the document now, as offsets. */
export interface Problem extends Omit<Diagnostic, "range" | "severity"> {
  readonly from: number;
  readonly to: number;
  /** LSP's: 1 an error, 2 a warning, 3 information, 4 a hint. */
  readonly severity: NonNullable<Diagnostic["severity"]>;
  /** Makes the code's words in the element a link to the page that describes it, where one does. */
  readonly link: (words: HTMLElement) => void;
  /** The other places that the language server named with it. */
  readonly others?: OtherPlaces;
}

const LINK = { load: () => import("../code-link.ts").then((m) => m.linkCode) };

/**
 * `diagnostic` as a problem at `from` to `to`. `foreign`: whether it may come from foreign code or a
 * foreign package now; its code is no link then (D115), nor later when it was so once.
 */
export function problemOf(
  { range: _, severity, ...rest }: Diagnostic,
  from: number,
  to: number,
  foreign: () => boolean,
): Problem {
  const { codeDescription } = rest;
  const never = codeDescription === undefined || foreign();
  return {
    ...rest,
    severity: severity ?? 1,
    from,
    to: Math.max(from, to),
    link: (words) => {
      if (never || foreign()) return;
      void LINK.load()
        .then((link) => link(words, codeDescription, () => never || foreign()))
        .catch((error: unknown) =>
          console.error("a problem's code is shown without a link:", error),
        );
    },
  };
}

const NAMES = ["", "error", "warning", "info", "hint"] as const;
/** What CodeMirror's sheets call a severity. */
export const severityName = ({ severity }: Problem) => NAMES[severity] || "error";

/** Who gives the language server's problems; a run's are given by its output's id, which has no `$`. */
export const SERVER = "$server";

/** All that `by` says of the document now, in place of what it said before. */
export const giveProblems = StateEffect.define<{
  readonly by: string;
  readonly problems: readonly Problem[];
}>();

interface Kept {
  readonly given: ReadonlyMap<string, readonly Problem[]>;
  /** Those of all, each once, in the order of the document. */
  readonly all: readonly Problem[];
  readonly drawn: DecorationSet;
}

const NONE: Kept = { given: new Map(), all: [], drawn: Decoration.none };

/** The problem after an edit, as its mark moves; none when the edit took the code it was about. */
function moved(problem: Problem, changes: ChangeDesc): Problem | undefined {
  const empty = problem.from === problem.to;
  const from = changes.mapPos(problem.from, 1, empty ? MapMode.TrackDel : MapMode.Simple);
  if (from === null) return undefined;
  const to = empty ? from : changes.mapPos(problem.to, -1);
  return !empty && to <= from ? undefined : { ...problem, from, to };
}

/** How much a problem says of its code: of two that are the same, the one that says more is kept. */
const told = ({ code, codeDescription }: Problem) =>
  codeDescription !== undefined ? 2 : code !== undefined ? 1 : 0;

function merged(given: Kept["given"]): Problem[] {
  const each = new Map<string, Problem>();
  for (const problem of [...given.values()].flat()) {
    const { from, to, severity, message } = problem;
    // A compiler breaks and indents its lines otherwise than its language server does.
    const key = JSON.stringify([from, to, severity, message.replace(/\s+/g, " ").trim()]);
    const had = each.get(key);
    const kept = !had || told(problem) > told(had) ? problem : had;
    // What only the other of the two says stays with it.
    const { tags, others } = { ...had, ...problem, ...kept };
    each.set(key, had ? { ...kept, ...(tags && { tags }), ...(others && { others }) } : kept);
  }
  return [...each.values()].sort((a, b) => a.from - b.from || a.to - b.to);
}

/** Marks a place with no text to underline: an empty range, or a line's end. */
class Point extends WidgetType {
  readonly name: string;
  constructor(name: string) {
    super();
    this.name = name;
  }
  override eq(other: Point): boolean {
    return other.name === this.name;
  }
  toDOM(): HTMLElement {
    const point = document.createElement("span");
    point.className = `cm-lintPoint cm-lintPoint-${this.name}`;
    return point;
  }
}

/** The class of the code a tag is about (LSP's `DiagnosticTag`); a tag without one draws nothing. */
const TAGGED: Readonly<Record<number, string>> = { 1: "pg-unnecessary", 2: "pg-deprecated" };

/**
 * How many marks lie over each other at most. Each is an element in the one before it, and a browser's tab
 * crashes on some thousand of them, which a package reaches with as many problems of one place.
 */
const MARKS_OVER = 100;

/** The marks of `problems`, which come in the order of the document. */
function drawn(doc: Text, problems: readonly Problem[]): DecorationSet {
  /** The ends of the marks that a new one would lie over. */
  let over: number[] = [];
  return Decoration.set(
    problems.flatMap((problem) => {
      const { from, to, severity, tags = [] } = problem;
      const name = severityName(problem);
      if (/^\n*$/.test(doc.sliceString(from, Math.min(to, from + 9))))
        return [Decoration.widget({ widget: new Point(name), side: 1 }).range(from)];
      const classes = tags.flatMap((tag) => TAGGED[tag] ?? []);
      // A hint whose tag is drawn needs no line below it too.
      if (severity !== 4 || classes.length === 0) classes.push(`cm-lintRange cm-lintRange-${name}`);
      // Each a mark of its own: the lines of two lie over each other, those of one do not.
      over = over.filter((end) => end > from);
      const most = classes.slice(0, MARKS_OVER - over.length);
      over.push(...most.map(() => to));
      return most.map((c) => Decoration.mark({ class: c }).range(from, to));
    }),
    true,
  );
}

/** What is kept after an edit: moved, not made again, as a key press must stay cheap. */
function edited(kept: Kept, changes: ChangeDesc): Kept {
  const now = new Map(kept.all.map((problem) => [problem, moved(problem, changes)]));
  const through = (problems: readonly Problem[]) =>
    problems.flatMap((p) => (now.has(p) ? now.get(p) : moved(p, changes)) ?? []);
  return {
    given: new Map([...kept.given].map(([by, problems]) => [by, through(problems)])),
    all: through(kept.all),
    drawn: kept.drawn.map(changes),
  };
}

function after(kept: Kept, tr: Transaction): Kept {
  const now = tr.docChanged && kept.all.length > 0 ? edited(kept, tr.changes) : kept;
  let { given } = now;
  for (const effect of tr.effects)
    if (effect.is(giveProblems)) given = new Map(given).set(effect.value.by, effect.value.problems);
  if (given === now.given) return now;
  const all = merged(given);
  return { given, all, drawn: drawn(tr.newDoc, all) };
}

const field = StateField.define<Kept>({
  create: () => NONE,
  update: after,
});

/** The language server's problems, where the document has them now. */
export const serverProblems = (state: EditorState): readonly Problem[] =>
  state.field(field).given.get(SERVER) ?? [];

/** The problems of the lines that have a number, the reader's, in the code's order. */
export const problemsOf = (state: EditorState): Problem[] => {
  const { numberedFrom } = readersCode(state);
  return state.field(field).all.filter((p) => p.from >= numberedFrom);
};

const PHRASES = {
  error: "Error: $",
  warning: "Warning: $",
  info: "Information: $",
  hint: "Hint: $",
  others: "other places: $",
};

/** A problem's text after the word for its severity, which a text that begins with it does not get twice. */
function said(state: EditorState, problem: Problem): string {
  const { message } = problem;
  const phrase = PHRASES[severityName(problem)];
  const word = severityWord(state.phrase(phrase, ""), message);
  return word ? state.phrase(phrase, message) : message;
}

/** One problem in words: its severity and text, then its source and code, and how many `others` it names. */
export function inWords(state: EditorState, problem: Problem, others = 0): string {
  const { source, code } = problem;
  const from = [source, code].filter((word) => word !== undefined && word !== "").join(" ");
  const more = others > 0 ? state.phrase(PHRASES.others, others) : "";
  const beside = [from, more].filter(Boolean).join("; ");
  return said(state, problem) + (beside ? ` (${beside})` : "");
}

/** Problems as a screen reader hears them. */
const heard = (state: EditorState, problems: readonly Problem[]): string =>
  problems.map((problem) => inWords(state, problem, problem.others?.count)).join(" ");

/** The problems at the cursor in words, for a screen reader; none where there is none. */
export function problemsAtCursor(state: EditorState): string {
  const { head } = state.selection.main;
  const { all } = state.field(field);
  return heard(
    state,
    all.filter(({ from, to }) => from <= head && head <= to),
  );
}

/** A problem's severity and text with its code after them: a link where a page describes it. */
function messageNodes(state: EditorState, problem: Problem): Node {
  const { code, link } = problem;
  const nodes = document.createDocumentFragment();
  nodes.append(said(state, problem));
  if (code === undefined || code === "") return nodes;
  const words = document.createElement("span");
  words.className = "pg-diagnostic-code";
  words.textContent = String(code);
  nodes.append(" ", words);
  link(words);
  return nodes;
}

function tooltip(view: EditorView, problems: readonly Problem[]): HTMLElement {
  const { state } = view;
  const element = (name: string, className: string, ...children: (Node | string)[]) => {
    const made = document.createElement(name);
    made.className = className;
    made.append(...children);
    return made;
  };
  return element(
    "ul",
    "cm-tooltip-lint",
    ...problems.map((problem) =>
      element(
        "li",
        `cm-diagnostic cm-diagnostic-${severityName(problem)}`,
        element("span", "cm-diagnosticText", messageNodes(state, problem)),
        ...(problem.others ? [problem.others.draw(view)] : []),
        ...(problem.source ? [element("div", "cm-diagnosticSource", problem.source)] : []),
      ),
    ),
  );
}

const hover = hoverTooltip(
  (view, pos, side) => {
    const found = view.state
      .field(field)
      .all.filter(
        ({ from, to }) =>
          from <= pos &&
          pos <= to &&
          (from === to || ((from < pos || side > 0) && (pos < to || side < 0))),
      );
    const first = found[0];
    if (!first) return null;
    return {
      pos: first.from,
      end: first.to,
      above: true,
      create: () => ({ dom: tooltip(view, found) }),
    };
  },
  { hideOn: (tr) => tr.docChanged || tr.effects.some((effect) => effect.is(giveProblems)) },
);

/** The problem before (-1) or after (1) the selection among `problems`, round the end. */
export function problemBeside(
  problems: readonly Problem[],
  selection: { readonly from: number; readonly to: number },
  way: -1 | 1,
): Problem | undefined {
  const beyond = (p: Problem) => (p.from - selection.from || p.to - selection.to) * way > 0;
  return way > 0
    ? (problems.find(beyond) ?? problems[0])
    : (problems.findLast(beyond) ?? problems.at(-1));
}

/** What selected a problem, as the selection's `userEvent`: the tooltip that follows is not the pointer's. */
export const TO_PROBLEM = "select.problem";

/**
 * Goes to `problem`, one of the reader's: selects it, opens its tooltip and has a screen reader hear
 * it, with the others of `mine` at the same place.
 */
export function goToProblem(view: EditorView, problem: Problem, mine: readonly Problem[]): void {
  const { from, to } = problem;
  const here = mine.filter((p) => p.from === from && p.to === to);
  view.dispatch({
    selection: { anchor: from, head: to },
    scrollIntoView: true,
    userEvent: TO_PROBLEM,
    effects: EditorView.announce.of(heard(view.state, here)),
  });
  activateHover(view, from, 1, {
    tooltip: hover,
    until: ({ newSelection: { main } }) => main.head < from || main.head > to,
  });
}

/** The list of problems: a chunk the key loads. */
const LIST = { load: () => import("./problem-list.ts").then((m) => m.openProblemList) };

/**
 * The problems, their underlines and tooltip, and their keys; `none` is what a screen reader hears
 * at F8 when there is none. Not `shown`, they are only held: a fix is still asked for with them.
 */
export function problemsExtension(none: (state: EditorState) => string, shown: boolean): Extension {
  if (!shown) return field;
  const go = (way: -1 | 1) => (view: EditorView) => {
    const { state } = view;
    const mine = problemsOf(state);
    const next = problemBeside(mine, state.selection.main, way);
    if (next) goToProblem(view, next, mine);
    else view.dispatch({ effects: EditorView.announce.of(none(state)) });
    return true;
  };
  return [
    field,
    EditorView.decorations.from(field, (value) => value.drawn),
    hover,
    LOOK,
    keymap.of([
      { key: "F8", run: go(1), shift: go(-1), preventDefault: true },
      {
        key: "Mod-Shift-m",
        run: (view) => {
          void LIST.load().then(
            (open) => open(view),
            (error: unknown) => console.error("the list of problems did not load:", error),
          );
          return true;
        },
        preventDefault: true,
      },
    ]),
  ];
}

/** What the marks and the tooltip need whatever the page styles; the colours are `editor.css`'s. */
const LOOK = EditorView.baseTheme({
  ".cm-lintPoint": {
    position: "relative",
    "&:after": {
      content: '""',
      position: "absolute",
      bottom: "0",
      left: "-2px",
      borderLeft: "3px solid transparent",
      borderRight: "3px solid transparent",
      borderBottom: "4px solid",
    },
  },
  ".cm-tooltip-lint": { margin: "0", padding: "0" },
  ".cm-diagnostic": {
    display: "block",
    padding: "3px 6px 3px 8px",
    borderLeft: "5px solid",
    whiteSpace: "pre-wrap",
  },
  ".cm-diagnosticSource": { fontSize: "70%" },
});
