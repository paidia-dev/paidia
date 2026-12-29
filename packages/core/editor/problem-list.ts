/**
 * The list of the problems of the reader's code (docs/plan.md D169): a panel below the code inside
 * the editor's box, opened and focused by Ctrl/⌘+Shift+M, whose chunk this is. `problems.ts` keeps
 * the problems.
 *
 * It is a `listbox`, one tab stop: Up, Down, Page Up, Page Down, Home and End choose a problem and
 * show its place in the code, Enter or a click goes to it as F8 does, and Escape, the list's own key
 * or the button closes the list and gives the focus back. It opens on the problem at the cursor or
 * the next one after it, and what is chosen stays chosen when the problems are told again. An entry
 * says what F8 says, after its line, as the gutter numbers it, and column. A code is text here:
 * assistive technology offers nothing inside an option. The link is in the problem's tooltip. The other places that a
 * problem names (D267) are entries after it, and Enter goes to them; one that leads nowhere goes to its problem.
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
import { gutterNumber, positionAt } from "./code.ts";
import { giveProblems, goToProblem, inWords, type Problem, problemsOf } from "./problems.ts";

/** An entry of the list: a problem, or another place that one names, with its words and what goes there. */
interface Entry extends Problem {
  readonly place?: { readonly words: string; readonly go: () => void };
}

/** What the reader chose, and where the edits since took it: it is chosen again if it comes back. */
interface Choice {
  readonly problem: Entry | undefined;
  readonly at: number;
  /** Its index then: of several that say the same of the same place, it is the one. */
  readonly index: number;
}

/** Opens the list, or closes it. */
const show = StateEffect.define<Choice | null>();
const choose = StateEffect.define<Choice>();

/** The code the chosen problem is about. */
const CHOSEN = Decoration.mark({ class: "cm-lintRange-active" });

const sameWords = (a: Entry | undefined, b: Entry | undefined) =>
  a?.severity === b?.severity &&
  a?.message === b?.message &&
  a?.code === b?.code &&
  a?.place?.words === b?.place?.words;

/**
 * The index in `problems` of the one that was chosen, `was`, now that they are told again: the same
 * words, the nearest to `at`, where the edits took it, and of equals the nearest to its `index`, as two
 * problems may name one place; else the first one after that place.
 */
export function stillChosen(
  problems: readonly Entry[],
  was: Entry | undefined,
  at: number,
  index = 0,
): number {
  const [nearest] = problems
    .flatMap((p, i) =>
      sameWords(p, was) ? [{ i, far: Math.abs(p.from - at), off: Math.abs(i - index) }] : [],
    )
    .sort((a, b) => a.far - b.far || a.off - b.off);
  const now = nearest?.i ?? problems.findIndex((p) => !p.place && p.from >= at);
  return now < 0 ? Math.max(0, problems.length - 1) : now;
}

/** The problems of the reader's code, each with the other places that it names after it. */
const entries = (view: EditorView): Entry[] =>
  problemsOf(view.state).flatMap((problem, _, all) => {
    const toProblem = () => goToProblem(view, problem, all);
    const places = problem.others?.list(view) ?? [];
    return [
      problem,
      ...places.map(({ words, go = toProblem, from = problem.from, to = problem.to }) => {
        return { ...problem, from, to, place: { words, go } };
      }),
    ];
  });

/** What the open list holds, and the chosen one. */
function listed(view: EditorView) {
  const open = view.state.field(listing, false);
  const problems = open ? entries(view) : [];
  const chosen = stillChosen(problems, open?.problem, open?.at ?? 0, open?.index);
  return { problems, chosen, problem: problems[chosen] };
}

/** Chooses the problem at `index`, in sight in the code. */
function chosenNow(problems: readonly Entry[], index: number) {
  const problem = problems[index];
  return {
    choice: { problem, at: problem?.from ?? 0, index },
    sight: problem ? [EditorView.scrollIntoView(problem.from)] : [],
  };
}

function chooseAt(view: EditorView, index: number): void {
  const { problems } = listed(view);
  const last = Math.max(0, problems.length - 1);
  const { choice, sight } = chosenNow(problems, Math.min(Math.max(index, 0), last));
  view.dispatch({ effects: [choose.of(choice), ...sight] });
}

function go(view: EditorView): boolean {
  const { problem } = listed(view);
  if (!problem) return true;
  view.focus();
  if (problem.place) problem.place.go();
  else goToProblem(view, problem, problemsOf(view.state));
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
  chooseAt(view, listed(view).chosen + by(view));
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

/** What is chosen in the open list, or null; its panel, keys and mark are on the editor with it. */
const listing: StateField<Choice | null> = StateField.define<Choice | null>({
  create: () => null,
  update(value, tr) {
    let now = value;
    if (now && tr.docChanged) now = { ...now, at: tr.changes.mapPos(now.at, 1) };
    for (const effect of tr.effects)
      if (effect.is(show)) now = effect.value;
      else if (effect.is(choose) && now) now = effect.value;
    return now;
  },
  provide: (field) => [
    showPanel.from(field, (value) => (value ? listPanel : null)),
    keymap.of(KEYS),
    EditorView.decorations.of((view) => {
      const { problem } = listed(view);
      return problem && problem.from < problem.to
        ? Decoration.set(CHOSEN.range(problem.from, problem.to))
        : Decoration.none;
    }),
  ],
});

/** Makes the chosen option's id its own, whichever root the editors of a page are in. */
let ids = 0;

function listPanel(view: EditorView): Panel {
  /** The problem drawn as the chosen one, and its index. */
  let drawn: Entry | undefined;
  let place = 0;
  /** What the options say, as they were drawn last. */
  let said: readonly string[] | undefined;
  /** Whether what says the other places is asked for. */
  let asked = false;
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

  function draw(was = drawn): void {
    const { state } = view;
    const { problems, chosen, problem } = listed(view);
    const others = asked ? undefined : problems.find((p) => p.others)?.others;
    if (others?.list(view).length === 0) {
      asked = true;
      // The list is drawn again with them; `link.ts` says what went wrong.
      const again = () => {
        const open = view.state.field(listing, false);
        if (open) view.dispatch({ effects: choose.of(open) });
      };
      void others.load().then(again, () => {});
    }
    list.setAttribute("aria-label", state.phrase("Problems"));
    button.setAttribute("aria-label", state.phrase("close"));
    const now = lines(state, problems);
    const other = now.join("\0") !== said?.join("\0");
    if (other) {
      said = now;
      list.replaceChildren(
        ...now.map((text, index) => {
          const option = document.createElement("li");
          if (problems[index]?.place) option.className = "pg-other-place";
          option.setAttribute("role", "option");
          if (problems.length === 0) option.setAttribute("aria-disabled", "true");
          option.textContent = text;
          return option;
        }),
      );
    }
    const another =
      id === "" ||
      !sameWords(was, problem) ||
      was?.from !== problem?.from ||
      // In the same list, another line is another problem, also where it says the same.
      (!other && place !== chosen);
    if (another) id = `pg-problem-${++ids}`;
    drawn = problem;
    place = chosen;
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
  draw();

  return {
    dom,
    update: (update) => {
      if (!moved(update)) return;
      // The problem where the edits took it: at its place still, it is no other one.
      draw(drawn && { ...drawn, from: update.changes.mapPos(drawn.from, 1) });
    },
  };
}

/** Whether the list says something else after the update, or another problem is chosen. */
const moved = (update: ViewUpdate) =>
  update.docChanged ||
  update.state.facet(EditorState.phrases) !== update.startState.facet(EditorState.phrases) ||
  update.transactions.some((tr) => tr.effects.some((e) => e.is(giveProblems) || e.is(choose)));

/** Each problem as the list says it, or that there is none. */
function lines(state: EditorState, problems: readonly Entry[]): string[] {
  if (problems.length === 0) return [state.phrase("No problems")];
  return problems.map((problem) => {
    if (problem.place) return problem.place.words;
    const line = gutterNumber(state, problem.from);
    const column = positionAt(state.doc, problem.from).character + 1;
    // A line that the page hides has no number.
    return `${line === undefined ? "" : `${line}:${column} `}${inWords(state, problem)}`;
  });
}

const inSight = (list: Element) =>
  list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });

/** Opens the list on the problem at the cursor or the next one, and moves the focus into it. */
export function openProblemList(view: EditorView): void {
  const { state } = view;
  const { head } = state.selection.main;
  const problems = entries(view);
  const next = problems.findIndex((p) => !p.place && p.to >= head);
  const { choice, sight } = chosenNow(problems, Math.max(0, next));
  view.dispatch({
    effects: [
      state.field(listing, false) === undefined
        ? StateEffect.appendConfig.of(listing.init(() => choice))
        : state.field(listing)
          ? choose.of(choice)
          : show.of(choice),
      ...sight,
    ],
  });
  const list = listOf(view);
  list?.focus();
  if (list) inSight(list);
}
