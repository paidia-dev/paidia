/**
 * Going to the definition of a name (docs/plan.md D85, D179, D187): with F12 the one at the cursor, with
 * Ctrl (⌘ on a Mac) and a click the one pressed, in the code or in an inlay hint (D253). A definition may be
 *
 * - in the document: the cursor goes there, and folded code unfolds; a cell that this one only reads (D201) shows nothing;
 * - in a file beside the code: the file's box opens;
 * - in a file of the server's own, such as a library's, if the server gives its text: `library.ts`
 *   shows it below the code.
 *
 * Any other place does nothing. While the key is held, `pointer.ts` underlines the name under the
 * pointer that has a definition. Both chunks load with their first use.
 */
import { EditorSelection, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { hintsAt, pointedHint } from "../inlay-hints.ts";
import type { InlayHintPart, Location } from "../queries/shape.ts";
import { positionAt, readersCode, showing } from "./code.ts";
import { linkOf, type SessionLink } from "./link.ts";
import { hintsPlugin } from "./tokens.ts";

/** Reads a file of the server's own below the code. */
const LIBRARY = { load: () => import("./library.ts").then((m) => m.openLibrary) };
/** Underlines the name under the pointer. */
const POINTER = { load: () => import("./pointer.ts").then((m) => m.point) };

/**
 * What goes to the definition of the name at `pos`; undefined if it has none that the editor shows. `asker`:
 * a newer question of the same one takes this one's place.
 */
export async function definitionAt(
  view: EditorView,
  pos: number,
  asker: "key" | "pointer",
): Promise<Definition | undefined> {
  const link = linkOf(view);
  if (!link?.session.capabilities.definition) return undefined;
  const version = link.sync();
  const found = await link.session
    .definition(positionAt(view.state.doc, pos), {
      signal: link.question(`definition by ${asker}`),
    })
    .catch(() => []);
  for (const place of found) {
    const go = goTo(view, link, version, place);
    if (!go) continue;
    const own = place.uri === link.session.uri;
    const from = own ? link.place(version, place.range.start, 1) : null;
    const to = own ? link.place(version, place.range.end, -1) : null;
    return { go, here: from !== null && to !== null && from <= pos && pos <= to };
  }
  return undefined;
}

/** What goes to a definition, and whether it is where it was asked from. */
export interface Definition {
  readonly go: () => void;
  readonly here: boolean;
}

/** What goes to `place`, of the document as the server had it at `version`; undefined if the editor does not show it. */
export const goTo = (
  view: EditorView,
  link: SessionLink,
  version: number | undefined,
  place: Location,
): (() => void) | undefined =>
  place.uri === link.session.uri
    ? inDocument(view, link.place(version, place.range.start, 1))
    : (besideCode(view, place.uri, link.session.uri) ?? inLibrary(view, link, place));

/** The offset of the place in this document that a part of a hint names (D253). */
export const partPlace = (view: EditorView, link: SessionLink, { location }: InlayHintPart) =>
  location?.uri === link.session.uri
    ? link.place(view.plugin(hintsPlugin)?.version, location.range.start, 1)
    : null;

/**
 * What goes where a part of a hint leads: to the definition of the name at its place, as LSP has it, and to that place
 * where the server gives none.
 */
function partDefinition(
  view: EditorView,
  part: InlayHintPart,
  asker: "key" | "pointer",
): (() => void) | undefined {
  const link = linkOf(view);
  const go =
    link && part.location && goTo(view, link, view.plugin(hintsPlugin)?.version, part.location);
  if (!go) return undefined;
  const at = partPlace(view, link, part);
  if (at === null) return go;
  return () => void definitionAt(view, at, asker).then((found) => (found?.go ?? go)());
}

/** What goes where the part of a hint under the pointer leads, with the part's element. */
export function hintDefinition(
  view: EditorView,
): { readonly go: () => void; readonly element: Element } | undefined {
  const { part, element } = pointedHint(view) ?? {};
  const go = part && partDefinition(view, part, "pointer");
  return go && element && { go, element };
}

/**
 * F12: goes to the definition of the name at the cursor. Where the server gives none, or the name is written here, it
 * goes where the first hint at the cursor leads: the type after a name, say.
 */
export async function goToDefinition(view: EditorView): Promise<void> {
  const at = view.state.selection.main.head;
  const found = await definitionAt(view, at, "key");
  const hinted = () =>
    hintsAt(view.state, at)
      .flatMap(({ parts = [] }) => parts)
      .map((part) => partDefinition(view, part, "key"))
      .find((go) => go !== undefined);
  ((!found || found.here ? hinted() : undefined) ?? found?.go)?.();
}

function inDocument(view: EditorView, at: number | null): (() => void) | undefined {
  if (at === null || at > view.state.doc.length || !showing(view.state, at)) return undefined;
  return () => {
    view.dispatch({
      effects: showing(view.state, at) ?? [],
      selection: EditorSelection.cursor(at),
      scrollIntoView: true,
      userEvent: "select.definition",
    });
    view.focus();
  };
}

/**
 * A file beside the code, named in place of the document's last segment (D179): opens its box above
 * the code and goes to it. Undefined where no box shows such a file.
 */
function besideCode(view: EditorView, uri: string, own: string): (() => void) | undefined {
  const directory = own.slice(0, own.lastIndexOf("/") + 1);
  if (!uri.startsWith(directory)) return undefined;
  let name: string;
  try {
    name = decodeURIComponent(uri.slice(directory.length));
  } catch {
    return undefined; // The server's own words.
  }
  // The editor draws what is in view alone: its decorations say which files have a box.
  const start = readersCode(view.state).from;
  let shown = false;
  for (const set of view.state.facet(EditorView.decorations))
    if (typeof set !== "function")
      set.between(start, start, (_from, _to, { spec }) => {
        shown ||= spec.file === name;
      });
  if (!shown) return undefined;
  return () => {
    view.dispatch({ effects: EditorView.scrollIntoView(start) });
    // Reading the layout makes that scroll now, not after the one below.
    view.coordsAtPos(start);
    for (const summary of view.dom.querySelectorAll<HTMLElement>(".pg-note-file > summary")) {
      if (summary.textContent !== name) continue;
      (summary.parentElement as HTMLDetailsElement).open = true;
      summary.scrollIntoView({ block: "nearest" });
      summary.focus({ preventScroll: true });
    }
  };
}

/** A file of the server's own, if it gives the text of such a one. */
function inLibrary(
  view: EditorView,
  link: SessionLink,
  { uri, range }: Location,
): (() => void) | undefined {
  if (!link.session.givesFile(uri)) return undefined;
  return () => {
    const { doc, selection } = view.state;
    void Promise.all([link.session.fileText(uri), LIBRARY.load()]).then(
      ([text, open]) => {
        // It takes the focus: not from a reader who typed or went elsewhere in the meantime.
        const waits = view.hasFocus && view.state.doc === doc && view.state.selection.eq(selection);
        if (text !== null && waits) open(view, { uri, text, at: range.start });
      },
      () => {}, // Nothing to show.
    );
  };
}

/** Whether the key that makes a click go to a definition is held. */
export const definitionKey = (event: MouseEvent | KeyboardEvent): boolean =>
  (/Mac|iPhone|iPad/.test(navigator.platform) ? event.metaKey : event.ctrlKey) &&
  !event.altKey &&
  !event.shiftKey;

/** `point`, once a pointer moved over the code with the key held. */
let point: Awaited<ReturnType<typeof POINTER.load>> | undefined;

function pointed(event: MouseEvent | KeyboardEvent, view: EditorView): void {
  if (point) point(view, event);
  else if (event.type === "mousemove" && definitionKey(event))
    void POINTER.load().then(
      (loaded) => {
        point = loaded;
        loaded(view, event);
      },
      () => {}, // The click goes there without an underline.
    );
}

/** A click with the key held, on the name where it puts the cursor. */
export const definitionPointer: Extension = EditorView.domEventHandlers({
  click(event, view) {
    if (event.button !== 0 || !definitionKey(event) || !view.state.selection.main.empty)
      return false;
    const hinted = hintDefinition(view);
    if (hinted) hinted.go();
    else void goToDefinition(view);
    return true;
  },
  mousemove: pointed,
  mouseleave: pointed,
  keydown: pointed,
  keyup: pointed,
});
