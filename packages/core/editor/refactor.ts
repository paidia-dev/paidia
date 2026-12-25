/**
 * What the editor asks the reader before a request goes to the server (docs/plan.md D94): the
 * new name of a rename, which of the references to go to, which of the code actions to apply.
 * Loaded by the first key or control press that needs it, never with the editor. Every answer
 * is placed over what was typed since, and an edit applies as the reader's own change, only to
 * the reader's code (`applyEdits`): a stale answer is dropped, a read-only editor refuses.
 */
import { EditorSelection } from "@codemirror/state";
import type { EditorView, Tooltip } from "@codemirror/view";
import { codeText } from "../code-text.ts";
import { codeChanges } from "../queries/edits.ts";
import type { CodeAction } from "../queries/shape.ts";
import { applyEdits } from "./actions.ts";
import { gutterNumber, positionAt, readersCode, showing } from "./code.ts";
import { linkOf } from "./link.ts";
import { closePanel, type Command, setPanel } from "./panel.ts";

function show(
  view: EditorView,
  pos: number,
  label: string,
  dom: HTMLElement,
  focus: () => void,
): void {
  const tooltip: Tooltip = {
    pos,
    above: false,
    strictSide: false,
    arrow: false,
    create: () => ({ dom, mount: focus }),
  };
  dom.classList.add("pg-panel");
  dom.setAttribute("aria-label", label);
  view.dispatch({ effects: setPanel.of(tooltip) });
}

/** The word at `pos`, as the name to start a rename from when the server names none. */
function wordAt(view: EditorView, pos: number): { from: number; to: number } {
  return view.state.wordAt(pos) ?? { from: pos, to: pos };
}

/** The box for a new name, over the name at the cursor. */
async function startRename(view: EditorView): Promise<boolean> {
  const link = linkOf(view);
  if (!link?.session.capabilities.rename || view.state.readOnly) return false;
  const head = view.state.selection.main.head;
  const version = link.sync();
  const prepared = await link.session
    .prepareRename(positionAt(view.state.doc, head))
    .catch(() => null);
  if (!prepared || !link.isCurrent(version)) return false;
  const from = prepared.range ? link.place(version, prepared.range.start, 1) : null;
  const to = prepared.range ? link.place(version, prepared.range.end, -1) : null;
  const span = from !== null && to !== null && from <= to ? { from, to } : wordAt(view, head);
  const name = prepared.placeholder ?? view.state.sliceDoc(span.from, span.to);
  const label = view.state.phrase("New name");
  const input = document.createElement("input");
  input.type = "text";
  input.value = name;
  input.className = "pg-rename-input";
  input.setAttribute("aria-label", label);
  input.spellcheck = false;
  input.autocomplete = "off";
  const box = document.createElement("div");
  box.append(input);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closePanel(view);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const next = input.value.trim();
      closePanel(view);
      if (next !== "" && next !== name) void rename(view, head, next);
    }
  });
  show(view, span.from, label, box, () => {
    input.focus();
    input.select();
  });
  return true;
}

async function rename(view: EditorView, head: number, newName: string): Promise<void> {
  const link = linkOf(view);
  if (!link) return;
  link.sync();
  const answer = await link.session
    .rename(positionAt(view.state.doc, head), newName)
    .catch(() => null);
  const edits = answer && link.session.editsFor(answer.edit);
  if (edits) applyEdits(view, answer.version, edits, "input.rename");
}

/** Makes the options' ids unique across panels. */
let made = 0;

/** A list of choices at the cursor: Up and Down move, Enter chooses, Escape closes. */
function listbox(
  view: EditorView,
  label: string,
  choices: readonly { text: string; choose(): void }[],
  empty: string,
): void {
  const pos = view.state.selection.main.head;
  const list = document.createElement("ul");
  list.setAttribute("role", "listbox");
  list.tabIndex = 0;
  list.className = "pg-list";
  let active = 0;
  const items = choices.map((choice, index) => {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.append(...codeText(choice.text));
    li.addEventListener("click", () => {
      closePanel(view);
      choice.choose();
    });
    li.addEventListener("mousemove", () => mark(index));
    return li;
  });
  const mark = (index: number): void => {
    active = index;
    for (const [i, li] of items.entries())
      li.setAttribute("aria-selected", i === index ? "true" : "false");
    const on = items[index];
    if (!on) return;
    on.scrollIntoView({ block: "nearest" });
    list.setAttribute("aria-activedescendant", on.id);
  };
  if (items.length === 0) {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", "false");
    li.textContent = empty;
    items.push(li);
  }
  for (const [i, li] of items.entries()) li.id = `pg-choice-${++made}-${i}`;
  list.append(...items);
  list.addEventListener("keydown", (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      mark((active + step + items.length) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      closePanel(view);
      choices[active]?.choose();
    } else if (event.key === "Escape") {
      event.preventDefault();
      closePanel(view);
    }
  });
  show(view, pos, label, list, () => {
    list.focus();
    if (choices.length > 0) mark(0);
  });
}

async function references(view: EditorView): Promise<boolean> {
  const link = linkOf(view);
  if (!link?.session.capabilities.references) return false;
  const version = link.sync();
  const found = await link.session
    .references(positionAt(view.state.doc, view.state.selection.main.head))
    .catch(() => []);
  if (!link.isCurrent(version)) return false;
  const own = found.flatMap((l) => {
    const at = l.uri === link.session.uri ? link.place(version, l.range.start, 1) : null;
    return at === null ? [] : [at];
  });
  // One in a cell that this one only reads is left out; one in the folded code has no number, and unfolds it.
  const choices = [...own]
    .sort((a, b) => a - b)
    .filter((at) => showing(view.state, at))
    .map((at) => {
      const number = gutterNumber(view.state, at);
      return {
        text: `${number === undefined ? "" : `${number}: `}${view.state.doc.lineAt(at).text.trim()}`,
        choose() {
          view.dispatch({
            effects: showing(view.state, at) ?? [],
            selection: EditorSelection.cursor(at),
            scrollIntoView: true,
          });
          view.focus();
        },
      };
    });
  listbox(view, view.state.phrase("References"), choices, view.state.phrase("No references found"));
  return true;
}

async function codeActions(view: EditorView): Promise<boolean> {
  const link = linkOf(view);
  if (!link?.session.capabilities.codeActions || view.state.readOnly) return false;
  const main = view.state.selection.main;
  const version = link.sync();
  const found = await link.session
    .codeActions({
      start: positionAt(view.state.doc, main.from),
      end: positionAt(view.state.doc, main.to),
    })
    .catch(() => [] as CodeAction[]);
  if (!link.isCurrent(version)) return false;
  // One that only runs a command, or edits another document (D85) or text around the code, is not
  // offered.
  const offered = found.flatMap((a) => {
    const edits = a.edit ? link.session.editsFor(a.edit) : null;
    const code = readersCode(view.state);
    return edits && codeChanges(link.session.text, code, edits, "kept") ? [{ a, edits }] : [];
  });
  listbox(
    view,
    view.state.phrase("Code actions"),
    offered.map(({ a, edits }) => ({
      text: a.title,
      choose() {
        applyEdits(view, version, edits, "input.fix");
      },
    })),
    view.state.phrase("No code actions here"),
  );
  return true;
}

/** Runs a command at the cursor; whether it opened a panel. */
export function run(view: EditorView, command: Command): Promise<boolean> {
  return { rename: startRename, "code-actions": codeActions, references }[command](view);
}
