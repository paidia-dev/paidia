/**
 * Where a playground asks its reader (docs/plan.md D174): whether to send the code to the site's
 * remote (D93), and for the line a program waits for (D97). Each is on the page once, though many
 * `<paidia-output>` elements may show the playground:
 *
 * 1. in the pane whose Run was pressed;
 * 2. for a run started elsewhere, in the pane of the playground's own view;
 * 3. else in a `<paidia-output>`, for a line one that shows the output that asks.
 *
 * A place the reader cannot see comes after those they can, so that a press never seems to do
 * nothing. A question stays where it was put while that place is on the page.
 *
 * Part of the chunk of `<paidia-output>`: a page without one never loads it, and its playgrounds'
 * own views ask (`asker`, `view/regions.ts`).
 */
import type { PlaygroundModel } from "../core/facade.ts";
import { askedBy } from "../core/runs.ts";
import { type AskPlace, asker, type Question } from "../view/regions.ts";

/** A `<paidia-output>` as a place that may ask. */
export interface OutputPlace extends AskPlace {
  readonly host: Element;
  /** The outputs it shows. */
  outputs(): readonly string[];
  /** Set when a question is its to ask; it takes this back before it draws. */
  asking: boolean;
}

/** Where a question stands. */
interface Standing {
  /** The press or the run it is about: a new one is placed anew. */
  readonly about: unknown;
  readonly at: AskPlace;
  /** Put there for want of the playground's own pane, which may come yet. */
  readonly makeshift: boolean;
}

/** The places of one playground. */
interface Board {
  readonly panes: Set<OutputPlace>;
  /** The playground's own view, once it has asked. */
  own?: AskPlace;
  consent?: Standing;
  line?: Standing;
}

const boards = new WeakMap<PlaygroundModel, Board>();
/** The `<paidia-output>` each click went through. */
const clicked = new WeakMap<object, OutputPlace>();

/** Whether the reader can see it, as the kernel judges a press's element (`kernel/reader.ts`). */
function isSeen(place: AskPlace): boolean {
  const at = place.shown();
  return (
    at !== undefined &&
    at.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false
  );
}

/** The press or the run a question is about. */
const aboutOf = (question: Question): unknown =>
  "prompt" in question ? question.run : question.asks;

/** Puts a question somewhere: there is a pane at least. */
function put(pg: PlaygroundModel, { panes, own }: Board, question: Question): Standing {
  const pressed = clicked.get(askedBy.get(pg)?.by as Event);
  const ordered = [...panes].sort((a, b) =>
    a.host.compareDocumentPosition(b.host) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
  const order: AskPlace[] = [
    ...ordered.filter((pane) => pane === pressed),
    ...(own?.shown() ? [own] : []),
    ...ordered.filter((pane) => "output" in question && pane.outputs().includes(question.output)),
    ...ordered,
  ];
  return {
    about: aboutOf(question),
    at: order.find(isSeen) ?? (order[0] as AskPlace),
    makeshift: !pressed && !own?.shown(),
  };
}

/** Whether a question is `me`'s to ask: what `asker` answers on a page with a `<paidia-output>`. */
function asks(question: Question, me: AskPlace | undefined): boolean {
  const board = me && boards.get(me.pg);
  if (!me || !board?.panes.size) return true;
  if (!board.panes.has(me as OutputPlace)) board.own = me;
  const kind = "prompt" in question ? "line" : "consent";
  const was = board[kind];
  const own = board.own?.shown();
  const there = was && (board.panes.has(was.at as OutputPlace) || (was.at === board.own && own));
  const stays = there && was.about === aboutOf(question) && !(was.makeshift && own);
  const now = stays ? was : put(me.pg, board, question);
  board[kind] = now;
  // Where it was and where it is now draw again; the one that asks this is drawing.
  if (!stays)
    for (const place of new Set([...(there ? [was.at] : []), now.at]))
      if (place !== me) place.draw();
  if (now.at !== me) return false;
  (me as OutputPlace).asking = true;
  return true;
}

/** Makes a `<paidia-output>` one of the places of its playground; returns the way out. */
export function joinPlaces(me: OutputPlace): () => void {
  const board: Board = boards.get(me.pg) ?? { panes: new Set() };
  boards.set(me.pg, board);
  board.panes.add(me);
  asker.asks = asks;
  const note = (event: Event) => clicked.set(event, me);
  me.host.addEventListener("click", note, { capture: true });
  return () => {
    me.host.removeEventListener("click", note, { capture: true });
    board.panes.delete(me);
    // What it asked is asked by another.
    if (board.consent?.at === me || board.line?.at === me)
      for (const place of [board.own, ...board.panes]) place?.draw();
  };
}
