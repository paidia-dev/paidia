/**
 * The session's hover in the editor (docs/plan.md D85): a tooltip with the
 * server's words as nodes made safe (D111), and the plain text for a screen reader
 * (Control or Command+I). Over an inlay hint the words are the hint's own and those of the
 * place that the part under the pointer names, else those of the hint's place (D253).
 */
import { closeHoverTooltip, EditorView, hoverTooltip } from "@codemirror/view";
import { hintsAt, hintWords, type PointedHint, pointedHint } from "../inlay-hints.ts";
import { render } from "../queries/markup.ts";
import type { HoverAnswer } from "../queries/shape.ts";
import { positionAt } from "./code.ts";
import { partPlace } from "./definition.ts";
import { linkOf, type SessionLink } from "./link.ts";

/** The hover at the cursor, as plain text; null when the editor has no session or the server says nothing. */
export async function hoverTextAtCursor(view: EditorView): Promise<string | null> {
  const link = linkOf(view);
  if (!link) return null;
  link.sync();
  const answer = await link.session
    .hover(positionAt(view.state.doc, view.state.selection.main.head), {
      signal: link.question("spoken hover"),
    })
    .catch(() => null);
  const hints = hintsAt(view.state, view.state.selection.main.head).flatMap((h) => hintWords(h));
  const words = [...(answer?.contents ?? []), ...hints];
  if (words.length === 0) return null;
  return (await render(words, link.session.foreignMarkup())).text || null;
}

/**
 * What the server says at `pos`, or of the hint under the pointer there: its own words of the part and of the hint, then
 * the hover of the place that the part names; with neither, the hover of the code there.
 */
async function saidAt(
  view: EditorView,
  link: SessionLink,
  pos: number,
  pointed: PointedHint | undefined,
): Promise<HoverAnswer | null> {
  const own = pointed ? hintWords(pointed.hint, pointed.part ? [pointed.part] : []) : [];
  const named = pointed?.part ? partPlace(view, link, pointed.part) : null;
  const at = named ?? (own.length === 0 ? pos : null);
  const answer =
    at === null || !link.session.capabilities.hover
      ? null
      : await link.session
          .hover(positionAt(view.state.doc, at), { signal: link.question("hover") })
          .catch(() => null);
  if (!pointed) return answer;
  // A hint has no range of its own.
  const contents = [...own, ...(answer?.contents ?? [])];
  return contents.length > 0 ? { contents } : null;
}

/** The part of a hint that the open box of an editor is of; none for a box of the code. */
const opened = new WeakMap<EditorView, Element | undefined>();

const box = hoverTooltip(async (view, pos) => {
  const link = linkOf(view);
  if (!link) return null;
  const version = link.sync();
  const pointed = pointedHint(view);
  const element = pointed?.element;
  const answer = await saidAt(view, link, pos, pointed);
  if (!answer) return null;
  const nodes = await link.documentation(answer.contents);
  // The pointer went on to another part meanwhile.
  if (isOnOther(view, element)) return null;
  const from = answer.range ? link.place(version, answer.range.start, 1) : null;
  const to = answer.range ? link.place(version, answer.range.end, -1) : null;
  return {
    pos: from ?? pos,
    end: to ?? pos,
    above: true,
    create: () => {
      const dom = document.createElement("div");
      dom.className = "cm-lsp-documentation";
      if (nodes) dom.append(nodes.cloneNode(true));
      opened.set(view, element);
      return {
        dom,
        destroy: () => opened.delete(view),
        // At the part itself: the pointer goes up from there into the box (WCAG 1.4.13).
        ...(element && {
          getCoords: (at: number) =>
            (element.isConnected ? undefined : view.coordsAtPos(at)) ??
            element.getBoundingClientRect(),
        }),
      };
    },
  };
});

/** Whether the pointer is on a part of a hint that is not `element`. */
function isOnOther(view: EditorView, element: Element | undefined): boolean {
  const now = pointedHint(view)?.element;
  return now !== undefined && now !== element;
}

/** All the parts of a hint are at one place, by which CodeMirror tells whether the pointer left: the next one has a box of its own. */
const nextPart = EditorView.domEventHandlers({
  mousemove(_event, view) {
    if (opened.has(view) && isOnOther(view, opened.get(view)))
      view.dispatch({ effects: closeHoverTooltip(box) });
  },
});

export const hoverExtension = [box, nextPart];
