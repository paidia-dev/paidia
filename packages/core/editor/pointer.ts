/**
 * The name under the pointer that a click goes to the definition of (docs/plan.md D187), in the code or in
 * an inlay hint (D253): underlined while Ctrl (⌘ on a Mac) is held, once the server says that it has one. A chunk of its own, loaded the
 * first time the pointer moves over the code with the key held (`definition.ts`).
 */
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import { definitionAt, definitionKey, hintDefinition } from "./definition.ts";

const DEFINED = "pg-definition";
const NAME = Decoration.mark({ class: DEFINED });

const underline = StateEffect.define<DecorationSet>();
const underlined = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(underline)) return effect.value;
    return tr.docChanged ? Decoration.none : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function draw(view: EditorView, names: DecorationSet): void {
  const field = view.state.field(underlined, false);
  if (names.size === 0 && !field?.size) return;
  const added = field ? [] : [StateEffect.appendConfig.of(underlined.init(() => names))];
  view.dispatch({ effects: [...added, underline.of(names)] });
}

/** Where the pointer is over each editor, and the word there that the server was asked about. */
const over = new WeakMap<EditorView, { x: number; y: number; word?: string | undefined }>();

/** The pointer moved or left, or a key went down or up, over the code of `view`. */
export function point(view: EditorView, event: MouseEvent | KeyboardEvent): void {
  if (event.type === "mouseleave") over.delete(view);
  else if ("clientX" in event)
    over.set(view, { ...over.get(view), x: event.clientX, y: event.clientY });
  const place = over.get(view);
  const { state } = view;
  const held = place !== undefined && definitionKey(event);
  const hinted = held ? hintDefinition(view)?.element : undefined;
  for (const part of view.contentDOM.querySelectorAll(`.pg-inlay-hint > .${DEFINED}`))
    if (part !== hinted) part.classList.remove(DEFINED);
  hinted?.classList.add(DEFINED);
  const pos = held && !hinted ? view.posAtCoords(place) : null;
  const word = pos === null ? null : state.wordAt(pos);
  const named = word ? `${word.from}-${word.to}` : undefined;
  if (place && place.word === named) return;
  if (place) place.word = named;
  draw(view, Decoration.none);
  if (!word || pos === null) return;
  void definitionAt(view, pos, "pointer").then((found) => {
    if (found && over.get(view)?.word === named && view.state.doc === state.doc)
      draw(view, Decoration.set(NAME.range(word.from, word.to)));
  });
}
