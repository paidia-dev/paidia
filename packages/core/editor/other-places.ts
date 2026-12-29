/**
 * The other places that a problem names (docs/plan.md D267), LSP's `relatedInformation`: "declared here", with where that
 * is. In the problem's tooltip each is a line below its message, a button where it leads somewhere; in the list of
 * problems (`problem-list.ts`) each is an entry after its problem. It leads where a definition does (`definition.ts`): to
 * a line of the document, into a file beside the code, or into a file that the server gives. Any other is text.
 *
 * A chunk of its own, loaded with the first problem that has such a place (`link.ts`).
 */
import { closeHoverTooltips, type EditorView } from "@codemirror/view";
import { oneLine } from "../../data/one-line.ts";
import type { DiagnosticAnswer } from "../queries/shape.ts";
import { gutterNumber, positionAt } from "./code.ts";
import { goTo } from "./definition.ts";
import type { SessionLink } from "./link.ts";
import type { OtherPlace } from "./problems.ts";

/** A file's name, the last part of its address. */
function nameOf(uri: string): string {
  const name = uri.slice(uri.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name; // The server's own words.
  }
}

/** The places that the server named at `version`, where each is now. */
export function placesOf(
  view: EditorView,
  link: SessionLink,
  version: number | undefined,
  named: NonNullable<DiagnosticAnswer["relatedInformation"]>,
): OtherPlace[] {
  const places = named.map(({ location, message }) => {
    const { uri, range } = location;
    const { state } = view;
    const own = uri === link.session.uri;
    const from = own ? link.place(version, range.start, 1) : null;
    const line = from === null ? undefined : gutterNumber(state, from);
    // A server may name a place and say nothing of it: its line of the code then.
    const shown = from === null || line === undefined ? "" : state.doc.lineAt(from).text;
    const name = own ? "" : nameOf(uri);
    const at =
      from !== null && line !== undefined
        ? `${line}:${positionAt(state.doc, from).character + 1} `
        : name && `${name}:${range.start.line + 1} `;
    return {
      words: oneLine(at + (message.trim() || shown)),
      go: goTo(view, link, version, location),
      ...(from === null || line === undefined
        ? {}
        : { from, to: Math.max(from, link.place(version, range.end, -1) ?? from) }),
    };
  });
  // One in code that the reader does not see, of which nothing is said, tells them nothing.
  return places.filter(({ words }) => words !== "");
}

/** Puts `places` into `list`, a list of the problem's tooltip. */
export function drawPlaces(
  list: HTMLElement,
  view: EditorView,
  places: readonly OtherPlace[],
): void {
  list.className = "pg-other-places";
  for (const { words, go } of places) {
    const line = document.createElement("li");
    if (go) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = words;
      button.addEventListener("click", () => {
        view.dispatch({ effects: closeHoverTooltips });
        go();
      });
      line.append(button);
    } else line.textContent = words;
    list.append(line);
  }
}
