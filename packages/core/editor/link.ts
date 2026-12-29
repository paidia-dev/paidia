/**
 * The editor's side of a language-server session (docs/plan.md D85): a
 * CodeMirror view as a client of the model's `LspSession`, which owns the
 * document on the server. The view tells the session its text as it changes,
 * remembers the text of each version the server heard together with what
 * changed since, and so places the server's answers (diagnostics, tokens and
 * hints are for a past version) in the document as it is now.
 */
import { ChangeSet, type EditorState, Facet, MapMode, type Text } from "@codemirror/state";
import { type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { Position } from "../../protocol/index.ts";
import { diffText, type TextChange } from "../changes.ts";
import { paintCode } from "../editor.ts";
import type { LspSession } from "../lsp-session.ts";
import { render } from "../queries/markup.ts";
import type { DiagnosticAnswer, Markup, TextEdit } from "../queries/shape.ts";
import { offsetOf, readersCode } from "./code.ts";
import { giveProblems, type OtherPlaces, type Problem, problemOf, SERVER } from "./problems.ts";

/** What shows the other places of a problem (D267), loaded with the first that has one. */
const OTHERS = { load: () => import("./other-places.ts") };
let loaded: Awaited<ReturnType<typeof OTHERS.load>> | undefined;
const load = () =>
  OTHERS.load().then((places) => {
    loaded = places;
  });

/** The places that the server named with a problem at `version`. */
function othersOf(
  link: SessionLink,
  version: number | undefined,
  named: NonNullable<DiagnosticAnswer["relatedInformation"]>,
): OtherPlaces {
  const list = (view: EditorView) => loaded?.placesOf(view, link, version, named) ?? [];
  const draw = (view: EditorView) => {
    const lines = document.createElement("ul");
    const fill = () => loaded?.drawPlaces(lines, view, list(view));
    // An open tooltip gets them where it is. `showDiagnostics` says what went wrong.
    if (loaded) fill();
    else void load().then(fill, () => {});
    return lines;
  };
  return { count: named.length, load, list, draw };
}

/** How many past versions are kept to place answers. */
const KEPT = 16;

/** The longest code in the server's words that is coloured: it is done in one go, on the reader's thread. */
const MAX_PAINTED = 10_000;

/** The session an editor is a client of. */
export const sessionOf = Facet.define<LspSession, LspSession | undefined>({
  combine: (values) => values[0],
});

/**
 * The text the server holds for the editor's document, but for a hidden text after it that the session
 * keeps (D152): the document itself, and with a fixed text after the code (D197) the line break that
 * ends it, as the model composes it.
 */
const sessionText = (state: EditorState): string =>
  state.doc.toString() + (readersCode(state).to < state.doc.length ? "\n" : "");

interface Entry {
  doc: Text;
  /** From that version's document to the view's. */
  changes: ChangeSet;
}

/**
 * The text a version went to the server with, and what makes the document of it. The model may have
 * sent a prefix that the editor takes a moment later (D92).
 */
function entryOf(text: string, state: EditorState): Entry {
  const { doc } = state;
  if (text.startsWith(sessionText(state))) return { doc, changes: ChangeSet.empty(doc.length) };
  return {
    doc: state.toText(text),
    changes: ChangeSet.of(diffText(text, doc.toString()), text.length),
  };
}

export class SessionLink {
  readonly session: LspSession;
  readonly view: EditorView;
  readonly #entries = new Map<number, Entry>();
  readonly #off: (() => void)[] = [];
  /** The question of each kind this editor asked last. */
  readonly #asked = new Map<string, AbortController>();

  constructor(view: EditorView) {
    this.view = view;
    this.session = view.state.facet(sessionOf) as LspSession;
    const doc = view.state.doc;
    this.session.show(sessionText(view.state));
    if (this.session.synced)
      this.#entries.set(this.session.version, { doc, changes: ChangeSet.empty(doc.length) });
    this.#off.push(
      this.session.onSent((version, text) => {
        this.#entries.set(version, entryOf(text, this.view.state));
        for (const old of [...this.#entries.keys()].sort((a, b) => a - b).slice(0, -KEPT))
          this.#entries.delete(old);
      }),
      this.session.onDiagnostics(() => this.showDiagnostics()),
    );
    // A view cannot be dispatched to while it is being made.
    queueMicrotask(() => this.showDiagnostics());
  }

  update(u: ViewUpdate): void {
    if (!u.docChanged) return;
    for (const entry of this.#entries.values()) entry.changes = entry.changes.compose(u.changes);
    this.session.show(sessionText(u.state));
  }

  destroy(): void {
    for (const off of this.#off) off();
    for (const asked of this.#asked.values()) asked.abort();
    // The editor stays when its rung is lowered; what the server said of it goes.
    queueMicrotask(() => this.#give([]));
  }

  #give(problems: readonly Problem[]): void {
    this.view.dispatch({ effects: giveProblems.of({ by: SERVER, problems }) });
  }

  /** The document of `version` (the latest sent when none is named), unless it is no longer kept. */
  #entry(version: number | undefined): Entry | undefined {
    return this.#entries.get(version ?? this.session.version);
  }

  /** The offset in the view's document now of `position` in the text of `version`; null if it cannot be placed. */
  place(version: number | undefined, position: Position, assoc: -1 | 1 = 1): number | null {
    const entry = this.#entry(version);
    if (!entry) return null;
    return entry.changes.mapPos(offsetOf(entry.doc, position), assoc);
  }

  /**
   * `edits` of the text of `version` as changes of the view's document now; null if the text at one of
   * them changed since, or the version is no longer kept.
   */
  placeEdits(version: number, edits: readonly TextEdit[]): TextChange[] | null {
    const entry = this.#entry(version);
    if (!entry) return null;
    const placed: TextChange[] = [];
    for (const { range, newText: insert } of edits) {
      const [from, to] = [offsetOf(entry.doc, range.start), offsetOf(entry.doc, range.end)];
      if (from !== to && entry.changes.touchesRange(from, to)) return null;
      // An insertion stays before what was typed at its place.
      const at = entry.changes.mapPos(from, -1, MapMode.TrackDel);
      if (at === null || to < from) return null;
      placed.push({ from: at, to: at + to - from, insert });
    }
    return placed;
  }

  /**
   * The server's words as nodes to show: a fence in the document's own language has its colours, unless
   * the words may be foreign (D115, D227).
   */
  async documentation(parts: readonly Markup[]): Promise<DocumentFragment | null> {
    const paint = this.view.state.facet(paintCode);
    const own = (label: string) => {
      const [name = ""] = label.toLowerCase().split(/[\s,{]/);
      return this.session.fenceLabels.some((l) => l.toLowerCase() === name);
    };
    const { nodes } = await render(parts, this.session.foreignMarkup(), (label, code) =>
      paint && code.length <= MAX_PAINTED && own(label) ? paint(code) : undefined,
    );
    return nodes;
  }

  /** Sends what is pending; the version a query asked now is answered for. */
  sync(): number {
    this.session.show(sessionText(this.view.state));
    this.session.flush();
    return this.session.version;
  }

  /**
   * The signal for a question of this kind, which takes the place of the one before: that is cancelled at the
   * server (`$/cancelRequest`), so that it does not work on what nobody waits for (D229). By editor and
   * kind, never by session: a feature may ask about many places at once.
   */
  question(kind: string): AbortSignal {
    this.#asked.get(kind)?.abort();
    const asked = new AbortController();
    this.#asked.set(kind, asked);
    return asked.signal;
  }

  /** Whether an answer to what was asked at `version` is for the document as it stands. */
  isCurrent(version: number): boolean {
    return this.session.isCurrent(version, sessionText(this.view.state));
  }

  showDiagnostics(): void {
    const { items, version } = this.session.diagnostics;
    if (this.#entry(version) === undefined) return;
    const length = this.view.state.doc.length;
    const foreign = () => this.session.foreignMarkup();
    if (!loaded && items.some((d) => d.relatedInformation))
      load().catch((error: unknown) =>
        console.error("a problem is shown without its other places:", error),
      );
    this.#give(
      items.flatMap(({ relatedInformation: named, ...d }) => {
        const from = this.place(version, d.range.start, 1);
        const to = this.place(version, d.range.end, -1);
        return from === null || to === null || from > length
          ? []
          : [
              {
                ...problemOf(d, from, Math.min(to, length), foreign),
                ...(named ? { others: othersOf(this, version, named) } : {}),
              },
            ];
      }),
    );
  }
}

/** The link of a view that is a client of a session. */
export const linkPlugin = ViewPlugin.fromClass(SessionLink);

/** The link of `view`, if it has one. */
export function linkOf(view: EditorView): SessionLink | undefined {
  return view.plugin(linkPlugin) ?? undefined;
}
