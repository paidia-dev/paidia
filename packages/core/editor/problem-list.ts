/**
 * The list of the problems of the reader's code (docs/plan.md D169): a panel below the code inside
 * the editor's box, opened and focused by Ctrl/⌘+Shift+M, whose chunk this is. `problems.ts` keeps
 * the problems.
 *
 * It is a `listbox`, one tab stop: Up, Down, Page Up, Page Down, Home and End choose a problem and
 * show its place in the code, Enter or a click goes to it as F8 does, and Escape, the list's own key
 * or the button closes the list and gives the focus back. It opens on the problem at the cursor or
 * the next one after it, and what is chosen stays chosen when the problems are told again. An entry
 * says what F8 says, after its line and column. A code is text here: assistive technology offers
 * nothing inside an option. The link is in the problem's tooltip.
 */
import { EditorState, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  getPanel,
  type KeyBinding,
  keymap,
  type Panel,
  runScopeHandlers,
  showPanel,
  type ViewUpdate,
} from "@codemirror/view";
import { giveProblems, goToProblem, inWords, type Problem, problemsFrom } from "./problems.ts";

/** What the reader chose, and where the edits since took it: it is chosen again if it comes back. */
interface Choice {
  readonly problem: Problem | undefined;
  readonly at: number;
}

/** The open list. */
interface Listing {
  /** Where the reader's code starts now. */
  readonly start: () => number;
  readonly choice: Choice;
}

const show = StateEffect.define<Listing | null>();
const choose = StateEffect.define<Choice>();

/** The code the chosen problem is about. */
const CHOSEN = Decoration.mark({ class: "cm-lintRange-active" });

const sameWords = (a: Problem | undefined, b: Problem | undefined) =>
  a?.severity === b?.severity && a?.message === b?.message && a?.code === b?.code;

/**
 * The index in `problems` of the one that was chosen, `was`, now that they are told again: the same
 * words, the nearest to `at`, where the edits took it; else the first one after that place.
 */
export function stillChosen(
  problems: readonly Problem[],
  was: Problem | undefined,
  at: number,
): number {
  const same = problems.filter((p) => sameWords(p, was));
  const nearest = same.sort((a, b) => Math.abs(a.from - at) - Math.abs(b.from - at))[0];
  const index = nearest ? problems.indexOf(nearest) : problems.findIndex((p) => p.from >= at);
  return index < 0 ? Math.max(0, problems.length - 1) : index;
}

/** The problems the open list holds, and the chosen one. */
function listed(state: EditorState) {
  const open = state.field(listing, false);
  const problems = open ? problemsFrom(state, open.start()) : [];
  const chosen = stillChosen(problems, open?.choice.problem, open?.choice.at ?? 0);
  return { problems, chosen, problem: problems[chosen] };
}

/** Chooses `problem`, in sight in the code. */
const chosenNow = (problem: Problem | undefined) => ({
  choice: { problem, at: problem?.from ?? 0 },
  sight: problem ? [EditorView.scrollIntoView(problem.from)] : [],
});

function chooseAt(view: EditorView, index: number): void {
  const { problems } = listed(view.state);
  const { choice, sight } = chosenNow(
    problems[Math.min(Math.max(index, 0), Math.max(0, problems.length - 1))],
  );
  view.dispatch({ effects: [choose.of(choice), ...sight] });
}

function go(view: EditorView): boolean {
  const { problem, problems } = listed(view.state);
  if (!problem) return true;
  view.focus();
  goToProblem(view, problem, problems);
  return true;
}

function close(view: EditorView): boolean {
  view.focus();
  view.dispatch({ effects: show.of(null) });
  return true;
}

const listOf = (view: EditorView) => getPanel(view, listPanel)?.dom.querySelector("ul");

/** How many problems the list shows at once, less one: what a page moves by. */
function page(view: EditorView): number {
  const list = listOf(view);
  const entry = list?.querySelector("li")?.offsetHeight;
  return list && entry ? Math.max(1, Math.floor(list.clientHeight / entry) - 1) : 1;
}

const move = (by: (view: EditorView) => number) => (view: EditorView) => {
  chooseAt(view, listed(view.state).chosen + by(view));
  return true;
};

/** Where the list's own keys act, as `search-panel` is where the search's do. */
const SCOPE = "pg-problems";

const KEYS = (
  [
    { key: "ArrowDown", run: move(() => 1) },
    { key: "ArrowUp", run: move(() => -1) },
    { key: "PageDown", run: move(page) },
    { key: "PageUp", run: move((view) => -page(view)) },
    { key: "Home", run: move(() => -Infinity) },
    { key: "End", run: move(() => Infinity) },
    { key: "Enter", run: go },
    { key: "Escape", run: close },
    { key: "Mod-Shift-m", run: close },
  ] satisfies KeyBinding[]
).map((binding) => ({ ...binding, scope: SCOPE }));

/** The open list, or null; its panel, keys and mark are on the editor with it. */
const listing: StateField<Listing | null> = StateField.define<Listing | null>({
  create: () => null,
  update(value, tr) {
    let now = value;
    if (now && tr.docChanged)
      now = { ...now, choice: { ...now.choice, at: tr.changes.mapPos(now.choice.at, 1) } };
    for (const effect of tr.effects)
      if (effect.is(show)) now = effect.value;
      else if (effect.is(choose) && now) now = { ...now, choice: effect.value };
    return now;
  },
  provide: (field) => [
    showPanel.from(field, (value) => (value ? listPanel : null)),
    keymap.of(KEYS),
    EditorView.decorations.of(({ state }) => {
      const { problem } = listed(state);
      return problem && problem.from < problem.to
        ? Decoration.set(CHOSEN.range(problem.from, problem.to))
        : Decoration.none;
    }),
  ],
});

/** Makes the chosen option's id its own, whichever root the editors of a page are in. */
let ids = 0;

function listPanel(view: EditorView): Panel {
  /** The problem drawn as the chosen one. */
  let drawn: Problem | undefined;
  /** What the options say, as they were drawn last. */
  let said: readonly string[] | undefined;
  /** Another one whenever another problem is chosen, by the reader or not: a screen reader reads it then. */
  let id = "";

  const list = document.createElement("ul");
  list.setAttribute("role", "listbox");
  list.tabIndex = 0;
  const button = document.createElement("button");
  button.type = "button";
  button.name = "close";
  button.textContent = "×";
  const dom = document.createElement("div");
  dom.className = "cm-panel pg-problems";
  dom.append(list, button);

  function draw(state: EditorState, was = drawn): void {
    const { problems, chosen, problem } = listed(state);
    list.setAttribute("aria-label", state.phrase("Problems"));
    button.setAttribute("aria-label", state.phrase("close"));
    const now = lines(state, problems);
    if (now.join("\0") !== said?.join("\0")) {
      said = now;
      list.replaceChildren(
        ...now.map((text) => {
          const option = document.createElement("li");
          option.setAttribute("role", "option");
          if (problems.length === 0) option.setAttribute("aria-disabled", "true");
          option.textContent = text;
          return option;
        }),
      );
    }
    const another = id === "" || !sameWords(was, problem) || was?.from !== problem?.from;
    if (another) id = `pg-problem-${++ids}`;
    drawn = problem;
    [...list.children].forEach((option, index) => {
      option.setAttribute("aria-selected", String(problem !== undefined && index === chosen));
      if (index === chosen) option.id = id;
      else option.removeAttribute("id");
    });
    list.setAttribute("aria-activedescendant", id);
    if (another && list.matches(":focus")) inSight(list);
  }

  dom.addEventListener("keydown", (event) => {
    // The button's own Enter presses it.
    if (event.target === button && event.key === "Enter") return;
    if (runScopeHandlers(view, event, SCOPE)) event.preventDefault();
  });
  list.addEventListener("click", (event) => {
    const index = [...list.children].findIndex((option) => option.contains(event.target as Node));
    if (index < 0) return;
    chooseAt(view, index);
    go(view);
  });
  button.addEventListener("click", () => close(view));
  draw(view.state);

  return {
    dom,
    update: (update) => {
      if (!moved(update)) return;
      // The problem where the edits took it: at its place still, it is no other one.
      draw(update.state, drawn && { ...drawn, from: update.changes.mapPos(drawn.from, 1) });
    },
  };
}

/** Whether the list says something else after the update, or another problem is chosen. */
const moved = (update: ViewUpdate) =>
  update.docChanged ||
  update.state.facet(EditorState.phrases) !== update.startState.facet(EditorState.phrases) ||
  update.transactions.some((tr) => tr.effects.some((e) => e.is(giveProblems) || e.is(choose)));

/** Each problem as the list says it, or that there is none. */
function lines(state: EditorState, problems: readonly Problem[]): string[] {
  if (problems.length === 0) return [state.phrase("No problems")];
  const code = state.field(listing)?.start() ?? 0;
  const first = state.doc.lineAt(code).number;
  return problems.map((problem) => {
    const line = state.doc.lineAt(problem.from);
    const column = problem.from - Math.max(line.from, code) + 1;
    return `${line.number - first + 1}:${column} ${inWords(state, problem)}`;
  });
}

const inSight = (list: Element) =>
  list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });

/**
 * Opens the list on the problem at the cursor or the next one, and moves the focus into it. `start`
 * is where the reader's code starts now.
 */
export function openProblemList(view: EditorView, start: () => number): void {
  const { state } = view;
  const { head } = state.selection.main;
  const problems = problemsFrom(state, start());
  const { choice, sight } = chosenNow(problems.find((p) => p.to >= head) ?? problems[0]);
  const open: Listing = { start, choice };
  view.dispatch({
    effects: [
      state.field(listing, false) === undefined
        ? StateEffect.appendConfig.of(listing.init(() => open))
        : state.field(listing)
          ? choose.of(choice)
          : show.of(open),
      ...sight,
    ],
  });
  const list = listOf(view);
  list?.focus();
  if (list) inSight(list);
}
